const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const LANGUAGES = ['en', 'nl'];
const THEMES = ['dark', 'light'];
const CLAUDE_MODES = ['subscription', 'apiKey'];
const MAX_NAME = 40;

let settings;
let firstRun = false;

const file = (name) => path.join(app.getPath('userData'), name);
const cleanName = (value) => String(value ?? '').trim().slice(0, MAX_NAME);

function load() {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(file('settings.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') firstRun = true;
    else console.error('Instellingen onleesbaar, standaardwaarden gebruikt:', error);
  }
  settings = {
    name: cleanName(saved.name),
    language: LANGUAGES.includes(saved.language) ? saved.language : 'en',
    theme: THEMES.includes(saved.theme) ? saved.theme : 'dark',
    claudeMode: CLAUDE_MODES.includes(saved.claudeMode) ? saved.claudeMode : 'subscription',
    videoDir: typeof saved.videoDir === 'string' && path.isAbsolute(saved.videoDir)
      ? saved.videoDir
      : path.join(app.getPath('videos'), 'Clipsense'),
    // Versie die bij het opstarten al eens automatisch is geïnstalleerd, tegen een herstartlus.
    lastAutoInstall: saved.lastAutoInstall ?? null,
  };
  importFromInstaller();
  save();
}

// De installer schrijft de gekozen taal en naam naar setup.txt (zie build/installer.nsh).
function importFromInstaller() {
  let text;
  try {
    text = fs.readFileSync(file('setup.txt'), 'utf16le');
  } catch {
    return;
  }
  const [language, name] = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (LANGUAGES.includes(language)) settings.language = language;
  if (cleanName(name)) settings.name = cleanName(name);
  fs.rmSync(file('setup.txt'), { force: true });
}

function save() {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  const temp = file('settings.json.tmp');
  fs.writeFileSync(temp, JSON.stringify(settings, null, 2));
  fs.renameSync(temp, file('settings.json'));
}

function update(changes) {
  if ('name' in changes) settings.name = cleanName(changes.name);
  if (LANGUAGES.includes(changes.language)) settings.language = changes.language;
  if (THEMES.includes(changes.theme)) settings.theme = changes.theme;
  if (CLAUDE_MODES.includes(changes.claudeMode)) settings.claudeMode = changes.claudeMode;
  if ('videoDir' in changes) settings.videoDir = changes.videoDir;
  if ('lastAutoInstall' in changes) settings.lastAutoInstall = changes.lastAutoInstall;
  save();
}

module.exports = { load, update, get: () => settings, isFirstRun: () => firstRun };
