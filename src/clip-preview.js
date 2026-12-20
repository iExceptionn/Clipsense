// Tekent wat er straks in de clip staat. Voorbeeld en export gebruiken dezelfde tekstfunctie,
// dus wat je ziet is wat je krijgt.
const CLIP_SIZES = { '9:16': [1080, 1920], '1:1': [1080, 1080], '16:9': [1920, 1080] };

function drawClipText(context, width, height, { text, textPosition }) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return;
  const maxWidth = width * 0.86;
  context.save();
  context.fontStretch = 'expanded';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  let size = Math.min(width, height) * 0.085;
  const smallest = size * 0.3;
  let lines;
  // Kleiner maken tot elk woord past en het blok hooguit vier regels telt.
  for (; ; size *= 0.9) {
    context.font = `800 ${size}px Archivo, "Segoe UI", sans-serif`;
    lines = [];
    for (const word of words) {
      const joined = lines.length ? `${lines.at(-1)} ${word}` : word;
      if (lines.length && context.measureText(joined).width <= maxWidth) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    if (size < smallest || (lines.length <= 4 && lines.every((line) => context.measureText(line).width <= maxWidth))) break;
  }
  const lineHeight = size * 1.12;
  const block = lines.length * lineHeight;
  // Boven en onder blijft ruimte vrij voor de knoppen van TikTok, Shorts en Reels.
  const top = { top: height * 0.12, middle: (height - block) / 2, bottom: height * 0.8 - block }[textPosition];
  context.lineWidth = size * 0.2;
  context.strokeStyle = '#000';
  context.fillStyle = '#fff';
  lines.forEach((line, i) => {
    const y = top + lineHeight * (i + 0.5);
    context.strokeText(line, width / 2, y, maxWidth);
    context.fillText(line, width / 2, y, maxWidth);
  });
  context.restore();
}

function drawClipFrame(canvas, video, format, clip) {
  const [fullWidth, fullHeight] = CLIP_SIZES[format];
  const width = fullWidth / 2;
  const height = fullHeight / 2;
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  const context = canvas.getContext('2d');
  context.fillStyle = '#000';
  context.fillRect(0, 0, width, height);
  const { videoWidth, videoHeight } = video;
  if (videoWidth && video.readyState >= 2) {
    const ratio = width / height;
    const cropWidth = Math.min(videoWidth, videoHeight * ratio);
    const cropHeight = Math.min(videoHeight, videoWidth / ratio);
    const blur = clip?.fit === 'blur';
    const left = (videoWidth - cropWidth) * (blur ? 0.5 : clip?.focus ?? 0.5);
    if (blur) context.filter = 'blur(20px)';
    context.drawImage(video, left, (videoHeight - cropHeight) / 2, cropWidth, cropHeight, 0, 0, width, height);
    context.filter = 'none';
    if (blur) {
      const scale = Math.min(width / videoWidth, height / videoHeight);
      context.drawImage(video, (width - videoWidth * scale) / 2, (height - videoHeight * scale) / 2, videoWidth * scale, videoHeight * scale);
    }
  }
  if (clip) drawClipText(context, width, height, clip);
}

// De tekst als doorzichtige PNG op ware grootte, of null als er geen tekst is.
async function clipTextImage(format, clip) {
  if (!clip.text.trim()) return null;
  const [width, height] = CLIP_SIZES[format];
  const canvas = new OffscreenCanvas(width, height);
  await document.fonts.load('800 80px Archivo', clip.text);
  drawClipText(canvas.getContext('2d'), width, height, clip);
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}
