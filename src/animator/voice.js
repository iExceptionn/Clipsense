// Spreekt de voice-over in. Twee soorten stemmen, allebei gratis en op deze pc, er gaat niets van de pc af:
// - Qwen3-TTS (Apache 2.0): natuurlijk, op een NVIDIA-videokaart, zie qwen.js. Een stem is een korte opname
//   met de tekst die erin wordt gezegd; Qwen spreekt nieuwe tekst in met die stem. Eigen stemmen ontwerp je met een beschrijving.
// - Kokoro (Apache 2.0): licht, op de processor, voor pc's zonder geschikte videokaart.
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');
const tools = require('../clipper/tools');
const { run } = require('../clipper/process');
const qwen = require('./qwen');

// sid is de plek van de stem in het Kokoro-model; zie speaker_names in model.onnx.
const KOKORO = [
  { id: 'heart', sid: 3, name: 'Heart', accent: 'us', gender: 'f' },
  { id: 'bella', sid: 2, name: 'Bella', accent: 'us', gender: 'f' },
  { id: 'michael', sid: 16, name: 'Michael', accent: 'us', gender: 'm' },
  { id: 'fenrir', sid: 14, name: 'Fenrir', accent: 'us', gender: 'm' },
  { id: 'emma', sid: 21, name: 'Emma', accent: 'gb', gender: 'f' },
  { id: 'george', sid: 26, name: 'George', accent: 'gb', gender: 'm' },
].map((voice) => ({ ...voice, engine: 'kokoro' }));
// Wat er in elke referentieopname wordt gezegd. De ingebouwde stemmen zijn met Qwen ontworpen.
const REF_TEXT = 'Hi there. This is how I sound when I tell a story: calm, clear and full of life.';
const QWEN = [
  { id: 'nova', name: 'Nova', accent: 'us', gender: 'f' },
  { id: 'grace', name: 'Grace', accent: 'gb', gender: 'f' },
  { id: 'mia', name: 'Mia', accent: 'us', gender: 'f' },
  { id: 'atlas', name: 'Atlas', accent: 'gb', gender: 'm' },
  { id: 'jake', name: 'Jake', accent: 'us', gender: 'm' },
  { id: 'cole', name: 'Cole', accent: 'us', gender: 'm' },
].map((voice) => ({ ...voice, engine: 'qwen', ref: path.join(__dirname, '..', 'voices', `${voice.id}.wav`), refText: REF_TEXT }));
const SAMPLE_TEXT = "Hi! This is how I'll sound in your videos.";
const MAX_NAME = 40;
const MAX_DESCRIPTION = 500;
// Stilte tussen twee zinnen, en hoe snel de stem hooguit mag praten om binnen de video te blijven.
const GAP = 0.2;
const MAX_SPEED = 1.2;
const END_MARGIN = 0.4;

// ---------- Eigen stemmen ----------
// Elk een JSON-bestand met naam en beschrijving, en een WAV met REF_TEXT in die stem.

const customDir = () => path.join(app.getPath('userData'), 'voices', 'custom');

