const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const updater = require('./updater');

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 680,
    minWidth: 640,
    minHeight: 480,
    backgroundColor: '#14151a',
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

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    ipcMain.handle('app:version', () => app.getVersion());
    ipcMain.handle('update:status', () => updater.getStatus());
    ipcMain.handle('update:check', () => updater.check());
    ipcMain.handle('update:install', () => updater.install());

    updater.start((status) => {
      if (mainWindow) mainWindow.webContents.send('update:status', status);
    });
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
