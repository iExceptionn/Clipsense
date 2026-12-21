// De instellingen voor hulp van AI op het profiel. De hoeveelheid hulp staat ook bij een nieuwe video.
const aiSettings = (() => {
  let chatgptModels = [];

  const option = (value, text) => Object.assign(element('option', '', text), { value });

  function render() {
    for (const input of document.querySelectorAll('[name=ai-help], [name=new-help], [name=anim-help]')) input.checked = input.value === state.aiHelp;
    const level = state.aiHelp[0].toUpperCase() + state.aiHelp.slice(1);
    $('mode-hint').textContent = t(`ai${level}Clips`);

    const local = state.aiHelp === 'local';
    $('claude-model').value = state.claudeModel;
    $('claude-model').disabled = local;
    $('claude-model-hint').textContent = t(local ? 'aiModelUnused' : `aiModel${state.claudeModel[0].toUpperCase()}${state.claudeModel.slice(1)}`);

    const ready = state.chatgpt.status === 'ready';
    const chosen = state.chatgptModel;
    // Een gekozen model blijft in de lijst staan, ook als OpenAI even niet bereikbaar is.
    const ids = [...new Set([...(chosen === 'auto' ? [] : [chosen]), ...chatgptModels])];
    $('chatgpt-model').replaceChildren(option('auto', t('aiAuto')), ...ids.map((id) => option(id, id)));
    $('chatgpt-model').value = chosen;
    $('chatgpt-model').disabled = local || !ready;
    $('chatgpt-model-hint').textContent = t(local ? 'aiModelUnused' : ready ? 'aiChatgptHint' : 'aiChatgptOff');
    window.localAiPage?.render(); // PROEF local-ai
  }

  // Vraagt op welke modellen het account heeft; dat kost geen tokens.
  async function refresh() {
    window.localAiPage?.refresh(); // PROEF local-ai
    chatgptModels = state.chatgpt.status === 'ready' ? await api.chatgptModels() : [];
    render();
  }

  async function save(changes) {
    state = await api.saveAi(changes);
    renderState();
  }
  for (const input of document.querySelectorAll('[name=ai-help], [name=new-help], [name=anim-help]')) input.onchange = () => save({ aiHelp: input.value });
  $('claude-model').onchange = () => save({ claudeModel: $('claude-model').value });
  $('chatgpt-model').onchange = () => save({ chatgptModel: $('chatgpt-model').value });

  return { render, refresh };
})();
