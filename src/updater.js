const { app } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('node:fs');
const path = require('node:path');

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

// state: idle | disabled | checking | downloading | ready | current | error
let status = { state: 'idle' };
let notify = () => {};

function setStatus(next) {
  status = next;
  notify(status);
}

function isEnabled() {
  return app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'));
}

function start(onStatus) {
  notify = onStatus;
  if (!isEnabled()) {
    setStatus({ state: 'disabled' });
    return;
  }

  autoUpdater.autoDownload = true;
  // Klikt de gebruiker niet op de knop, dan installeert de update bij het afsluiten.
  autoUpdater.autoInstallOnAppQuit = true;

  let version;
  autoUpdater.on('checking-for-update', () => setStatus({ state: 'checking' }));
  autoUpdater.on('update-not-available', () => setStatus({ state: 'current' }));
  autoUpdater.on('update-available', (info) => {
    version = info.version;
    setStatus({ state: 'downloading', version, percent: 0 });
  });
  autoUpdater.on('download-progress', (p) =>
    setStatus({ state: 'downloading', version, percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) =>
    setStatus({ state: 'ready', version: info.version }));
  autoUpdater.on('error', (error) => {
    console.error('Update mislukt:', error);
    setStatus({ state: 'error' });
  });

  check();
  setInterval(check, CHECK_INTERVAL_MS);
}

async function check() {
  if (!isEnabled() || ['checking', 'downloading', 'ready'].includes(status.state)) return;
  try {
    await autoUpdater.checkForUpdates();
  } catch {
    // Het 'error'-event hierboven zet de status al.
  }
}

function install() {
  if (status.state !== 'ready') return;
  // Stil installeren en daarna opnieuw starten.
  autoUpdater.quitAndInstall(true, true);
}

module.exports = { start, check, install, getStatus: () => status };
