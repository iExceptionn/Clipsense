const api = window.clipsense;
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const CHECK_TIMEOUT_MS = 15000;
const BAR_COUNT = 96;
// De stukken op het startscherm die de afspeellijn als beste momenten markeert.
const HITS = [[17, 29], [58, 76]];
const SCAN_MS = 2400;
const TONES = ['coral', 'teal', 'sky', 'pink', 'lime'];
const PAGES = ['home', 'clipper', 'animator', 'profile'];

let state;
let update = { state: 'idle' };
let connecting = false;
let checkingCode = false;

function t(key, values = {}) {
  return window.STRINGS[state.language][key].replace(/\{(\w+)\}/g, (_match, name) => values[name]);
}

// ---------- Weergave ----------

function renderState() {
  document.documentElement.lang = state.language;
  for (const element of document.querySelectorAll('[data-t]')) element.textContent = t(element.dataset.t);
  $('nav-name').textContent = state.name || t('profile');
  $('avatar').textContent = [...state.name][0]?.toUpperCase() ?? '';
  $('avatar').hidden = !state.name;
  $('avatar-big').textContent = $('avatar').textContent;
  $('avatar-big').hidden = !state.name;
  $('profile-name').textContent = state.name || t('profile');
  $('language').value = state.language;
  $('browser').value = state.browser;
  for (const input of document.querySelectorAll('[name=theme]')) input.checked = input.value === state.theme;
  const themeAction = t(state.theme === 'dark' ? 'toLight' : 'toDark');
  $('nav-theme').title = themeAction;
  $('nav-theme').setAttribute('aria-label', themeAction);
  $('video-dir').textContent = state.videoDir;
  $('taste-count').textContent = state.tasteCount ? t('tasteCount', { count: state.tasteCount }) : t('tasteEmpty');
  $('taste-forget').disabled = !state.tasteCount;
  $('name').setAttribute('aria-label', t('nameLabel'));
  $('name-edit').title = t('nameEdit');
  $('name-edit').setAttribute('aria-label', t('nameEdit'));
  $('version').textContent = t('version', { version: state.version });
  renderChanges();
  homeTimeline.setTheme(state.theme);
  renderClaude();
  renderUpdate();
  clipperPage.render();
  animatorPage.render();
  usageWidget.render();
  chatgptPage.render();
  aiSettings.render();
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// Alleen opnieuw opbouwen als de taal wijzigt, zodat opengeklapte blokjes open blijven.
function renderChanges() {
  if ($('changes').lang === state.language) return;
  $('changes').lang = state.language;
  const dateFormat = new Intl.DateTimeFormat(state.language, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  const parts = ({ version, date, title, changes }) => {
    const list = element('ul');
    list.append(...changes[state.language].map((change) => element('li', '', change)));
    return {
      meta: element('p', 'meta', `${t('changesVersion', { version })}, ${dateFormat.format(new Date(date))}`),
      title: element('h3', '', title[state.language]),
      list,
    };
  };

  const [latest, ...earlier] = CHANGELOG;
  const top = parts(latest);
  $('latest').replaceChildren(top.meta, top.title, top.list);
  $('earlier').replaceChildren(...earlier.map((entry, i) => {
    const { meta, title, list } = parts(entry);
    const box = element('details');
    const summary = element('summary');
    const more = element('span', 'more', t('readMore'));
    box.ontoggle = () => { more.textContent = t(box.open ? 'readLess' : 'readMore'); };
    const badge = element('span', 'badge', entry.version.split('.').slice(0, 2).join('.'));
    badge.setAttribute('aria-hidden', 'true');
    badge.style.setProperty('--tone', `var(--${TONES[i % TONES.length]})`);
    summary.append(badge, title, meta, more);
    box.append(summary, list);
    return box;
  }));
}

function renderClaude() {
  const { mode, connected } = state.claude;
  for (const input of document.querySelectorAll('[name=claude-mode]')) input.checked = input.value === mode;
  $('claude-code').hidden = mode !== 'subscription';
  $('claude-form').hidden = mode !== 'apiKey' || connected;
  $('claude-connected').hidden = mode !== 'apiKey' || !connected;
  renderClaudeCode();
  $('claude-status').textContent = connected ? t('claudeConnected', state.claude) : '';
  $('claude-key').setAttribute('aria-label', t('claudeKeyLabel'));
  $('claude-key').disabled = connecting;
  $('claude-connect').disabled = connecting;
  $('claude-connect').textContent = t(connecting ? 'claudeConnecting' : 'claudeConnect');
}

// Laat bovenaan een kaart in één oogopslag zien of het account gekoppeld is.
function renderPill(id, status) {
  $(id).textContent = t({ on: 'pillOn', off: 'pillOff', busy: 'pillBusy' }[status]);
  $(id).classList.toggle('on', status === 'on');
}

function renderClaudeCode() {
  const { status, plan } = state.claude.code;
  const ready = state.claude.mode === 'subscription' ? status === 'ready' : state.claude.connected;
  renderPill('claude-pill', ready ? 'on' : state.claude.mode === 'subscription' && status === 'unknown' ? 'busy' : 'off');
  const keys = { unknown: 'codeUnknown', missing: 'codeMissing', signedOut: 'codeSignedOut', ready: 'codeReady', error: 'codeError' };
  $('code-status').textContent = status === 'ready' && plan
    ? t('codeReadyPlan', { plan: plan[0].toUpperCase() + plan.slice(1) })
    : t(keys[status]);
  $('code-install').hidden = status !== 'missing';
  $('code-sign-in').hidden = status !== 'signedOut';
  $('code-check').hidden = status === 'unknown';
  $('code-check').disabled = checkingCode;
}

function renderUpdate() {
  const ready = update.state === 'ready';
  const key = `status${update.state[0].toUpperCase()}${update.state.slice(1)}`;
  $('update-status').textContent = update.state === 'idle' ? '' : t(key, update);
  $('nav-update').hidden = !ready;
  $('check').textContent = t(ready ? 'updateNow' : 'check');
  $('check').classList.toggle('primary', ready);
  $('check').disabled = ['checking', 'downloading', 'disabled'].includes(update.state);
}

// Het aantal geleerde keuzes verandert in de Clipper, dus vraag het op bij het openen van het profiel.
async function refreshTaste() {
  state.tasteCount = (await api.state()).tasteCount;
  renderState();
}

function showPage(page) {
  for (const name of PAGES) $(name).hidden = page !== name;
  if (page === 'home') homeTimeline.run();
  clipperPage.setVisible(page === 'clipper');
  animatorPage.setVisible(page === 'animator');
  for (const name of PAGES) {
    if (name === page) $(`nav-${name}`).setAttribute('aria-current', 'page');
    else $(`nav-${name}`).removeAttribute('aria-current');
  }
  if (page === 'profile') {
    editName(!state.name);
    $('dir-error').textContent = '';
    $('claude-key').value = '';
    $('claude-error').textContent = '';
    $('chatgpt-error').textContent = '';
    refreshClaudeCode();
    refreshTaste();
    aiSettings.refresh();
  }
}

// ---------- Laadscherm ----------

const isHit = (i) => HITS.some(([from, to]) => i >= from && i <= to);

// Hoogte van elk balkje, van 0 tot 1. Laadscherm en startscherm gebruiken dezelfde tijdlijn.
const BAR_HEIGHTS = Array.from({ length: BAR_COUNT }, (_item, i) => {
  const noise = 0.5 + 0.28 * Math.sin(i * 0.9) + 0.22 * Math.sin(i * 2.3 + 1);
  return isHit(i) ? 0.55 + 0.45 * noise : 0.1 + 0.4 * noise;
});

const bars = BAR_HEIGHTS.map((height, i) => {
  const bar = document.createElement('span');
  bar.style.height = `${Math.round(100 * height)}%`;
  bar.style.setProperty('--tone', toneAt(i / (BAR_COUNT - 1)));
  $('wave').append(bar);
  return bar;
});

const homeTimeline = createTimeline({
  canvas: $('scan'), heights: BAR_HEIGHTS, isHit, scanMs: SCAN_MS,
});

let shown = 0;
function setProgress(percent) {
  shown = percent;
  const rounded = Math.round(percent);
  $('percent').textContent = `${rounded}%`;
  $('wave').setAttribute('aria-valuenow', rounded);
  bars.forEach((bar, i) => bar.classList.toggle('on', ((i + 1) / BAR_COUNT) * 100 <= percent));
}

async function animateTo(target, duration) {
  const from = shown;
  const start = performance.now();
  for (let part = 0; part < 1;) {
    await sleep(16);
    part = Math.min(1, (performance.now() - start) / duration);
    setProgress(from + (target - from) * part);
  }
}

// Geeft true terug als de app gaat herstarten voor een update.
async function loadingScreen() {
  let skipped = false;
  $('skip').onclick = () => { skipped = true; };

  $('loading-text').textContent = t('checking');
  const started = performance.now();
  // Hoe lang zoeken duurt is niet te voorspellen: loop naar 90% en wacht daar op het antwoord.
  await animateTo(90, 1200);
  while (['idle', 'checking'].includes(update.state) && performance.now() - started < CHECK_TIMEOUT_MS) {
    await sleep(50);
  }

  if (['downloading', 'ready'].includes(update.state)) {
    $('loading-text').textContent = t('downloading', update);
    $('skip').hidden = false;
    setProgress(0);
    while (update.state === 'downloading' && !skipped) {
      setProgress(update.percent);
      await sleep(100);
    }
    $('skip').hidden = true;
    if (skipped) return false;
    if (update.state === 'ready') {
      await animateTo(100, 300);
      if (await api.autoInstallUpdate()) {
        $('loading-text').textContent = t('installing');
        return true;
      }
    }
  }
  await animateTo(100, 250);
  await sleep(200);
  return false;
}

async function greet() {
  const key = (state.firstRun ? 'welcome' : 'welcomeBack') + (state.name ? 'Name' : '');
  $('loading').hidden = true;
  $('greeting').textContent = t(key, state);
  $('greeting').hidden = false;
  await sleep(1800);
}

// ---------- Acties ----------

$('nav-home').onclick = () => showPage('home');
$('nav-clipper').onclick = () => showPage('clipper');
$('nav-animator').onclick = () => showPage('animator');
$('home-start').onclick = () => {
  clipperPage.showNew();
  showPage('clipper');
};
$('nav-profile').onclick = () => showPage('profile');
$('nav-update').onclick = () => api.installUpdate();
$('check').onclick = () => (update.state === 'ready' ? api.installUpdate() : api.checkForUpdate());

// De naam staat als kop op de pagina en wordt een invulveld als je hem wijzigt.
function editName(editing) {
  $('name').value = state.name;
  $('name-view').hidden = editing;
  $('name-form').hidden = !editing;
}

$('name-form').onsubmit = async (event) => {
  event.preventDefault();
  state = await api.saveProfile({ name: $('name').value });
  renderState();
  editName(!state.name);
  if (state.name) $('name-edit').focus();
};
$('name-edit').onclick = () => {
  editName(true);
  $('name').select();
};
$('name').onkeydown = (event) => {
  if (event.key !== 'Escape' || !state.name) return;
  editName(false);
  $('name-edit').focus();
};

$('browser').onchange = async () => {
  state = await api.saveProfile({ browser: $('browser').value });
  renderState();
};

$('language').onchange = async () => {
  state = await api.saveProfile({ language: $('language').value });
  $('dir-error').textContent = '';
  $('claude-error').textContent = '';
  $('chatgpt-error').textContent = '';
  renderState();
};

async function setTheme(theme) {
  state = await api.saveProfile({ theme });
  renderState();
}
$('nav-theme').onclick = () => setTheme(state.theme === 'dark' ? 'light' : 'dark');
for (const input of document.querySelectorAll('[name=theme]')) input.onchange = () => setTheme(input.value);

async function folderAction(action) {
  const result = await action();
  state = result.state;
  renderState();
  $('dir-error').textContent = result.error ? t(result.error) : '';
}
$('change-dir').onclick = () => folderAction(api.chooseVideoDir);
$('taste-forget').onclick = async () => {
  state = await api.forgetTaste();
  renderState();
};
$('open-dir').onclick = () => folderAction(api.openVideoDir);

$('claude-form').onsubmit = async (event) => {
  event.preventDefault();
  if (connecting) return;
  connecting = true;
  $('claude-error').textContent = '';
  renderClaude();
  const result = await api.connectClaude($('claude-key').value);
  connecting = false;
  state = result.state;
  if (!result.error) $('claude-key').value = '';
  $('claude-error').textContent = result.error ? t(result.error) : '';
  renderState();
};
async function refreshClaudeCode() {
  if (checkingCode || state.claude.mode !== 'subscription') return;
  checkingCode = true;
  renderClaudeCode();
  const result = await api.refreshClaudeCode();
  checkingCode = false;
  state = result;
  renderClaude();
}
$('code-check').onclick = refreshClaudeCode;
$('code-install').onclick = () => api.openClaudeCodeSetup();
$('code-sign-in').onclick = () => api.signInClaudeCode();
// Na installeren of inloggen in een ander venster klopt de status meteen weer.
window.addEventListener('focus', () => {
  if (state && !$('profile').hidden && state.claude.code.status !== 'ready') refreshClaudeCode();
});

for (const input of document.querySelectorAll('[name=claude-mode]')) {
  input.onchange = async () => {
    state = await api.setClaudeMode(input.value);
    $('claude-error').textContent = '';
    renderClaude();
    usageWidget.render();
    usageWidget.refresh();
    refreshClaudeCode();
  };
}
$('claude-get-key').onclick = () => api.openClaudeKeys();
$('claude-disconnect').onclick = async () => {
  state = await api.disconnectClaude();
  renderState();
};

// ---------- Start ----------

// Wordt aangeroepen door clipper-page.js, als alles geladen is.
async function start() {
  state = await api.state();
  api.onUpdateStatus((status) => { update = status; renderUpdate(); });
  update = await api.updateStatus();
  renderState();
  usageWidget.start();
  if (await loadingScreen()) return;
  await greet();
  $('splash').hidden = true;
  $('app').hidden = false;
  showPage('home');
}
