// Het tabblad Uploaden (TikTok en YouTube): accounts, video's goedkeuren en de wachtrij. Voegt zichzelf toe aan de navigatie.
(() => {
  Object.assign(STRINGS.en, {
    upTab: 'Upload', upTitle: 'Post to TikTok and YouTube', upIntro: 'Pick a video, check it and approve it. Clipsense fills in the upload page; you click Post yourself.',
    upAccounts: 'Accounts', upPlatform: 'Kind of account', upName: 'Name of the account', upAdd: 'Add account', upLogin: 'Sign in', upForget: 'Remove',
    upLoginHint: 'Sign in opens a normal window of your browser. Sign in there once and close the window. Clipsense never sees your password. Choose Chrome or Edge on your profile.',
    upNoAccounts: 'Add an account first.', upQueue: 'Approved', upVideos: 'Your videos',
    upNoVideos: 'Clips you export and animations you save show up here.',
    upCaption: 'Text with the video', upCaptionHint: 'You can add hashtags too.', upYoutubeHint: 'For YouTube the first line becomes the title and the rest the description.', upTo: 'Post on', upApprove: 'Approve', upCancel: 'Cancel', upRetry: 'Try again', upRemove: 'Remove',
    upStatusQueued: 'Waiting its turn', upStatusUploading: 'Working on it', upStatusWaiting: 'Waiting for you', upStatusDone: 'Posted', upStatusFailed: 'Did not work', upStatusClosed: 'Window closed',
    upOpening: 'Opening the upload page', upFilling: 'Uploading the video and filling in the text',
    upClickPost: 'Check everything in the browser window and click Post', upClickPublish: 'Check everything in the browser window, answer the questions of YouTube and click Publish', upCloseWindow: 'Close the browser window of this account first, then it continues by itself',
    upUnsure: 'Not sure if it was posted. Check your channel before you try again.', upNoBrowser: 'The browser you chose was not found on this PC. Choose another one on your profile.',
    upNoFile: 'The video file is gone.', upChanged: 'The video changed after you looked at it. Open it again and approve the new version.',
    upStillOpen: 'The browser window of this account stayed open. Close it and try again.',
    upNotSignedIn: 'This account is not signed in. Click Sign in, close the window afterwards and try again.',
    upClosedEarly: 'The window was closed before everything was filled in.', upPageChanged: 'The site did not respond as expected. Try again. If it keeps happening, the upload page may have changed.',
    upFailed: 'Something went wrong while filling in the page. Try again.', upNoName: 'Enter a name first.', upNameTaken: 'There already is an account with that name.',
    upNoAccount: 'Choose at least one account.', upTwice: 'This video was already approved for this account. You can find it under Approved.',
    upAccountBusy: 'The browser window of this account is still open. Close it first.', upForgetTitle: 'Remove {name}?', upForgetText: 'This also signs you out on this PC. Nothing changes on TikTok or YouTube itself.',
    upNotify: '{title} is waiting for you',
  });
  Object.assign(STRINGS.nl, {
    upTab: 'Uploaden', upTitle: 'Plaats op TikTok en YouTube', upIntro: 'Kies een video, bekijk hem en keur hem goed. Clipsense vult de uploadpagina in; op Plaatsen klik je zelf.',
    upAccounts: 'Accounts', upPlatform: 'Soort account', upName: 'Naam van het account', upAdd: 'Account toevoegen', upLogin: 'Inloggen', upForget: 'Verwijderen',
    upLoginHint: 'Inloggen opent een gewoon venster van je browser. Log daar één keer in en sluit het venster. Clipsense ziet je wachtwoord nooit. Kies Chrome of Edge op je profiel.',
    upNoAccounts: 'Voeg eerst een account toe.', upQueue: 'Goedgekeurd', upVideos: "Je video's",
    upNoVideos: 'Hier komen de clips die je exporteert en de animaties die je opslaat.',
    upCaption: 'Tekst bij de video', upCaptionHint: 'Hashtags mogen er ook bij.', upYoutubeHint: 'Bij YouTube wordt de eerste regel de titel en de rest de beschrijving.', upTo: 'Plaatsen op', upApprove: 'Goedkeuren', upCancel: 'Annuleren', upRetry: 'Opnieuw', upRemove: 'Weghalen',
    upStatusQueued: 'Wacht op zijn beurt', upStatusUploading: 'Bezig', upStatusWaiting: 'Wacht op jou', upStatusDone: 'Geplaatst', upStatusFailed: 'Niet gelukt', upStatusClosed: 'Venster gesloten',
    upOpening: 'Uploadpagina openen', upFilling: 'Video uploaden en tekst invullen',
    upClickPost: 'Controleer alles in het browservenster en klik op Plaatsen', upClickPublish: 'Controleer alles in het browservenster, beantwoord de vragen van YouTube en klik op Publiceren', upCloseWindow: 'Sluit eerst het browservenster van dit account, dan gaat het vanzelf verder',
    upUnsure: 'Niet zeker of hij geplaatst is. Kijk op je kanaal voordat je het opnieuw probeert.', upNoBrowser: 'De gekozen browser staat niet op deze pc. Kies een andere op je profiel.',
    upNoFile: 'Het videobestand is weg.', upChanged: 'De video is veranderd nadat je hem bekeek. Open hem opnieuw en keur de nieuwe versie goed.',
    upStillOpen: 'Het browservenster van dit account bleef open. Sluit het en probeer het opnieuw.',
    upNotSignedIn: 'Dit account is niet ingelogd. Klik op Inloggen, sluit daarna het venster en probeer het opnieuw.',
    upClosedEarly: 'Het venster werd gesloten voordat alles was ingevuld.', upPageChanged: 'De site reageerde niet zoals verwacht. Probeer het opnieuw. Blijft het misgaan, dan is de uploadpagina misschien aangepast.',
    upFailed: 'Er ging iets mis bij het invullen. Probeer het opnieuw.', upNoName: 'Vul eerst een naam in.', upNameTaken: 'Er is al een account met die naam.',
    upNoAccount: 'Kies minstens één account.', upTwice: 'Deze video is al goedgekeurd voor dit account. Je vindt hem bij Goedgekeurd.',
    upAccountBusy: 'Het browservenster van dit account staat nog open. Sluit het eerst.', upForgetTitle: '{name} verwijderen?', upForgetText: 'Je wordt dan ook uitgelogd op deze pc. Op TikTok of YouTube zelf verandert er niets.',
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

  // Het logo van het platform achter de naam. TikTok volgt de tekstkleur, zodat het in licht en donker werkt.
  const NOTE = 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z';
  const ICONS = {
    // De noot drie keer: cyaan en roze iets verschoven, de bovenste in de tekstkleur.
    tiktok: `<svg viewBox="-1 -1 26 26" aria-hidden="true"><path fill="#25f4ee" transform="translate(-.6 -.6)" d="${NOTE}"/><path fill="#fe2c55" transform="translate(.6 .6)" d="${NOTE}"/><path fill="currentColor" d="${NOTE}"/></svg>`,
    youtube: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="0.5" y="4" width="23" height="16" rx="5" fill="#ff0033"/><path fill="#fff" d="M9.75 8.5v7l6-3.5z"/></svg>',
  };
  const PLATFORM_NAMES = { tiktok: 'TikTok', youtube: 'YouTube' };

  // "Naam" met het logo erachter; het logo heeft een naam voor schermlezers.
  function accountName(name, platform) {
    const kind = platform in ICONS ? platform : 'tiktok';
    const node = element('span', 'account');
    const icon = element('i', `platform ${kind}`);
    icon.innerHTML = ICONS[kind];
    icon.title = PLATFORM_NAMES[kind];
    icon.setAttribute('role', 'img');
    icon.setAttribute('aria-label', PLATFORM_NAMES[kind]);
    node.append(element('span', '', name), icon);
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
  const platformChoice = element('div', 'segments platforms');
  platformChoice.setAttribute('role', 'radiogroup');
  for (const kind of ['tiktok', 'youtube']) {
    const option = element('label');
    const input = Object.assign(element('input'), { type: 'radio', name: 'upload-platform', value: kind, checked: kind === 'tiktok' });
    const face = element('span');
    const icon = element('i', `platform ${kind}`);
    icon.innerHTML = ICONS[kind];
    face.append(icon, PLATFORM_NAMES[kind]);
    option.append(input, face);
    platformChoice.append(option);
  }
  accountForm.append(platformChoice, nameInput, translated('button', 'upAdd'));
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
  const youtubeHint = translated('p', 'upYoutubeHint', 'note');
  form.append(dialogTitle, captionLabel, caption, translated('p', 'upCaptionHint', 'note'), youtubeHint, translated('span', 'upTo', 'legend'), targets, dialogError, actions);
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
    accountList.replaceChildren(...data.accounts.map(({ id, name, platform }) => {
      const row = element('li');
      const buttons = element('div', 'row');
      buttons.append(
        button('upLogin', async () => showAccountError(await api.upload.login(id))),
        button('upForget', () => askForget(id, name)),
      );
      const title = element('b');
      title.append(accountName(name, platform));
      row.append(title, buttons);
      return row;
    }));
    nameInput.placeholder = t('upName');
    nameInput.setAttribute('aria-label', t('upName'));
    platformChoice.setAttribute('aria-label', t('upPlatform'));
    labelAll(accountList);
  }

  function renderQueue() {
    queueTitle.hidden = !data.uploads.length;
    queueList.hidden = !data.uploads.length;
    queueList.replaceChildren(...data.uploads.map(({ id, title, accountName: name, platform, account, status, detail }) => {
      const row = element('li', status);
      const info = element('div', 'info');
      const who = element('small');
      who.append(accountName(name, platform));
      if (detail) who.append(`: ${t(detail)}`);
      info.append(element('b', '', title), who);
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
    const platform = platformChoice.querySelector('input:checked')?.value ?? 'tiktok';
    const error = await api.upload.addAccount(nameInput.value, platform);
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
    targets.replaceChildren(...data.accounts.map(({ id, name, platform }) => {
      const label = element('label');
      const box = Object.assign(element('input'), { type: 'checkbox', value: id, checked: data.accounts.length === 1 });
      box.dataset.platform = platform;
      label.append(box, accountName(name, platform));
      return label;
    }));
    showYoutubeHint();
    dialog.showModal();
  }

  // De uitleg over titel en beschrijving staat er alleen bij als er een YouTube-account aangevinkt is.
  function showYoutubeHint() {
    youtubeHint.hidden = !targets.querySelector('input[data-platform="youtube"]:checked');
  }
  targets.onchange = showYoutubeHint;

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
    else new Notification(t('upNotify', { title: event.title }), { body: `${event.account} (${PLATFORM_NAMES[event.platform] ?? 'TikTok'}): ${t(event.detail)}` });
  });
})();
