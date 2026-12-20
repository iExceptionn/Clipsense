// De zwevende bolletjes: één stapel die je als geheel versleept en die op elke pagina in beeld blijft.
// Klapt er een open, dan schuift de ander opzij.
const floating = (() => {
  const stack = $('floating');
  const STORAGE_KEY = 'usage-widget';
  // Pas na deze afstand is het slepen in plaats van klikken.
  const DRAG_PX = 5;
  const KEY_STEP = 0.05;

  const clamp = (value) => Math.min(1, Math.max(0, value));

  // x en y zijn een deel van de vrije ruimte, van 0 tot 1, zodat de stapel bij elk vensterformaat in
  // beeld blijft. open bevat de id's van de opengeklapte bolletjes.
  let place = { x: 0, y: 1, open: [] };
  const items = [];
  let drag = null;
  let dragged = false;

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) {
      place = { x: clamp(saved.x), y: clamp(saved.y), open: Array.isArray(saved.open) ? saved.open : [] };
    }
  } catch {
    // Onleesbaar bewaard: gebruik de standaardplek.
  }

  const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(place));

  function applyPlace() {
    stack.style.setProperty('--x', place.x);
    stack.style.setProperty('--y', place.y);
    stack.classList.toggle('right', place.x > 0.5);
  }

  // De ruimte waarbinnen de stapel mag bewegen.
  function getRoom() {
    const style = getComputedStyle(stack);
    const left = parseFloat(style.getPropertyValue('--gap'));
    const top = parseFloat(style.getPropertyValue('--top'));
    return { left, top, width: innerWidth - 2 * left, height: innerHeight - top - left };
  }

  // Passen ze niet allebei open in het venster, dan blijft alleen keep open.
  function fit(keep) {
    if (place.open.length < 2 || stack.offsetHeight <= getRoom().height) return;
    place.open = [keep ?? place.open.at(-1)];
    save();
    items.forEach((item) => item.show());
  }

  // Voegt het bolletje in widget toe aan de stapel.
  function add({ widget, onOpen }) {
    const bubble = widget.querySelector('.bubble');
    const panel = widget.querySelector('.floating-panel');
    const close = widget.querySelector('.close');
    const isOpen = () => place.open.includes(widget.id);

    function show() {
      bubble.hidden = isOpen();
      panel.hidden = !isOpen();
    }

    function setOpen(open) {
      place.open = place.open.filter((id) => id !== widget.id);
      if (open) place.open.push(widget.id);
      save();
      show();
      fit(widget.id);
      (open ? close : bubble).focus({ preventScroll: true });
      if (open) onOpen?.();
    }

    // label is wat het bolletje vertelt als het dicht is.
    function render(label) {
      show();
      bubble.title = label;
      bubble.setAttribute('aria-label', label);
      close.title = t('usageClose');
      close.setAttribute('aria-label', t('usageClose'));
    }

    // Na slepen volgt nog een klik; die telt niet. Enter en spatie geven detail 0.
    bubble.onclick = (event) => { if (!dragged || event.detail === 0) setOpen(true); };
    close.onclick = () => setOpen(false);
    widget.onkeydown = (event) => { if (event.key === 'Escape' && isOpen()) setOpen(false); };

    items.push({ show });
    return { render, isOpen };
  }

  // ---------- Verplaatsen ----------

  stack.onpointerdown = (event) => {
    if (event.button !== 0) return;
    dragged = false;
    if (event.target.closest('.close')) return;
    const box = stack.getBoundingClientRect();
    const room = getRoom();
    drag = {
      fromX: event.clientX, fromY: event.clientY, left: box.left - room.left, top: box.top - room.top,
      roomX: room.width - box.width, roomY: room.height - box.height,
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
      stack.setPointerCapture(event.pointerId);
      stack.classList.add('dragging');
    }
    place.x = drag.roomX > 0 ? clamp((drag.left + dx) / drag.roomX) : 0;
    place.y = drag.roomY > 0 ? clamp((drag.top + dy) / drag.roomY) : 0;
    applyPlace();
  });
  const endDrag = () => {
    if (dragged) save();
    drag = null;
    stack.classList.remove('dragging');
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  stack.onkeydown = (event) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    place.x = clamp(place.x + step[0] * KEY_STEP);
    place.y = clamp(place.y + step[1] * KEY_STEP);
    applyPlace();
    save();
  };

  // Ook als er later iets in beeld komt of het venster kleiner wordt.
  new ResizeObserver(() => fit()).observe(stack);
  window.addEventListener('resize', () => fit());

  applyPlace();
  return { add };
})();
