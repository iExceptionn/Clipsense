// Draait de code van Claude in het afgesloten opnamevenster. recorder.js roept prepare en show aan.
import * as THREE from './three.module.js';
import { EffectComposer } from './addons/postprocessing/EffectComposer.js';
import { RenderPass } from './addons/postprocessing/RenderPass.js';
import { OutputPass } from './addons/postprocessing/OutputPass.js';
import { ShaderPass } from './addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from './addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from './addons/postprocessing/BokehPass.js';
import { RoomEnvironment } from './addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from './addons/geometries/RoundedBoxGeometry.js';
import { TextGeometry } from './addons/geometries/TextGeometry.js';
import { Font } from './addons/loaders/FontLoader.js';
import { SVGLoader } from './addons/loaders/SVGLoader.js';
import * as BufferGeometryUtils from './addons/utils/BufferGeometryUtils.js';
import regular from './font3d-regular.js';
import bold from './font3d-bold.js';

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

// ---------- Bouwstenen voor de AI ----------
// Alles hangt alleen af van de invoer, zodat elk beeld los te tekenen is.

// Een veer die van 0 naar 1 gaat en natuurlijk iets doorschiet.
function spring(time, start = 0, { frequency = 1.5, damping = 0.4 } = {}) {
  const t = time - start;
  if (t <= 0) return 0;
  const omega = 2 * Math.PI * frequency;
  const zeta = clamp(damping, 0.01, 0.99);
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * omega * t) * (Math.cos(damped * t) + ((zeta * omega) / damped) * Math.sin(damped * t));
}
const stagger = (time, index, start, gap, length, curve) => progress(time, start + index * gap, start + index * gap + length, curve);

// Perlin-ruis in drie dimensies, van -1 tot 1. Altijd dezelfde, onafhankelijk van Math.random.
const PERM = (() => {
  const random = createRandom(7);
  const table = Array.from({ length: 256 }, (_item, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [table[i], table[j]] = [table[j], table[i]];
  }
  return Uint8Array.from([...table, ...table]);
})();
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function grad(hash, x, y, z) {
  const h = hash & 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
}
function noise(x, y = 0, z = 0) {
  const [X, Y, Z] = [x, y, z].map((value) => Math.floor(value) & 255);
  [x, y, z] = [x - Math.floor(x), y - Math.floor(y), z - Math.floor(z)];
  const [u, v, w] = [fade(x), fade(y), fade(z)];
  const A = PERM[X] + Y; const AA = PERM[A] + Z; const AB = PERM[A + 1] + Z;
  const B = PERM[X + 1] + Y; const BA = PERM[B] + Z; const BB = PERM[B + 1] + Z;
  return clamp(lerp(
    lerp(lerp(grad(PERM[AA], x, y, z), grad(PERM[BA], x - 1, y, z), u), lerp(grad(PERM[AB], x, y - 1, z), grad(PERM[BB], x - 1, y - 1, z), u), v),
    lerp(lerp(grad(PERM[AA + 1], x, y, z - 1), grad(PERM[BA + 1], x - 1, y, z - 1), u), lerp(grad(PERM[AB + 1], x, y - 1, z - 1), grad(PERM[BB + 1], x - 1, y - 1, z - 1), u), v),
    w,
  ), -1, 1);
}
function fbm(x, y = 0, z = 0, octaves = 4) {
  let [sum, amplitude, frequency, total] = [0, 1, 1, 0];
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * noise(x * frequency, y * frequency, z * frequency);
    total += amplitude;
    amplitude /= 2;
    frequency *= 2;
  }
  return sum / total;
}
const shake = (time, strength = 1, speed = 12, seed = 1) => ({
  x: noise(time * speed, seed * 13.1) * strength,
  y: noise(time * speed, seed * 13.1 + 7.3) * strength,
  angle: noise(time * speed, seed * 13.1 + 19.7) * strength * 0.01,
});

function mix(from, to, amount) {
  const rgb = (hex) => {
    const value = hex.replace('#', '');
    const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  };
  const [a, b] = [rgb(from), rgb(to)];
  return `rgb(${a.map((value, i) => Math.round(lerp(value, b[i], clamp(amount)))).join(', ')})`;
}
const typewriter = (text, time, start = 0, perSecond = 20) => text.slice(0, Math.max(0, Math.floor((time - start) * perSecond)));

