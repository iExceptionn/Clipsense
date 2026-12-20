// De bewegende tijdlijn op het startscherm. Eén canvas in plaats van losse elementen,
// want bijna honderd elementen per beeld verplaatsen kost een hele processorkern.
function createTimeline({ canvas, heights, isHit, scanMs }) {
  const IDLE_FRAME_MS = 1000 / 30;
  const context = canvas.getContext('2d');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const pointer = { target: 0.5, position: 0.5, inside: false, strength: 0 };
  let colors = { bar: '#000', hit: '#000', text: '#000' };
  let width = 0;
  let height = 0;
  let edge = 0;
  let running = false;
  let scanned = 0; // Voortgang van de eenmalige scan, van 0 tot 1.
  let idleLevel = 0;

  function setTheme(theme) {
    const style = getComputedStyle(document.documentElement);
    // Canvas kent light-dark() niet, dus kies hier zelf de juiste helft.
    const read = (name) => {
      const value = style.getPropertyValue(name).trim();
      const pair = value.match(/^light-dark\(([^,]+),([^)]+)\)$/);
      return pair ? pair[theme === 'light' ? 1 : 2].trim() : value;
    };
    colors = { bar: read('--bar'), hit: read('--hit'), text: read('--text') };
    if (!running) draw(0);
  }

  function resize() {
    const ratio = window.devicePixelRatio;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    edge = parseFloat(getComputedStyle(canvas).scrollPaddingLeft);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw(performance.now() / 1000);
  }

  function draw(time) {
    if (!width) return;
    const still = reducedMotion.matches;
    const lit = still ? 1 : scanned;
    const inner = width - 2 * edge;
    const barWidth = Math.max(2, inner * 0.0062);
    const last = heights.length - 1;
    const center = pointer.position * last;

    context.clearRect(0, 0, width, height);
    heights.forEach((base, i) => {
      const idle = still ? 0 : 0.16 * Math.sin(time * 1.7 + i * 0.38) + 0.1 * Math.sin(time * 2.9 - i * 0.83);
      const near = Math.exp(-(((i - center) / 4.5) ** 2)) * pointer.strength;
      const found = isHit(i) ? Math.min(1, Math.max(0, (lit * (heights.length + 5) - i) / 5)) : 0;
      // Beste momenten groeien pas naar volle hoogte als de scan ze gevonden heeft.
      const reveal = isHit(i) ? 0.45 + 0.55 * found : 1;
      const size = Math.min(1, base * reveal * (1 + idle * idleLevel + near * 0.9)) * height;
      context.beginPath();
      context.roundRect(edge + (inner - barWidth) * (i / last), (height - size) / 2, barWidth, size, barWidth / 2);
      context.fillStyle = colors.bar;
      context.fill();
      const highlight = Math.max(found, Math.min(1, near * 1.6));
      if (highlight > 0.01) {
        context.globalAlpha = highlight;
        context.fillStyle = colors.hit;
        context.fill();
        context.globalAlpha = 1;
      }
    });

    const scanning = !still && scanned > 0 && scanned < 1;
    const opacity = scanning ? Math.min(1, (1 - scanned) * 12) : pointer.strength;
    if (opacity > 0.01) {
      context.globalAlpha = opacity;
      context.fillStyle = colors.text;
      context.fillRect(edge + (inner - 2) * (scanning ? scanned : pointer.position), 0, 2, height);
      context.globalAlpha = 1;
    }
  }

  function run() {
    if (running || reducedMotion.matches) return;
    running = true;
    let last = performance.now();
    const frame = (now) => {
      if (canvas.offsetParent === null || reducedMotion.matches) {
        running = false;
        draw(now / 1000);
        return;
      }
      requestAnimationFrame(frame);
      const busy = scanned < 1 || pointer.inside || pointer.strength > 0.01;
      // Een kleine marge voorkomt dat een beeld net te vroeg komt en wordt overgeslagen.
      if (now - last < (busy ? IDLE_FRAME_MS / 2 : IDLE_FRAME_MS) - 2) return;
      const step = Math.min(0.1, (now - last) / 1000);
      last = now;

      const ease = (speed) => 1 - Math.exp(-speed * step);
      if (scanned < 1) scanned = Math.min(1, scanned + (step * 1000) / scanMs);
      else idleLevel += (1 - idleLevel) * ease(1.5);
      pointer.strength += ((pointer.inside && scanned === 1 ? 1 : 0) - pointer.strength) * ease(6);
      pointer.position += (pointer.target - pointer.position) * ease(14);
      draw(now / 1000);
    };
    requestAnimationFrame(frame);
  }

  // Alleen als de muis echt op de tijdlijn staat, niet ergens anders op de pagina.
  canvas.addEventListener('pointermove', (event) => {
    const x = (event.offsetX - edge) / (width - 2 * edge);
    pointer.target = Math.min(1, Math.max(0, x));
    // Laat de afspeellijn bij binnenkomst onder de muis beginnen in plaats van erheen te schieten.
    if (!pointer.inside && pointer.strength < 0.05) pointer.position = pointer.target;
    pointer.inside = true;
  });
  canvas.addEventListener('pointerleave', () => { pointer.inside = false; });
  reducedMotion.addEventListener('change', run);
  new ResizeObserver(resize).observe(canvas);

  return { run, setTheme, isRunning: () => running };
}
