// De ChatGPT-koppeling op het profiel, met het bijbehorende zwevende bolletje.
const chatgptPage = (() => {
  const widget = $('chatgpt-usage');
  const floating = createFloating({ widget, key: 'chatgpt-widget', place: { x: 0.055, y: 1 } });

  function render() {
    const { status, email, waiting } = state.chatgpt;
    const signedOut = status === 'signedOut';
    const text = waiting ? 'chatgptWaiting' : { signedOut: 'chatgptSignedOut', noPlan: 'chatgptNoPlan', ready: 'chatgptReady' }[status];
    $('chatgpt-status').textContent = t(text, { email });
    $('chatgpt-sign-in').hidden = waiting || status === 'ready';
    // Uitgelogd, maar het vorige account is nog bekend.
    $('chatgpt-other').hidden = waiting || !signedOut || !email;
    $('chatgpt-cancel').hidden = !waiting;
    $('chatgpt-manage').hidden = waiting || status !== 'ready';
    $('chatgpt-sign-out').hidden = waiting || signedOut;
    widget.hidden = status !== 'ready';
    floating.render(t('chatgptUsageTitle'));
  }

  async function signIn(other) {
    $('chatgpt-error').textContent = '';
    state.chatgpt.waiting = true;
    render();
    const result = await api.signInChatgpt(other);
    state = result.state;
    renderState();
    $('chatgpt-error').textContent = result.error ? t(result.error) : '';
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
  });

  return { render };
})();
