const { dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const jobs = require('./jobs');
const library = require('./library');
const taste = require('./taste');
const twitch = require('./twitch');
const youtube = require('./youtube');

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'mkv', 'webm', 'm4v'];
// Alleen bestanden die Clipsense zelf heeft gemaakt mogen vanuit de interface getoond worden.
const exported = new Set();

// Plakken mag met meerdere links tegelijk, gescheiden door spaties of regels.
function addLinks(text, options) {
  const words = String(text ?? '').split(/[\s,]+/).filter(Boolean).slice(0, 50);
  if (!words.length) return { error: 'clipNoLink', ids: [] };
  const sources = words.map((word) => youtube.parseLink(word) ?? twitch.parseLink(word));
  if (sources.includes(null)) return { error: words.some((word, i) => !sources[i] && twitch.isTwitch(word)) ? 'clipTwitch' : 'clipBadLink', ids: [] };
  const unique = new Map(sources.map((source) => [source.videoId, source]));
  const ids = [...unique.values()].map((source) => {
    const known = library.all().find((project) => project.source.videoId === source.videoId);
    if (known) return known.id; // Al in de lijst: openen in plaats van dubbel downloaden.
    const project = library.create({ source, title: source.url, ...options });
    jobs.enqueue(project.id);
    return project.id;
  });
  return { error: null, ids };
}

async function addFile(window, options) {
  const result = await dialog.showOpenDialog(window, {
    properties: ['openFile'], filters: [{ name: 'Video', extensions: VIDEO_EXTENSIONS }],
  });
  if (result.canceled) return { error: null, ids: [] };
  const file = result.filePaths[0];
  const project = library.create({ source: { type: 'file', file }, title: path.parse(file).name, ...options });
  jobs.enqueue(project.id);
  return { error: null, ids: [project.id] };
}

async function remove(id) {
  if (library.get(id).locked) return 'clipLocked';
  if (jobs.isBusy(id)) return 'clipBusy';
  const choices = taste.fromProject(library.get(id));
  const error = await library.remove(id);
  if (!error) taste.keep(choices);
  return error;
}

function start(getWindow) {
  library.load();
  jobs.start((event) => {
    const window = getWindow();
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('clipper:event', event);
  });
  const handle = (channel, action) => ipcMain.handle(`clipper:${channel}`, (_event, ...args) => action(...args));
  const view = (id) => ({ ...library.details(id), progress: jobs.getProgress(id) });

  handle('list', () => library.list().map((item) => ({ ...item, progress: jobs.getProgress(item.id) })));
  handle('queue', () => jobs.getQueue());
  handle('move-first', (id) => jobs.moveFirst(id));
  handle('open', (id) => { library.open(id); return view(id); });
  handle('read', view);
  handle('add-links', (text, options) => addLinks(text, options ?? {}));
  handle('add-file', (options) => addFile(getWindow(), options ?? {}));
  handle('edit', (id, changes) => library.edit(id, changes ?? {}));
  handle('remove', remove);
  handle('retry', (id) => jobs.enqueue(id));
  handle('search-again', (id) => jobs.searchAgain(id));
  handle('cancel', (id) => jobs.cancel(id));
  handle('export', async (id, clipId, overlay) => {
    const result = await jobs.exportClip(id, clipId, overlay);
    if (result.file) exported.add(result.file);
    return result;
  });
  handle('cancel-export', () => jobs.cancelExport());
  handle('show-file', (file) => {
    if (exported.has(file) && fs.existsSync(file)) shell.showItemInFolder(file);
  });
}

module.exports = { start, stop: jobs.stopAll, tasteCount: taste.count, forgetTaste: taste.forget };
