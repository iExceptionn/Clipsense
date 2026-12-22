// Animaties: Claude of ChatGPT schrijft code, kijkt het resultaat na en Clipsense neemt het op als video, met een stem als dat gekozen is.
const { app, dialog, ipcMain, nativeImage, powerSaveBlocker, shell } = require('electron');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const chatgpt = require('../chatgpt');
const claude = require('../claude');
const claudeCode = require('../claude-code');
const { readJson, trash, writeJson } = require('../clipper/library');
const media = require('../clipper/media');
const tools = require('../clipper/tools');
const settings = require('../settings');
const qwen = require('./qwen');
const recorder = require('./recorder');
const voice = require('./voice');
const writer = require('./writer');

const DURATIONS = [5, 10, 20, 30, 60];
// auto: ChatGPT als die gekoppeld is, anders Claude. Een eigen keuze wordt nooit stilletjes vervangen.
const ENGINES = ['auto', 'chatgpt', 'claude'];
const MAX_REQUEST = 4000;
// Grenzen voor een voice-over die de gebruiker zelf aanpast.
const MAX_LINES = 30;
const MAX_LINE = 300;
const MAX_IMAGES = 4;
const MAX_IMAGE_SIZE = 1600;
// Zo vaak mag Claude code verbeteren die een fout geeft.
const MAX_REPAIRS = 2;
const REVIEW_FRAMES = 8;
// Deze foutcodes hebben hier een eigen tekst; die van de Clipper gaan over zoeken.
const ERRORS = {
  claudeLimit: 'animLimit', claudeNotConnected: 'animNotConnected', chatgptLimit: 'animLimitChatgpt', chatgptNotConnected: 'animChatgptOff',
  chatgptOffline: 'animOffline', claudeOffline: 'animOffline', ENOSPC: 'clipDiskFull',
  qwenMissing: 'animQwenMissing', qwenNoGpu: 'animQwenNoGpu', qwenMemory: 'animQwenMemory',
};

const projects = new Map();
let picked = []; // Gekozen afbeeldingen voor de volgende animatie: { name, data }
let current = null; // { id, controller, step, percent, usage, revoice }
let notify = () => {};

const root = () => path.join(app.getPath('userData'), 'animations');
const file = (id, name) => path.join(root(), id, name);
const fail = (code) => Object.assign(new Error(code), { code });
const viaSubscription = () => settings.get().claudeMode !== 'apiKey';

// ---------- Verbruik ----------
// Per video: tokens per AI, en bij het Claude-abonnement hoeveel procent van de limieten erbij kwam.
// Dat percentage is het verschil in /usage van voor en na, dus ander gebruik in die tijd telt mee.

const emptyUsage = () => ({ tokens: { claude: 0, chatgpt: 0 }, limits: null });

function limitsUsed(before, after) {
  if (!before || !after) return null;
  const used = (kind) => {
    const [from, to] = [before, after].map(({ limits }) => limits.find((item) => item.kind === kind && item.model === null));
    if (!from || !to) return null;
    // Tussendoor vernieuwd: alles wat er nu staat, is erbij gekomen.
    return from.resetsAt && to.resetsAt && to.resetsAt !== from.resetsAt ? to.percent : Math.max(0, to.percent - from.percent);
  };
  const result = { session: used('session'), week: used('week') };
  return result.session === null && result.week === null ? null : result;
}

function usageTracker(job) {
  let checking = null;
  let again = false;
  const before = viaSubscription() ? claudeCode.getUsage() : Promise.resolve(null);
  const check = () => {
    if (checking) {
      again = true;
      return checking;
    }
    checking = (async () => {
      const [from, to] = await Promise.all([before, claudeCode.getUsage()]);
      const limits = limitsUsed(from, to);
      if (limits && current === job) {
        job.usage.limits = limits;
        sendProgress();
      }
    })().finally(() => {
      checking = null;
      if (again) {
        again = false;
        check();
      }
    });
    return checking;
  };
  return {
    add(engine, { input, output }) {
      job.usage.tokens[engine] += input + output;
      sendProgress();
      if (engine === 'claude' && viaSubscription()) check();
    },
    finish: async () => {
      if (!viaSubscription() || !job.usage.tokens.claude) return;
      await checking;
      await check();
    },
  };
}

