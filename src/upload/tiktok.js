// Vult de uploadpagina van TikTok in met de Chrome of Edge die al op de pc staat. De gebruiker klikt zelf op Plaatsen.
// Er wordt niets verborgen of omzeild: wil TikTok een controle, dan doet de gebruiker die in het venster.
const { app } = require('electron');
const { setTimeout: wait } = require('node:timers/promises');
const browser = require('./browser');

// Alleen in de ontwikkelversie te vervangen, om tegen een nagebootste pagina te testen.
const SITE = (!app.isPackaged && process.env.CLIPSENSE_TIKTOK_URL) || 'https://www.tiktok.com';
const UPLOAD_URL = `${SITE}/tiktokstudio/upload`;
const LOGIN_URL = `${SITE}/login`;
const OPEN_TIMEOUT_MS = 90_000;
const FILE_TIMEOUT_MS = 60_000;
const EDITOR_TIMEOUT_MS = 3 * 60_000;
const { USER_TIMEOUT_MS, fail } = browser;

const openLogin = (profile) => browser.openLogin(profile, LOGIN_URL);

const onUploadPage = (address) => new URL(address).pathname.includes('/upload');

// Meldt een klik op de knop om te plaatsen. Weggaan van de uploadpagina zonder die klik is dus niet geplaatst.
// TikTok gebruikt data-e2e="post_video_button"; de tekst is een reserve als dat verandert.
const WATCH_POST = `document.addEventListener('click', (event) => {
  const button = event.target instanceof Element && event.target.closest('button');
  if (!button || button.disabled) return;
  const label = (button.textContent || '').trim();
  if (/post_video|post-video/i.test(button.dataset.e2e || '') || /^(post|plaatsen|posten|publiceren|publish)$/i.test(label)) window.clipsensePostClicked?.();
}, true);`;
// Na de klik: zo lang mag TikTok erover doen om het plaatsen te bevestigen.
const AFTER_POST_MS = 2 * 60_000;

// Geeft 'done' of 'closed' terug; closed betekent dat niet zeker is of de video geplaatst is.
async function upload({ profile, file, caption }, onStatus) {
  let ready = false;
  try {
    const context = await browser.launch(profile, onStatus);
    let clickedAt = null;
    await context.exposeBinding('clipsensePostClicked', () => { clickedAt ??= Date.now(); });
    await context.addInitScript(WATCH_POST);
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
      // Geplaatst: na de klik weg van de uploadpagina, of het invulveld is weg omdat TikTok klaar is.
      const left = !onUploadPage(page.url());
      if (clickedAt && (left || await editor.count() === 0)) {
        // Laat TikTok het plaatsen afronden voordat het venster sluit.
        await wait(3000);
        return 'done';
      }
      // Weg zonder klik, of de klik leverde niets op: niet zeker, de gebruiker kijkt zelf.
      if (left || (clickedAt && Date.now() - clickedAt > AFTER_POST_MS)) return 'closed';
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
    await browser.close();
  }
}

module.exports = { openLogin, upload };
