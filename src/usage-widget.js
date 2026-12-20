// Het zwevende bolletje met je Claude-verbruik. Het staat buiten de pagina's en blijft dus altijd staan.
const usageWidget = (() => {
  const widget = $('usage');
  const bubble = $('usage-bubble');
  const panel = $('usage-panel');
  const STORAGE_KEY = 'usage-widget';
  const OPEN_REFRESH_MS = 2 * 60_000;
  const CLOSED_REFRESH_MS = 5 * 60_000;
  const MIN_REFRESH_MS = 20_000;
  // Pas na deze afstand is het slepen in plaats van klikken.
  const DRAG_PX = 5;
  const KEY_STEP = 0.05;

  // Plek als deel van de vrije ruimte, van 0 tot 1, zodat hij bij elk vensterformaat in beeld blijft.
  let place = { x: 0, y: 1, open: false };
  let usage = null;
  let loading = false;
  let askedAt = 0;

  const clamp = (value) => Math.min(1, Math.max(0, value));

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) {
      place = { x: clamp(saved.x), y: clamp(saved.y), open: saved.open === true };
    }
  } catch {
    // Onleesbaar bewaard: gebruik de standaardplek.
  }

  function applyPlace() {
    widget.style.setProperty('--x', place.x);
    widget.style.setProperty('--y', place.y);
  }

  const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(place));

  function limitName({ kind, model }) {
    if (kind === 'session') return t('usageSession');
    return model ? t('usageWeekModel', { model }) : t('usageWeek');
  }

  function resetText({ resetsAt }) {
    if (!resetsAt) return '';
    const minutes = Math.max(1, Math.round((resetsAt - Date.now()) / 60_000));
    if (minutes < 60) return t('usageResetMinutes', { minutes });
    if (minutes < 24 * 60) return t('usageResetHours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
    const when = new Intl.DateTimeFormat(state.language, { weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(resetsAt);
    return t('usageResetDay', { when });
  }

  const tone = (percent) => `var(--${percent >= 90 ? 'coral' : percent >= 70 ? 'yellow' : 'teal'})`;

  function render() {
    widget.hidden = state.claude.mode !== 'subscription' || !usage;
    if (widget.hidden) return;
    bubble.hidden = place.open;
    panel.hidden = !place.open;

    // Het bolletje toont de limiet die het eerst in de weg zit.
    const fullest = usage.limits.reduce((a, b) => (b.percent > a.percent ? b : a));
    bubble.style.setProperty('--used', fullest.percent);
    bubble.style.setProperty('--tone', tone(fullest.percent));
    const label = t('usageBubble', { name: limitName(fullest), percent: fullest.percent });
    bubble.title = label;
    bubble.setAttribute('aria-label', label);
    $('usage-close').title = t('usageClose');
    $('usage-close').setAttribute('aria-label', t('usageClose'));

    $('usage-limits').replaceChildren(...usage.limits.map((limit) => {
      const row = element('li');
      const meter = element('i', 'meter');
      const fill = element('i');
      fill.style.width = `${limit.percent}%`;
      fill.style.background = tone(limit.percent);
      meter.append(fill);
      row.append(element('b', '', limitName(limit)), element('strong', '', `${limit.percent}%`), meter);
      const reset = resetText(limit);
      if (reset) row.append(element('small', '', reset));
      return row;
    }));
    const time = new Intl.DateTimeFormat(state.language, { hour: 'numeric', minute: '2-digit' }).format(usage.at);
    $('usage-updated').textContent = t('usageUpdated', { time });
  }

  async function refresh() {
    if (loading || state.claude.mode !== 'subscription' || Date.now() - askedAt < MIN_REFRESH_MS) return;
    loading = true;
    askedAt = Date.now();
    // Lukt het even niet, dan blijft de vorige stand staan, met de tijd erbij.
    usage = (await api.claudeUsage()) ?? usage;
    loading = false;
    render();
  }

  function setOpen(open) {
    place.open = open;
    save();
    render();
    (open ? $('usage-close') : bubble).focus({ preventScroll: true });
    if (open) refresh();
  }

  // ---------- Verplaatsen ----------

  let drag = null;
  let dragged = false;

  widget.onpointerdown = (event) => {
    if (event.button !== 0) return;
    dragged = false;
    if (event.target.closest('#usage-close')) return;
    const box = widget.getBoundingClientRect();
    const style = getComputedStyle(widget);
    const gap = parseFloat(style.getPropertyValue('--gap'));
    const top = parseFloat(style.getPropertyValue('--top'));
    drag = {
      fromX: event.clientX, fromY: event.clientY, left: box.left, top: box.top,
      minX: gap, minY: top, roomX: innerWidth - box.width - 2 * gap, roomY: innerHeight - box.height - top - gap,
    };
  };
  // Op het venster, want een snelle beweging is het bolletje al voorbij voordat het slepen begint.
  window.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.fromX;
    const dy = event.clientY - drag.fromY;
    if (!dragged) {
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      dragged = true;
      widget.setPointerCapture(event.pointerId);
      widget.classList.add('dragging');
    }
    place.x = drag.roomX > 0 ? clamp((drag.left + dx - drag.minX) / drag.roomX) : 0;
    place.y = drag.roomY > 0 ? clamp((drag.top + dy - drag.minY) / drag.roomY) : 0;
    applyPlace();
  });
  const endDrag = () => {
    if (dragged) save();
    drag = null;
    widget.classList.remove('dragging');
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  widget.onkeydown = (event) => {
    if (event.key === 'Escape' && place.open) {
      setOpen(false);
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    place.x = clamp(place.x + step[0] * KEY_STEP);
    place.y = clamp(place.y + step[1] * KEY_STEP);
    applyPlace();
    save();
  };

  // Na slepen volgt nog een klik; die telt niet. Enter en spatie geven detail 0.
  bubble.onclick = (event) => { if (!dragged || event.detail === 0) setOpen(true); };
  $('usage-close').onclick = () => setOpen(false);

  function start() {
    applyPlace();
    refresh();
    setInterval(() => {
      if (document.hidden) return;
      render();
      if (Date.now() - askedAt >= (place.open ? OPEN_REFRESH_MS : CLOSED_REFRESH_MS)) refresh();
    }, 30_000);
    // Een video die klaar is, heeft verbruik gekost.
    api.clipper.onEvent(({ type }) => { if (type === 'changed') refresh(); });
  }

  return { start, render, refresh };
})();
