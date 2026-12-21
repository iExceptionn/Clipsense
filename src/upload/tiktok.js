// Vult de uploadpagina van TikTok in met de Edge die al op de pc staat. De gebruiker klikt zelf op Plaatsen.
// Er wordt niets verborgen of omzeild: wil TikTok een controle, dan doet de gebruiker die in het venster.
const { app } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

// Alleen in de ontwikkelversie te vervangen, om tegen een nagebootste pagina te testen.
const SITE = (!app.isPackaged && process.env.CLIPSENSE_TIKTOK_URL) || 'https://www.tiktok.com';
const UPLOAD_URL = `${SITE}/tiktokstudio/upload`;
const LOGIN_URL = `${SITE}/login`;
const OPEN_TIMEOUT_MS = 90_000;
const FILE_TIMEOUT_MS = 60_000;
const EDITOR_TIMEOUT_MS = 3 * 60_000;
// Zo lang wacht Clipsense op een klik op Plaatsen, of tot het inlogvenster dicht is.
const USER_TIMEOUT_MS = 30 * 60_000;

const fail = (code) => Object.assign(new Error(code), { code });

function findEdge() {
  return ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].filter((name) => process.env[name])
    .map((name) => path.join(process.env[name], 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
    .find((file) => fs.existsSync(file)) ?? null;
}

// Edge houdt dit bestand vast zolang er een venster met dit profiel open is, en ruimt het zelf op.
const isOpen = (profile) => fs.existsSync(path.join(profile, 'lockfile'));

// Een gewoon Edge-venster dat Clipsense niet bestuurt, zodat inloggen met Google ook werkt.
function openLogin(profile) {
  const edge = findEdge();
  if (!edge) throw fail('upNoEdge');
  fs.mkdirSync(profile, { recursive: true });
  spawn(edge, [`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', LOGIN_URL], { detached: true, stdio: 'ignore' })
    .on('error', (error) => console.error('Edge openen mislukt:', error.message)).unref();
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
  // Edge schrijft na het sluiten nog even door.
  await wait(1500);
}

// Na het plaatsen gaat TikTok Studio van de uploadpagina naar de lijst met video's.
function isPosted(address) {
  const { pathname } = new URL(address);
  return pathname.startsWith('/tiktokstudio') && !pathname.includes('/upload');
}

let context = null;

// Geeft 'done' of 'closed' terug; closed betekent dat niet zeker is of de video geplaatst is.
async function upload({ profile, file, caption }, onStatus) {
  if (!findEdge()) throw fail('upNoEdge');
  fs.mkdirSync(profile, { recursive: true });
  await waitUntilClosed(profile, onStatus);
  onStatus('uploading', 'upOpening');
  // Pas hier laden: wie niet uploadt, heeft dit pakket nooit nodig.
  const { chromium } = require('playwright-core');
  let ready = false;
  try {
    context = await chromium.launchPersistentContext(profile, { channel: 'msedge', headless: false, viewport: null, args: ['--start-maximized'] });
    const page = context.pages()[0] ?? await context.newPage();
    await page.goto(UPLOAD_URL, { waitUntil: 'domcontentloaded', timeout: OPEN_TIMEOUT_MS });
    // TikTok stuurt pas na het laden door naar de inlogpagina.
    const input = page.locator('input[type="file"]').first();
    const place = await Promise.race([
      input.waitFor({ state: 'attached', timeout: FILE_TIMEOUT_MS }).then(() => 'upload'),
      page.waitForURL(/\/login/, { timeout: FILE_TIMEOUT_MS, waitUntil: 'commit' }).then(() => 'login'),
    ]);
    if (place === 'login' || page.url().includes('/login')) throw fail('upNotSignedIn');

    onStatus('uploading', 'upFilling');
    await input.setInputFiles(file, { timeout: FILE_TIMEOUT_MS });
    const editor = page.locator('div[contenteditable="true"]').first();
    await editor.waitFor({ state: 'visible', timeout: EDITOR_TIMEOUT_MS });
    await editor.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText(caption);
    // Sluit de suggesties voor hashtags.
    await page.keyboard.press('Escape');
    await page.bringToFront();

    ready = true;
    onStatus('waiting', 'upClickPost');
    const deadline = Date.now() + USER_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (page.isClosed()) return 'closed';
      if (isPosted(page.url())) {
        // Laat TikTok het plaatsen afronden voordat het venster sluit.
        await wait(3000);
        return 'done';
      }
      await wait(1000);
    }
    return 'closed';
  } catch (error) {
    if (error.code) throw error;
    if (/closed/i.test(error.message)) {
      if (ready) return 'closed';
      throw fail('upClosedEarly');
    }
    console.error('Uploadpagina invullen mislukt:', error.message.split('\n')[0]);
    throw fail(error.name === 'TimeoutError' ? 'upPageChanged' : 'upFailed');
  } finally {
    await context?.close().catch(() => {});
    context = null;
  }
}

module.exports = { openLogin, isOpen, upload, stop: () => context?.close().catch(() => {}) };
