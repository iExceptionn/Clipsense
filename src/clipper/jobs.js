// De wachtrij: verwerkt video's een voor een, van gegevens ophalen tot momenten kiezen. Mislukt er
// een, dan gaat de rest gewoon door. Exporteren kan er los naast.
const { powerSaveBlocker } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const claude = require('../claude');
const claudeCode = require('../claude-code');
const settings = require('../settings');
const library = require('./library');
const media = require('./media');
const moments = require('./moments');
const taste = require('./taste');
const tools = require('./tools');
const twitch = require('./twitch');
const youtube = require('./youtube');

const SITES = { youtube, twitch };

// Deel van de totale voortgang waarop elke stap begint en eindigt, naar hoe lang hij meestal duurt.
const STEP_RANGE = { tools: [0, 5], info: [5, 15], clips: [5, 15], download: [15, 70], chat: [70, 74], listen: [74, 78], moments: [78, 88], look: [88, 92], judge: [92, 100] };

// PROEF local-ai: localClips(clips, opties) mag titels geven aan clips die zonder AI gekozen zijn.
const hooks = {};

let notify = () => {};
const queue = [];
// Alles uit de huidige ronde, ook wat al klaar is, zodat de gebruiker achteraf ziet hoe het ging.
let round = [];
let stopping = false;
let awake = null;
let current = null; // { id, controller, step, percent }
let exporting = null; // { controller }

const fail = (code) => Object.assign(new Error(code), { code });

function changed(id) {
  notify({ type: 'changed', id });
}

function progress(step, percent = null) {
  if (current.step === step && current.percent === percent) return;
  Object.assign(current, { step, percent });
  notify({ type: 'progress', id: current.id, progress: getProgress(current.id) });
}

function getProgress(id) {
  if (current?.id !== id || !current.step) return null;
  const { step, percent } = current;
  const [from, to] = STEP_RANGE[step];
  return { step, percent, total: Math.round(from + ((to - from) * (percent ?? 0)) / 100) };
}

function enqueue(id) {
  if (current?.id === id || queue.includes(id)) return;
  const project = library.get(id);
  if (!current && !queue.length) round = [];
  Object.assign(project, { status: 'queued', error: null, notice: null, queuedAt: Date.now() });
  library.save(project);
  queue.push(id);
  if (!round.includes(id)) round.push(id);
  changed(id);
  next();
}

// Na afsluiten of een herstart gaat de wachtrij verder waar hij was.
function resume() {
  const open = library.all().filter(({ status }) => status === 'queued' || status === 'working');
  open.sort((a, b) => (a.status === 'working' ? -1 : b.status === 'working' ? 1 : a.queuedAt - b.queuedAt));
  for (const { id } of open) enqueue(id);
}

