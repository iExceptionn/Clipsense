// Vult het uploadvenster van YouTube Studio in met de Chrome of Edge die al op de pc staat.
// De gebruiker beantwoordt zelf de vragen van YouTube (voor kinderen, zichtbaarheid) en klikt zelf op Publiceren.
// Let op: YouTube zet de video al als privé concept klaar zodra hij gekozen is; openbaar wordt hij pas na die klik.
const { setTimeout: wait } = require('node:timers/promises');
const browser = require('./browser');

const UPLOAD_URL = 'https://www.youtube.com/upload';
const LOGIN_URL = 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fstudio.youtube.com%2F';
const OPEN_TIMEOUT_MS = 90_000;
const FILE_TIMEOUT_MS = 60_000;
const EDITOR_TIMEOUT_MS = 3 * 60_000;
// Na de klik: zo lang mag YouTube erover doen om het publiceren te bevestigen.
const AFTER_POST_MS = 2 * 60_000;
const MAX_TITLE = 100;
const MAX_DESCRIPTION = 5000;
const { USER_TIMEOUT_MS, fail } = browser;

const openLogin = (profile) => browser.openLogin(profile, LOGIN_URL);
const onGoogleLogin = (address) => new URL(address).hostname === 'accounts.google.com';
const onStudio = (address) => /(^|\.)youtube\.com$/.test(new URL(address).hostname);

// De eerste regel wordt de titel, de rest de beschrijving. YouTube weigert < en > in de titel.
function split(caption, fallback) {
  const lines = String(caption ?? '').split(/\r?\n/);
  const title = (lines[0].replace(/[<>]/g, '').trim() || fallback.replace(/[<>]/g, '')).slice(0, MAX_TITLE);
  const description = lines.slice(1).join('\n').trim().slice(0, MAX_DESCRIPTION);
  return { title, description };
}

// Meldt een klik op de laatste knop (Publiceren, Opslaan of Plannen), die in Studio id="done-button" heeft.
const WATCH_POST = `document.addEventListener('click', (event) => {
  const path = event.composedPath().filter((node) => node instanceof Element);
  const button = path.find((node) => node.tagName === 'BUTTON' || node.tagName === 'YTCP-BUTTON');
  if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') return;
  const label = (button.textContent || '').trim();
  if (path.some((node) => node.id === 'done-button') || /^(publish|publiceren|save|opslaan|schedule|plannen)$/i.test(label)) window.clipsensePostClicked?.();
}, true);`;

async function fill(page, locator, text) {
  await locator.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  if (text) await page.keyboard.insertText(text);
}

// Geeft 'done' of 'closed' terug; closed betekent dat niet zeker is of de video gepubliceerd is.
async function upload({ profile, file, caption, title: fallback }, onStatus) {
  let ready = false;
  try {
    const context = await browser.launch(profile, onStatus);
    let clickedAt = null;
    await context.exposeBinding('clipsensePostClicked', () => { clickedAt ??= Date.now(); });
    await context.addInitScript(WATCH_POST);
    const page = context.pages()[0] ?? await context.newPage();
    await page.goto(UPLOAD_URL, { waitUntil: 'domcontentloaded', timeout: OPEN_TIMEOUT_MS });
    const input = page.locator('input[type="file"]').first();
    const place = await Promise.race([
      input.waitFor({ state: 'attached', timeout: FILE_TIMEOUT_MS }).then(() => 'upload'),
      page.waitForURL((address) => onGoogleLogin(address.href), { timeout: FILE_TIMEOUT_MS, waitUntil: 'commit' }).then(() => 'login'),
    ]);
    if (place === 'login' || onGoogleLogin(page.url())) throw fail('upNotSignedIn');

    onStatus('uploading', 'upFilling');
    await input.setInputFiles(file, { timeout: FILE_TIMEOUT_MS });
    const { title, description } = split(caption, fallback ?? '');
    const titleBox = page.locator('#title-textarea [contenteditable="true"]').first();
    await titleBox.waitFor({ state: 'visible', timeout: EDITOR_TIMEOUT_MS });
    await fill(page, titleBox, title);
    if (description) await fill(page, page.locator('#description-textarea [contenteditable="true"]').first(), description);
    await page.bringToFront();

    ready = true;
    onStatus('waiting', 'upClickPublish');
    const doneButton = page.locator('#done-button').first();
    const confirmed = page.locator('ytcp-video-share-dialog, ytcp-uploads-still-processing-dialog').first();
    const deadline = Date.now() + USER_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (page.isClosed()) return 'closed';
      const left = !onStudio(page.url());
      if (clickedAt) {
        // Gepubliceerd: YouTube toont de bevestiging, of het uploadvenster met de knop is weg.
        if (await confirmed.isVisible().catch(() => false) || !await doneButton.isVisible().catch(() => false)) {
          await wait(3000);
          return 'done';
        }
        if (left || Date.now() - clickedAt > AFTER_POST_MS) return 'closed';
      } else if (left) return 'closed';
      await wait(1000);
    }
    return 'closed';
  } catch (error) {
    if (error.code) throw error;
    if (/closed/i.test(error.message)) {
      if (ready) return 'closed';
      throw fail('upClosedEarly');
    }
    console.error('YouTube Studio invullen mislukt:', error.message.split('\n')[0]);
    throw fail(error.name === 'TimeoutError' ? 'upPageChanged' : 'upFailed');
  } finally {
    await browser.close();
  }
}

module.exports = { openLogin, upload, split };
