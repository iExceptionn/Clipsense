// Uploaden naar TikTok en YouTube: accounts, goedgekeurde video's en de wachtrij. Alles hiervan staat in deze map; zie README.md.
const { app, ipcMain } = require('electron');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readJson, writeJson } = require('../clipper/library');
const settings = require('../settings');
const browser = require('./browser');
const PLATFORMS = { tiktok: require('./tiktok'), youtube: require('./youtube') };

const MAX_VIDEOS = 60;
const MAX_CAPTION = 2200;
const MAX_NAME = 40;
const MAX_HISTORY = 200;
// Gedownloade bronvideo's zijn niet van de gebruiker zelf; die horen niet in de lijst.
const SOURCES = "Clipsense bronvideo's";

// accounts: { id, name, platform }. uploads: { id, file, fileAt, title, account, accountName, platform, caption, status, detail, at }
// platform: tiktok | youtube; oudere accounts zonder platform zijn van TikTok.
// status: queued | uploading | waiting | done | failed | closed
let store = { accounts: [], uploads: [] };
let running = null;
let stopping = false;
let notify = () => {};

const root = () => path.join(app.getPath('userData'), 'upload');
// Elke browser heeft eigen profielen; een inlog in Edge geldt dus niet in Chrome. Edge staat nog op de oude plek.
const profileOf = (id, browser) => path.join(root(), browser === 'edge' ? 'profiles' : `profiles-${browser}`, id);
const profile = (id) => profileOf(id, browser.chosenBrowser().name);
const account = (id) => store.accounts.find((item) => item.id === id);
const platformOf = (id) => (account(id)?.platform in PLATFORMS ? account(id).platform : 'tiktok');
const changedAt = (file) => fs.promises.stat(file).then(({ mtimeMs }) => mtimeMs, () => null);

function save() {
  writeJson(path.join(root(), 'uploads.json'), store);
  notify({ type: 'changed' });
}

function load() {
  store = { ...store, ...readJson(path.join(root(), 'uploads.json')) };
  for (const item of store.accounts) item.platform = item.platform in PLATFORMS ? item.platform : 'tiktok';
  for (const upload of store.uploads) upload.platform ??= 'tiktok';
  for (const upload of store.uploads) {
    // Afgesloten terwijl het venster open stond: nooit vanzelf opnieuw, want hij kan al geplaatst zijn.
    if (upload.status === 'waiting' && upload.detail === 'upClickPost') Object.assign(upload, { status: 'closed', detail: 'upUnsure' });
    else if (upload.status === 'uploading' || upload.status === 'waiting') Object.assign(upload, { status: 'queued', detail: null });
  }
}

// De video's in de videomap: clips staan in een map per video, animaties los.
async function listVideos() {
  const dir = settings.get().videoDir;
  const read = (folder) => fs.promises.readdir(folder, { withFileTypes: true }).catch(() => []);
  const videosIn = (folder, items) => items.filter((item) => item.isFile() && /\.mp4$/i.test(item.name) && !item.name.endsWith('.bezig.mp4')).map(({ name }) => path.join(folder, name));
  const top = await read(dir);
  const folders = top.filter((item) => item.isDirectory() && item.name !== SOURCES).map(({ name }) => path.join(dir, name));
  const nested = await Promise.all(folders.map(async (folder) => videosIn(folder, await read(folder))));
  const files = await Promise.all([...videosIn(dir, top), ...nested.flat()].map(async (file) => ({ file, at: await changedAt(file) })));
  return files.filter(({ at }) => at !== null).sort((a, b) => b.at - a.at).slice(0, MAX_VIDEOS).map(({ file, at }) => ({
    file, at, title: path.parse(file).name, folder: path.dirname(file) === dir ? '' : path.basename(path.dirname(file)), url: pathToFileURL(file).href,
  }));
}

// Dezelfde naam mag op TikTok en YouTube allebei.
function addAccount(value, kind) {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  const platform = kind in PLATFORMS ? kind : 'tiktok';
  if (!name) return 'upNoName';
  if (store.accounts.some((item) => item.platform === platform && item.name.toLowerCase() === name.toLowerCase())) return 'upNameTaken';
  store.accounts.push({ id: randomUUID(), name, platform });
  save();
  return null;
}

function openLogin(id) {
  if (!account(id)) return null;
  if (running?.account === id) return 'upAccountBusy';
  try {
    PLATFORMS[platformOf(id)].openLogin(profile(id));
    return null;
  } catch (error) {
    return error.code ?? 'upFailed';
  }
}

