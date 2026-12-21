// Het tabblad Uploaden: accounts, video's goedkeuren en de wachtrij. Voegt zichzelf toe aan de navigatie.
(() => {
  Object.assign(STRINGS.en, {
    upTab: 'Upload', upTitle: 'Post to TikTok', upIntro: 'Pick a video, check it and approve it. Clipsense fills in the upload page; you click Post yourself.',
    upAccounts: 'TikTok accounts', upName: 'Name of the account', upAdd: 'Add account', upLogin: 'Sign in', upForget: 'Remove',
    upLoginHint: 'Sign in opens a normal window of your browser. Sign in there once and close the window. Clipsense never sees your password. Choose Chrome or Edge on your profile.',
    upNoAccounts: 'Add a TikTok account first.', upQueue: 'Approved', upVideos: 'Your videos',
    upNoVideos: 'Clips you export and animations you save show up here.',
    upCaption: 'Text with the video', upCaptionHint: 'You can add hashtags too.', upTo: 'Post on', upApprove: 'Approve', upCancel: 'Cancel', upRetry: 'Try again', upRemove: 'Remove',
    upStatusQueued: 'Waiting its turn', upStatusUploading: 'Working on it', upStatusWaiting: 'Waiting for you', upStatusDone: 'Posted', upStatusFailed: 'Did not work', upStatusClosed: 'Window closed',
    upOpening: 'Opening TikTok', upFilling: 'Uploading the video and filling in the text',
    upClickPost: 'Check everything in the browser window and click Post', upCloseWindow: 'Close the browser window of this account first, then it continues by itself',
    upUnsure: 'Not sure if it was posted. Check on TikTok before you try again.', upNoBrowser: 'The browser you chose was not found on this PC. Choose another one on your profile.',
    upNoFile: 'The video file is gone.', upChanged: 'The video changed after you looked at it. Open it again and approve the new version.',
    upStillOpen: 'The browser window of this account stayed open. Close it and try again.',
    upNotSignedIn: 'This account is not signed in. Click Sign in, close the window afterwards and try again.',
    upClosedEarly: 'The window was closed before everything was filled in.', upPageChanged: 'TikTok did not respond as expected. Try again. If it keeps happening, TikTok may have changed the upload page.',
    upFailed: 'Something went wrong while filling in the page. Try again.', upNoName: 'Enter a name first.', upNameTaken: 'There already is an account with that name.',
    upNoAccount: 'Choose at least one account.', upTwice: 'This video was already approved for this account. You can find it under Approved.',
    upAccountBusy: 'The browser window of this account is still open. Close it first.', upForgetTitle: 'Remove {name}?', upForgetText: 'This also signs you out on this PC. Nothing changes on TikTok itself.',
    upNotify: '{title} is waiting for you',
  });
  Object.assign(STRINGS.nl, {
    upTab: 'Uploaden', upTitle: 'Plaats op TikTok', upIntro: 'Kies een video, bekijk hem en keur hem goed. Clipsense vult de uploadpagina in; op Plaatsen klik je zelf.',
    upAccounts: 'TikTok-accounts', upName: 'Naam van het account', upAdd: 'Account toevoegen', upLogin: 'Inloggen', upForget: 'Verwijderen',
    upLoginHint: 'Inloggen opent een gewoon venster van je browser. Log daar één keer in en sluit het venster. Clipsense ziet je wachtwoord nooit. Kies Chrome of Edge op je profiel.',
    upNoAccounts: 'Voeg eerst een TikTok-account toe.', upQueue: 'Goedgekeurd', upVideos: "Je video's",
    upNoVideos: 'Hier komen de clips die je exporteert en de animaties die je opslaat.',
    upCaption: 'Tekst bij de video', upCaptionHint: 'Hashtags mogen er ook bij.', upTo: 'Plaatsen op', upApprove: 'Goedkeuren', upCancel: 'Annuleren', upRetry: 'Opnieuw', upRemove: 'Weghalen',
    upStatusQueued: 'Wacht op zijn beurt', upStatusUploading: 'Bezig', upStatusWaiting: 'Wacht op jou', upStatusDone: 'Geplaatst', upStatusFailed: 'Niet gelukt', upStatusClosed: 'Venster gesloten',
    upOpening: 'TikTok openen', upFilling: 'Video uploaden en tekst invullen',
    upClickPost: 'Controleer alles in het browservenster en klik op Plaatsen', upCloseWindow: 'Sluit eerst het browservenster van dit account, dan gaat het vanzelf verder',
    upUnsure: 'Niet zeker of hij geplaatst is. Kijk op TikTok voordat je het opnieuw probeert.', upNoBrowser: 'De gekozen browser staat niet op deze pc. Kies een andere op je profiel.',
    upNoFile: 'Het videobestand is weg.', upChanged: 'De video is veranderd nadat je hem bekeek. Open hem opnieuw en keur de nieuwe versie goed.',
    upStillOpen: 'Het browservenster van dit account bleef open. Sluit het en probeer het opnieuw.',
    upNotSignedIn: 'Dit account is niet ingelogd. Klik op Inloggen, sluit daarna het venster en probeer het opnieuw.',
    upClosedEarly: 'Het venster werd gesloten voordat alles was ingevuld.', upPageChanged: 'TikTok reageerde niet zoals verwacht. Probeer het opnieuw. Blijft het misgaan, dan heeft TikTok de uploadpagina misschien aangepast.',
    upFailed: 'Er ging iets mis bij het invullen. Probeer het opnieuw.', upNoName: 'Vul eerst een naam in.', upNameTaken: 'Er is al een account met die naam.',
    upNoAccount: 'Kies minstens één account.', upTwice: 'Deze video is al goedgekeurd voor dit account. Je vindt hem bij Goedgekeurd.',
    upAccountBusy: 'Het browservenster van dit account staat nog open. Sluit het eerst.', upForgetTitle: '{name} verwijderen?', upForgetText: 'Je wordt dan ook uitgelogd op deze pc. Op TikTok zelf verandert er niets.',
    upNotify: '{title} wacht op je',
  });

  const style = element('link');
  Object.assign(style, { rel: 'stylesheet', href: 'upload/upload.css' });
  document.head.append(style);

  // Een element met een tekst die renderer.js vertaalt.
  function translated(tag, key, className) {
    const node = element(tag, className);
    node.dataset.t = key;
    return node;
  }

  function button(key, action, className) {
    const node = translated('button', key, className);
    node.type = 'button';
    node.onclick = action;
    return node;
  }

  // ---------- Opbouw ----------

  // Nog niet getest met een echt TikTok-account, dus net als Animaties met BETA erbij.
  const tab = element('button', 'tab');
  tab.type = 'button';
  tab.id = 'nav-upload';
  tab.onclick = () => { showPage('upload'); refresh(); };
  tab.append(translated('span', 'upTab'), ' ', element('span', 'beta', 'BETA'));
  $('nav-animator').after(tab);
  PAGES.push('upload');

  const page = element('main');
  page.id = 'upload';
  page.hidden = true;
  $('profile').before(page);

  const side = element('aside');
  const accountList = element('ul');
  const accountForm = element('form');
  const nameInput = Object.assign(element('input'), { type: 'text', maxLength: 40, autocomplete: 'off', spellcheck: false });
  const accountError = element('p', 'note error');
  accountError.setAttribute('role', 'alert');
  accountForm.append(nameInput, translated('button', 'upAdd'));
  side.append(translated('h2', 'upAccounts'), accountList, accountForm, accountError, translated('p', 'upLoginHint', 'note'));

  const content = element('section');
  const header = element('header');
  header.append(translated('h1', 'upTitle', 'display'), translated('p', 'upIntro'));
  const queueTitle = translated('h2', 'upQueue');
  const queueList = element('ul');
  queueList.id = 'upload-queue';
  const videoGrid = element('ul');
  videoGrid.id = 'upload-videos';
  const noVideos = translated('p', 'upNoVideos', 'note');
  content.append(header, queueTitle, queueList, translated('h2', 'upVideos'), noVideos, videoGrid);
  page.append(side, content);

  const dialog = element('dialog');
  dialog.id = 'upload-dialog';
  const player = Object.assign(element('video'), { controls: true });
  const form = element('form');
  const dialogTitle = element('h2');
  const caption = Object.assign(element('textarea'), { id: 'upload-caption', rows: 5, maxLength: 2200 });
  const captionLabel = translated('label', 'upCaption', 'legend');
  captionLabel.htmlFor = caption.id;
  const targets = element('div');
  const dialogError = element('p', 'note error');
  dialogError.setAttribute('role', 'alert');
  const actions = element('div', 'row');
  actions.append(button('upCancel', () => dialog.close()), translated('button', 'upApprove', 'primary'));
  form.append(dialogTitle, captionLabel, caption, translated('p', 'upCaptionHint', 'note'), translated('span', 'upTo', 'legend'), targets, dialogError, actions);
  dialog.append(player, form);

  const forget = element('dialog');
  const forgetTitle = element('h2');
  const forgetActions = element('div', 'row');
  forgetActions.append(button('upCancel', () => forget.close()), button('upForget', () => forget.close('remove'), 'danger'));
  forget.append(forgetTitle, translated('p', 'upForgetText'), forgetActions);
  document.body.append(dialog, forget);

  // ---------- Weergave ----------

  let data = { accounts: [], uploads: [] };
  let videos = [];
  let approving = null;

  function labelAll(root) {
    for (const node of root.querySelectorAll('[data-t]')) node.textContent = t(node.dataset.t);
  }

  function renderAccounts() {
    accountList.replaceChildren(...data.accounts.map(({ id, name }) => {
      const row = element('li');
      const buttons = element('div', 'row');
      buttons.append(
        button('upLogin', async () => showAccountError(await api.upload.login(id))),
        button('upForget', () => askForget(id, name)),
      );
      row.append(element('b', '', name), buttons);
      return row;
    }));
    nameInput.placeholder = t('upName');
    nameInput.setAttribute('aria-label', t('upName'));
    labelAll(accountList);
  }

  function renderQueue() {
    queueTitle.hidden = !data.uploads.length;
    queueList.hidden = !data.uploads.length;
    queueList.replaceChildren(...data.uploads.map(({ id, title, accountName, account, status, detail }) => {
      const row = element('li', status);
      const info = element('div', 'info');
      info.append(element('b', '', title), element('small', '', detail ? `${accountName}: ${t(detail)}` : accountName));
      row.append(element('span', 'pill', t(`upStatus${status[0].toUpperCase()}${status.slice(1)}`)), info);
      // Een veranderde video moet opnieuw bekeken en goedgekeurd worden.
      const again = ['failed', 'closed'].includes(status) && detail !== 'upChanged' && data.accounts.some((item) => item.id === account);
      if (again) row.append(button('upRetry', () => api.upload.retry(id)));
      if (!['uploading', 'waiting'].includes(status)) row.append(button('upRemove', () => api.upload.remove(id)));
      return row;
    }));
    labelAll(queueList);
  }

  function renderVideos() {
    noVideos.hidden = videos.length > 0;
    videoGrid.replaceChildren(...videos.map((item) => {
      const tile = element('button');
      tile.type = 'button';
      const preview = Object.assign(element('video'), { src: `${item.url}#t=1`, preload: 'metadata', muted: true });
      const title = element('b', '', item.title);
      title.title = item.title;
      tile.append(preview, title, element('small', '', item.folder));
      tile.onclick = () => openDialog(item);
      const row = element('li');
      row.append(tile);
      return row;
    }));
  }

  async function refreshData() {
    data = await api.upload.state();
    renderAccounts();
    renderQueue();
  }

  async function refresh() {
    labelAll(page);
    [videos] = await Promise.all([api.upload.videos(), refreshData()]);
    renderVideos();
  }

  // ---------- Acties ----------

  function showAccountError(error) {
    accountError.textContent = error ? t(error) : '';
  }

  accountForm.onsubmit = async (event) => {
    event.preventDefault();
    const error = await api.upload.addAccount(nameInput.value);
    showAccountError(error);
    if (!error) nameInput.value = '';
  };

  function askForget(id, name) {
    labelAll(forget);
    forgetTitle.textContent = t('upForgetTitle', { name });
    forget.returnValue = '';
    forget.onclose = async () => {
      if (forget.returnValue === 'remove') showAccountError(await api.upload.removeAccount(id));
    };
    forget.showModal();
  }

  function openDialog(item) {
    approving = item;
    labelAll(dialog);
    dialogTitle.textContent = item.title;
    dialogError.textContent = data.accounts.length ? '' : t('upNoAccounts');
    caption.value = item.title;
    player.src = item.url;
    targets.replaceChildren(...data.accounts.map(({ id, name }) => {
      const label = element('label');
      label.append(Object.assign(element('input'), { type: 'checkbox', value: id, checked: data.accounts.length === 1 }), element('span', '', name));
      return label;
    }));
    dialog.showModal();
  }

  dialog.onclose = () => {
    player.removeAttribute('src');
    player.load();
  };

  form.onsubmit = async (event) => {
    event.preventDefault();
    const accounts = [...targets.querySelectorAll('input:checked')].map(({ value }) => value);
    const error = await api.upload.approve({ file: approving.file, at: approving.at, caption: caption.value, accounts });
    dialogError.textContent = error ? t(error) : '';
    if (!error) dialog.close();
    if (error === 'upChanged' || error === 'upNoFile') refresh();
  };

  api.upload.onEvent((event) => {
    if (event.type === 'changed') refreshData();
    else new Notification(t('upNotify', { title: event.title }), { body: `${event.account}: ${t(event.detail)}` });
  });
})();
