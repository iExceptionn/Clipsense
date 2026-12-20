const fs = require('node:fs');
const path = require('node:path');
const { run } = require('./process');

// Haalt het video-id uit elke gangbare YouTube-link; andere links geven null.
function parseLink(input) {
  let link;
  try {
    link = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  const host = link.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = link.pathname.split('/')[1];
  if (host === 'youtube.com') {
    const [, kind, value] = link.pathname.split('/');
    id = kind === 'watch' ? link.searchParams.get('v') : ['shorts', 'live', 'embed'].includes(kind) ? value : null;
  }
  return /^[\w-]{11}$/.test(id ?? '') ? { type: 'youtube', videoId: id, url: `https://www.youtube.com/watch?v=${id}` } : null;
}

function isTwitch(input) {
  return /^(https?:\/\/)?([\w-]+\.)?twitch\.tv\//i.test(input);
}

const COMMON = [
  '--ignore-config', '--no-playlist', '--no-warnings', '--encoding', 'utf-8',
  // YouTube vraagt een JavaScript-motor; de Node in Clipsense zelf volstaat.
  '--js-runtimes', `node:${process.execPath}`,
];
const ENV = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };

function errorCode(error) {
  const text = error.stderr ?? '';
  if (/private video|video unavailable|removed|not available|members-only|join this channel/i.test(text)) return 'clipUnavailable';
  if (/sign in to confirm|age/i.test(text) && /sign in/i.test(text)) return 'clipBlocked';
  if (/getaddrinfo|timed out|unable to connect|network|resolve host/i.test(text)) return 'clipOffline';
  return 'clipDownloadFailed';
}

async function call(ytDlp, args, options) {
  try {
    return await run(ytDlp, [...COMMON, ...args], { env: ENV, ...options });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw Object.assign(error, { code: errorCode(error) });
  }
}

// Alleen wat Clipsense gebruikt; de volledige gegevens zijn tientallen megabytes.
function pickInfo(raw) {
  const list = (value) => (Array.isArray(value) ? value : []);
  return {
    title: String(raw.title ?? ''), channel: String(raw.channel ?? raw.uploader ?? ''),
    duration: Number(raw.duration) || 0, live: ['is_live', 'is_upcoming'].includes(raw.live_status),
    views: raw.view_count ?? null, likes: raw.like_count ?? null, commentCount: raw.comment_count ?? null,
    heatmap: list(raw.heatmap).map(({ start_time: start, end_time: end, value }) => ({ start, end, value })),
    chapters: list(raw.chapters).map(({ start_time: start, end_time: end, title }) => ({ start, end, title })),
    comments: list(raw.comments).map(({ text, like_count: likes }) => ({ text: String(text ?? '').slice(0, 400), likes: likes ?? 0 })),
  };
}

// Echte ondertitels gaan voor automatische, en de gesproken taal voor een vertaling.
function pickSubtitles(raw) {
  const manual = Object.keys(raw.subtitles ?? {}).filter((key) => key !== 'live_chat');
  const automatic = Object.keys(raw.automatic_captions ?? {});
  const spoken = raw.language;
  const match = (keys) => keys.find((key) => key === spoken) ?? keys.find((key) => spoken && key.split('-')[0] === spoken.split('-')[0]);
  return match(manual) ?? automatic.find((key) => key.endsWith('-orig')) ?? match(automatic) ?? manual[0] ?? null;
}

function parseSubtitles(data) {
  return (data?.events ?? [])
    .filter((event) => event.segs)
    .map(({ tStartMs, dDurationMs = 0, segs }) => {
      const line = {
        start: tStartMs / 1000, end: (tStartMs + dDurationMs) / 1000,
        text: segs.map((part) => part.utf8 ?? '').join('').replace(/\s+/g, ' ').trim(),
      };
      // Automatische ondertitels hebben een tijd per woord.
      if (segs.some((part) => part.tOffsetMs)) {
        line.words = segs.filter((part) => part.utf8?.trim()).map((part) => [(tStartMs + (part.tOffsetMs ?? 0)) / 1000, part.utf8.trim()]);
      }
      return line;
    })
    .filter((line) => line.text);
}

async function readInfo(ytDlp, link, dir, { signal }) {
  fs.mkdirSync(dir, { recursive: true });
  const output = await call(ytDlp, [
    '--dump-single-json', '--write-comments', '--extractor-args', 'youtube:comment_sort=top;max_comments=300,300,0,0', '--', link,
  ], { signal });
  const raw = JSON.parse(output.toString('utf8'));
  const info = pickInfo(raw);
  const language = info.live ? null : pickSubtitles(raw);
  info.transcript = [];
  if (language) {
    try {
      await call(ytDlp, [
        '--skip-download', '--write-subs', '--write-auto-subs', '--sub-langs', language, '--sub-format', 'json3',
        '--output', path.join(dir, 'subs.%(ext)s'), '--', link,
      ], { signal });
      const name = fs.readdirSync(dir).find((item) => item.startsWith('subs.') && item.endsWith('.json3'));
      if (name) {
        info.transcript = parseSubtitles(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
        fs.rmSync(path.join(dir, name));
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      // Zonder ondertitels blijven kijkpieken en reacties over.
      console.error('Ondertitels ophalen mislukt:', error.message);
    }
  }
  return info;
}

async function downloadVideo(ytDlp, ffmpegDir, link, dir, { signal, onPercent }) {
  fs.mkdirSync(dir, { recursive: true });
  await call(ytDlp, [
    // H.264 speelt en knipt het snelst; anders het beste wat er is tot 1080p.
    '--format', 'bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b',
    '--merge-output-format', 'mp4', '--ffmpeg-location', ffmpegDir,
    '--newline', '--progress', '--progress-template', 'download:CLIP %(progress._percent_str)s',
    '--output', path.join(dir, 'video.%(ext)s'), '--', link,
  ], {
    signal,
    onLine: (line) => {
      const percent = line.match(/^CLIP\s+([\d.]+)%/);
      if (percent) onPercent(Math.floor(Number(percent[1])));
    },
  });
  const name = fs.readdirSync(dir).find((item) => /^video\.(mp4|mkv|webm)$/.test(item));
  if (!name) throw Object.assign(new Error('Geen videobestand na het downloaden'), { code: 'clipDownloadFailed' });
  return path.join(dir, name);
}

module.exports = { parseLink, isTwitch, readInfo, downloadVideo, pickInfo, pickSubtitles, parseSubtitles };