// Onthoudt ook welke AI nu werkt, zodat de voortgang de juiste naam toont.
function withUsage(engine, question) {
  if (current && current.engine !== engine) {
    current.engine = engine;
    sendProgress();
  }
  return { ...question, onUsage: (usage) => current?.tracker.add(engine, usage) };
}
const askClaude = (question) => (viaSubscription() ? claudeCode.ask : claude.ask)(withUsage('claude', question));

// Met een gekoppeld ChatGPT-abonnement gaat de vraag naar ChatGPT, anders naar Claude. Lukt het
// bij ChatGPT niet, dan neemt Claude het over als die gekoppeld is.
async function ask(question) {
  const choice = current?.choice ?? 'auto';
  if (choice === 'claude') return askClaude(question);
  if (choice === 'chatgpt') return chatgpt.ask(withUsage('chatgpt', question));
  if (chatgpt.getState().status !== 'ready') return askClaude(question);
  try {
    return await chatgpt.ask(withUsage('chatgpt', question));
  } catch (error) {
    if (question.signal?.aborted) throw error;
    console.error('Animatie via ChatGPT mislukt, Claude neemt het over:', error.message);
    try {
      return await askClaude(question);
    } catch (fallback) {
      throw fallback.code === 'claudeNotConnected' ? error : fallback;
    }
  }
}

const save = (project) => writeJson(file(project.id, 'project.json'), project);

function load() {
  if (!fs.existsSync(root())) return;
  for (const id of fs.readdirSync(root())) {
    const project = readJson(file(id, 'project.json'));
    if (!project) continue;
    // Afgesloten terwijl hij bezig was.
    if (project.status === 'working') Object.assign(project, { status: 'error', error: 'animStopped' });
    // Vóór 0.13.1 had een animatie één lengte; elke versie onthoudt die nu zelf.
    for (const version of project.versions ?? []) version.duration ??= project.duration;
    projects.set(id, project);
  }
}

function get(id) {
  const project = projects.get(id);
  if (!project) throw new Error('Onbekende animatie');
  return project;
}

const currentVersion = (project) => project.versions.find(({ id }) => id === project.current) ?? null;

function view(project) {
  const version = currentVersion(project);
  return {
    id: project.id, title: project.title, format: project.format, duration: project.duration, status: project.status, error: project.error,
    request: project.request, current: project.current, engine: project.engine ?? 'auto', voice: project.voice ?? null,
    captions: Boolean(project.captions), narration: (version?.narration ?? []).map(({ text }) => text),
    versions: project.versions.map(({ id, request, usage, revoiced, duration }) => ({ id, request, usage: usage ?? null, revoiced: Boolean(revoiced), duration: duration ?? project.duration })),
    video: version && pathToFileURL(file(project.id, `${version.id}.mp4`)).href,
    thumbnail: version && pathToFileURL(file(project.id, `${version.id}.jpg`)).href,
    progress: current?.id === project.id ? { step: current.step, percent: current.percent, usage: current.usage, engine: current.engine } : null,
  };
}

const list = () => [...projects.values()].sort((a, b) => b.createdAt - a.createdAt).map(view);
const changed = () => notify({ type: 'changed' });

const sendProgress = () => notify({
  type: 'progress', id: current.id, progress: { step: current.step, percent: current.percent, usage: current.usage, engine: current.engine },
});

function progress(step, percent = null) {
  if (current.step === step && current.percent === percent) return;
  Object.assign(current, { step, percent });
  sendProgress();
}

// ---------- Maken ----------

async function getFrames(code, spec) {
  const animation = await recorder.open({ ...spec, code });
  try {
    const frames = [];
    const scale = 640 / Math.max(...spec.size);
    for (let i = 0; i < REVIEW_FRAMES; i++) {
      const time = i === 0 ? 0.4 : (spec.duration * i) / (REVIEW_FRAMES - 1) - (i === REVIEW_FRAMES - 1 ? 0.1 : 0);
      frames.push({ time, image: await animation.frame(time, scale) });
    }
    return { frames, sound: await animation.sound() };
  } finally {
    animation.close();
  }
}

