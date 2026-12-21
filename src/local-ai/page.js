// PROEF: de kaart op het profiel, onder "Helemaal lokaal". Hoort bij index.js in deze map.
window.localAiPage = (() => {
  const TEXTS = {
    en: {
      title: 'Titles from a free AI on this PC', badge: 'TEST', on: 'On', off: 'Off', model: 'Model', check: 'Check again', install: 'Get Ollama',
      hint: 'Only for "Fully local". A free model in Ollama makes up titles from what is said. It costs nothing and nothing leaves your PC, but it is less good than Claude. Clips without speech get no title.',
      missing: 'Ollama is not running on this PC. Start it, or install it first.',
      empty: 'Ollama is running, but has no models yet. Add one in Ollama and check again.',
    },
    nl: {
      title: 'Titels van een gratis AI op deze pc', badge: 'PROEF', on: 'Aan', off: 'Uit', model: 'Model', check: 'Opnieuw controleren', install: 'Ollama downloaden',
      hint: 'Alleen bij "Helemaal lokaal". Een gratis model in Ollama bedenkt titels bij wat er gezegd wordt. Het kost niets en er gaat niets van je pc af, maar het is minder goed dan Claude. Clips zonder spraak krijgen geen titel.',
      missing: 'Ollama draait niet op deze pc. Start het, of installeer het eerst.',
      empty: 'Ollama draait, maar heeft nog geen modellen. Voeg er een toe in Ollama en controleer het opnieuw.',
    },
  };
  let trial = null;

  const card = element('section', 'card');
  card.id = 'local-ai';
  card.style.marginBottom = '16px';
  document.querySelector('.levels').after(card);

  function button(text, action) {
    const node = element('button', '', text);
    node.type = 'button';
    node.onclick = action;
    return node;
  }

  function render() {
    card.hidden = state.aiHelp !== 'local' || !trial;
    if (card.hidden) return;
    const text = TEXTS[state.language];
    const header = element('header');
    header.append(element('h3', '', text.title), element('span', 'beta', text.badge));
    const panel = element('div', 'panel');
    if (trial.models?.length) {
      const choices = element('div', 'segments');
      choices.setAttribute('role', 'radiogroup');
      choices.setAttribute('aria-label', text.title);
      for (const on of [false, true]) {
        const label = element('label');
        const input = Object.assign(element('input'), { type: 'radio', name: 'local-ai', checked: trial.on === on, onchange: () => save({ on }) });
        label.append(input, element('span', '', on ? text.on : text.off));
        choices.append(label);
      }
      const select = element('select');
      select.id = 'local-ai-model';
      select.setAttribute('aria-label', text.model);
      select.append(...trial.models.map((name) => Object.assign(element('option', '', name), { value: name })));
      select.value = trial.model;
      select.disabled = !trial.on;
      select.onchange = () => save({ model: select.value });
      panel.append(choices, select);
    } else {
      panel.append(element('span', 'path', trial.models ? text.empty : text.missing));
      if (!trial.models) panel.append(button(text.install, () => api.localAi.download()));
      panel.append(button(text.check, refresh));
    }
    card.replaceChildren(header, element('p', 'note', text.hint), panel);
  }

  async function save(changes) {
    const { activeElement } = document;
    const focused = activeElement?.name === 'local-ai';
    trial = await api.localAi.save(changes);
    render();
    if (focused) card.querySelector('input:checked')?.focus();
  }

  async function refresh() {
    trial = await api.localAi.state();
    render();
  }

  return { render, refresh };
})();