// Verwijdert ook het profiel, en daarmee de inlog op deze pc.
async function removeAccount(id) {
  if (!account(id)) return null;
  if (running?.account === id || ['chrome', 'edge'].some((name) => browser.isOpen(profileOf(id, name)))) return 'upAccountBusy';
  try {
    for (const browser of ['chrome', 'edge']) await fs.promises.rm(profileOf(id, browser), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch (error) {
    console.error('Profiel verwijderen mislukt:', error.message);
    return 'upAccountBusy';
  }
  store.accounts = store.accounts.filter((item) => item.id !== id);
  store.uploads = store.uploads.filter((item) => item.account !== id || item.status !== 'queued');
  save();
  return null;
}

// Alleen wat hier binnenkomt is goedgekeurd. Dezelfde video gaat niet twee keer naar hetzelfde account.
// `at` is het moment waarop het bekeken bestand was gewijzigd: een andere versie is niet goedgekeurd.
async function approve({ file, at, caption, accounts }) {
  const video = (await listVideos()).find((item) => item.file === file);
  if (!video) return 'upNoFile';
  if (video.at !== at) return 'upChanged';
  const chosen = store.accounts.filter(({ id }) => Array.isArray(accounts) && accounts.includes(id));
  if (!chosen.length) return 'upNoAccount';
  const fresh = chosen.filter(({ id }) => !store.uploads.some((item) => item.file === file && item.fileAt === at && item.account === id && item.status !== 'failed'));
  if (!fresh.length) return 'upTwice';
  for (const { id, name, platform } of fresh) {
    store.uploads.push({
      id: randomUUID(), file, fileAt: at, title: video.title, account: id, accountName: name, platform,
      caption: String(caption ?? '').trim().slice(0, MAX_CAPTION), status: 'queued', detail: null, at: Date.now(),
    });
  }
  store.uploads = store.uploads.slice(-MAX_HISTORY);
  save();
  next();
  return null;
}

function retry(id) {
  const upload = store.uploads.find((item) => item.id === id);
  if (!upload || !['failed', 'closed'].includes(upload.status) || !account(upload.account)) return;
  Object.assign(upload, { status: 'queued', detail: null });
  save();
  next();
}

// Haalt een regel weg; wat loopt, stopt de gebruiker door het venster te sluiten.
function removeUpload(id) {
  if (running?.id === id) return;
  store.uploads = store.uploads.filter((item) => item.id !== id);
  save();
}

// Eén venster tegelijk.
async function next() {
  if (running || stopping) return;
  running = store.uploads.find(({ status }) => status === 'queued') ?? null;
  if (!running) return;
  const upload = running;
  const set = (status, detail) => {
    if (stopping) return;
    Object.assign(upload, { status, detail });
    save();
    if (status === 'waiting') notify({ type: 'waiting', title: upload.title, account: upload.accountName, platform: upload.platform, detail });
  };
  try {
    const at = await changedAt(upload.file);
    if (at !== upload.fileAt) throw Object.assign(new Error('Bestand weg of gewijzigd'), { code: at === null ? 'upNoFile' : 'upChanged' });
    const { upload: send } = PLATFORMS[platformOf(upload.account)];
    const result = await send({ profile: profile(upload.account), file: upload.file, caption: upload.caption, title: upload.title }, set);
    set(result, result === 'closed' ? 'upUnsure' : null);
  } catch (error) {
    const known = String(error.code).startsWith('up');
    if (!known) console.error('Uploaden mislukt:', error.message);
    set('failed', known ? error.code : 'upFailed');
  }
  running = null;
  next();
}

function start(getWindow) {
  load();
  notify = (event) => {
    const window = getWindow();
    // Tijdens het afsluiten kan het venster al weg zijn terwijl een upload nog afrondt.
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('upload:event', event);
  };
  const handle = (channel, action) => ipcMain.handle(`upload:${channel}`, (_event, ...args) => action(...args));
  handle('state', () => ({ accounts: store.accounts, uploads: [...store.uploads].reverse() }));
  handle('videos', listVideos);
  handle('add-account', (name, platform) => addAccount(name, platform));
  handle('login', openLogin);
  handle('remove-account', removeAccount);
  handle('approve', (request) => approve(request ?? {}));
  handle('retry', retry);
  handle('remove', removeUpload);
  app.on('before-quit', () => {
    stopping = true;
    browser.close();
  });
  next();
}

module.exports = { start };
