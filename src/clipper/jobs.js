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
const tools = require('./tools');
const youtube = require('./youtube');

// Deel van de totale voortgang waarop elke stap begint en eindigt, naar hoe lang hij meestal duurt.
const STEP_RANGE = { tools: [0, 5], info: [5, 15], download: [15, 75], listen: [75, 85], moments: [85, 100] };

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
  project.status = 'working';
  library.save(project);
  changed(project.id);
  try {
    await processProject(project, controller.signal);
    project.status = 'ready';
  } catch (error) {
    if (stopping) return;
    project.status = 'error';
    project.error = controller.signal.aborted ? 'clipCancelled' : error.code?.startsWith?.('clip') ? error.code : 'clipFailed';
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
      ...(project.source.type === 'youtube' && { ytDlp: await tools.ytDlp(options) }),
      ...await tools.ffmpeg(options),
    };
  } catch (error) {
    console.error('Hulpprogramma ophalen mislukt:', error.message);
    throw signal.aborted ? error : fail('clipToolsFailed');
  }
}

// Wat bij een eerdere poging al gelukt is, wordt overgeslagen.
async function processProject(project, signal) {
  const { id, source } = project;
  progress('tools');
  const programs = await getTools(project, signal);

  let info = library.readJson(library.dataFile(id, 'info.json'));
  if (!info && source.type === 'youtube') {
    progress('info');
    info = await youtube.readInfo(programs.ytDlp, source.url, path.dirname(library.dataFile(id, 'x')), { signal });
    if (info.live) throw fail('clipLive');
    library.writeJson(library.dataFile(id, 'info.json'), info);
    Object.assign(project, { title: info.title, channel: info.channel, duration: info.duration });
    library.save(project);
    changed(id);
  }

  if (!library.hasVideo(project)) {
    if (source.type === 'file') throw fail('clipFileMissing');
    progress('download', 0);
    project.videoFile = await youtube.downloadVideo(programs.ytDlp, path.dirname(programs.ffmpeg), source.url, project.mediaDir, {
      signal, onPercent: (percent) => progress('download', percent),
    });
    library.save(project);
  }

  progress('listen');
  const { duration, hasVideo, hasAudio } = await media.probe(programs, project.videoFile, { signal }).catch((error) => {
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

  if (!project.analyzed) {
    progress('moments');
    await findMoments(project, info, levels, signal);
  }
}

// Lukt Claude niet, dan blijft de video gewoon te bewerken en staat de reden erbij.
async function findMoments(project, info, levels, signal) {
  const range = library.LENGTHS[project.length];
  const { duration } = project;
  let suggestions;
  if (info && moments.hasViewerSignals(info)) {
    const ask = settings.get().claudeMode === 'apiKey' ? claude.ask : claudeCode.ask;
    try {
      suggestions = await moments.suggest(ask, info, levels, { duration, range, language: settings.get().language, signal });
    } catch (error) {
      if (signal.aborted) throw error;
      console.error('Momenten zoeken mislukt:', error.message);
      project.notice = error.code?.startsWith?.('claude') ? error.code : 'claudeUnavailable';
      return;
    }
  } else {
    suggestions = moments.loudSuggestions(moments.loudPeaks(levels), duration, range);
  }
  // Eigen clips en clips die al bewerkt zijn blijven staan; dezelfde momenten komen niet dubbel.
  const fresh = suggestions.filter(({ start, end }) => !project.clips.some((clip) => Math.min(end, clip.end) - Math.max(start, clip.start) > (end - start) / 2));
  project.clips.push(...fresh.map((clip) => library.cleanClip(clip, duration)));
  project.analyzed = true;
  project.notice = fresh.length ? null : 'clipNothingFound';
}

function searchAgain(id) {
  const project = library.get(id);
  if (project.status !== 'ready') return;
  project.analyzed = false;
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
  Object.assign(project, { status: 'error', error: 'clipCancelled' });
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
  enqueue, searchAgain, moveFirst, cancel, exportClip, stopAll, getProgress,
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
