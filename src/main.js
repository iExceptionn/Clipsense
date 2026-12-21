const { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const animator = require('./animator');
const chatgpt = require('./chatgpt');
const claude = require('./claude');
const claudeCode = require('./claude-code');
const clipper = require('./clipper');
const settings = require('./settings');
const updater = require('./updater');

// Gelijk aan --bg en --text in style.css.
const WINDOW_COLORS = {
  dark: { background: '#0e1017', symbols: '#f3f4fa' },
  light: { background: '#f4f5fa', symbols: '#14161f' },
};
// Gelijk aan de hoogte van de navigatiebalk in style.css.
const TITLE_BAR_HEIGHT = 60;
const CLAUDE_KEYS_URL = 'https://platform.claude.com/settings/keys';
const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage';
const CLAUDE_CODE_SETUP_URL = 'https://code.claude.com/docs/en/setup';

let mainWindow = null;

function titleBar() {
  // Doorzichtig, zodat de kleur van de navigatiebalk of het laadscherm achter de vensterknoppen doorloopt.
  return { color: '#00000000', symbolColor: WINDOW_COLORS[settings.get().theme].symbols, height: TITLE_BAR_HEIGHT };
}

// De interface volgt themeSource via light-dark() in style.css.
function applyTheme() {
  nativeTheme.themeSource = settings.get().theme;
  if (!mainWindow) return;
  mainWindow.setBackgroundColor(WINDOW_COLORS[settings.get().theme].background);
  mainWindow.setTitleBarOverlay(titleBar());
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 640,
    minHeight: 480,
    backgroundColor: WINDOW_COLORS[settings.get().theme].background,
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBar(),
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
  const { name, language, theme, videoDir, aiHelp, claudeModel, chatgptModel, browser } = settings.get();
  return {
    name, language, theme, videoDir, aiHelp, claudeModel, chatgptModel, browser,
    version: app.getVersion(),
    firstRun: settings.isFirstRun(),
    tasteCount: clipper.tasteCount(),
    claude: { mode: settings.get().claudeMode, ...claude.getState(), code: claudeCode.getState() },
    chatgpt: chatgpt.getState(),
  };
}

// De pagina die de browser toont na het inloggen bij ChatGPT.
function signInPage(success) {
  const texts = settings.get().language === 'nl'
    ? ['Klaar. Je kunt dit tabblad sluiten en teruggaan naar Clipsense.', 'Koppelen is niet gelukt. Ga terug naar Clipsense om te zien waarom.']
    : ['All done. You can close this tab and go back to Clipsense.', "Connecting didn't work. Go back to Clipsense to see why."];
  const text = texts[success ? 0 : 1];
  return `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>Clipsense</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0e1017;color:#f3f4fa;font:600 20px 'Segoe UI',sans-serif"><p>${text}</p>`;
}

async function signInChatgpt(other) {
  const result = await chatgpt.signIn({ other: other === true, getPage: signInPage });
  if (mainWindow && !result.cancelled) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
  return { ...result, state: publicState() };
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
    // Nodig voor meldingen van Windows; gelijk aan appId in electron-builder.config.js.
    app.setAppUserModelId('com.clipsense.app');
    settings.load();
    applyTheme();
    claude.load();
    chatgpt.start(() => mainWindow?.webContents.send('chatgpt:state', chatgpt.getState()));

    ipcMain.handle('app:state', publicState);
    ipcMain.handle('profile:save', (_event, { name, language, theme, browser }) => {
      settings.update({ ...(name !== undefined && { name }), language, theme, browser });
      if (theme !== undefined) applyTheme();
      return publicState();
    });
    ipcMain.handle('ai:save', (_event, { aiHelp, claudeModel, chatgptModel }) => {
      settings.update({ aiHelp, claudeModel, chatgptModel });
      return publicState();
    });
    ipcMain.handle('taste:forget', () => {
      clipper.forgetTaste();
      return publicState();
    });
    ipcMain.handle('videos:choose', async () => ({ error: await chooseVideoDir(), state: publicState() }));
    ipcMain.handle('videos:open', async () => ({ error: await openVideoDir(), state: publicState() }));
    ipcMain.handle('claude:connect', async (_event, key) => ({ error: await claude.connect(key), state: publicState() }));
    ipcMain.handle('claude:disconnect', () => {
      claude.disconnect();
      return publicState();
    });
    ipcMain.handle('claude:mode', (_event, claudeMode) => {
      settings.update({ claudeMode });
      return publicState();
    });
    ipcMain.handle('claude-code:refresh', async () => {
      await claudeCode.refresh();
      return publicState();
    });
    ipcMain.handle('claude-code:usage', () => claudeCode.getUsage());
    ipcMain.handle('claude-code:sign-in', () => claudeCode.signIn());
    ipcMain.handle('claude-code:open-setup', () => shell.openExternal(CLAUDE_CODE_SETUP_URL));
    ipcMain.handle('claude:open-keys', () => shell.openExternal(CLAUDE_KEYS_URL));
    ipcMain.handle('chatgpt:sign-in', (_event, other) => signInChatgpt(other));
    ipcMain.handle('chatgpt:cancel', () => chatgpt.cancelSignIn());
    ipcMain.handle('chatgpt:sign-out', async () => ({ error: await chatgpt.signOut(), state: publicState() }));
    ipcMain.handle('chatgpt:models', () => chatgpt.listModels());
    ipcMain.handle('chatgpt:open-usage', () => shell.openExternal(CHATGPT_USAGE_URL));
    ipcMain.handle('update:status', () => updater.getStatus());
    ipcMain.handle('update:check', () => updater.check());
    ipcMain.handle('update:install', () => updater.install());
    ipcMain.handle('update:auto-install', () => updater.autoInstall());

    clipper.start(() => mainWindow);
    animator.start(() => mainWindow);
    // UPLOAD: doet niet mee als de map weg is.
    if (fs.existsSync(path.join(__dirname, 'upload'))) require('./upload').start(() => mainWindow);
    // PROEF local-ai: doet niet mee als de map weg is.
    if (fs.existsSync(path.join(__dirname, 'local-ai'))) require('./local-ai').start();
    updater.start((status) => {
      if (mainWindow) mainWindow.webContents.send('update:status', status);
    });
    createWindow();
  });

  app.on('before-quit', () => {
    clipper.stop();
    animator.stop();
  });
  app.on('window-all-closed', () => app.quit());
}