function customVoices() {
  try {
    return fs.readdirSync(customDir()).filter((name) => name.endsWith('.json')).flatMap((name) => {
      try {
        const voice = JSON.parse(fs.readFileSync(path.join(customDir(), name), 'utf8'));
        const ref = path.join(customDir(), `${voice.id}.wav`);
        return fs.existsSync(ref) ? [{ ...voice, engine: 'qwen', custom: true, ref, refText: REF_TEXT }] : [];
      } catch {
        return [];
      }
    }).sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

const all = () => [...QWEN, ...customVoices(), ...KOKORO];
const find = (id) => all().find((voice) => voice.id === id) ?? null;
const list = () => all().map(({ id, name, accent, gender, engine, custom, description }) => ({ id, name, accent, gender, engine, custom: Boolean(custom), description }));

// Ontwerpt een stem uit een beschrijving. Het resultaat is een voorbeeld; bewaren gebeurt met keep.
let designed = null; // { file, description }
async function designVoice(description, { signal, onProgress }) {
  const clean = String(description ?? '').trim().slice(0, MAX_DESCRIPTION);
  if (!clean) throw Object.assign(new Error('animDesignEmpty'), { code: 'animDesignEmpty' });
  const file = path.join(os.tmpdir(), `clipsense-stem-${randomUUID()}.wav`);
  await qwen.design(clean, REF_TEXT, file, { signal, onProgress });
  if (designed) fs.rmSync(designed.file, { force: true });
  designed = { file, description: clean };
  return file;
}

// Bewaart de laatst ontworpen stem onder een naam.
function keepVoice(name) {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  if (!designed || !fs.existsSync(designed.file)) return { error: 'animDesignFirst' };
  if (!clean) return { error: 'animDesignNoName' };
  const id = `custom-${randomUUID()}`;
  fs.mkdirSync(customDir(), { recursive: true });
  fs.copyFileSync(designed.file, path.join(customDir(), `${id}.wav`));
  fs.writeFileSync(path.join(customDir(), `${id}.json`), JSON.stringify({ id, name: clean, description: designed.description, gender: null, accent: null, createdAt: Date.now() }));
  fs.rmSync(designed.file, { force: true });
  designed = null;
  return { error: null, id };
}

function removeVoice(id) {
  const voice = find(id);
  if (!voice?.custom) return;
  fs.rmSync(path.join(customDir(), `${id}.json`), { force: true });
  fs.rmSync(path.join(customDir(), `${id}.wav`), { force: true });
}

// ---------- WAV ----------
// 16-bits mono of stereo; stereo wordt mono.

function readWave(file) {
  const data = fs.readFileSync(file);
  let offset = 12;
  let format = null;
  while (offset + 8 <= data.length) {
    const id = data.toString('ascii', offset, offset + 4);
    const size = data.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') format = { channels: data.readUInt16LE(body + 2), rate: data.readUInt32LE(body + 4), bits: data.readUInt16LE(body + 14) };
    if (id === 'data' && format?.bits === 16) {
      const count = Math.floor(Math.min(size, data.length - body) / 2 / format.channels);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let c = 0; c < format.channels; c++) sum += data.readInt16LE(body + (i * format.channels + c) * 2);
        samples[i] = sum / format.channels / 32768;
      }
      return { samples, rate: format.rate };
    }
    offset = body + size + (size % 2);
  }
  throw new Error(`Geen 16-bits WAV: ${path.basename(file)}`);
}

function writeWave(file, samples, rate) {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write('RIFF', 0, 'ascii');
  data.writeUInt32LE(36 + samples.length * 2, 4);
  data.write('WAVEfmt ', 8, 'ascii');
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36, 'ascii');
  data.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  fs.writeFileSync(file, data);
}

// ---------- Tekst die het model kan uitspreken ----------

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
const ORDINALS = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

function below1000(n) {
  const parts = [];
  if (n >= 100) parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
  const rest = n % 100;
  if (rest && n >= 100) parts.push('and');
  if (rest >= 20) parts.push(TENS[Math.floor(rest / 10)] + (rest % 10 ? `-${ONES[rest % 10]}` : ''));
  else if (rest || n < 100) parts.push(ONES[rest]);
  return parts.join(' ');
}

function integer(n) {
  if (n < 1000) return below1000(n);
  for (const [size, word] of SCALES) {
    if (n >= size) {
      const rest = n % size;
      return `${integer(Math.floor(n / size))} ${word}${rest ? (rest < 100 ? ' and ' : ' ') + integer(rest) : ''}`;
    }
  }
  return String(n);
}

// 1984 wordt "nineteen eighty-four", 2026 "twenty twenty-six"; 2000 tot 2009 gewoon als getal.
function year(n) {
  if (n >= 2000 && n < 2010) return integer(n);
  const low = n % 100;
  return `${below1000(Math.floor(n / 100))} ${low === 0 ? 'hundred' : low < 10 ? `oh ${ONES[low]}` : below1000(low)}`;
}