// Geeft code terug die werkt, met beelden eruit. Claude krijgt fouten terug om ze te verbeteren.
async function makeWorking(code, spec, wish) {
  for (let repairs = 0; ; repairs++) {
    try {
      return { code, ...(await getFrames(code, spec)) };
    } catch (error) {
      if (spec.signal.aborted || !(error instanceof recorder.AnimationError)) throw error;
      console.error('Animatie geeft een fout:', error.message.split('\n')[0]);
      if (repairs === MAX_REPAIRS) throw fail('animBroken');
      code = (await writer.repair(ask, spec, wish, code, error.message)).code;
    }
  }
}

async function reviewed(working, spec, wish) {
  progress('animReview');
  try {
    const { good, code } = await writer.review(ask, spec, wish, working.code, working.frames);
    return good || !code.trim() ? working : await makeWorking(code, spec, wish);
  } catch (error) {
    if (spec.signal.aborted) throw error;
    // Nakijken is extra: wat er al was, werkt.
    console.error('Animatie nakijken mislukt:', error.message);
    return working;
  }
}

// Spreekt de voice-over in. Geeft null terug zonder stem, anders { file, lines } met de echte tijden.
async function speak(project, narration, spec, name) {
  if (!project.voice || !narration?.length) return null;
  progress('animVoice');
  try {
    return await voice.speak(narration, project.voice, project.duration, {
      signal: spec.signal, workDir: file(project.id, ''), target: file(project.id, `${name}.stem.wav`),
      onPercent: (percent) => progress('animVoice', percent),
    });
  } catch (error) {
    if (spec.signal.aborted) throw error;
    console.error('Stem inspreken mislukt:', error.message);
    throw ERRORS[error.code] ? error : fail('animVoiceFailed');
  }
}

// Zelf aangepaste zinnen houden de begintijd van de zin die er eerst stond; nieuwe komen erachter.
function ownNarration(lines, previous) {
  let start = 0.4;
  return lines.map((text, i) => {
    start = previous[i]?.start ?? (i ? start + 1.5 : start);
    return { start, text };
  });
}

async function make(project, signal) {
  const { id, format } = project;
  // Opnieuw inspreken houdt de lengte van de versie; een nieuwe versie krijgt de lengte van het project.
  const duration = current.revoice ? (currentVersion(project)?.duration ?? project.duration) : project.duration;
  const { aiHelp } = settings.get();
  const imageFiles = Array.from({ length: project.images }, (_item, i) => file(id, `image-${i}.png`));
  const spec = {
    size: media.SIZES[format], duration, signal, imageFiles, images: imageFiles.length,
    imageData: imageFiles.map((name) => fs.readFileSync(name)), language: settings.get().language,
    quality: aiHelp === 'light' ? 'quick' : 'best',
    lengthen: current.lengthen ?? null,
    voice: project.voice, captions: Boolean(project.voice && project.captions), narration: [], style: project.style ?? null, palette: project.palette ?? null, music: project.music ?? null, notes: project.notes ?? '',
  };
  const version = currentVersion(project);
  spec.previousNarration = version?.narration ?? [];
  const { revoice } = current;
  const request = revoice ? version.request : project.request;
  const name = randomUUID();
  let answer;
  let code;
  let sound;
  let spoken;
  if (revoice) {
    // Alleen stem en ondertitels: dezelfde code, geen vraag aan de AI.
    answer = { title: project.title };
    code = fs.readFileSync(file(id, `${version.id}.js`), 'utf8');
    spoken = await speak(project, ownNarration(revoice, spec.previousNarration), spec, name);
    spec.narration = spoken?.lines ?? [];
  } else {
    progress('animWrite');
    const earlier = project.versions.map((item) => item.request);
    answer = version
      ? await writer.change(ask, spec, request, fs.readFileSync(file(id, `${version.id}.js`), 'utf8'), earlier)
      : await writer.write(ask, spec, request);
    spoken = await speak(project, answer.narration ?? spec.previousNarration, spec, name);
    spec.narration = spoken?.lines ?? [];
    const working = await makeWorking(answer.code, spec, request);
    // Nakijken kost een extra vraag met beelden en code, dus alleen als de AI alles mag doen.
    ({ code, sound } = aiHelp === 'full' ? await reviewed(working, spec, request) : working);
  }

  progress('animTools');
  const programs = await tools.ffmpeg({ signal, onPercent: (percent) => progress('animTools', percent) }).catch((error) => {
    console.error('Hulpprogramma ophalen mislukt:', error.message);
    throw signal.aborted ? error : fail('clipToolsFailed');
  });
  progress('animRecord', 0);
  fs.writeFileSync(file(id, `${name}.js`), code);
  const animation = await recorder.open({ ...spec, code });
  try {
    if (revoice) sound = await animation.sound();
    await recorder.record(programs, animation, duration, file(id, `${name}.mp4`), {
      sound, voice: spoken?.file ?? null, signal, onPercent: (percent) => progress('animRecord', percent),
    });
    fs.writeFileSync(file(id, `${name}.jpg`), await animation.frame(duration * 0.6, 320 / Math.max(...spec.size)));
  } finally {
    animation.close();
    if (spoken) fs.rmSync(spoken.file, { force: true });
  }
  await current.tracker.finish();
  project.versions.push({
    id: name, request, duration, usage: current.usage, ...(spoken && { narration: spoken.lines }), ...(revoice && { revoiced: true }),
  });
  project.current = name;
  project.title = String(answer.title || project.title).slice(0, 80);
}