// De pc mag niet in slaap vallen zolang er werk ligt; het scherm wel.
function keepAwake(on) {
  if (on && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
  if (!on && awake !== null) {
    powerSaveBlocker.stop(awake);
    awake = null;
  }
}

// Mislukt of geannuleerd. Bij opnieuw zoeken was de video al te bewerken en dat blijft zo, met de reden erbij.
function stopped(project, code) {
  const editable = project.searchingAgain && library.hasVideo(project);
  Object.assign(project, editable ? { status: 'ready', error: null, notice: code } : { status: 'error', error: code });
  project.searchingAgain = false;
}

async function next() {
  if (current || stopping) return;
  if (!queue.length) {
    keepAwake(false);
    return;
  }
  keepAwake(true);
  const project = library.get(queue.shift());
  const controller = new AbortController();
  current = { id: project.id, controller, step: null, percent: null };
  Object.assign(project, { status: 'working', mode: settings.get().aiHelp });
  library.save(project);
  changed(project.id);
  try {
    await processProject(project, controller.signal);
    Object.assign(project, { status: 'ready', searchingAgain: false });
  } catch (error) {
    if (stopping) return;
    stopped(project, controller.signal.aborted ? 'clipCancelled' : error.code?.startsWith?.('clip') ? error.code : 'clipFailed');
    if (!controller.signal.aborted) console.error('Video verwerken mislukt:', error.message);
  }
  current = null;
  library.save(project);
  changed(project.id);
  if (!queue.length) {
    const ready = round.filter((id) => library.has(id) && library.get(id).status === 'ready' && library.get(id).analyzed).length;
    notify({ type: 'done', ready, failed: round.length - ready });
  }
  next();
}

async function getTools(project, signal) {
  const options = { signal, onPercent: (percent) => progress('tools', percent) };
  try {
    return {
      ...(SITES[project.source.type] && { ytDlp: await tools.ytDlp(options) }),
      ...await tools.ffmpeg(options),
    };
  } catch (error) {
    console.error('Hulpprogramma ophalen mislukt:', error.message);
    throw signal.aborted ? error : fail('clipToolsFailed');
  }
}

// Een stream is al snel 10 GB. Na het downloaden staat hij kort twee keer op de schijf.
function checkSpace(dir, size) {
  if (!size) return;
  fs.mkdirSync(dir, { recursive: true });
  const { bavail, bsize } = fs.statfsSync(dir);
  if (bavail * bsize < size * 2) throw fail('clipDiskFull');
}

function startChat(site, source, info, signal) {
  const controller = new AbortController();
  let percent = 0;
  let waiting = false;
  const result = site.readChat(source, info.duration, {
    signal: AbortSignal.any([signal, controller.signal]),
    onPercent: (value) => {
      percent = value;
      if (waiting) progress('chat', percent);
    },
  });
  // Mislukt het downloaden eerst, dan wacht niemand meer op de chat.
  result.catch(() => {});
  return {
    stop: () => controller.abort(),
    finish: () => {
      waiting = true;
      progress('chat', percent);
      return result;
    },
  };
}

// Wat bij een eerdere poging al gelukt is, wordt overgeslagen.
async function processProject(project, signal) {
  const { id, source } = project;
  progress('tools');
  const programs = await getTools(project, signal);

  let info = library.readJson(library.dataFile(id, 'info.json'));
  const site = SITES[source.type];
  if (!info && site) {
    progress(source.type === 'twitch' ? 'clips' : 'info');
    info = await site.readInfo(programs.ytDlp, source, path.dirname(library.dataFile(id, 'x')), { signal });
    if (info.live) throw fail('clipLive');
    library.writeJson(library.dataFile(id, 'info.json'), info);
    Object.assign(project, { title: info.title, channel: info.channel, duration: info.duration });
    library.save(project);
    changed(id);
  }

  // De chat van Twitch inlezen duurt minuten en loopt daarom gelijk op met het downloaden.
  const chat = site?.readChat && !info.chat ? startChat(site, source, info, signal) : null;
  try {
    if (!library.hasVideo(project)) {
      if (source.type === 'file') throw fail('clipFileMissing');
      progress('download', 0);
      checkSpace(project.mediaDir, info.size);
      project.videoFile = await site.downloadVideo(programs.ytDlp, path.dirname(programs.ffmpeg), source.url, project.mediaDir, {
        signal, onPercent: (percent) => progress('download', percent),
      });
      library.save(project);
    }
    if (chat) {
      Object.assign(info, await chat.finish());
      library.writeJson(library.dataFile(id, 'info.json'), info);
    }
  } finally {
    chat?.stop();
  }

  progress('listen');
  const { duration, hasVideo, hasAudio, size } = await media.probe(programs, project.videoFile, { signal }).catch((error) => {
    throw signal.aborted ? error : fail('clipNoVideo');
  });
  if (!hasVideo || !duration) throw fail('clipNoVideo');
  project.duration = duration;
  let levels = library.readJson(library.dataFile(id, 'waveform.json'));
  if (!levels) {
    levels = hasAudio ? await media.waveform(programs, project.videoFile, { signal }) : [];
    library.writeJson(library.dataFile(id, 'waveform.json'), levels);
  }
  const thumb = library.dataFile(id, 'thumb.jpg');
  if (!fs.existsSync(thumb)) {
    // Een video zonder plaatje in de lijst is geen reden om te stoppen.
    await media.thumbnail(programs, project.videoFile, thumb, duration, { signal }).catch((error) => console.error('Plaatje maken mislukt:', error.message));
  }

  if (!project.analyzed) await findMoments(project, info, levels, { programs, size, signal });
}

// Lukt Claude niet, dan blijft de video gewoon te bewerken en staat de reden erbij.
async function findMoments(project, info, levels, { programs, size, signal }) {
  const { duration, mode, format, videoFile, clips, suggestions } = project;
  const [width, height] = media.SIZES[format];
  const limit = createLimit(4);
  let found;
  try {
    found = await moments.search(settings.get().claudeMode === 'apiKey' ? claude.ask : claudeCode.ask, info, levels, {
      duration, help: mode, size, signal,
      range: library.LENGTHS[project.length], ratio: width / height,
      language: settings.get().language, taste: taste.prompt(),
      // Wat er al staat of eerder is weggegooid, hoeft niet nog eens.
      avoid: [...clips, ...suggestions],
      onStep: progress,
      getFrames: (candidate) => limit(() => media.frames(programs, videoFile, candidate, { signal }).catch((error) => {
        if (signal.aborted) throw error;
        console.error('Beelden voor Claude maken mislukt:', error.message);
        return null;
      })),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    console.error('Momenten zoeken mislukt:', error.message);
    project.notice = error.code?.startsWith?.('claude') ? error.code : 'claudeUnavailable';
    return;
  }
  if (mode === 'local') await hooks.localClips?.(found.clips, { transcript: info?.transcript ?? [], language: settings.get().language, signal }); // PROEF local-ai
  const fresh = found.clips.map((clip) => library.cleanClip(clip, duration));
  clips.push(...fresh);
  suggestions.push(...fresh.map(({ id, start, end, title }) => ({ id, start, end, title, quote: quote(project, start, end), at: Date.now() })));
  project.analyzed = true;
  project.notice = found.error ?? (fresh.length ? null : 'clipNothingFound');
}

const quote = (project, start, end) => moments.quote(library.readJson(library.dataFile(project.id, 'info.json'))?.transcript ?? [], start, end);

// Laat hooguit `count` taken tegelijk lopen.
function createLimit(count) {
  let running = 0;
  const waiting = [];
  return async (task) => {
    if (running >= count) await new Promise((resolve) => waiting.push(resolve));
    else running += 1;
    try {
      return await task();
    } finally {
      if (waiting.length) waiting.shift()();
      else running -= 1;
    }
  };
}

function searchAgain(id) {
  const project = library.get(id);
  if (project.status !== 'ready') return;
  Object.assign(project, { analyzed: false, searchingAgain: true });
  enqueue(id);
}

function moveFirst(id) {
  const index = queue.indexOf(id);
  if (index < 0) return;
  queue.unshift(...queue.splice(index, 1));
  changed(id);
}

function cancel(id) {
  if (current?.id === id) {
    current.controller.abort();
    return;
  }
  const index = queue.indexOf(id);
  if (index < 0) return;
  queue.splice(index, 1);
  const project = library.get(id);
  stopped(project, 'clipCancelled');
  library.save(project);
  changed(id);
}

async function exportClip(id, clipId, overlay) {
  if (exporting) return { error: 'clipExportBusy' };
  const project = library.get(id);
  const index = project.clips.findIndex((clip) => clip.id === clipId);
  if (index < 0) return { error: 'clipExportFailed' };
  if (!library.hasVideo(project)) return { error: 'clipFileMissing' };
  const controller = new AbortController();
  exporting = { controller };
  const { signal } = controller;
  try {
    const programs = await tools.ffmpeg({ signal, onPercent: () => {} });
    const clip = project.clips[index];
    const dir = path.join(settings.get().videoDir, media.safeName(project.title, 'Clipsense'));
    fs.mkdirSync(dir, { recursive: true });
    const target = media.freePath(dir, media.safeName(clip.title, `Clip ${index + 1}`));
    await media.exportClip(programs, { file: project.videoFile, clip, format: project.format, overlay: overlay && Buffer.from(overlay), target }, {
      signal, onPercent: (percent) => notify({ type: 'export', id, clipId, percent }),
    });
    const { start, end, title } = clip;
    project.exported[clipId] = { start, end, title, quote: quote(project, start, end), at: Date.now() };
    library.save(project);
    return { error: null, file: target };
  } catch (error) {
    if (signal.aborted) return { error: 'clipCancelled' };
    console.error('Exporteren mislukt:', error.message);
    return { error: error.code === 'ENOSPC' || /no space left/i.test(error.message) ? 'clipDiskFull' : 'clipExportFailed' };
  } finally {
    exporting = null;
  }
}

function stopAll() {
  stopping = true;
  current?.controller.abort();
  exporting?.controller.abort();
}

module.exports = {
  hooks, enqueue, searchAgain, moveFirst, cancel, exportClip, stopAll, getProgress,
  start: (callback) => {
    notify = callback;
    resume();
  },
  cancelExport: () => exporting?.controller.abort(),
  // Eerst waar hij mee bezig is, dan wat wacht, dan wat klaar is.
  getQueue: () => {
    const waiting = [...(current ? [current.id] : []), ...queue];
    return [...waiting, ...round.filter((id) => !waiting.includes(id) && library.has(id))];
  },
  isBusy: (id) => current?.id === id || queue.includes(id),
};
