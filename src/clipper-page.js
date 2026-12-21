// Het tabblad Clipper: videolijst, nieuwe video, voortgang en editor.
const clipperPage = (() => {
  const clipper = api.clipper;
  const STEPS = { youtube: ['tools', 'info', 'download', 'listen', 'moments'], twitch: ['tools', 'clips', 'download', 'chat', 'listen', 'moments'], file: ['tools', 'listen', 'moments'] };
  // Eigen bestanden hebben geen tekst; dan kijkt Claude bij zware hulp ook naar het beeld.
  const aiSteps = (help, sourceType) => {
    if (help === 'full' || (help === 'heavy' && sourceType === 'file')) return ['look', 'judge'];
    return help === 'light' && sourceType !== 'file' ? ['judge'] : [];
  };
  const SAVE_DELAY_MS = 400;
  const MAX_UNDO = 100;
  const NEW_CLIP_SECONDS = 30;

  let videos = [];
  let queueIds = [];
  let showingQueue = false;
  let openId = null;
  let project = null;
  let selectedId = null;
  let visible = false;
  let undo = [];
  let saveTimer = null;
  let stopAt = null; // De clip waarvan het afspelen aan het einde stopt.
  let exporting = null; // { clipId, percent }
  let exportResult = null; // { projectId, clipId, all, text, file, error }

  const video = $('editor-video');
  const selected = () => project?.clips.find((clip) => clip.id === selectedId);
  const capital = (value) => value[0].toUpperCase() + value.slice(1);
  const checked = (name) => document.querySelector(`[name=${name}]:checked`).value;

  function formatTime(value, decimals = false) {
    const total = decimals ? Math.round(value * 10) / 10 : Math.floor(value);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = (total % 60).toFixed(decimals ? 1 : 0).padStart(decimals ? 4 : 2, '0');
    return `${hours ? `${hours}:${String(minutes).padStart(2, '0')}` : minutes}:${seconds}`;
  }

  function parseTime(value) {
    const parts = value.trim().replace(',', '.').split(':');
    if (parts.length > 3 || !parts.every((part) => /^\d+(\.\d+)?$/.test(part))) return null;
    return parts.reduce((total, part) => total * 60 + Number(part), 0);
  }

  function clipTitle(clip) {
    if (clip.title) return clip.title;
    if (clip.origin === 'local') return t('clipLocal', { time: formatTime(clip.start) });
    return clip.origin === 'loud' ? t('clipLoud', { time: formatTime(clip.start) }) : t('clipUntitled');
  }

  let toastTimer;
  function toast(key) {
    $('toast').textContent = t(key);
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
  }

  // ---------- Videolijst ----------

  const ICONS = {
    lock: 'M7 11V8a5 5 0 0 1 10 0v3M5.5 11h13v9h-13Z',
    more: 'M12 5.5v.01M12 12v.01M12 18.5v.01',
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  const stepText = ({ step, percent }) => t(`step${capital(step)}`) + (percent === null ? '' : `, ${percent}%`);

  function meter(total) {
    const bar = element('i', 'meter');
    bar.append(element('i'));
    bar.firstChild.style.width = `${total}%`;
    return bar;
  }

  // Werkt alleen tekst en balk bij. De lijst opnieuw opbouwen zou een klik halverwege afbreken.
  function showProgress(item) {
    for (const row of document.querySelectorAll(`[data-video="${item.id}"]`)) {
      row.querySelector('small').textContent = videoStatus(item);
      const bar = row.querySelector('.meter > i');
      if (bar) bar.style.width = `${item.progress.total}%`;
    }
    renderQueueButton();
  }

  function videoStatus({ status, error, notice, duration, clipCount, progress }) {
    if (status === 'error') return t(error);
    if (status === 'queued') return t('clipQueued');
    if (notice && !clipCount && status === 'ready') return t(notice);
    if (status === 'working') return progress ? stepText(progress) : t('clipWorking');
    return `${formatTime(duration)}, ${clipCount === 1 ? t('clipCountOne') : t('clipCountSmall', { count: clipCount })}`;
  }

  function thumbnail(item) {
    const thumb = element('span', 'thumb');
    if (item.thumbnail) {
      const image = element('img');
      image.src = item.thumbnail;
      image.alt = '';
      thumb.append(image);
    }
    return thumb;
  }

  function libraryRow(item) {
    const row = element('li');
    const button = element('button', 'video');
    button.type = 'button';
    if (item.id === openId) button.setAttribute('aria-current', 'true');
    const thumb = thumbnail(item);
    const title = element('b', '', item.title);
    title.title = item.title;
    const info = element('span', 'info');
    info.append(title, element('small', item.status === 'error' ? 'error' : '', videoStatus(item)));
    if (item.status === 'working') info.append(meter(item.progress?.total ?? 0));
    row.dataset.video = item.id;
    button.append(thumb, info);
    if (item.locked) {
      const lock = icon('lock');
      lock.classList.add('lock');
      button.append(lock);
    }
    button.onclick = () => openVideo(item.id);
    const more = element('button', 'icon more');
    more.type = 'button';
    more.setAttribute('aria-label', t('clipMenu', item));
    more.setAttribute('aria-haspopup', 'menu');
    more.append(icon('more'));
    more.onclick = () => openMenu(item, more);
    row.append(button, more);
    return row;
  }

  function renderLibrary() {
    const archived = checked('library-view') === 'archived';
    const rows = videos.filter((item) => item.archived === archived).map(libraryRow);
    $('library-list').replaceChildren(...rows);
    $('library-empty').textContent = rows.length ? '' : t(archived ? 'clipArchiveEmpty' : 'clipEmpty');
    renderQueueButton();
  }

  // ---------- Wachtrij ----------

  const queueItems = () => queueIds.map((id) => videos.find((item) => item.id === id)).filter(Boolean);
  const isFinished = ({ status }) => status === 'ready' || status === 'error';
  const queueText = (items) => t('queueSummary', { done: items.filter(isFinished).length, count: items.length });

  function renderQueueButton() {
    const items = queueItems();
    const button = $('library-queue');
    button.hidden = !items.length;
    if (showingQueue) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
    button.querySelector('span').textContent = `${t('queueTitle')}: ${queueText(items)}`;
    const total = items.reduce((sum, item) => sum + (isFinished(item) ? 100 : item.progress?.total ?? 0), 0);
    button.querySelector('.meter > i').style.width = `${total / Math.max(1, items.length)}%`;
  }

  function renderQueue() {
    const items = queueItems();
    $('queue-summary').textContent = items.length ? queueText(items) : t('queueEmpty');
    const waiting = items.filter(({ status }) => status === 'queued');
    $('queue-list').replaceChildren(...items.map((item) => {
      const row = element('li', item.status);
      row.dataset.video = item.id;
      const info = element('div', 'info');
      info.append(element('b', '', item.title), element('small', item.status === 'error' ? 'error' : '', videoStatus(item)));
      if (item.status !== 'error') info.append(meter(item.status === 'ready' ? 100 : item.progress?.total ?? 0));
      const action = (key, run, primary) => {
        const button = element('button', primary ? 'primary' : '', t(key));
        button.type = 'button';
        button.setAttribute('aria-label', `${t(key)}: ${item.title}`);
        button.onclick = run;
        return button;
      };
      row.append(thumbnail(item), info);
      if (item.status === 'queued' && item !== waiting[0]) row.append(action('queueFirst', () => clipper.moveFirst(item.id)));
      if (item.status === 'ready') row.append(action('queueOpen', () => openVideo(item.id), true));
      else if (item.status === 'error') row.append(action('clipRetry', () => clipper.retry(item.id)));
      else row.append(action('clipCancel', () => clipper.cancel(item.id)));
      return row;
    }));
  }

  function showQueue() {
    closeVideo();
    showingQueue = true;
    renderContent();
    renderLibrary();
  }
  $('library-queue').onclick = showQueue;
  $('queue-add').onclick = () => {
    showNew();
    $('clip-links').focus();
  };

  async function refreshList() {
    [videos, queueIds] = await Promise.all([clipper.list(), clipper.queue()]);
    renderLibrary();
    if (showingQueue) renderQueue();
  }

  function openMenu(item, anchor) {
    const menu = $('clip-menu');
    const option = (key, action) => {
      const button = element('button', '', t(key));
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.onclick = () => { menu.hidePopover(); action(); };
      return button;
    };
    const change = async (changes) => {
      await clipper.edit(item.id, changes);
      await refreshList();
    };
    const remove = option('clipDeleteVideo', () => askDelete(item));
    remove.disabled = item.locked;
    menu.replaceChildren(
      option(item.locked ? 'clipUnlock' : 'clipLock', () => change({ locked: !item.locked })),
      option(item.archived ? 'clipFromArchive' : 'clipToArchive', () => change({ archived: !item.archived })),
      remove,
    );
    if (item.locked) menu.append(element('p', 'note', t('clipLocked')));
    menu.showPopover();
    const box = anchor.getBoundingClientRect();
    menu.style.left = `${Math.min(box.left, innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${Math.min(box.bottom + 4, innerHeight - menu.offsetHeight - 8)}px`;
    menu.querySelector('button').focus();
  }
  $('clip-menu').addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const buttons = [...$('clip-menu').querySelectorAll('button:not(:disabled)')];
    buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length].focus();
  });

  function askDelete(item) {
    const dialog = $('delete-dialog');
    $('delete-title').textContent = t('clipDeleteTitle', item);
    dialog.returnValue = '';
    dialog.onclose = async () => {
      if (dialog.returnValue !== 'delete') return;
      const wasOpen = openId === item.id;
      if (wasOpen) {
        await saveNow();
        // Windows verwijdert geen bestand dat nog wordt afgespeeld.
        unloadVideo();
      }
      const error = await clipper.remove(item.id);
      if (error) toast(error);
      if (wasOpen) {
        if (error) await openVideo(item.id);
        else showNew();
      }
      await refreshList();
    };
    dialog.showModal();
  }

  // ---------- Openen en nieuwe video ----------

  function unloadVideo() {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  function closeVideo() {
    saveNow();
    unloadVideo();
    openId = null;
    project = null;
    showingQueue = false;
  }

  function showNew() {
    closeVideo();
    renderContent();
    renderLibrary();
  }

  async function openVideo(id) {
    await saveNow();
    const opened = await clipper.open(id);
    if (openId !== id) {
      undo = [];
      selectedId = null;
    }
    openId = id;
    showingQueue = false;
    useProject(opened);
    await refreshList();
  }

  // Geeft een clip zonder kleur de kleur die het minst gebruikt is.
  function colorClips() {
    const used = CLIP_COLORS.map((_color, i) => project.clips.filter((clip) => clip.color === i).length);
    for (const clip of project.clips) {
      if (clip.color !== null) continue;
      clip.color = used.indexOf(Math.min(...used));
      used[clip.color] += 1;
    }
  }

  function useProject(next) {
    project = next;
    colorClips();
    if (!selected()) selectedId = project.clips[0]?.id ?? null;
    const editing = isEditing();
    if (!editing) unloadVideo();
    else if (video.src !== project.video) {
      $('preview-error').hidden = true;
      video.src = project.video;
      video.currentTime = selected()?.start ?? 0;
    }
    renderContent();
    if (editing) {
      timeline.setData({
        duration: project.duration, waveform: project.waveform ?? [], heatmap: project.heatmap, clips: project.clips, selected: selectedId,
      });
      timeline.fit();
    }
  }

  // Is het videobestand weg, dan toont de voortgangspagina hoe je dat herstelt.
  const isEditing = () => Boolean(project?.status === 'ready' && project.video);

  function renderContent() {
    $('clip-new').hidden = Boolean(project) || showingQueue;
    $('clip-queue').hidden = !showingQueue;
    if (showingQueue) renderQueue();
    $('clip-progress').hidden = !project || isEditing();
    $('clip-editor').hidden = !isEditing();
    if (isEditing()) renderEditor();
    else if (project) renderProgress();
  }

  function renderProgress() {
    const { status, error, progress, sourceType, mode } = project;
    const failed = status === 'error' || status === 'ready';
    $('clip-progress').querySelector('h1').textContent = project.title;
    $('progress-text').textContent = failed ? t(error ?? (sourceType === 'file' ? 'clipFileMissing' : 'clipDownloadMissing')) : status === 'queued' ? t('clipQueued') : '';
    $('progress-text').classList.toggle('error', failed);
    $('progress-retry').hidden = !failed;
    $('progress-cancel').hidden = failed;
    $('progress-steps').hidden = failed || status === 'queued';
    $('progress-meter').hidden = failed || status === 'queued';
    $('progress-meter').firstChild.style.width = `${progress?.total ?? 0}%`;
    const steps = [...STEPS[sourceType], ...aiSteps(mode, sourceType)];
    const now = steps.indexOf(progress?.step);
    $('progress-steps').replaceChildren(...steps.map((step, i) => {
      const item = element('li', i < now ? 'done' : i === now ? 'now' : '');
      if (i === now) item.setAttribute('aria-current', 'step');
      item.append(element('span', '', t(`step${capital(step)}`)));
      if (i === now && progress.percent !== null) item.append(element('b', '', `${progress.percent}%`));
      return item;
    }));
  }

  async function add(action) {
    const { error, ids } = await action({ format: checked('new-format'), length: checked('new-length') });
    $('clip-form-error').textContent = error ? t(error) : '';
    if (!ids.length) return;
    $('clip-links').value = '';
    document.querySelector('[name=library-view][value=active]').checked = true;
    // Eén video opent meteen; bij meer, of als er al werk ligt, laat de wachtrij het overzicht zien.
    await refreshList();
    if (ids.length > 1 || queueItems().filter((item) => !isFinished(item)).length > 1) showQueue();
    else await openVideo(ids[0]);
  }
  $('clip-form').onsubmit = (event) => {
    event.preventDefault();
    add((options) => clipper.addLinks($('clip-links').value, options));
  };
  $('clip-links').onkeydown = (event) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    $('clip-form').requestSubmit();
  };
  $('clip-links').oninput = () => { $('clip-form-error').textContent = ''; };
  $('clip-file').onclick = () => add((options) => clipper.addFile(options));
  $('library-new').onclick = () => {
    showNew();
    $('clip-links').focus();
  };
  for (const input of document.querySelectorAll('[name=library-view]')) input.onchange = renderLibrary;
  $('progress-retry').onclick = () => clipper.retry(openId);
  $('progress-cancel').onclick = () => clipper.cancel(openId);

  // ---------- Bewerken ----------

  // Bewaart de stand van voor een wijziging. Typen in één veld telt als één stap.
  let lastEdit = null;
  function remember(kind = null) {
    if (kind && kind === lastEdit) return;
    lastEdit = kind;
    undo.push(JSON.stringify({ clips: project.clips, format: project.format, selectedId }));
    if (undo.length > MAX_UNDO) undo.shift();
  }

  function undoLast() {
    if (!undo.length || exporting) return;
    const last = JSON.parse(undo.pop());
    lastEdit = null;
    shownClip = null;
    project.clips = last.clips;
    project.format = last.format;
    selectedId = last.selectedId;
    edited();
    timeline.fit();
  }

  function edited() {
    timeline.setData({ clips: project.clips, selected: selectedId });
    renderEditor();
    scheduleSave();
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
  }

  async function saveNow() {
    if (saveTimer === null) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    const { id, clips, format } = project;
    await clipper.edit(id, { clips, format });
    const item = videos.find((other) => other.id === id);
    if (item && item.clipCount !== clips.length) {
      item.clipCount = clips.length;
      renderLibrary();
    }
  }
  window.addEventListener('beforeunload', saveNow);

  function selectClip(id, seek = true) {
    if (id === selectedId && !seek) return;
    selectedId = id;
    lastEdit = null;
    timeline.setData({ selected: id });
    timeline.fit();
    if (seek) seekTo(selected().start);
    renderEditor();
  }

  // Wat je aan het typen bent niet overschrijven, behalve als er een andere clip in beeld komt.
  let shownClip = null;
  function setField(id, value) {
    if (shownClip !== selectedId || document.activeElement !== $(id)) $(id).value = value;
  }

  // Een sterk begin en een sterke clou wegen het zwaarst.
  const scoreOf = ({ score: { hook, payoff, clear } }) => Math.round((hook * 0.35 + payoff * 0.35 + clear * 0.3) * 10);

  function renderGrades({ score, color }) {
    $('clip-score').style.setProperty('--tone', CLIP_COLORS[color]);
    $('clip-score').replaceChildren(...(score ? [['gradeHook', score.hook], ['gradePayoff', score.payoff], ['gradeClear', score.clear]] : []).map(([key, value]) => {
      const row = element('div');
      row.append(element('dt', '', t(key)), element('dd', '', String(value)), meter(value * 10));
      return row;
    }));
  }

  function renderClipList() {
    const hadFocus = $('clip-list').contains(document.activeElement);
    $('clip-list').replaceChildren(...project.clips.map((clip) => {
      const button = element('button');
      button.type = 'button';
      if (clip.id === selectedId) button.setAttribute('aria-current', 'true');
      button.style.setProperty('--tone', CLIP_COLORS[clip.color]);
      const badge = element('span', 'badge', clip.score ? String(scoreOf(clip)) : '');
      if (clip.score) badge.setAttribute('aria-label', t('clipScore', { score: scoreOf(clip) }));
      const info = element('span', 'info');
      info.append(element('b', '', clipTitle(clip)), element('small', '', `${formatTime(clip.start)}, ${Math.round(clip.end - clip.start)} sec`));
      button.append(badge, info);
      button.onclick = () => selectClip(clip.id);
      const row = element('li');
      row.append(button);
      return row;
    }));
    if (hadFocus) $('clip-list').querySelector('[aria-current]')?.focus();
  }

  function renderEditor() {
    const clip = selected();
    $('editor-title').textContent = project.title;
    for (const input of document.querySelectorAll('[name=edit-format]')) input.checked = input.value === project.format;
    $('editor-undo').disabled = !undo.length || Boolean(exporting);
    $('export-all').disabled = !project.clips.length || Boolean(exporting);
    $('search-again').disabled = Boolean(exporting);
    $('clips-title').textContent = t('clipCount', { count: project.clips.length });
    $('editor-notice').textContent = project.notice ? t(project.notice) : '';
    for (const [id, key] of [['zoom-in', 'clipZoomIn'], ['zoom-out', 'clipZoomOut'], ['handle-start', 'clipStart'], ['handle-end', 'clipEnd']]) {
      $(id).setAttribute('aria-label', t(key));
    }
    for (const id of ['set-start', 'set-end']) $(id).disabled = !clip;
    renderClipList();
    $('inspector').hidden = !clip;
    if (clip) {
      setField('clip-title', clip.title);
      $('clip-title').placeholder = clipTitle(clip);
      $('clip-reason').textContent = clip.origin === 'loud' ? t('clipLoudReason') : clip.reason;
      renderGrades(clip);
      setField('clip-start', formatTime(clip.start, true));
      setField('clip-end', formatTime(clip.end, true));
      setField('clip-text', clip.text);
      shownClip = clip.id;
      $('clip-text-position').value = clip.textPosition;
      $('clip-fit').value = clip.fit;
      $('clip-focus').value = clip.focus;
      $('clip-focus-field').hidden = clip.fit === 'blur' || project.format === '16:9';
    }
    renderExport();
    renderTime();
    drawPreview();
  }

  function editClip(changes, kind) {
    remember(kind && `${selectedId}:${kind}`);
    Object.assign(selected(), changes);
    edited();
  }
  $('clip-title').oninput = () => editClip({ title: $('clip-title').value }, 'title');
  $('clip-text').oninput = () => editClip({ text: $('clip-text').value }, 'text');
  $('clip-text-position').onchange = () => editClip({ textPosition: $('clip-text-position').value });
  $('clip-fit').onchange = () => editClip({ fit: $('clip-fit').value });
  $('clip-focus').oninput = () => editClip({ focus: Number($('clip-focus').value) }, 'focus');
  for (const input of $('inspector').querySelectorAll('input')) input.addEventListener('change', () => { lastEdit = null; });

  function changeTime(side, value) {
    remember();
    timeline.change(side, value);
  }
  for (const side of ['start', 'end']) {
    const field = $(`clip-${side}`);
    field.onchange = () => {
      const value = parseTime(field.value);
      if (value !== null) changeTime(side, value);
      field.value = formatTime(selected()[side], true);
    };
    field.onkeydown = (event) => { if (event.key === 'Enter') field.blur(); };
  }

  function addClip() {
    if (exporting) return;
    remember();
    const start = Math.max(0, Math.min(video.currentTime, project.duration - NEW_CLIP_SECONDS));
    const clip = {
      id: crypto.randomUUID(), start, end: Math.min(project.duration, start + NEW_CLIP_SECONDS),
      title: '', reason: '', origin: 'user', fit: selected()?.fit ?? 'fill', focus: 0.5, text: '', textPosition: 'top', color: null,
    };
    project.clips.push(clip);
    colorClips();
    selectedId = clip.id;
    edited();
    timeline.fit();
    $('clip-list').lastElementChild.scrollIntoView({ block: 'nearest' });
  }

  function deleteClip() {
    if (!selected() || exporting) return;
    remember();
    const index = project.clips.indexOf(selected());
    project.clips.splice(index, 1);
    selectedId = (project.clips[index] ?? project.clips[index - 1])?.id ?? null;
    edited();
    timeline.fit();
    if (selected()) seekTo(selected().start);
  }

  const timeline = createClipTimeline({
    overview: $('overview'), track: $('detail'), detail: $('detail').querySelector('canvas'),
    range: $('range'), handles: { start: $('handle-start'), end: $('handle-end') },
    onSeek: (time) => seekTo(time),
    onSelect: (id) => selectClip(id, false),
    onEditStart: () => remember(),
    // Laat tijdens het verslepen meteen het beeld op het nieuwe begin of einde zien.
    onEdit: (side) => {
      const clip = selected();
      seekTo(side === 'end' ? Math.max(clip.start, clip.end - 0.05) : clip.start);
      renderEditor();
      scheduleSave();
    },
  });

  // ---------- Afspelen ----------

  function drawPreview() {
    if (isEditing()) drawClipFrame($('preview-canvas'), video, project.format, selected());
  }

  function renderTime() {
    $('editor-time').textContent = `${formatTime(video.currentTime, true)} / ${formatTime(project.duration)}`;
  }

  function showTime() {
    timeline.setTime(video.currentTime, !video.paused);
    renderTime();
    drawPreview();
  }

  function seekTo(time) {
    video.currentTime = Math.min(Math.max(0, time), project.duration);
    stopAt = null;
    showTime();
  }

  function togglePlay() {
    if (!video.paused) {
      video.pause();
      return;
    }
    const clip = selected();
    // Aan het einde van de clip begint hij opnieuw; daarbuiten speelt de video gewoon door.
    if (clip && Math.abs(video.currentTime - clip.end) < 0.15) video.currentTime = clip.start;
    const time = video.currentTime;
    stopAt = clip && time >= clip.start - 0.15 && time < clip.end ? clip.id : null;
    video.play().catch(() => {});
  }

  function whilePlaying() {
    if (video.paused || !isEditing()) return;
    const clip = stopAt && project.clips.find((item) => item.id === stopAt);
    if (clip && video.currentTime >= clip.end) {
      video.pause();
      video.currentTime = clip.end;
    }
    showTime();
    requestAnimationFrame(whilePlaying);
  }

  function renderPlay() {
    $('play').classList.toggle('playing', !video.paused);
    $('play').setAttribute('aria-label', t(video.paused ? 'clipPlay' : 'clipPause'));
  }
  video.onplay = () => { renderPlay(); whilePlaying(); };
  video.onpause = renderPlay;
  video.onloadeddata = drawPreview;
  video.onseeked = () => { if (isEditing()) showTime(); };
  video.onerror = () => { if (video.getAttribute('src')) $('preview-error').hidden = false; };

  $('play').onclick = togglePlay;
  $('set-start').onclick = () => changeTime('start', video.currentTime);
  $('set-end').onclick = () => changeTime('end', video.currentTime);
  $('add-clip').onclick = addClip;
  $('editor-undo').onclick = undoLast;
  $('zoom-in').onclick = () => timeline.zoom(0.6);
  $('zoom-out').onclick = () => timeline.zoom(1.6);
  for (const input of document.querySelectorAll('[name=edit-format]')) {
    input.onchange = () => {
      remember();
      project.format = input.value;
      edited();
    };
  }
  $('search-again').onclick = async () => {
    await saveNow();
    undo = [];
    await clipper.searchAgain(openId);
  };

  document.addEventListener('keydown', (event) => {
    if (!visible || !isEditing() || $('delete-dialog').open || event.altKey) return;
    if (event.target.closest('input:not([type=radio]), textarea, select, #clip-menu')) return;
    const onRadio = event.target.type === 'radio';
    const step = event.shiftKey ? 5 : 1;
    const actions = event.ctrlKey ? { z: undoLast } : {
      ' ': event.target.closest('button') || onRadio ? null : togglePlay,
      i: selected() && (() => changeTime('start', video.currentTime)),
      o: selected() && (() => changeTime('end', video.currentTime)),
      delete: deleteClip,
      arrowleft: onRadio ? null : () => seekTo(video.currentTime - step),
      arrowright: onRadio ? null : () => seekTo(video.currentTime + step),
    };
    const action = actions[event.key.toLowerCase()];
    if (!action) return;
    event.preventDefault();
    action();
  });

  // ---------- Exporteren ----------

  function renderExport() {
    $('clip-export').textContent = exporting ? t('clipExporting', exporting) : t('clipExport');
    $('clip-export').disabled = Boolean(exporting);
    $('clip-delete').textContent = t(exporting ? 'clipCancel' : 'clipDelete');
    const mine = exportResult?.projectId === openId && (exportResult.all || exportResult.clipId === selectedId);
    const result = mine ? exportResult : null;
    $('export-status').textContent = result?.text ?? '';
    $('export-status').classList.toggle('error', Boolean(result?.error));
    $('export-show').hidden = !result?.file;
  }

  async function exportClips(clips, all) {
    await saveNow();
    const { id, format } = project;
    let file = null;
    let error = null;
    let count = 0;
    exportResult = null;
    for (const clip of clips) {
      exporting = { clipId: clip.id, percent: 0 };
      if (isEditing()) renderEditor();
      const result = await clipper.exportClip(id, clip.id, await clipTextImage(format, clip));
      error = result.error;
      if (error) break;
      file = result.file;
      count += 1;
    }
    exporting = null;
    const text = error ? t(error) : all ? t('clipExportedAll', { count }) : t('clipExported');
    exportResult = { projectId: id, clipId: clips.at(-1).id, all, file, error, text };
    if (isEditing()) renderEditor();
  }
  $('clip-export').onclick = () => exportClips([selected()], false);
  $('export-all').onclick = () => exportClips([...project.clips], true);
  $('clip-delete').onclick = () => (exporting ? clipper.cancelExport() : deleteClip());
  $('export-show').onclick = () => clipper.showFile(exportResult.file);

  // ---------- Meldingen van de verwerking ----------

  clipper.onEvent(async (event) => {
    if (event.type === 'export') {
      if (exporting?.clipId !== event.clipId) return;
      exporting.percent = event.percent;
      renderExport();
    } else if (event.type === 'progress') {
      const item = videos.find((other) => other.id === event.id);
      if (item?.status === 'working') {
        item.progress = event.progress;
        showProgress(item);
      }
      if (event.id !== openId || !project || isEditing()) return;
      project.progress = event.progress;
      renderProgress();
    } else if (event.type === 'done') {
      if (document.hasFocus()) return;
      const body = t(event.failed ? 'queueDoneFailed' : 'queueDone', event);
      new Notification(t('queueDoneTitle'), { body }).onclick = () => window.focus();
    } else {
      await refreshList();
      if (event.id !== openId) return;
      const next = await clipper.read(event.id);
      if (event.id === openId) useProject(next);
    }
  });

  return {
    showNew,
    render() {
      renderLibrary();
      renderPlay();
      renderContent();
    },
    setVisible(value) {
      visible = value;
      if (value) refreshList();
      else {
        video.pause();
        saveNow();
      }
    },
  };
})();

start();
