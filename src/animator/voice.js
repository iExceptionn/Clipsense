// Spreekt de voice-over in met Kokoro, een gratis Engels stemmodel dat op de processor van deze pc draait.
// Het model (Apache 2.0) wordt de eerste keer opgehaald, net als ffmpeg. Er gaat niets van de pc af.
const fs = require('node:fs');
const path = require('node:path');
const tools = require('../clipper/tools');

// sid is de plek van de stem in het model; zie speaker_names in model.int8.onnx.
const VOICES = [
  { id: 'heart', sid: 3, name: 'Heart', accent: 'us', gender: 'f' },
  { id: 'bella', sid: 2, name: 'Bella', accent: 'us', gender: 'f' },
  { id: 'michael', sid: 16, name: 'Michael', accent: 'us', gender: 'm' },
  { id: 'fenrir', sid: 14, name: 'Fenrir', accent: 'us', gender: 'm' },
  { id: 'emma', sid: 21, name: 'Emma', accent: 'gb', gender: 'f' },
  { id: 'george', sid: 26, name: 'George', accent: 'gb', gender: 'm' },
];
const SAMPLE_TEXT = "Hi! This is how I'll sound in your videos.";
// Stilte tussen twee zinnen, en hoe snel de stem hooguit mag praten om binnen de video te blijven.
const GAP = 0.2;
const MAX_SPEED = 1.2;
const END_MARGIN = 0.4;

const find = (id) => VOICES.find((voice) => voice.id === id) ?? null;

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
          model: path.join(dir, 'model.int8.onnx'), voices: path.join(dir, 'voices.bin'), tokens: path.join(dir, 'tokens.txt'),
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
  const model = await open(voice, { signal, onPercent, workDir });
  const unknown = extraLexicon(lines.map(({ text }) => text), model.dir, voice.accent, model.extra);
  if (unknown.length) console.error('Woorden die de stem niet kent:', unknown.join(', '));
  signal?.throwIfAborted();
  const tts = await model.create();
  let speed = 1;
  let spoken;
  let placed;
  for (let attempt = 0; attempt < 2; attempt++) {
    spoken = [];
    for (const line of lines) {
      signal?.throwIfAborted();
      spoken.push({ ...line, ...(await say(tts, voice, line.text, speed)) });
    }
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
  engine().writeWave(target, { samples: total, sampleRate: rate });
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
  const model = await open(voice, { signal, onPercent, workDir });
  extraLexicon([SAMPLE_TEXT], model.dir, voice.accent, model.extra);
  const tts = await model.create();
  const { samples, rate } = await say(tts, voice, SAMPLE_TEXT, 1);
  const target = path.join(workDir, `voorbeeld-${voice.id}.wav`);
  engine().writeWave(target, { samples, sampleRate: rate });
  return target;
}

module.exports = { VOICES, find, speak, sample, normalize, derive, place };
