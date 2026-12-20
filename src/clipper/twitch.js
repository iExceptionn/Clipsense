// Afgelopen streams van Twitch. Kijkpieken en ondertitels bestaan daar niet; de clips die kijkers
// zelf maakten en de drukte in de chat vertellen wat er leuk was.
const { setTimeout: wait } = require('node:timers/promises');
const { call, download } = require('./yt-dlp');

const API_URL = 'https://gql.twitch.tv/gql';
// Het openbare nummer waarmee de website van Twitch zelf zijn gegevens ophaalt; yt-dlp doet dat ook.
const CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const CHAT_QUERY = 'b70a3591ff0f4e0313d126c6a1502d79a1c02baebb288227c582044aa76adf6a';
const CLIPS_QUERY = 'query($id: ID!) { video(id: $id) { topClips(first: 100) { edges { node { title viewCount durationSeconds videoOffsetSeconds } } } } }';
const REQUEST_TIMEOUT_MS = 20_000;

// De chat wordt niet helemaal gelezen, maar op vaste tijden gepeild. Vraag je er meer dan ongeveer
// twee per seconde, dan geeft Twitch lege antwoorden. Daarom gaat het rustig, tijdens het downloaden.
const MIN_STEP = 10;
const MAX_SAMPLES = 400;
const BATCH = 10;
const BATCH_PAUSE_MS = 5000;
const BUSY_PAUSE_MS = 30_000;
const MAX_TRIES = 4;
const PEAKS = 20;
const PEAK_GAP = 60;
// Zoveel keer drukker dan in de minuten eromheen, en zoveel berichten per seconde, is een piek.
const MIN_FACTOR = 1.5;
const MIN_RATE = 0.3;