async function start(project, revoice = null, lengthen = null) {
  const controller = new AbortController();
  const choice = ENGINES.includes(project.engine) ? project.engine : 'auto';
  const engine = choice === 'auto' ? (chatgpt.getState().status === 'ready' ? 'chatgpt' : 'claude') : choice;
  current = { id: project.id, controller, step: null, percent: null, usage: emptyUsage(), choice, engine, revoice, lengthen };
  current.tracker = usageTracker(current);
  Object.assign(project, { status: 'working', error: null });
  save(project);
  const awake = powerSaveBlocker.start('prevent-app-suspension');
  try {
    changed();
    await make(project, controller.signal);
    project.status = 'ready';
    if (!revoice) project.request = '';
  } catch (error) {
    project.status = 'error';
    const known = /^(claude|clip|anim)/.test(error.code ?? '');
    project.error = controller.signal.aborted ? 'clipCancelled' : ERRORS[error.code] ?? (known ? error.code : 'animFailed');
    if (!controller.signal.aborted) console.error('Animatie maken mislukt:', error.message);
  }
  powerSaveBlocker.stop(awake);
  current = null;
  save(project);
  changed();
  notify({ type: 'done', title: project.title, error: project.error });
}

// ---------- Opdrachten van de interface ----------

const cleanRequest = (value) => String(value ?? '').trim().slice(0, MAX_REQUEST);

// Een Qwen-stem kan pas als die is geïnstalleerd.
async function voiceProblem(voiceId) {
  if (voice.find(voiceId)?.engine !== 'qwen') return null;
  const state = await qwen.status();
  if (!state.usable) return 'animQwenNoGpu';
  return state.installed ? null : 'animQwenMissing';
}

// Een gekozen stijl, of bij "Verras me" een willekeurige.
const pickStyle = (style) => (writer.STYLES.includes(style) ? style : writer.STYLES[Math.floor(Math.random() * writer.STYLES.length)]);
// Kleuren en muziek: alleen bekende keuzes; anders volgen ze de stijl.
const known = (list, value) => (list.includes(value) ? value : null);

async function create(value, { format, duration, engine, voice: voiceId, captions = true, style, palette, music, notes } = {}) {
  const request = cleanRequest(value);
  if (!request) return { error: 'animNoRequest' };
  if (settings.get().aiHelp === 'local') return { error: 'animLocal' };
  if (current) return { error: 'animBusy' };
  if (engine === 'chatgpt' && chatgpt.getState().status !== 'ready') return { error: 'animChatgptOff' };
  const problem = await voiceProblem(voiceId);
  if (problem) return { error: problem };
  if (current) return { error: 'animBusy' };
  const id = randomUUID();
  const project = {
    id, request, title: request.split('\n')[0].slice(0, 60),
    format: format in media.SIZES ? format : '9:16', duration: DURATIONS.includes(duration) ? duration : 10,
    images: picked.length, status: 'working', error: null, versions: [], current: null, createdAt: Date.now(),
    engine: ENGINES.includes(engine) ? engine : 'auto', voice: voice.find(voiceId)?.id ?? null, captions: captions !== false,
    style: pickStyle(style), palette: known(writer.PALETTES, palette), music: known(writer.MUSIC, music),
    notes: String(notes ?? '').replace(/\s+/g, ' ').trim().slice(0, 500),
  };
  fs.mkdirSync(file(id, ''), { recursive: true });
  picked.forEach(({ data }, i) => fs.writeFileSync(file(id, `image-${i}.png`), data));
  picked = [];
  projects.set(id, project);
  start(project);
  return { error: null, id };
}

