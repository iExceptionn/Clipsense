const { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const settings = require('./settings');
const updater = require('./updater');

let mainWindow = null;

function createWindow() {
  nativeTheme.themeSource = 'dark';
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 640,
    minHeight: 480,
    backgroundColor: '#15171c',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
}

function publicState() {
  const { name, language, videoDir } = settings.get();
  return { name, language, videoDir, version: app.getVersion(), firstRun: settings.isFirstRun() };
}

// Een update wist de installatiemap, dus daar mogen geen video's in staan.
function isInsideInstallDir(dir) {
  if (!app.isPackaged) return false;
  const relative = path.relative(path.dirname(process.execPath), dir);
  return relative === '' || (!/^\.\.([\\/]|$)/.test(relative) && !path.isAbsolute(relative));
}

// Geeft null terug als het gelukt of geannuleerd is, anders een foutcode voor de interface.
async function chooseVideoDir() {
  const result = await dialog.showOpenDialog(mainWindow, {
    defaultPath: settings.get().videoDir,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled) return null;
  const dir = result.filePaths[0];
  if (isInsideInstallDir(dir)) return 'folderInsideApp';
  try {
    // Echt schrijven: accessSync kijkt op Windows niet naar mapmachtigingen.
    fs.rmdirSync(fs.mkdtempSync(path.join(dir, '.clipsense-')));
  } catch {
    return 'folderDenied';
  }
  settings.update({ videoDir: dir });
  return null;
}

async function openVideoDir() {
  const dir = settings.get().videoDir;
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    return 'folderMissing';
  }
  return (await shell.openPath(dir)) ? 'folderMissing' : null;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    settings.load();

    ipcMain.handle('app:state', publicState);
    ipcMain.handle('profile:save', (_event, { name, language }) => {
      settings.update({ ...(name !== undefined && { name }), ...(language !== undefined && { language }) });
      return publicState();
    });
    ipcMain.handle('videos:choose', async () => ({ error: await chooseVideoDir(), state: publicState() }));
    ipcMain.handle('videos:open', async () => ({ error: await openVideoDir(), state: publicState() }));
    ipcMain.handle('update:status', () => updater.getStatus());
    ipcMain.handle('update:check', () => updater.check());
    ipcMain.handle('update:install', () => updater.install());
    ipcMain.handle('update:auto-install', () => updater.autoInstall());

    updater.start((status) => {
      if (mainWindow) mainWindow.webContents.send('update:status', status);
    });
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