// Afgelopen streams; kanalen en losse clips geven null.
function parseLink(input) {
  let link;
  try {
    link = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  if (!/^((www|m|go)\.)?twitch\.tv$/i.test(link.hostname)) return null;
  const id = link.pathname.match(/^\/(?:videos|[\w]+\/(?:v|video))\/(\d+)\/?$/)?.[1];
  return id ? { type: 'twitch', videoId: id, url: `https://www.twitch.tv/videos/${id}` } : null;
}

const isTwitch = (input) => /^(https?:\/\/)?([\w-]+\.)?twitch\.tv(\/|$)/i.test(input);

async function ask(body, signal) {
  const response = await fetch(API_URL, {
    method: 'POST', headers: { 'Client-ID': CLIENT_ID, 'content-type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
  });
  if (!response.ok) throw new Error(`Twitch gaf status ${response.status}`);
  return response.json();
}

async function readClips(videoId, signal) {
  const { data } = await ask({ query: CLIPS_QUERY, variables: { id: videoId } }, signal);
  return (data?.video?.topClips?.edges ?? [])
    .map(({ node }) => ({ start: node.videoOffsetSeconds, end: node.videoOffsetSeconds + node.durationSeconds, views: node.viewCount, title: String(node.title ?? '').slice(0, 120) }))
    .filter(({ start, end }) => Number.isFinite(start) && end > start);
}

// Eén peiling geeft zo'n vijftig berichten rond het gevraagde tijdstip.
function readPage(answer) {
  return (answer?.data?.video?.comments?.edges ?? []).map(({ node }) => ({
    time: node.contentOffsetSeconds,
    text: (node.message?.fragments ?? []).map(({ text }) => text).join('').replace(/\s+/g, ' ').trim().slice(0, 100),
  }));
}

// Berichten per seconde in het stuk dat op `start` begint.
function rateAt(page, start, step) {
  const last = page.at(-1)?.time;
  if (last === undefined || last < start) return 0;
  if (last >= start + step) return page.filter(({ time }) => time >= start && time < start + step).length / step;
  // Zo druk dat de peiling het stuk niet vult: reken met de tijd die de berichten beslaan.
  return page.length / (last - page[0].time + 1);
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

// Wat er het vaakst werd gezegd, zonder namen en zonder opdrachten aan bots.
function commonMessages(pages) {
  const counts = new Map();
  for (const { text } of pages.flat()) {
    if (text && !text.startsWith('!')) counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([text, count]) => ({ text, count }));
}

// pages[i] hoort bij het stuk vanaf i * step. Geeft de drukte door de hele stream en de pieken.
function measureChat(pages, step) {
  const raw = pages.map((page, i) => rateAt(page, i * step, step));
  const rates = raw.map((rate, i) => ((raw[i - 1] ?? rate) + 2 * rate + (raw[i + 1] ?? rate)) / 4);
  const around = Math.ceil(300 / step);
  const points = rates.map((rate, i) => ({
    index: i, time: Math.round((i + 0.5) * step), rate,
    factor: rate / Math.max(0.1, median(rates.slice(Math.max(0, i - around), i + around + 1))),
  }));
  const chatPeaks = [];
  for (const { index, time, rate, factor } of points.filter((point) => point.rate >= MIN_RATE && point.factor >= MIN_FACTOR).sort((a, b) => b.factor - a.factor)) {
    if (chatPeaks.length === PEAKS) break;
    if (chatPeaks.some((other) => Math.abs(other.time - time) < PEAK_GAP)) continue;
    const near = pages.slice(index, index + 2).map((page) => page.filter((message) => message.time >= index * step - 5 && message.time < (index + 2) * step));
    chatPeaks.push({ time, rate, factor, messages: commonMessages(near) });
  }
  const highest = rates.reduce((max, rate) => Math.max(max, rate), 0);
  const chat = highest ? rates.map((rate, i) => ({ start: i * step, end: (i + 1) * step, value: Number((rate / highest).toFixed(3)) })) : [];
  return { chat, chatPeaks };
}

async function readPages(videoId, times, signal) {
  const answers = await ask(times.map((time) => ({
    operationName: 'VideoCommentsByOffsetOrCursor', variables: { videoID: videoId, contentOffsetSeconds: time },
    extensions: { persistedQuery: { version: 1, sha256Hash: CHAT_QUERY } },
  })), signal);
  if (!Array.isArray(answers) || answers.some((answer) => answer.errors)) throw new Error('Twitch gaf de chat niet');
  return answers.map(readPage);
}

// Geeft { chat, chatPeaks }; leeg als er geen chat is of als Twitch hem niet geeft.
async function readChat({ videoId }, duration, { signal, onPercent }) {
  const step = Math.max(MIN_STEP, Math.ceil(duration / MAX_SAMPLES));
  const times = Array.from({ length: Math.ceil(duration / step) }, (_item, i) => i * step);
  const pages = [];
  let tries = 0;
  while (pages.length < times.length) {
    try {
      const batch = await readPages(videoId, times.slice(pages.length, pages.length + BATCH), signal);
      // Een peiling geeft altijd de dichtstbijzijnde berichten, dus leeg betekent: even te druk, of geen chat.
      if (batch.some((page) => !page.length)) throw new Error('Twitch gaf een lege chat');
      pages.push(...batch);
      tries = 0;
      onPercent(Math.floor((pages.length / times.length) * 100));
      if (pages.length < times.length) await wait(BATCH_PAUSE_MS, null, { signal });
    } catch (error) {
      if (signal.aborted) throw error;
      tries += 1;
      if (tries === MAX_TRIES || (!pages.length && tries === 2)) {
        console.error('Chat van Twitch lezen mislukt:', error.message);
        return { chat: [], chatPeaks: [] };
      }
      await wait(BUSY_PAUSE_MS, null, { signal });
    }
  }
  return measureChat(pages, step);
}

async function readInfo(ytDlp, source, _dir, { signal }) {
  const raw = JSON.parse(await call(ytDlp, ['--dump-single-json', '--', source.url], { signal }));
  const info = {
    title: String(raw.title ?? ''), channel: String(raw.channel ?? raw.uploader ?? ''),
    duration: Number(raw.duration) || 0, live: raw.live_status === 'is_live',
    views: raw.view_count ?? null, likes: null, commentCount: null,
    // Geschat uit de bitrate, in bytes.
    size: ((Number(raw.tbr) || 0) * 1000 / 8) * (Number(raw.duration) || 0),
    heatmap: [], comments: [], transcript: [],
    chapters: (raw.chapters ?? []).map(({ start_time: start, end_time: end, title }) => ({ start, end, title })),
    viewerClips: [],
  };
  if (info.live) return info;
  try {
    info.viewerClips = await readClips(source.videoId, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    // Zonder clips van kijkers blijven de chat en het geluid over.
    console.error('Clips van kijkers ophalen mislukt:', error.message);
  }
  return info;
}

const downloadVideo = (ytDlp, ffmpegDir, link, dir, options) => download(ytDlp, ffmpegDir, link, dir, [
  // Beeld en geluid zitten bij Twitch in één bestand, in duizenden stukjes; haal er een paar tegelijk.
  '--format', 'b[height<=1080][vcodec^=avc1]/b[height<=1080]/b', '--concurrent-fragments', '6',
], options);

module.exports = { parseLink, isTwitch, readInfo, readChat, downloadVideo, measureChat };
