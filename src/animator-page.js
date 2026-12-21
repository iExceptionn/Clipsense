// Het tabblad Animaties: beschrijven, volgen, bekijken en aanpassen.
const animatorPage = (() => {
  const animator = api.animator;
  const video = $('anim-video');
  // Deel van de voortgangsbalk waarop elke stap begint en eindigt.
  const RANGE = { animWrite: [5, 50], animReview: [50, 80], animTools: [80, 82], animRecord: [82, 100] };
  let items = [];
  let openId = null;
  let images = [];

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

  function renderForm() {
    const average = usageText(averageUsage(state.chatgpt?.status === 'ready' ? 'chatgpt' : 'claude'));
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
    $('anim-versions').hidden = working || item.versions.length < 2;
    $('anim-versions').querySelector('.segments').replaceChildren(...item.versions.map(({ id, request }, i) => {
      const label = element('label');
      const input = element('input');
      Object.assign(input, { type: 'radio', name: 'anim-version', checked: id === item.current });
      input.onchange = () => animator.choose(item.id, id);
      label.title = request;
      label.append(input, element('span', '', String(i + 1)));
      return label;
    }));
    $('anim-save').hidden = working || !item.video;
    $('anim-remove').hidden = working;
  }

  function render() {
    // Met een gekoppeld ChatGPT-abonnement maakt ChatGPT de animatie, anders Claude.
    const ai = state.chatgpt?.status === 'ready' ? 'ChatGPT' : 'Claude';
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
    const { error, id } = await animator.create($('anim-request').value, { format: checked('anim-format'), duration: Number(checked('anim-length')) });
    $('anim-form-error').textContent = error ? t(error) : '';
    if (error) return;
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

  animator.onEvent((event) => {
    if (event.type === 'progress') {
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
