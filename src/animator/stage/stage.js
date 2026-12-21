// Draait de code van Claude in het afgesloten opnamevenster. recorder.js roept prepare en show aan.
import * as THREE from './three.module.js';

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const lerp = (from, to, amount) => from + (to - from) * amount;

// Steeds dezelfde reeks, zodat elke opname van dezelfde animatie gelijk is.
function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const ease = {
  in: (x) => x ** 3,
  out: (x) => 1 - (1 - x) ** 3,
  inOut: (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2),
  back: (x) => 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2,
  elastic: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
  bounce: (x) => {
    const n = 7.5625;
    if (x < 1 / 2.75) return n * x * x;
    if (x < 2 / 2.75) return n * (x - 1.5 / 2.75) ** 2 + 0.75;
    if (x < 2.5 / 2.75) return n * (x - 2.25 / 2.75) ** 2 + 0.9375;
    return n * (x - 2.625 / 2.75) ** 2 + 0.984375;
  },
};
// Voortgang van 0 naar 1 tussen twee tijdstippen.
const progress = (time, start, end, curve = ease.inOut) => curve(clamp((time - start) / (end - start)));

Math.random = createRandom(1);
let animation;

window.prepare = async ({ width, height, duration, imageCount }) => {
  const stage = document.getElementById('stage');
  stage.style.width = `${width}px`;
  stage.style.height = `${height}px`;
  await Promise.all([400, 700, 900].map((weight) => document.fonts.load(`${weight} 40px Archivo`)));
  const images = await Promise.all(Array.from({ length: imageCount }, async (_item, i) => {
    const image = new Image();
    image.src = `image-${i}.png`;
    await image.decode();
    return image;
  }));
  animation = await import('./animation.js');
  if (typeof animation.setup !== 'function' || typeof animation.render !== 'function') throw new Error('The module must export setup and render');
  await animation.setup({ stage, width, height, duration, images, THREE, kit: { clamp, lerp, ease, progress, createRandom } });
};

// Rendert het geluid van de animatie, als die er een heeft, en geeft het terug als 16-bits stereo in base64.
window.sound = async ({ duration, sampleRate }) => {
  if (typeof animation.sound !== 'function') return null;
  const audio = new OfflineAudioContext(2, Math.round(duration * sampleRate), sampleRate);
  Math.random = createRandom(2);
  await animation.sound({ audio, duration, kit: { clamp, lerp, ease, progress, createRandom } });
  const rendered = await audio.startRendering();
  const [left, right] = [rendered.getChannelData(0), rendered.getChannelData(1)];
  const pcm = new Int16Array(left.length * 2);
  let peak = 0;
  for (let i = 0; i < left.length; i++) {
    for (const [channel, value] of [[0, left[i]], [1, right[i]]]) {
      const sample = Number.isFinite(value) ? clamp(value, -1, 1) : 0;
      peak = Math.max(peak, Math.abs(sample));
      pcm[i * 2 + channel] = Math.round(sample * 32767);
    }
  }
  // Stilte telt als geen geluid.
  if (peak < 0.001) return null;
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

window.show = async (time) => {
  await animation.render(time);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
};
