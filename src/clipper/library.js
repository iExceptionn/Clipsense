// Bewaart elke video als project. De gegevens staan bij de app, de grote videobestanden in de
// videomap van de gebruiker.
const { app, shell } = require('electron');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const settings = require('../settings');

const FORMATS = ['9:16', '1:1', '16:9'];
const LENGTHS = { short: [10, 30], normal: [20, 60], long: [60, 180] };
const FITS = ['fill', 'blur'];
const TEXT_POSITIONS = ['top', 'middle', 'bottom'];
const MIN_CLIP = 1;

const projects = new Map();

const root = () => path.join(app.getPath('userData'), 'projects');
const dataFile = (id, name) => path.join(root(), id, name);

function writeJson(target, value) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(`${target}.tmp`, JSON.stringify(value));
  fs.renameSync(`${target}.tmp`, target);
}

function readJson(target) {
  try {
    return JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch {
    return null;
  }
}

function load() {
  fs.mkdirSync(root(), { recursive: true });
  for (const id of fs.readdirSync(root())) {
    const saved = readJson(dataFile(id, 'project.json'));
    if (saved?.id !== id) continue;
    // Projecten van voor versie 0.6.0 hebben deze velden nog niet.
    const project = { mode: 'full', suggestions: [], exported: {}, ...saved };
    projects.set(id, project);
  }
}

function get(id) {
  const project = projects.get(id);
  if (!project) throw new Error('Onbekend project');
  return project;
}

const save = (project) => writeJson(dataFile(project.id, 'project.json'), project);

function create({ source, title = '', format, length }) {
  const id = randomUUID();
  const project = {
    id, source, title,
    channel: '', duration: 0,
    format: FORMATS.includes(format) ? format : FORMATS[0],
    length: length in LENGTHS ? length : 'normal',
    // De hulp van AI bij de laatste keer verwerken; jobs.js zet hem bij het begin op de instelling.
    mode: settings.get().aiHelp,
    // Vast bij het aanmaken, zodat een andere videomap bestaande projecten niet breekt.
    mediaDir: source.type === 'file' ? null : path.join(settings.get().videoDir, 'Clipsense bronvideo\'s', id),
    videoFile: source.type === 'file' ? source.file : null,
    status: 'queued', error: null, analyzed: false, notice: null,
    archived: false, locked: false,
    createdAt: Date.now(), openedAt: Date.now(),
    clips: [],
    // Wat Clipsense voorstelde en wat geëxporteerd is; taste.js leert van het verschil.
    suggestions: [], exported: {},
  };
  projects.set(id, project);
  save(project);
  return project;
}

const number = (value, min, max, fallback) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
const text = (value, max) => String(value ?? '').slice(0, max);

function cleanClip(clip, duration) {
  const start = number(clip.start, 0, Math.max(0, duration - MIN_CLIP), 0);
  return {
    id: /^[\w-]{1,64}$/.test(clip.id ?? '') ? clip.id : randomUUID(),
    start, end: number(clip.end, Math.min(duration, start + MIN_CLIP), duration, duration),
    title: text(clip.title, 120),
    reason: text(clip.reason, 600),
    origin: ['claude', 'local', 'loud'].includes(clip.origin) ? clip.origin : 'user',
    fit: FITS.includes(clip.fit) ? clip.fit : 'fill',
    focus: number(clip.focus, 0, 1, 0.5),
    text: text(clip.text, 160),
    textPosition: TEXT_POSITIONS.includes(clip.textPosition) ? clip.textPosition : 'top',
    color: Number.isInteger(clip.color) && clip.color >= 0 && clip.color < 6 ? clip.color : null,
    score: clip.score ? { hook: number(clip.score.hook, 1, 10, 1), payoff: number(clip.score.payoff, 1, 10, 1), clear: number(clip.score.clear, 1, 10, 1) } : null,
  };
}

// Wat de interface mag wijzigen. Tijdens het verwerken zijn de clips nog van de verwerking zelf.
function edit(id, changes) {
  const project = get(id);
  if (typeof changes.locked === 'boolean') project.locked = changes.locked;
  if (typeof changes.archived === 'boolean') project.archived = changes.archived;
  if (FORMATS.includes(changes.format)) project.format = changes.format;
  if (Array.isArray(changes.clips) && project.status === 'ready') {
    project.clips = changes.clips.slice(0, 200).map((clip) => cleanClip(clip, project.duration));
  }
  save(project);
}

// Windows houdt een video die net nog speelde even vast, dus probeer het een paar keer.
async function trash(target) {
  for (let attempt = 1; fs.existsSync(target); attempt++) {
    try {
      await shell.trashItem(target);
      return;
    } catch (error) {
      if (attempt === 8) throw error;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
}

// Naar de prullenbak, zodat ook een bewuste verwijdering nog terug te draaien is.
// Een zelf gekozen videobestand blijft altijd staan.
async function remove(id) {
  const project = get(id);
  if (project.locked) return 'clipLocked';
  try {
    if (project.mediaDir) await trash(project.mediaDir);
    await trash(path.join(root(), id));
  } catch (error) {
    console.error('Project verwijderen mislukt:', error.message);
    return 'clipDeleteFailed';
  }
  projects.delete(id);
  return null;
}

const hasVideo = (project) => Boolean(project.videoFile && fs.existsSync(project.videoFile));
const url = (target) => (target && fs.existsSync(target) ? pathToFileURL(target).href : null);

function summary(project) {
  const { id, title, channel, duration, status, error, notice, archived, locked, clips, openedAt, source } = project;
  return {
    id, title, channel, duration, status, error, notice, archived, locked, openedAt,
    sourceType: source.type, clipCount: clips.length, thumbnail: url(dataFile(id, 'thumb.jpg')),
  };
}

const list = () => [...projects.values()].sort((a, b) => b.openedAt - a.openedAt).map(summary);

function details(id) {
  const project = get(id);
  const info = readJson(dataFile(id, 'info.json'));
  return {
    ...summary(project),
    format: project.format, mode: project.mode, clips: project.clips,
    video: url(project.videoFile),
    waveform: readJson(dataFile(id, 'waveform.json')),
    // De lijn op de tijdbalk: kijkpieken van YouTube of de drukte in de chat van Twitch.
    heatmap: info?.chat ?? info?.heatmap ?? [],
  };
}

function open(id) {
  const project = get(id);
  project.openedAt = Date.now();
  save(project);
  return details(id);
}

module.exports = {
  LENGTHS, load, get, save, create, cleanClip, edit, remove, list, details, open, hasVideo, dataFile, readJson, writeJson, trash,
  all: () => [...projects.values()],
  has: (id) => projects.has(id),
};