// Zonder nieuwe wens wordt de laatste, mislukte poging herhaald. Met een lengte wordt de nieuwe versie zo lang.
async function change(id, value, { duration } = {}) {
  const project = get(id);
  const request = cleanRequest(value) || project.request;
  if (!request) return 'animNoRequest';
  if (settings.get().aiHelp === 'local') return 'animLocal';
  if (current) return 'animBusy';
  if (project.engine === 'chatgpt' && chatgpt.getState().status !== 'ready') return 'animChatgptOff';
  const problem = await voiceProblem(project.voice);
  if (problem) return problem;
  if (current) return 'animBusy';
  const from = currentVersion(project)?.duration ?? project.duration;
  // Na een mislukte langere versie staat de nieuwe lengte al in het project; opnieuw proberen houdt die aan.
  const to = DURATIONS.includes(duration) ? duration : project.duration;
  const lengthen = to !== from ? { from, to } : null;
  project.duration = to;
  project.request = request;
  start(project, null, lengthen);
  return null;
}

// Neemt de huidige versie opnieuw op met een andere stem, tekst of ondertitels. Zonder AI, dus zonder tokens.
async function revoice(id, { lines, voice: voiceId, captions } = {}) {
  const project = get(id);
  if (current) return 'animBusy';
  const version = currentVersion(project);
  if (!version) return 'clipExportFailed';
  const chosen = voiceId ? voice.find(voiceId)?.id : null;
  if (voiceId && !chosen) return 'animVoiceFailed';
  const clean = (Array.isArray(lines) ? lines : []).map((line) => String(line ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LINE)).filter(Boolean).slice(0, MAX_LINES);
  if (chosen && !clean.length) return 'animRevoiceNoText';
  const problem = await voiceProblem(chosen);
  if (problem) return problem;
  if (current) return 'animBusy';
  Object.assign(project, { voice: chosen, captions: captions !== false });
  start(project, chosen ? clean : []);
  return null;
}

function choose(id, versionId) {
  const project = get(id);
  if (current?.id === id || !project.versions.some((version) => version.id === versionId)) return;
  const version = project.versions.find((item) => item.id === versionId);
  Object.assign(project, { current: versionId, status: 'ready', error: null, request: '', duration: version.duration ?? project.duration });
  save(project);
  changed();
}

async function pickImages(window) {
  const result = await dialog.showOpenDialog(window, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'PNG, JPG', extensions: ['png', 'jpg', 'jpeg'] }] });
  if (result.canceled) return { error: null, names: picked.map(({ name }) => name) };
  const images = result.filePaths.slice(0, MAX_IMAGES).map((name) => {
    const image = nativeImage.createFromPath(name);
    const { width, height } = image.getSize();
    const tooBig = Math.max(width, height) > MAX_IMAGE_SIZE;
    const sized = tooBig ? image.resize(width > height ? { width: MAX_IMAGE_SIZE, quality: 'best' } : { height: MAX_IMAGE_SIZE, quality: 'best' }) : image;
    return { name: path.basename(name), data: image.isEmpty() ? null : sized.toPNG() };
  });
  if (images.some(({ data }) => !data)) return { error: 'animBadImage', names: picked.map(({ name }) => name) };
  picked = images;
  return { error: null, names: picked.map(({ name }) => name) };
}

function saveVideo(id) {
  const project = get(id);
  const version = currentVersion(project);
  if (!version) return { error: 'clipExportFailed' };
  try {
    const dir = settings.get().videoDir;
    fs.mkdirSync(dir, { recursive: true });
    const target = media.freePath(dir, media.safeName(project.title, 'Clipsense'));
    fs.copyFileSync(file(id, `${version.id}.mp4`), target);
    shell.showItemInFolder(target);
    return { error: null };
  } catch (error) {
    console.error('Animatie opslaan mislukt:', error.message);
    return { error: error.code === 'ENOSPC' ? 'clipDiskFull' : 'clipExportFailed' };
  }
}

