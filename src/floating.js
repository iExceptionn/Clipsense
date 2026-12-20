// Een zwevend bolletje dat je kunt verslepen en openklappen. Het staat buiten de pagina's en blijft
// dus altijd in beeld. Plek en stand worden onthouden onder key.
function createFloating({ widget, key, place, onOpen }) {
  const bubble = widget.querySelector('.bubble');
  const panel = widget.querySelector('.floating-panel');
  const close = widget.querySelector('.close');
  // Pas na deze afstand is het slepen in plaats van klikken.
  const DRAG_PX = 5;
  const KEY_STEP = 0.05;

  const clamp = (value) => Math.min(1, Math.max(0, value));

  // x en y zijn een deel van de vrije ruimte, van 0 tot 1, zodat hij bij elk vensterformaat in beeld blijft.
  place = { ...place, open: false };
  try {
    const saved = JSON.parse(localStorage.getItem(key));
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

  const save = () => localStorage.setItem(key, JSON.stringify(place));

  // label is wat het bolletje vertelt als hij dicht is.
  function render(label) {
    bubble.hidden = place.open;
    panel.hidden = !place.open;
    bubble.title = label;
    bubble.setAttribute('aria-label', label);
    close.title = t('usageClose');
    close.setAttribute('aria-label', t('usageClose'));
  }

  function setOpen(open) {
    place.open = open;
    save();
    render(bubble.title);
    (open ? close : bubble).focus({ preventScroll: true });
    if (open) onOpen?.();
  }

  // ---------- Verplaatsen ----------

  let drag = null;
  let dragged = false;

  widget.onpointerdown = (event) => {
    if (event.button !== 0) return;
    dragged = false;
    // Het laatst aangeraakte bolletje ligt bovenop.
    for (const other of document.querySelectorAll('.floating')) other.classList.toggle('front', other === widget);
    if (event.target.closest('.close')) return;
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
  close.onclick = () => setOpen(false);

  applyPlace();
  return { render, isOpen: () => place.open };
}
