// De Chrome of Edge die al op de pc staat, gedeeld door TikTok en YouTube.
// Elk account heeft een eigen profiel; daar staat de inlog in.
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const settings = require('../settings');

// Zo lang wacht Clipsense op de gebruiker: een klik op Plaatsen, of tot het inlogvenster dicht is.
const USER_TIMEOUT_MS = 30 * 60_000;

const fail = (code) => Object.assign(new Error(code), { code });

// channel is de naam die Playwright voor deze browser gebruikt; exe de naam waaronder Windows hem registreert.
const BROWSERS = {
  chrome: { channel: 'chrome', exe: 'chrome.exe', parts: ['Google', 'Chrome', 'Application', 'chrome.exe'] },
  edge: { channel: 'msedge', exe: 'msedge.exe', parts: ['Microsoft', 'Edge', 'Application', 'msedge.exe'] },
};

// Waar de installatie zichzelf heeft aangemeld bij Windows (App Paths). Zo wordt ook een browser
// op een andere schijf of in een eigen map gevonden.
function registered(exe) {
  const where = '\\Microsoft\\Windows\\CurrentVersion\\App Paths\\';
  for (const key of [`HKCU\\SOFTWARE${where}${exe}`, `HKLM\\SOFTWARE${where}${exe}`, `HKLM\\SOFTWARE\\WOW6432Node${where}${exe}`]) {
    try {
      const output = execFileSync('reg', ['query', key, '/ve'], { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
      const match = output.match(/REG_(?:EXPAND_)?SZ\s+(.+)/);
      const file = match && match[1].trim().replace(/^"|"$/g, '').replace(/%([^%]+)%/g, (all, name) => process.env[name] ?? all);
      if (file && fs.existsSync(file)) return file;
    } catch {
      // Sleutel bestaat niet: volgende proberen.
    }
  }
  return null;
}

const found = new Map();
function findExecutable(name) {
  const known = found.get(name);
  if (known && fs.existsSync(known)) return known;
  const file = ['ProgramFiles', 'ProgramW6432', 'ProgramFiles(x86)', 'LOCALAPPDATA'].filter((variable) => process.env[variable])
    .map((variable) => path.join(process.env[variable], ...BROWSERS[name].parts))
    .find((item) => fs.existsSync(item)) ?? registered(BROWSERS[name].exe);
  if (file) found.set(name, file);
  return file;
}

// De browser uit de instellingen: { name, executable, channel }. executable is null als hij niet op de pc staat.
function chosenBrowser() {
  const choice = settings.get().browser;
  const name = choice === 'auto' ? (findExecutable('chrome') ? 'chrome' : 'edge') : choice;
  return { name, executable: findExecutable(name), channel: BROWSERS[name].channel };
}

// De browser houdt dit bestand vast zolang er een venster met dit profiel open is, en ruimt het zelf op.
const isOpen = (profile) => fs.existsSync(path.join(profile, 'lockfile'));

// Een gewoon venster dat Clipsense niet bestuurt, zodat inloggen met Google ook werkt.
function openLogin(profile, address) {
  const { executable } = chosenBrowser();
  if (!executable) throw fail('upNoBrowser');
  fs.mkdirSync(profile, { recursive: true });
  spawn(executable, [`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', address], { detached: true, stdio: 'ignore' })
    .on('error', (error) => console.error('Browser openen mislukt:', error.message)).unref();
}

// Twee vensters op één profiel kan niet, dus het inlogvenster moet eerst dicht.
async function waitUntilClosed(profile, onStatus) {
  if (!isOpen(profile)) return;
  onStatus('waiting', 'upCloseWindow');
  const deadline = Date.now() + USER_TIMEOUT_MS;
  while (isOpen(profile)) {
    if (Date.now() > deadline) throw fail('upStillOpen');
    await wait(1000);
  }
  // De browser schrijft na het sluiten nog even door.
  await wait(1500);
}

let context = null;

// Opent een bestuurd venster op het profiel. Er is er altijd maar één tegelijk.
async function launch(profile, onStatus) {
  const browser = chosenBrowser();
  if (!browser.executable) throw fail('upNoBrowser');
  fs.mkdirSync(profile, { recursive: true });
  await waitUntilClosed(profile, onStatus);
  onStatus('uploading', 'upOpening');
  // Pas hier laden: wie niet uploadt, heeft dit pakket nooit nodig.
  const { chromium } = require('playwright-core');
  // Het gevonden pad meegeven: Playwright zoekt zelf alleen op de standaardplek.
  context = await chromium.launchPersistentContext(profile, { executablePath: browser.executable, headless: false, viewport: null, args: ['--start-maximized'] });
  return context;
}

async function close() {
  await context?.close().catch(() => {});
  context = null;
}

module.exports = { USER_TIMEOUT_MS, fail, chosenBrowser, isOpen, openLogin, launch, close };