async function remove(id) {
  get(id);
  if (current?.id === id) return 'animBusy';
  try {
    await trash(path.join(root(), id));
  } catch (error) {
    console.error('Animatie verwijderen mislukt:', error.message);
    return 'clipDeleteFailed';
  }
  projects.delete(id);
  changed();
  return null;
}

// ---------- Qwen-stemmen ----------

let qwenJob = null; // installeren of ontwerpen; er loopt er steeds een tegelijk
const qwenEvent = (progress) => notify({ type: 'qwen-progress', ...progress });

async function qwenInstall() {
  if (qwenJob) return { error: 'animBusy' };
  qwenJob = new AbortController();
  try {
    await qwen.install({ signal: qwenJob.signal, onProgress: qwenEvent });
    return { error: null };
  } catch (error) {
    if (qwenJob.signal.aborted) return { error: 'clipCancelled' };
    console.error('Stemmen installeren mislukt:', error.message);
    return { error: ERRORS[error.code] ?? (error.code === 'ENOSPC' ? 'clipDiskFull' : 'animQwenInstallFailed') };
  } finally {
    qwenJob = null;
    notify({ type: 'qwen-progress', step: null, percent: null });
  }
}

// Ontwerpt een stem uit een beschrijving en geeft een voorbeeld terug om te beluisteren.
async function qwenDesign(description) {
  if (qwenJob) return { error: 'animBusy' };
  // Een animatie die tegelijk inspreekt, zou de videokaart delen; dat past vaak niet.
  if (current) return { error: 'animBusy' };
  qwenJob = new AbortController();
  try {
    const file = await voice.designVoice(description, { signal: qwenJob.signal, onProgress: qwenEvent });
    return { error: null, url: `${pathToFileURL(file).href}?${Date.now()}` };
  } catch (error) {
    if (qwenJob.signal.aborted) return { error: 'clipCancelled' };
    console.error('Stem ontwerpen mislukt:', error.message);
    return { error: ERRORS[error.code] ?? (error.code === 'animDesignEmpty' ? error.code : 'animDesignFailed') };
  } finally {
    qwenJob = null;
    notify({ type: 'qwen-progress', step: null, percent: null });
  }
}

// Een kort voorbeeld van een stem. De eerste keer wordt het stemmodel opgehaald; de voortgang gaat als event mee.
async function voiceSample(id) {
  if (!voice.find(id)) return { error: 'animVoiceFailed' };
  try {
    const dir = path.join(app.getPath('userData'), 'voices');
    fs.mkdirSync(dir, { recursive: true });
    const target = await voice.sample(id, { workDir: dir, onPercent: (percent) => notify({ type: 'voice-download', percent }) });
    return { error: null, url: `${pathToFileURL(target).href}?${Date.now()}` };
  } catch (error) {
    console.error('Stemvoorbeeld mislukt:', error.message);
    return { error: 'animVoiceFailed' };
  } finally {
    notify({ type: 'voice-download', percent: null });
  }
}

module.exports = {
  start(getWindow) {
    load();
    notify = (event) => {
      const window = getWindow();
      if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('animator:event', event);
    };
    const handle = (channel, action) => ipcMain.handle(`animator:${channel}`, (_event, ...args) => action(...args));
    handle('list', list);
    handle('create', create);
    handle('change', (id, request, options) => change(id, request, options ?? {}));
    handle('revoice', revoice);
    handle('choose', choose);
    handle('cancel', (id) => { if (current?.id === id) current.controller.abort(); });
    handle('pick-images', () => pickImages(getWindow()));
    handle('clear-images', () => { picked = []; });
    handle('save', saveVideo);
    handle('remove', remove);
    handle('voices', voice.list);
    handle('voice-sample', voiceSample);
    handle('qwen-status', qwen.status);
    handle('qwen-install', qwenInstall);
    handle('qwen-cancel', () => qwenJob?.abort());
    handle('voice-design', qwenDesign);
    handle('voice-keep', (name) => voice.keepVoice(name));
    handle('voice-remove', (id) => { voice.removeVoice(id); });
  },
  stop: () => {
    current?.controller.abort();
    qwenJob?.abort();
    qwen.stop();
  },
};
