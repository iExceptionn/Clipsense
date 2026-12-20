const { app } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('node:fs');
const path = require('node:path');
const settings = require('./settings');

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
  // Mislukt een gedeeltelijke download, dan begint electron-updater opnieuw met het hele bestand.
  // Laat de balk dan niet teruglopen, en toon 100% pas als de update echt klaarstaat.
  autoUpdater.on('download-progress', (p) => setStatus({
    state: 'downloading',
    version,
    percent: Math.max(status.percent ?? 0, Math.min(99, Math.round(p.percent))),
  }));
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

// Voor het laadscherm: installeert elke versie hooguit één keer vanzelf. Mislukt dat,
// dan start de app gewoon door en blijft de knop beschikbaar.
function autoInstall() {
  if (status.state !== 'ready' || settings.get().lastAutoInstall === status.version) return false;
  settings.update({ lastAutoInstall: status.version });
  install();
  return true;
}

module.exports = { start, check, install, autoInstall, getStatus: () => status };
