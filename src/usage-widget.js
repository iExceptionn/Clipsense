// Het zwevende bolletje met je Claude-verbruik.
const usageWidget = (() => {
  const widget = $('usage');
  const bubble = widget.querySelector('.bubble');
  const OPEN_REFRESH_MS = 2 * 60_000;
  const CLOSED_REFRESH_MS = 5 * 60_000;
  const MIN_REFRESH_MS = 20_000;
  let usage = null;
  let loading = false;
  let askedAt = 0;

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
    // Het bolletje toont de limiet die het eerst in de weg zit.
    const fullest = usage.limits.reduce((a, b) => (b.percent > a.percent ? b : a));
    bubble.style.setProperty('--used', fullest.percent);
    bubble.style.setProperty('--tone', tone(fullest.percent));
    floating.render(t('usageBubble', { name: limitName(fullest), percent: fullest.percent }));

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

  const floating = createFloating({
    widget, key: 'usage-widget', place: { x: 0, y: 1 }, onOpen: () => refresh(),
  });

  function start() {
    refresh();
    setInterval(() => {
      if (document.hidden) return;
      render();
      if (Date.now() - askedAt >= (floating.isOpen() ? OPEN_REFRESH_MS : CLOSED_REFRESH_MS)) refresh();
    }, 30_000);
    // Een video die klaar is, heeft verbruik gekost.
    api.clipper.onEvent(({ type }) => { if (type === 'changed') refresh(); });
  }

  return { start, render, refresh };
})();