function fitText(ctx, text, maxWidth, maxSize, weight = 800) {
  let size = maxSize;
  ctx.font = `${weight} ${size}px Archivo`;
  const width = ctx.measureText(text).width;
  if (width > maxWidth) {
    size = Math.max(1, Math.floor((maxSize * maxWidth) / width));
    ctx.font = `${weight} ${size}px Archivo`;
  }
  return size;
}
function wrapText(ctx, text, maxWidth) {
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

const kit = { clamp, lerp, ease, progress, createRandom, spring, stagger, noise, fbm, shake, mix, typewriter, fitText, wrapText };
const addons = {
  EffectComposer, RenderPass, OutputPass, ShaderPass, UnrealBloomPass, BokehPass, RoomEnvironment, RoundedBoxGeometry, TextGeometry, SVGLoader,
  BufferGeometryUtils, fonts: { regular: new Font(regular), bold: new Font(bold) },
};

// ---------- Ondertitels ----------
// Clipsense tekent ze zelf, boven op de animatie. Steeds een paar woorden, het gesproken woord licht op.
// De woorden krijgen een deel van de zinstijd naar hun lengte; leestekens geven een korte pauze.
// De plek moet overeenkomen met captionBand in writer.js.

const CAPTION_WORDS = 3;
const CAPTION_CHARS = 16;

function captionChunks(narration) {
  const chunks = [];
  narration.forEach((line, index) => {
    const words = line.text.split(/\s+/).filter(Boolean);
    const weights = words.map((word) => word.length + 1 + (/[,.!?;:]$/.test(word) ? 3 : 0));
    const total = weights.reduce((sum, value) => sum + value, 0) || 1;
    let at = line.start;
    const timed = words.map((word, i) => {
      const item = { word, start: at };
      at += ((line.end - line.start) * weights[i]) / total;
      return item;
    });
    let chunk = [];
    const flush = () => {
      if (chunk.length) chunks.push({ words: chunk, start: chunk[0].start, line: index });
      chunk = [];
    };
    for (const item of timed) {
      const length = chunk.reduce((sum, { word }) => sum + word.length + 1, 0) + item.word.length;
      if (chunk.length && (chunk.length >= CAPTION_WORDS || length > CAPTION_CHARS)) flush();
      chunk.push(item);
      if (/[,.!?;:]$/.test(item.word)) flush();
    }
    flush();
  });
  // Een stukje blijft staan tot het volgende begint, of tot kort na het einde van de zin.
  chunks.forEach((chunk, i) => {
    const next = chunks[i + 1];
    const lineEnd = narration[chunk.line].end + 0.25;
    chunk.end = next && next.line === chunk.line ? next.start : Math.min(lineEnd, next?.start ?? Infinity);
  });
  return chunks;
}

let captions = null;
let size = null;

// De animatie mag het podium stylen, maar de afmetingen blijven die van de video. Anders is het podium
// bijvoorbeeld 0 pixels hoog na stage.style.cssText = '...', en wordt elk beeld zwart.
function fixStage() {
  const stage = document.getElementById('stage');
  stage.style.setProperty('width', `${size.width}px`, 'important');
  stage.style.setProperty('height', `${size.height}px`, 'important');
}

function buildCaptions(narration, width, height) {
  const chunks = captionChunks(narration.filter(({ text, end, start }) => text && end > start));
  if (!chunks.length) return null;
  const size = Math.round(Math.min(width, height) * 0.075);
  const center = height / width > 1.3 ? 0.7 : height / width > 0.8 ? 0.8 : 0.84;
  const layer = document.createElement('div');
  layer.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;pointer-events:none;z-index:2147483647;overflow:hidden;`;
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;left:8%;right:8%;top:${center * 100}%;transform:translateY(-50%);text-align:center;`
    + `font:900 ${size}px/1.12 Archivo, "Segoe UI", sans-serif;letter-spacing:-0.01em;color:#fff;`
    + `-webkit-text-stroke:${Math.round(size * 0.11)}px #000;paint-order:stroke fill;`
    + `filter:drop-shadow(0 ${Math.round(size * 0.06)}px ${Math.round(size * 0.1)}px rgba(0,0,0,0.45));`;
  layer.append(box);
  document.body.append(layer);
  let shown = null;
  return (time) => {
    const index = chunks.findIndex(({ start, end }) => time >= start && time < end);
    const chunk = chunks[index];
    if (!chunk) {
      box.replaceChildren();
      shown = null;
      return;
    }
    if (shown !== index) {
      box.replaceChildren(...chunk.words.map(({ word }, i) => {
        const span = document.createElement('span');
        span.textContent = (i ? ' ' : '') + word;
        return span;
      }));
      shown = index;
    }
    const active = chunk.words.findLastIndex(({ start }) => time >= start);
    [...box.children].forEach((span, i) => { span.style.color = i === active ? '#ffd23f' : '#fff'; });
    const pop = ease.back(progress(time, chunk.start, chunk.start + 0.14, (x) => x));
    box.style.transform = `translateY(-50%) scale(${0.82 + 0.18 * pop})`;
  };
}

Math.random = createRandom(1);
let animation;

window.prepare = async ({ width, height, duration, imageCount, narration, captions: withCaptions }) => {
  const stage = document.getElementById('stage');
  size = { width, height };
  fixStage();
  await Promise.all([400, 700, 900].map((weight) => document.fonts.load(`${weight} 40px Archivo`)));
  const images = await Promise.all(Array.from({ length: imageCount }, async (_item, i) => {
    const image = new Image();
    image.src = `image-${i}.png`;
    await image.decode();
    return image;
  }));
  animation = await import('./animation.js');
  if (typeof animation.setup !== 'function' || typeof animation.render !== 'function') throw new Error('The module must export setup and render');
  await animation.setup({ stage, width, height, duration, images, narration, THREE, addons, kit });
  fixStage();
  captions = withCaptions ? buildCaptions(narration ?? [], width, height) : null;
};

// Rendert het geluid van de animatie, als die er een heeft, en geeft het terug als 16-bits stereo in base64.
window.sound = async ({ duration, sampleRate }) => {
  if (typeof animation.sound !== 'function') return null;
  const audio = new OfflineAudioContext(2, Math.round(duration * sampleRate), sampleRate);
  Math.random = createRandom(2);
  await animation.sound({ audio, duration, kit });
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
  fixStage();
  captions?.(time);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
};
