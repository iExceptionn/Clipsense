const api = window.clipsense;
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const CHECK_TIMEOUT_MS = 15000;
const BAR_COUNT = 44;

let state;
let update = { state: 'idle' };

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
  $('language').value = state.language;
  $('video-dir').textContent = state.videoDir;
  $('version').textContent = t('version', { version: state.version });
  renderUpdate();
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

function showPage(page) {
  $('home').hidden = page !== 'home';
  $('profile').hidden = page !== 'profile';
  if (page === 'profile') {
    $('nav-profile').setAttribute('aria-current', 'page');
    $('name').value = state.name;
    $('name-saved').textContent = '';
    $('dir-error').textContent = '';
  } else {
    $('nav-profile').removeAttribute('aria-current');
  }
}

// ---------- Laadscherm ----------

const bars = Array.from({ length: BAR_COUNT }, (_item, i) => {
  const bar = document.createElement('span');
  const height = 0.5 + 0.3 * Math.sin(i * 0.55) + 0.2 * Math.sin(i * 1.7 + 1);
  bar.style.height = `${Math.round(14 + 86 * height)}%`;
  $('wave').append(bar);
  return bar;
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
$('back').onclick = () => showPage('home');
$('nav-profile').onclick = () => showPage('profile');
$('nav-update').onclick = () => api.installUpdate();
$('check').onclick = () => (update.state === 'ready' ? api.installUpdate() : api.checkForUpdate());

$('name-form').onsubmit = async (event) => {
  event.preventDefault();
  state = await api.saveProfile({ name: $('name').value });
  renderState();
  $('name').value = state.name;
  $('name-saved').textContent = t('saved');
};
$('name').oninput = () => { $('name-saved').textContent = ''; };

$('language').onchange = async () => {
  state = await api.saveProfile({ language: $('language').value });
  $('name-saved').textContent = '';
  $('dir-error').textContent = '';
  renderState();
};

async function folderAction(action) {
  const result = await action();
  state = result.state;
  renderState();
  $('dir-error').textContent = result.error ? t(result.error) : '';
}
$('change-dir').onclick = () => folderAction(api.chooseVideoDir);
$('open-dir').onclick = () => folderAction(api.openVideoDir);

// ---------- Start ----------

async function start() {
  state = await api.state();
  api.onUpdateStatus((status) => { update = status; renderUpdate(); });
  update = await api.updateStatus();
  renderState();
  if (await loadingScreen()) return;
  await greet();
  $('splash').hidden = true;
  $('app').hidden = false;
}
start();