function ordinal(words) {
  const last = words.split(/([ -])/).pop();
  const changed = ORDINALS[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return words.slice(0, words.length - last.length) + changed;
}

function number(text, { isYear } = {}) {
  const [whole, fraction] = text.replace(/,/g, '').split('.');
  const n = Number(whole);
  if (!Number.isSafeInteger(n)) return text;
  const spoken = isYear ? year(n) : integer(n);
  return fraction ? `${spoken} point ${[...fraction].map((digit) => ONES[digit]).join(' ')}` : spoken;
}

const UNITS = { km: 'kilometers', kg: 'kilograms', cm: 'centimeters', mm: 'millimeters', mph: 'miles per hour', 'km/h': 'kilometers per hour', '°C': 'degrees Celsius', '°F': 'degrees Fahrenheit', '°': 'degrees' };
// Namen die de woordenlijst niet kent, zoals ze klinken.
const RESPELL = { tiktok: 'tick tock', tiktoks: 'tick tocks', clipsense: 'clip sense', chatgpt: 'chat G P T', openai: 'open A I' };

// Getallen, valuta en tekens worden woorden, want wat niet in de woordenlijst staat, slaat het model over.
function normalize(text) {
  return String(text)
    .replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, ', ')
    .replace(/\b([A-Za-z]+)\b/g, (word) => RESPELL[word.toLowerCase()] ?? word)
    .replace(/\b(\d{1,2}):(\d{2})\b/g, (_match, hour, minute) => {
      const m = Number(minute);
      return `${integer(Number(hour))} ${m === 0 ? "o'clock" : m < 10 ? `oh ${ONES[m]}` : below1000(m)}`;
    })
    .replace(/(\d)\s?(km\/h|km|kg|cm|mm|mph|°C|°F|°)(?![A-Za-z])/g, (_match, digit, unit) => `${digit} ${UNITS[unit]}`)
    .replace(/([$€£])\s?(\d[\d,]*(?:\.\d+)?)\s?(million|billion|trillion)?/g, (_match, sign, amount, scale) => {
      const unit = { $: 'dollars', '€': 'euros', '£': 'pounds' }[sign];
      return `${number(amount)}${scale ? ` ${scale}` : ''} ${amount === '1' && !scale ? unit.slice(0, -1) : unit}`;
    })
    .replace(/(\d[\d,]*(?:\.\d+)?)\s?%/g, (_match, amount) => `${number(amount)} percent`)
    .replace(/\b(\d+)(st|nd|rd|th)\b/g, (_match, amount) => ordinal(number(amount)))
    .replace(/\b(1[1-9]\d\d|20\d\d)s\b/g, (_match, amount) => `${year(Number(amount)).replace(/y$/, 'ie')}s`)
    .replace(/\b(?:in|since|by|from|until|of|year)\s(1[1-9]\d\d|20\d\d)\b/gi, (match, amount) => match.replace(amount, year(Number(amount))))
    .replace(/\d[\d,]*(?:\.\d+)?/g, (amount) => number(amount))
    .replace(/&/g, ' and ').replace(/\+/g, ' plus ').replace(/=/g, ' equals ').replace(/#/g, ' number ')
    .replace(/[*_~^<>{}[\]|\\/]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// ---------- Woorden buiten de woordenlijst ----------

let lexicon = null; // { accent, words: Map(woord -> klanken) }

function loadLexicon(dir, accent) {
  if (lexicon?.accent === accent) return lexicon.words;
  const words = new Map();
  for (const line of fs.readFileSync(path.join(dir, `lexicon-${accent}-en.txt`), 'utf8').split('\n')) {
    const space = line.indexOf(' ');
    if (space > 0) words.set(line.slice(0, space), line.slice(space + 1).trim());
  }
  lexicon = { accent, words };
  return words;
}

// -s achter een woord: s na een stemloze klank, ᵻz na een sisklank, anders z.
function withS(sounds) {
  const last = sounds.split(' ').pop();
  if (['s', 'z', 'ʃ', 'ʒ', 'ʧ', 'ʤ'].includes(last)) return `${sounds} ᵻ z`;
  return `${sounds} ${['p', 't', 'k', 'f', 'θ'].includes(last) ? 's' : 'z'}`;
}

// Bouwt de klanken van een onbekend woord uit bekende stukken, of null als dat niet lukt.
function derive(original, words, depth = 0) {
  const word = original.toLowerCase();
  if (words.has(word)) return words.get(word);
  if (depth > 2) return null;
  const possessive = word.match(/^(.+?)(?:'s|s')$/);
  if (possessive) {
    const base = derive(possessive[1], words, depth + 1);
    if (base) return withS(base);
  }
  // Losse delen: met een streepje, of met hoofdletters zoals TikTok en YouTube.
  const parts = original.split(/-|(?<=[a-z])(?=[A-Z])/).filter(Boolean);
  if (parts.length > 1) {
    const sounds = parts.map((part) => derive(part, words, depth + 1));
    if (sounds.every(Boolean)) return sounds.join(' ');
  }
  // Een afkorting wordt gespeld.
  if (/^[A-Z]{2,6}$/.test(original)) {
    const letters = [...word].map((letter) => words.get(letter));
    if (letters.every(Boolean)) return letters.join(' ');
  }
  if (word.endsWith('s') && words.has(word.slice(0, -1))) return withS(words.get(word.slice(0, -1)));
  // Twee bekende woorden aan elkaar.
  for (let i = 3; i <= word.length - 3; i++) {
    if (words.has(word.slice(0, i)) && words.has(word.slice(i))) return `${words.get(word.slice(0, i))} ${words.get(word.slice(i))}`;
  }
  return null;
}

// Schrijft de klanken van onbekende woorden naar een eigen woordenlijst. Geeft de woorden terug die niet lukten.
function extraLexicon(texts, dir, accent, target) {
  const words = loadLexicon(dir, accent);
  const extra = new Map();
  const unknown = new Set();
  for (const token of texts.join(' ').match(/[A-Za-z][A-Za-z'-]*/g) ?? []) {
    const clean = token.replace(/^'+|'+$/g, '');
    if (!clean || words.has(clean.toLowerCase()) || extra.has(clean.toLowerCase())) continue;
    const sounds = derive(clean, words);
    if (sounds) extra.set(clean.toLowerCase(), sounds);
    else unknown.add(clean);
  }
  fs.writeFileSync(target, extra.size ? [...extra].map(([word, sounds]) => `${word} ${sounds}`).join('\n') + '\n' : '');
  return [...unknown];
}

// ---------- Inspreken ----------

let sherpa = null;
const engine = () => {
  // Pas laden als er gesproken wordt: wie geen stem kiest, heeft dit nooit nodig.
  sherpa ??= require('sherpa-onnx-node');
  return sherpa;
};

async function open(voice, { signal, onPercent, workDir }) {
  const dir = await tools.voiceModel({ signal, onPercent });
  const extra = path.join(workDir, 'extra-lexicon.txt');
  return {
    dir,
    extra,
    create: () => engine().OfflineTts.createAsync({
      model: {
        kokoro: {
          model: path.join(dir, 'model.onnx'), voices: path.join(dir, 'voices.bin'), tokens: path.join(dir, 'tokens.txt'),
          // Een lege extra woordenlijst laat de stem na het eerste woord stoppen; alleen meegeven als er iets in staat.
          lexicon: [path.join(dir, `lexicon-${voice.accent}-en.txt`), ...(fs.statSync(extra, { throwIfNoEntry: false })?.size > 2 ? [extra] : [])].join(','),
        },
        numThreads: Math.max(1, Math.min(4, require('node:os').availableParallelism() - 1)),
        provider: 'cpu',
      },
      maxNumSentences: 1,
    }),
  };
}

async function say(tts, voice, text, speed) {
  // Electron staat geen gedeeld geheugen met de addon toe; daarom een eigen kopie van het geluid.
  const audio = await tts.generateAsync({ text, enableExternalBuffer: false, generationConfig: new (engine().GenerationConfig)({ sid: voice.sid, speed }) });
  return { samples: audio.samples, rate: audio.sampleRate };
}

// Geeft een functie die alle zinnen inspreekt op een snelheid (1 is normaal).
async function kokoroSynth(voice, texts, { signal, onPercent, workDir }) {
  const model = await open(voice, { signal, onPercent, workDir });
  const unknown = extraLexicon(texts, model.dir, voice.accent, model.extra);
  if (unknown.length) console.error('Woorden die de stem niet kent:', unknown.join(', '));
  signal?.throwIfAborted();
  const tts = await model.create();
  return async (speed) => {
    const spoken = [];
    for (const text of texts) {
      signal?.throwIfAborted();
      spoken.push(await say(tts, voice, text, speed));
    }
    return spoken;
  };
}

// Qwen spreekt alles in een keer in. Sneller praten kan het niet zelf; dat doet ffmpeg zonder de toonhoogte te veranderen.
async function qwenSynth(voice, texts, { signal, workDir }) {
  const outDir = path.join(workDir, `stem-${randomUUID()}`);
  let spoken;
  try {
    spoken = (await qwen.speak(texts, voice, { signal, outDir })).map(readWave);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  return async (speed) => {
    if (speed === 1) return spoken;
    const { ffmpeg } = await tools.ffmpeg({ signal, onPercent: () => {} });
    const faster = [];
    for (const audio of spoken) faster.push(await stretch(ffmpeg, audio, speed, workDir, signal));
    return faster;
  };
}

async function stretch(ffmpeg, { samples, rate }, speed, workDir, signal) {
  const [from, to] = ['in', 'uit'].map((name) => path.join(workDir, `tempo-${randomUUID()}-${name}.wav`));
  try {
    writeWave(from, samples, rate);
    await run(ffmpeg, ['-v', 'error', '-y', '-i', from, '-filter:a', `atempo=${speed.toFixed(3)}`, '-ar', String(rate), '-ac', '1', '-c:a', 'pcm_s16le', to], { signal });
    return readWave(to);
  } finally {
    fs.rmSync(from, { force: true });
    fs.rmSync(to, { force: true });
  }
}

// Spreekt de zinnen in en zet ze op hun plek in de tijd. Past het niet, dan praat de stem iets sneller.
// Geeft { file, lines } terug: lines met de echte begin- en eindtijd van elke zin.
async function speak(narration, voiceId, duration, { signal, onPercent, workDir, target }) {
  const voice = find(voiceId);
  if (!voice) throw new Error('Onbekende stem');
  const lines = narration
    .map((line) => ({ start: Math.max(0, Number(line.start) || 0), text: normalize(line.text) }))
    .filter(({ text }) => /[a-z]/i.test(text))
    .sort((a, b) => a.start - b.start);
  if (!lines.length) return null;
  const texts = lines.map(({ text }) => text);
  const synth = voice.engine === 'qwen' ? await qwenSynth(voice, texts, { signal, workDir }) : await kokoroSynth(voice, texts, { signal, onPercent, workDir });
  let speed = 1;
  let spoken;
  let placed;
  for (let attempt = 0; attempt < 2; attempt++) {
    spoken = (await synth(speed)).map((audio, i) => ({ ...lines[i], ...audio }));
    placed = place(spoken, duration);
    const overrun = placed.at(-1).end - (duration - END_MARGIN);
    if (overrun <= 0 || speed >= MAX_SPEED) break;
    const talking = spoken.reduce((sum, { samples, rate }) => sum + samples.length / rate, 0);
    speed = Math.min(MAX_SPEED, (talking + overrun) / talking + 0.02);
  }
  // Wat pas na het einde zou beginnen, valt weg.
  const dropped = placed.filter(({ start }) => start >= duration - END_MARGIN);
  if (dropped.length) console.error('Zinnen vallen buiten de video:', dropped.map(({ text }) => text).join(' | '));
  placed = placed.filter(({ start }) => start < duration - END_MARGIN);
  if (!placed.length) return null;
  const rate = spoken[0].rate;
  const total = new Float32Array(Math.ceil(duration * rate));
  for (const line of placed) {
    const from = Math.round(line.start * rate);
    if (from >= total.length) continue;
    total.set(line.samples.subarray(0, Math.max(0, total.length - from)), from);
  }
  // Zachtjes uitfaden als de laatste zin toch over het einde loopt.
  const fade = Math.round(0.15 * rate);
  for (let i = 0; i < fade; i++) total[total.length - 1 - i] *= i / fade;
  writeWave(target, total, rate);
  return { file: target, lines: placed.map(({ start, end, text }) => ({ start: round(start), end: round(Math.min(end, duration)), text })) };
}

const round = (value) => Math.round(value * 100) / 100;

// Zinnen komen niet eerder dan gevraagd en overlappen nooit; zo nodig schuiven ze naar achteren.
function place(spoken, duration) {
  let end = 0;
  const placed = spoken.map((line) => {
    const length = line.samples.length / line.rate;
    const start = Math.max(line.start, end ? end + GAP : 0);
    end = start + length;
    return { ...line, start, end };
  });
  // Loopt het over het einde, schuif dan alles terug zover de ruimte aan het begin dat toelaat.
  const overrun = end - (duration - END_MARGIN);
  if (overrun > 0) {
    const room = Math.max(0, Math.min(overrun, placed[0].start - 0.1));
    for (const line of placed) {
      line.start -= room;
      line.end -= room;
    }
    // Daarna de pauzes tussen zinnen korter maken.
    let left = overrun - room;
    for (let i = 1; i < placed.length && left > 0; i++) {
      const gap = placed[i].start - placed[i - 1].end;
      const take = Math.min(left, Math.max(0, gap - GAP));
      for (let j = i; j < placed.length; j++) {
        placed[j].start -= take;
        placed[j].end -= take;
      }
      left -= take;
    }
  }
  return placed;
}

// Een kort voorbeeld van de stem, als WAV-bestand.
async function sample(voiceId, { signal, onPercent, workDir }) {
  const voice = find(voiceId);
  if (!voice) throw new Error('Onbekende stem');
  // Van een Qwen-stem is de referentieopname zelf het voorbeeld; daar is geen videokaart voor nodig.
  if (voice.engine === 'qwen') return voice.ref;
  const model = await open(voice, { signal, onPercent, workDir });
  extraLexicon([SAMPLE_TEXT], model.dir, voice.accent, model.extra);
  const tts = await model.create();
  const { samples, rate } = await say(tts, voice, SAMPLE_TEXT, 1);
  const target = path.join(workDir, `voorbeeld-${voice.id}.wav`);
  writeWave(target, samples, rate);
  return target;
}

module.exports = { list, find, speak, sample, designVoice, keepVoice, removeVoice, normalize, derive, place, readWave, writeWave };
