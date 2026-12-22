// Het tabblad Animaties: beschrijven, volgen, bekijken en aanpassen.
const animatorPage = (() => {
  const animator = api.animator;
  const video = $('anim-video');
  // Deel van de voortgangsbalk waarop elke stap begint en eindigt.
  const RANGE = { animWrite: [3, 42], animVoice: [42, 50], animReview: [50, 78], animTools: [78, 80], animRecord: [80, 100] };
  const sample = $('anim-sample');
  let voices = [];
  // Natuurlijke stemmen (Qwen): videokaart, geïnstalleerd, en de voortgang van installeren of ontwerpen.
  let qwen = { usable: false, installed: false, gpu: null, size: null };
  let qwenProgress = null;
  let designing = false;
  let listening = false;
  let items = [];
  let openId = null;
  let images = [];
  // Voor welke versie de velden van de voice-over zijn ingevuld, zodat typen niet wordt overschreven.
  let revoiceFor = null;

  const open = () => items.find(({ id }) => id === openId) ?? null;
  const checked = (name) => document.querySelector(`[name=${name}]:checked`).value;
  const AI_NAMES = { claude: 'Claude', chatgpt: 'ChatGPT' };
  const stepName = ({ step, percent, engine }) => (step
    ? t(`step${step[0].toUpperCase()}${step.slice(1)}`, { ai: AI_NAMES[engine] ?? 'AI' }) + (percent == null ? '' : ` ${percent}%`)
    : t('clipWorking'));

  function row(item) {
    const entry = element('li');
    const button = element('button', 'video');
    button.type = 'button';
    if (item.id === openId) button.setAttribute('aria-current', 'true');
    const thumb = element('span', 'thumb');
    if (item.thumbnail) {
      const image = element('img');
      image.src = item.thumbnail;
      image.alt = '';
      thumb.append(image);
    }
    const info = element('span', 'info');
    const status = item.status === 'working' ? stepName(item.progress ?? {}) : item.status === 'error' ? t(item.error) : `${item.duration} sec, ${item.format}`;
    info.append(element('b', '', item.title), element('small', item.status === 'error' ? 'error' : '', status));
    button.append(thumb, info);
    button.onclick = () => show(item.id);
    entry.append(button);
    return entry;
  }

  // Tokens per AI en, bij het Claude-abonnement, het deel van de limieten. Leeg als er niets bekend is.
  function usageText(usage) {
    if (!usage) return '';
    const locale = state.language === 'nl' ? 'nl-NL' : 'en-US';
    const percent = (value) => (value < 1 ? '<1' : String(Math.round(value)));
    const parts = [['claude', 'Claude'], ['chatgpt', 'ChatGPT']]
      .filter(([key]) => usage.tokens[key] > 0)
      .map(([key, ai]) => t('animUsageTokens', { count: Math.round(usage.tokens[key]).toLocaleString(locale), ai }));
    if (usage.limits?.session != null) parts.push(t('animUsageSession', { percent: percent(usage.limits.session) }));
    if (usage.limits?.week != null) parts.push(t('animUsageWeek', { percent: percent(usage.limits.week) }));
    return parts.join(' · ');
  }

  // Het gemiddelde van eerdere versies die met dezelfde AI zijn gemaakt, als schatting voor de volgende.
  function averageUsage(engine) {
    const known = items.flatMap(({ versions }) => versions.map(({ usage }) => usage)).filter((usage) => usage?.tokens[engine] > 0);
    if (!known.length) return null;
    const mean = (pick) => {
      const values = known.map(pick).filter((value) => value != null);
      return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    };
    return {
      tokens: { claude: 0, chatgpt: 0, [engine]: mean((usage) => usage.tokens[engine]) },
      limits: engine === 'claude' ? { session: mean((usage) => usage.limits?.session), week: mean((usage) => usage.limits?.week) } : null,
    };
  }

  // ---------- Thema's: vaste keuzes per kanaal, bewaard op deze pc ----------
  const MAX_THEMES = 30;
  const readThemes = () => {
    try {
      const list = JSON.parse(localStorage.getItem('animThemes') ?? '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };
  const writeThemes = (list) => localStorage.setItem('animThemes', JSON.stringify(list.slice(0, MAX_THEMES)));
  const chosenTheme = () => readThemes().find(({ id }) => id === $('anim-theme').value) ?? null;
  const setSelect = (id, value) => {
    const box = $(id);
    box.value = [...box.options].some((option) => option.value === (value ?? '')) ? (value ?? '') : box.options[0].value;
  };

  // Wat er nu in het formulier staat, zoals een thema het bewaart.
  const currentLook = () => ({
    style: $('anim-style').value, palette: $('anim-palette').value, music: $('anim-music').value, notes: $('anim-notes').value.trim().slice(0, 500),
    voice: $('anim-voice').value, captions: $('anim-captions').checked, format: checked('anim-format'),
  });

  function applyLook(look) {
    setSelect('anim-style', look.style);
    setSelect('anim-palette', look.palette);
    setSelect('anim-music', look.music);
    $('anim-notes').value = look.notes ?? '';
    if (look.voice !== undefined && (look.voice === '' || voiceById(look.voice))) $('anim-voice').value = look.voice;
    if (look.captions !== undefined) $('anim-captions').checked = look.captions;
    const format = document.querySelector(`input[name="anim-format"][value="${CSS.escape(look.format ?? '')}"]`);
    if (format) format.checked = true;
    renderChoices();
  }

  function renderThemes(message = '') {
    const themes = readThemes();
    const selected = themes.some(({ id }) => id === $('anim-theme').value) ? $('anim-theme').value : '';
    $('anim-theme').replaceChildren(
      Object.assign(element('option', '', t('animThemeNone')), { value: '' }),
      ...themes.map(({ id, name }) => Object.assign(element('option', '', name), { value: id })),
    );
    $('anim-theme').value = selected;
    $('anim-theme-remove').hidden = !selected;
    $('anim-theme-save').hidden = !selected;
    $('anim-theme-name').placeholder = t('animThemeName');
    $('anim-theme-name').setAttribute('aria-label', t('animThemeName'));
    $('anim-notes').placeholder = t('animNotesPlaceholder');
    $('anim-theme-note').textContent = message || t('animThemeHint');
  }

  function renderForm() {
    renderThemes($('anim-theme-note').dataset.message ?? '');
    const average = usageText(averageUsage(nextEngine()));
    $('anim-average').hidden = !average;
    $('anim-average').textContent = average ? t('animUsageAverage', { usage: average }) : '';
    $('anim-examples').replaceChildren(...window.STRINGS[state.language].animExamples.map((example) => {
      const button = element('button', '', example);
      button.type = 'button';
      button.onclick = () => {
        $('anim-request').value = example;
        $('anim-request').focus();
      };
      return button;
    }));
    $('anim-images').textContent = images.join(', ');
    $('anim-clear').hidden = !images.length;
  }

  function renderProgress(item) {
    const progress = item.progress ?? {};
    $('anim-step').textContent = stepName(progress);
    const [from, to] = RANGE[progress.step] ?? [0, 0];
    $('anim-progress').querySelector('.meter > i').style.width = `${from + ((to - from) * (progress.percent ?? 0)) / 100}%`;
    const usage = usageText(progress.usage);
    $('anim-usage').textContent = usage ? t('animUsageLive', { usage }) + (progress.usage?.limits ? ` ${t('animUsageShared')}` : '') : t('animUsageNone');
  }

  function renderView() {
    const item = open();
    const working = item.status === 'working';
    $('anim-side').querySelector('h1').textContent = item.title;
    $('anim-asked').textContent = item.request || item.versions.find(({ id }) => id === item.current)?.request || '';
    $('anim-progress').hidden = !working;
    video.hidden = working || !item.video;
    if (video.hidden) video.pause();
    if (item.video && video.src !== item.video) video.src = item.video;
    if (!item.video) video.removeAttribute('src');
    if (working) renderProgress(item);
    const usage = item.versions.find(({ id }) => id === item.current)?.usage;
    const used = !working && usageText(usage);
    $('anim-used').hidden = !used;
    $('anim-used').textContent = used ? t('animUsageDone', { usage: used }) + (usage.limits ? ` ${t('animUsageShared')}` : '') : '';
    $('anim-failed').hidden = item.status !== 'error';
    $('anim-failed').querySelector('p').textContent = item.status === 'error' ? t(item.error) : '';
    $('anim-change').hidden = working || !item.video;
    renderLonger(item);
    $('anim-versions').hidden = working || item.versions.length < 2;
    renderRevoice(item, working);
    $('anim-versions').querySelector('.segments').replaceChildren(...item.versions.map(({ id, request, revoiced }, i) => {
      const label = element('label');
      const input = element('input');
      Object.assign(input, { type: 'radio', name: 'anim-version', checked: id === item.current });
      input.onchange = () => animator.choose(item.id, id);
      const length = lengthLabel(item.versions[i].duration);
      label.title = revoiced ? `${request} (${length}, ${t('animRevoiced')})` : `${request} (${length})`;
      label.append(input, element('span', '', String(i + 1)));
      return label;
    }));
    $('anim-save').hidden = working || !item.video;
    $('anim-remove').hidden = working;
  }

  // Stem, tekst en ondertitels van de huidige versie, om zonder AI opnieuw op te nemen.
  function renderRevoice(item, working) {
    const panel = $('anim-revoice');
    panel.hidden = working || !item.video;
    const key = `${item.id}/${item.current}/${voices.length}/${state.language}`;
    if (panel.hidden || revoiceFor === key) return;
    revoiceFor = key;
    $('anim-re-voice').replaceChildren(...voiceOptions());
    $('anim-re-voice').value = voices.some(({ id }) => id === item.voice) ? item.voice : '';
    $('anim-re-captions').checked = item.voice ? item.captions : true;
    $('anim-re-lines').value = item.narration.join('\n');
    renderRevoiceFields();
  }
  function renderRevoiceFields() {
    const voiced = Boolean($('anim-re-voice').value);
    $('anim-re-captions').disabled = !voiced;
    $('anim-re-lines').disabled = !voiced;
    $('anim-re-listen').disabled = listening || !voiced;
    if (!listening) $('anim-re-listen').textContent = t('animListen');
    $('anim-re-design').hidden = !qwen.usable;
  }

  const voiceLabel = ({ name, accent, gender, custom }) => (custom
    ? `${name} (${t('animVoiceOwn')})`
    : `${name} (${t(accent === 'us' ? 'animVoiceUs' : 'animVoiceGb')}, ${t(gender === 'f' ? 'animVoiceFemale' : 'animVoiceMale')})`);
  function voiceOptions() {
    const group = (label, list) => {
      const box = element('optgroup');
      box.label = label;
      box.append(...list.map((voice) => Object.assign(element('option', '', voiceLabel(voice)), { value: voice.id })));
      return list.length ? [box] : [];
    };
    return [
      Object.assign(element('option', '', t('animVoiceNone')), { value: '' }),
      ...group(t('animVoiceGroupGood'), voices.filter(({ engine, custom }) => engine === 'qwen' && !custom)),
      ...group(t('animVoiceGroupOwn'), voices.filter(({ custom }) => custom)),
      ...group(t('animVoiceGroupLight'), voices.filter(({ engine }) => engine === 'kokoro')),
    ];
  }
  const voiceById = (id) => voices.find((voice) => voice.id === id) ?? null;

  // Het blok onder de stemkeuze: natuurlijke stemmen downloaden, met voortgang.
  function renderQwen() {
    const voice = voiceById($('anim-voice').value);
    const box = $('anim-qwen');
    box.hidden = !(voice?.engine === 'qwen' && (!qwen.installed || qwenProgress)) || designing;
    if (box.hidden) return;
    const busy = Boolean(qwenProgress?.step);
    $('anim-qwen-text').textContent = busy
      ? t('animQwenProgress', { step: t(qwenProgress.step), percent: qwenProgress.percent ?? 0 })
      : qwen.usable ? t('animQwenNeeded', { gpu: qwen.gpu?.name ?? 'NVIDIA', size: qwen.size ?? 9 }) : t('animQwenNoGpuText');
    box.querySelector('.meter').hidden = !busy;
    box.querySelector('.meter > i').style.width = `${qwenProgress?.percent ?? 0}%`;
    $('anim-qwen-install').hidden = busy || !qwen.usable;
    $('anim-qwen-install').textContent = t('animQwenInstall');
    $('anim-qwen-cancel').hidden = !busy;
  }

  async function loadVoices() {
    [voices, qwen] = await Promise.all([animator.voices(), animator.qwenStatus()]);
    if (qwen.installing) qwenProgress = qwen.installing;
    revoiceFor = null;
    render();
  }

  // De AI die de volgende animatie maakt: de keuze, of bij automatisch ChatGPT als die gekoppeld is.
  function nextEngine() {
    const choice = $('anim-engine').value;
    return choice === 'auto' ? (state.chatgpt?.status === 'ready' ? 'chatgpt' : 'claude') : choice;
  }

  function renderChoices() {
    if (!state) return;
    const ready = state.chatgpt?.status === 'ready';
    const engine = $('anim-engine');
    engine.querySelector('[value=chatgpt]').disabled = !ready;
    if (engine.value === 'chatgpt' && !ready) engine.value = 'auto';
    const chosen = $('anim-voice').value;
    $('anim-voice').replaceChildren(...voiceOptions());
    $('anim-voice').value = voices.some(({ id }) => id === chosen) ? chosen : '';
    $('anim-captions-row').hidden = !$('anim-voice').value;
    $('anim-listen').disabled = listening || !$('anim-voice').value;
    if (!listening) $('anim-listen').textContent = t('animListen');
    const voice = voiceById($('anim-voice').value);
    $('anim-voice-hint').textContent = voice ? t(voice.engine === 'qwen' ? 'animVoiceHintQwen' : 'animVoiceHint') : '';
    $('anim-voice-remove').hidden = !voice?.custom;
    $('anim-design-open').hidden = !qwen.usable;
    renderQwen();
    engine.title = t('animEngineHint');
  }

  function render() {
    renderChoices();
    const ai = AI_NAMES[nextEngine()];
    $('anim-beta').textContent = t('animBeta', { ai });
    $('anim-cost').textContent = state.aiHelp === 'local' ? t('animLocal') : t('animCost', { ai });
    const level = state.aiHelp[0].toUpperCase() + state.aiHelp.slice(1);
    $('anim-help-hint').textContent = t(`ai${level}Anim`);
    const item = open();
    if (!item) openId = null;
    $('anim-list').replaceChildren(...items.map(row));
    $('anim-empty').hidden = items.length > 0;
    $('anim-start').hidden = Boolean(item);
    $('anim-view').hidden = !item;
    if (item) renderView();
    else {
      video.pause();
      renderForm();
    }
  }

  async function refresh() {
    items = await animator.list();
    render();
  }

  function show(id) {
    if (id !== openId) {
      $('anim-wish').value = '';
      $('anim-error').textContent = '';
    }
    openId = id;
    render();
  }

  $('anim-new').onclick = () => {
    show(null);
    $('anim-request').focus();
  };
  $('anim-form').onsubmit = async (event) => {
    event.preventDefault();
    const options = {
      format: checked('anim-format'), duration: Number(checked('anim-length')), engine: $('anim-engine').value,
      voice: $('anim-voice').value || null, captions: $('anim-captions').checked,
      style: $('anim-style').value, palette: $('anim-palette').value || null, music: $('anim-music').value || null, notes: $('anim-notes').value,
    };
    localStorage.setItem('animLook', JSON.stringify({ style: options.style, palette: options.palette, music: options.music, notes: options.notes }));
    localStorage.setItem('animEngine', options.engine);
    localStorage.setItem('animVoice', options.voice ?? '');
    localStorage.setItem('animCaptions', options.captions ? '1' : '0');
    const { error, id } = await animator.create($('anim-request').value, options);
    $('anim-form-error').textContent = error ? t(error) : '';
    if (error) return;
    delete $('anim-theme-note').dataset.message;
    $('anim-request').value = '';
    images = [];
    openId = id;
    await refresh();
  };
  $('anim-pick').onclick = async () => {
    const { error, names } = await animator.pickImages();
    images = names;
    $('anim-form-error').textContent = error ? t(error) : '';
    renderForm();
  };
  $('anim-clear').onclick = async () => {
    await animator.clearImages();
    images = [];
    renderForm();
  };

  // Langer maken: alleen lengtes boven die van de huidige versie.
  const LENGTHS = [10, 20, 30, 60];
  const lengthLabel = (seconds) => (seconds === 60 ? '1 min' : `${seconds} sec`);
  function renderLonger(item) {
    const now = item.versions.find(({ id }) => id === item.current)?.duration ?? item.duration;
    const longer = LENGTHS.filter((seconds) => seconds > now);
    $('anim-longer').hidden = !longer.length;
    const chosen = Number($('anim-longer-to').value);
    $('anim-longer-to').replaceChildren(...longer.map((seconds) => Object.assign(element('option', '', lengthLabel(seconds)), { value: seconds })));
    if (longer.includes(chosen)) $('anim-longer-to').value = String(chosen);
  }
  $('anim-longer-go').onclick = async () => {
    const duration = Number($('anim-longer-to').value);
    const wish = $('anim-wish').value.trim() || t('animLongerWish', { length: lengthLabel(duration) });
    const error = await animator.change(openId, wish, { duration });
    $('anim-error').textContent = error ? t(error) : '';
    if (!error) $('anim-wish').value = '';
  };

  async function change(request) {
    const error = await animator.change(openId, request);
    $('anim-error').textContent = error ? t(error) : '';
    if (!error) $('anim-wish').value = '';
  }
  $('anim-change').onsubmit = (event) => {
    event.preventDefault();
    if ($('anim-wish').value.trim()) change($('anim-wish').value);
    else $('anim-error').textContent = t('animNoRequest');
  };
  $('anim-failed').querySelector('button').onclick = () => change('');
  $('anim-re-voice').onchange = () => {
    sample.pause();
    renderRevoiceFields();
  };
  $('anim-re-go').onclick = async () => {
    const error = await animator.revoice(openId, {
      voice: $('anim-re-voice').value || null, captions: $('anim-re-captions').checked, lines: $('anim-re-lines').value.split('\n'),
    });
    $('anim-error').textContent = error ? t(error) : '';
    if (!error) revoiceFor = null;
  };
  $('anim-cancel').onclick = () => animator.cancel(openId);
  $('anim-save').onclick = async () => {
    const { error } = await animator.save(openId);
    $('anim-error').textContent = error ? t(error) : '';
  };
  $('anim-remove').onclick = () => {
    $('anim-dialog-title').textContent = t('clipDeleteTitle', { title: open().title });
    $('anim-dialog').returnValue = 'keep';
    $('anim-dialog').showModal();
  };
  $('anim-dialog').onclose = async () => {
    if ($('anim-dialog').returnValue !== 'delete') return;
    const id = openId;
    // Windows verwijdert geen bestand dat nog speelt.
    video.removeAttribute('src');
    video.load();
    const error = await animator.remove(id);
    await refresh();
    if (openId) $('anim-error').textContent = error ? t(error) : '';
  };

  // De keuzes van de vorige keer blijven staan.
  $('anim-engine').value = localStorage.getItem('animEngine') ?? 'auto';
  $('anim-captions').checked = localStorage.getItem('animCaptions') !== '0';
  $('anim-engine').onchange = render;

  $('anim-theme').onchange = () => {
    const theme = chosenTheme();
    localStorage.setItem('animTheme', theme?.id ?? '');
    if (theme) applyLook(theme);
    delete $('anim-theme-note').dataset.message;
    renderThemes();
  };
  const showMessage = (message) => {
    $('anim-theme-note').dataset.message = message;
    renderThemes(message);
  };
  // Opslaan werkt het gekozen thema bij met wat er nu staat.
  $('anim-theme-save').onclick = () => {
    const theme = chosenTheme();
    if (!theme) return;
    writeThemes(readThemes().map((item) => (item.id === theme.id ? { ...item, ...currentLook() } : item)));
    showMessage(t('animThemeSaved', { name: theme.name }));
  };
  $('anim-theme-new').onclick = () => {
    $('anim-theme-naming').hidden = false;
    $('anim-theme-name').value = '';
    $('anim-theme-name').focus();
  };
  $('anim-theme-cancel').onclick = () => { $('anim-theme-naming').hidden = true; };
  const createTheme = () => {
    const name = $('anim-theme-name').value.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) {
      showMessage(t('animThemeNoName'));
      return;
    }
    const themes = readThemes();
    const existing = themes.find((item) => item.name.toLowerCase() === name.toLowerCase());
    const theme = { ...existing, id: existing?.id ?? crypto.randomUUID(), name, ...currentLook() };
    writeThemes(existing ? themes.map((item) => (item.id === theme.id ? theme : item)) : [...themes, theme]);
    localStorage.setItem('animTheme', theme.id);
    $('anim-theme-naming').hidden = true;
    renderThemes();
    $('anim-theme').value = theme.id;
    showMessage(t('animThemeSaved', { name }));
  };
  $('anim-theme-create').onclick = createTheme;
  $('anim-theme-name').onkeydown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      createTheme();
    }
  };
  $('anim-theme-remove').onclick = () => {
    const theme = chosenTheme();
    if (!theme) return;
    writeThemes(readThemes().filter(({ id }) => id !== theme.id));
    localStorage.setItem('animTheme', '');
    $('anim-theme').value = '';
    delete $('anim-theme-note').dataset.message;
    renderThemes();
  };
  // Bij 30 seconden en langer: zeggen dat het meer tijd en tokens kost.
  for (const input of document.querySelectorAll('input[name="anim-length"]')) {
    input.onchange = () => { $('anim-length-hint').hidden = Number(checked('anim-length')) <= 20; };
  }
  $('anim-voice').onchange = () => {
    sample.pause();
    renderChoices();
  };
  loadVoices().then(() => {
    $('anim-voice').value = voiceById(localStorage.getItem('animVoice')) ? localStorage.getItem('animVoice') : '';
    // Het thema van de vorige keer, anders de losse keuzes van de vorige keer.
    renderThemes();
    const theme = readThemes().find(({ id }) => id === localStorage.getItem('animTheme'));
    let last = {};
    try {
      last = JSON.parse(localStorage.getItem('animLook') ?? '{}') ?? {};
    } catch {
      last = {};
    }
    if (theme) $('anim-theme').value = theme.id;
    applyLook(theme ?? last);
    renderThemes();
  });

  $('anim-qwen-install').onclick = async () => {
    qwenProgress = { step: 'qwenStepTools', percent: 0 };
    renderQwen();
    const { error } = await animator.qwenInstall();
    qwenProgress = null;
    $('anim-form-error').textContent = error && error !== 'clipCancelled' ? t(error) : '';
    await loadVoices();
  };
  $('anim-qwen-cancel').onclick = () => animator.qwenCancel();
  $('anim-voice-remove').onclick = async () => {
    const voice = voiceById($('anim-voice').value);
    if (!voice?.custom || !window.confirm(`${t('animVoiceRemove')}: ${voice.name}?`)) return;
    await animator.removeVoice(voice.id);
    $('anim-voice').value = '';
    await loadVoices();
  };

  // ---------- Eigen stem ontwerpen ----------
  const dialog = $('anim-design');
  function renderDesign(statusText = '') {
    $('anim-design-try').disabled = designing;
    $('anim-design-text').disabled = designing;
    const busy = designing && qwenProgress?.step;
    $('anim-design-status').textContent = busy ? t('animQwenProgress', { step: t(qwenProgress.step), percent: qwenProgress.percent ?? 0 }) : statusText;
    dialog.querySelector('.meter').hidden = !busy;
    dialog.querySelector('.meter > i').style.width = `${qwenProgress?.percent ?? 0}%`;
  }
  // Het venster hoort bij het formulier of bij het paneel om de voice-over aan te passen.
  let designTarget = 'anim-voice';
  $('anim-design-open').onclick = () => openDesign('anim-voice', $('anim-form-error'));
  $('anim-re-design').onclick = () => openDesign('anim-re-voice', $('anim-error'));
  function openDesign(target, errorBox) {
    designTarget = target;
    if (!qwen.installed) {
      errorBox.textContent = t('animQwenMissing');
      return;
    }
    $('anim-design-examples').replaceChildren(...window.STRINGS[state.language].animDesignExamples.map((example) => {
      const button = element('button', '', example);
      button.type = 'button';
      button.onclick = () => { $('anim-design-text').value = example; };
      return button;
    }));
    $('anim-design-error').textContent = '';
    $('anim-design-audio').hidden = true;
    $('anim-design-save').hidden = true;
    $('anim-design-keep').hidden = true;
    renderDesign();
    dialog.showModal();
  };
  $('anim-design-try').onclick = async () => {
    designing = true;
    $('anim-design-error').textContent = '';
    renderDesign(t('animDesignWorking'));
    const { error, url } = await animator.designVoice($('anim-design-text').value);
    designing = false;
    qwenProgress = null;
    renderDesign();
    if (error) {
      $('anim-design-error').textContent = error === 'clipCancelled' ? '' : t(error);
      return;
    }
    const audio = $('anim-design-audio');
    audio.src = url;
    audio.hidden = false;
    audio.play();
    $('anim-design-save').hidden = false;
    $('anim-design-keep').hidden = false;
    $('anim-design-name').focus();
  };
  $('anim-design-keep').onclick = async () => {
    const { error, id } = await animator.keepVoice($('anim-design-name').value);
    if (error) {
      $('anim-design-error').textContent = t(error);
      return;
    }
    $('anim-design-name').value = '';
    $('anim-design-text').value = '';
    dialog.close();
    if (designTarget === 'anim-re-voice') {
      // loadVoices bouwt het paneel opnieuw op; aangepaste tekst en ondertitels blijven staan.
      const lines = $('anim-re-lines').value;
      const captions = $('anim-re-captions').checked;
      await loadVoices();
      $('anim-re-voice').value = id;
      $('anim-re-lines').value = lines;
      $('anim-re-captions').checked = captions;
      renderRevoiceFields();
    } else {
      await loadVoices();
      $('anim-voice').value = id;
      renderChoices();
    }
  };
  dialog.onclose = () => {
    $('anim-design-audio').pause();
    // Sluiten tijdens het maken stopt het maken.
    if (designing) animator.qwenCancel();
  };

  // Een voorbeeld van de gekozen stem, in het formulier of in het paneel van een gemaakte video.
  let listenButton = null;
  async function listen(select, button, errorBox) {
    listening = true;
    listenButton = button;
    renderChoices();
    renderRevoiceFields();
    button.textContent = t('animListenLoading');
    const { error, url } = await animator.voiceSample($(select).value);
    listening = false;
    renderChoices();
    renderRevoiceFields();
    errorBox.textContent = error ? t(error) : '';
    if (url) {
      sample.src = url;
      sample.play();
    }
  }
  $('anim-listen').onclick = () => listen('anim-voice', $('anim-listen'), $('anim-form-error'));
  $('anim-re-listen').onclick = () => listen('anim-re-voice', $('anim-re-listen'), $('anim-error'));

  animator.onEvent((event) => {
    if (event.type === 'qwen-progress') {
      qwenProgress = event.step ? { step: event.step, percent: event.percent } : null;
      renderQwen();
      if (designing) renderDesign(t('animDesignWorking'));
    } else if (event.type === 'voice-download') {
      if (listening && listenButton && event.percent != null) listenButton.textContent = t('animListenDownload', { percent: event.percent });
    } else if (event.type === 'progress') {
      const item = items.find(({ id }) => id === event.id);
      if (!item) return;
      item.progress = event.progress;
      const line = $('anim-list').children[items.indexOf(item)]?.querySelector('small');
      if (line) line.textContent = stepName(item.progress);
      if (item.id === openId) renderProgress(item);
    } else if (event.type === 'done') {
      if (document.hasFocus() || event.error === 'clipCancelled') return;
      new Notification(t(event.error ? 'animNotDone' : 'animDone'), { body: event.title }).onclick = () => window.focus();
    } else refresh();
  });

  return {
    render,
    setVisible(visible) {
      if (visible) refresh();
      else video.pause();
    },
  };
})();
