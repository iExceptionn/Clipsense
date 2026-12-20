// De tijdbalk van de editor: een uitvergroot stuk waarin je de clip verschuift of langer en
// korter maakt, met daaronder de hele video.
function createClipTimeline({ overview, detail, track, range, handles, onSeek, onSelect, onEditStart, onEdit }) {
  const WAVE_RATE = 10; // Gelijk aan WAVE_RATE in clipper/media.js.
  const MIN_CLIP = 1;
  let data = { duration: 1, waveform: [], heatmap: [], clips: [], selected: null };
  let view = { from: 0, to: 1 };
  let time = 0;
  let colors = null;
  let dragged = false;

  const selected = () => data.clips.find((clip) => clip.id === data.selected);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const darkMode = matchMedia('(prefers-color-scheme: dark)');

  function readColors() {
    const style = getComputedStyle(document.documentElement);
    // Canvas kent light-dark() niet, dus kies hier zelf de juiste helft.
    const read = (name) => {
      const value = style.getPropertyValue(name).trim();
      const pair = value.match(/^light-dark\(([^,]+),([^)]+)\)$/);
      return pair ? pair[darkMode.matches ? 2 : 1].trim() : value;
    };
    colors = { bar: read('--control-line'), hit: read('--hit'), text: read('--text') };
  }

  function prepare(canvas) {
    const ratio = devicePixelRatio;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const context = canvas.getContext('2d');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    return { context, width, height };
  }

  // Elk balkje toont de hardste waarde uit zijn stukje tijd. Balkjes binnen een clip zijn geel.
  function drawWave({ context, width, height }, from, to, isHit) {
    const step = 4;
    const perPixel = (to - from) / width;
    for (let x = 0; x < width; x += step) {
      const start = from + x * perPixel;
      const end = start + step * perPixel;
      const first = Math.floor(start * WAVE_RATE);
      const last = Math.max(first + 1, Math.ceil(end * WAVE_RATE));
      let level = 0;
      for (let i = first; i < last; i++) level = Math.max(level, data.waveform[i] ?? 0);
      const size = Math.max(2, (level / 255) * height * 0.86);
      context.fillStyle = isHit(start, end) ? colors.hit : colors.bar;
      context.fillRect(x, (height - size) / 2, 2.5, size);
    }
  }

  function drawOverview() {
    const area = prepare(overview);
    const { context, width, height } = area;
    if (!width) return;
    const x = (value) => (value / data.duration) * width;
    const current = selected();
    for (const clip of data.clips) {
      context.globalAlpha = clip === current ? 0.4 : 0.18;
      context.fillStyle = colors.hit;
      context.fillRect(x(clip.start), 0, Math.max(3, x(clip.end) - x(clip.start)), height);
    }
    context.globalAlpha = 1;
    drawWave(area, 0, data.duration, (start, end) => data.clips.some((clip) => start < clip.end && end > clip.start));
    // De kijklijn van YouTube: hoe hoger, hoe vaker dit stuk opnieuw is bekeken.
    if (data.heatmap.length) {
      context.beginPath();
      for (const { start, end, value } of data.heatmap) context.lineTo(x((start + end) / 2), height - 2 - value * (height - 4));
      context.strokeStyle = colors.text;
      context.lineWidth = 1.5;
      context.stroke();
    }
    context.fillStyle = colors.text;
    context.fillRect(clamp(x(time) - 1, 0, width - 2), 0, 2, height);
  }

  function drawDetail() {
    const area = prepare(detail);
    const { context, width, height } = area;
    if (!width) return;
    const current = selected();
    const percent = (value) => ((value - view.from) / (view.to - view.from)) * 100;
    drawWave(area, view.from, view.to, (start, end) => current && start < current.end && end > current.start);
    if (time >= view.from && time <= view.to) {
      context.fillStyle = colors.text;
      context.fillRect(clamp((percent(time) / 100) * width - 1, 0, width - 2), 0, 2, height);
    }
    range.hidden = !current;
    if (!current) return;
    range.style.left = `${percent(current.start)}%`;
    range.style.width = `${percent(current.end) - percent(current.start)}%`;
    for (const side of ['start', 'end']) {
      handles[side].setAttribute('aria-valuemin', side === 'start' ? 0 : current.start + MIN_CLIP);
      handles[side].setAttribute('aria-valuemax', side === 'start' ? current.end - MIN_CLIP : data.duration);
      handles[side].setAttribute('aria-valuenow', current[side].toFixed(1));
    }
  }

  function draw() {
    if (!colors) readColors();
    drawOverview();
    drawDetail();
  }

  function setView(from, to) {
    const span = clamp(to - from, Math.min(4, data.duration), data.duration);
    const start = clamp((from + to - span) / 2, 0, data.duration - span);
    view = { from: start, to: start + span };
    draw();
  }

  function fit() {
    const clip = selected();
    const length = clip ? clip.end - clip.start : 60;
    const middle = clip ? (clip.start + clip.end) / 2 : time;
    setView(middle - length, middle + length);
  }

  function zoom(factor, anchor) {
    const clip = selected();
    const at = anchor ?? (clip ? (clip.start + clip.end) / 2 : time);
    const part = (at - view.from) / (view.to - view.from);
    const span = clamp((view.to - view.from) * factor, Math.min(4, data.duration), data.duration);
    setView(at - span * part, at + span * (1 - part));
  }

  function change(side, value) {
    const clip = selected();
    if (!clip) return;
    if (side === 'start') clip.start = clamp(value, 0, clip.end - MIN_CLIP);
    else if (side === 'end') clip.end = clamp(value, clip.start + MIN_CLIP, data.duration);
    else {
      const length = clip.end - clip.start;
      clip.start = clamp(value, 0, data.duration - length);
      clip.end = clip.start + length;
    }
    draw();
    onEdit(side);
  }

  function timeAt(element, event, from, to) {
    const box = element.getBoundingClientRect();
    return clamp(from + ((event.clientX - box.left) / box.width) * (to - from), 0, data.duration);
  }

  // Sleept tot de muisknop loslaat, ook als de muis buiten het element komt.
  function drag(element, begin) {
    element.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      const move = begin(event);
      element.setPointerCapture(event.pointerId);
      element.addEventListener('pointermove', move);
      element.addEventListener('lostpointercapture', () => element.removeEventListener('pointermove', move), { once: true });
    });
  }

  drag(overview, (event) => {
    const seek = (item) => onSeek(timeAt(overview, item, 0, data.duration));
    const at = timeAt(overview, event, 0, data.duration);
    const margin = (4 / overview.clientWidth) * data.duration;
    const hit = data.clips.find((clip) => at >= clip.start - margin && at <= clip.end + margin);
    if (hit) onSelect(hit.id);
    seek(event);
    return seek;
  });

  drag(track, (event) => {
    const { from, to } = view;
    const seek = (item) => onSeek(timeAt(track, item, from, to));
    seek(event);
    return seek;
  });

  function dragEdit(element, side) {
    drag(element, (event) => {
      const { from, to } = view;
      const clip = selected();
      const offset = timeAt(track, event, from, to) - (side === 'end' ? clip.end : clip.start);
      dragged = false;
      return (item) => {
        // Een gewone klik telt niet als bewerking.
        if (!dragged && Math.abs(item.clientX - event.clientX) < 3) return;
        if (!dragged) onEditStart();
        dragged = true;
        change(side, timeAt(track, item, from, to) - offset);
      };
    });
  }
  dragEdit(handles.start, 'start');
  dragEdit(handles.end, 'end');
  dragEdit(range, 'move');
  range.addEventListener('click', (event) => {
    if (event.target === range && !dragged) onSeek(timeAt(track, event, view.from, view.to));
  });

  for (const side of ['start', 'end']) {
    handles[side].addEventListener('keydown', (event) => {
      const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!direction) return;
      event.preventDefault();
      event.stopPropagation();
      onEditStart();
      change(side, selected()[side] + direction * (event.shiftKey ? 1 : 0.1));
    });
  }

  track.addEventListener('wheel', (event) => {
    event.preventDefault();
    if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      const shift = Math.sign(event.deltaX || event.deltaY) * (view.to - view.from) * 0.1;
      setView(view.from + shift, view.to + shift);
    } else zoom(event.deltaY > 0 ? 1.25 : 0.8, timeAt(track, event, view.from, view.to));
  }, { passive: false });

  new ResizeObserver(draw).observe(track);
  darkMode.addEventListener('change', () => { colors = null; draw(); });

  return {
    fit, zoom, change,
    setData: (changes) => { data = { ...data, ...changes }; draw(); },
    setTime: (value, follow) => {
      time = value;
      // Schuif mee als het afspelen voorbij het zichtbare stuk komt.
      const span = view.to - view.from;
      if (follow && (time < view.from || time > view.to)) setView(time - span * 0.1, time + span * 0.9);
      else draw();
    },
  };
}
