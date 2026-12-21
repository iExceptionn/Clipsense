// De ChatGPT-koppeling op het profiel, met het bijbehorende zwevende bolletje.
const chatgptPage = (() => {
  const widget = $('chatgpt-usage');
  const item = floating.add({ widget });

  function render() {
    const { status, email, known, waiting } = state.chatgpt;
    const signedOut = status === 'signedOut';
    const text = waiting ? 'chatgptWaiting' : { signedOut: 'chatgptSignedOut', noPlan: 'chatgptNoPlan', ready: 'chatgptReady' }[status];
    renderPill('chatgpt-pill', waiting ? 'busy' : status === 'ready' ? 'on' : 'off');
    $('chatgpt-status').textContent = t(text, { email });
    $('chatgpt-sign-in').hidden = waiting || status === 'ready';
    // Uitgelogd, maar het vorige account is nog bekend.
    $('chatgpt-other').hidden = waiting || !signedOut || !known;
    $('chatgpt-cancel').hidden = !waiting;
    $('chatgpt-manage').hidden = waiting || status !== 'ready';
    $('chatgpt-sign-out').hidden = waiting || signedOut;
    widget.hidden = status !== 'ready';
    item.render(t('chatgptUsageTitle'));
  }

  async function signIn(other) {
    $('chatgpt-error').textContent = '';
    state.chatgpt.waiting = true;
    render();
    const result = await api.signInChatgpt(other);
    state = result.state;
    renderState();
    const detail = result.error === 'chatgptFailed' && result.detail ? ` (${result.detail})` : '';
    $('chatgpt-error').textContent = result.error ? t(result.error) + detail : '';
    aiSettings.refresh();
    if (result.firstTime) $('chatgpt-welcome').showModal();
  }

  $('chatgpt-sign-in').onclick = () => signIn(false);
  $('chatgpt-other').onclick = () => signIn(true);
  $('chatgpt-cancel').onclick = () => api.cancelChatgpt();
  $('chatgpt-sign-out').onclick = async () => {
    $('chatgpt-error').textContent = '';
    $('chatgpt-sign-out').disabled = true;
    const result = await api.signOutChatgpt();
    $('chatgpt-sign-out').disabled = false;
    state = result.state;
    renderState();
    $('chatgpt-error').textContent = result.error ? t(result.error) : '';
  };
  for (const button of document.querySelectorAll('.manage-usage')) button.onclick = () => api.openChatgptUsage();
  api.onChatgptState((chatgpt) => {
    if (!state) return;
    state.chatgpt = chatgpt;
    render();
    animatorPage.render();
    aiSettings.render();
  });

  return { render };
})();
