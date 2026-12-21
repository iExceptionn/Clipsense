// Haalt de programma's op die video's binnenhalen en knippen. Dat gebeurt bij de eerste video,
// zodat de installer klein blijft en yt-dlp actueel blijft zonder nieuwe versie van Clipsense.
const { app, net } = require('electron');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { run } = require('./process');

const YT_DLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
const FFMPEG_URL = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download';
const FFMPEG_ZIP = 'ffmpeg-master-latest-win64-gpl.zip';
// YouTube verandert vaak, dus kijk elke paar dagen of er een nieuwere yt-dlp is.
const YT_DLP_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

const dir = () => path.join(app.getPath('userData'), 'tools');
const file = (name) => path.join(dir(), name);

async function get(url, signal) {
  const response = await net.fetch(url, { signal });
  if (!response.ok) throw new Error(`${url} gaf status ${response.status}`);
  return response;
}

async function publishedHash(url, name, signal) {
  const text = await (await get(url, signal)).text();
  const line = text.split(/\r?\n/).map((item) => item.trim().split(/\s+\*?/)).find((item) => item[1] === name);
  if (!/^[0-9a-f]{64}$/i.test(line?.[0] ?? '')) throw new Error(`Geen controlegetal gevonden voor ${name}`);
  return line[0].toLowerCase();
}

async function hashFile(name) {
  const hash = createHash('sha256');
  await pipeline(fs.createReadStream(name), hash);
  return hash.digest('hex');
}

// Een bestand komt pas op zijn plek als het controlegetal klopt.
async function download(url, target, expected, { signal, onPercent }) {
  fs.mkdirSync(dir(), { recursive: true });
  const temp = `${target}.download`;
  try {
    const response = await get(url, signal);
    const total = Number(response.headers.get('content-length'));
    let received = 0;
    const body = Readable.fromWeb(response.body);
    body.on('data', (chunk) => {
      received += chunk.length;
      if (total) onPercent(Math.floor((received / total) * 100));
    });
    await pipeline(body, fs.createWriteStream(temp));
    if (await hashFile(temp) !== expected) throw new Error(`Controlegetal van ${path.basename(target)} klopt niet`);
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

async function ytDlp({ signal, onPercent }) {
  const target = file('yt-dlp.exe');
  const exists = fs.existsSync(target);
  if (!exists || Date.now() - fs.statSync(target).mtimeMs > YT_DLP_MAX_AGE_MS) {
    try {
      const expected = await publishedHash(`${YT_DLP_URL}/SHA2-256SUMS`, 'yt-dlp.exe', signal);
      if (exists && await hashFile(target) === expected) fs.utimesSync(target, new Date(), new Date());
      else await download(`${YT_DLP_URL}/yt-dlp.exe`, target, expected, { signal, onPercent });
    } catch (error) {
      if (!exists || signal?.aborted) throw error;
      console.error('yt-dlp bijwerken mislukt, vorige versie gebruikt:', error.message);
    }
  }
  return target;
}

function installedFfmpeg() {
  const dirs = [dir(), ...(process.env.PATH ?? '').split(path.delimiter).filter(path.isAbsolute)];
  const found = dirs.find((item) => ['ffmpeg.exe', 'ffprobe.exe'].every((name) => fs.existsSync(path.join(item, name))));
  return found ? { ffmpeg: path.join(found, 'ffmpeg.exe'), ffprobe: path.join(found, 'ffprobe.exe') } : null;
}

async function ffmpeg({ signal, onPercent }) {
  const installed = installedFfmpeg();
  if (installed) return installed;
  const zip = file('ffmpeg.zip');
  const unpacked = file('ffmpeg');
  const expected = await publishedHash(`${FFMPEG_URL}/checksums.sha256`, FFMPEG_ZIP, signal);
  await download(`${FFMPEG_URL}/${FFMPEG_ZIP}`, zip, expected, { signal, onPercent });
  fs.mkdirSync(unpacked, { recursive: true });
  // De tar van Windows zelf kan ook zip-bestanden uitpakken.
  await run(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', zip, '-C', unpacked, '--strip-components=2', '*/bin/ffmpeg.exe', '*/bin/ffprobe.exe'], { signal });
  for (const name of ['ffprobe.exe', 'ffmpeg.exe']) fs.renameSync(path.join(unpacked, name), file(name));
  fs.rmSync(unpacked, { recursive: true, force: true });
  fs.rmSync(zip, { force: true });
  return installedFfmpeg();
}

// Het stemmodel Kokoro (Apache 2.0, via sherpa-onnx), alleen de bestanden voor Engels.
// Het volledige model: de int8-versie klinkt blikkeriger en is op de processor zelfs trager.
const VOICE_URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-multi-lang-v1_0.tar.bz2';
const VOICE_SHA256 = '60703707bc05ccd48d60e1eb723f38b07d6e474795a0b6a588d7220400e0f7a4';
const VOICE_FILES = ['model.onnx', 'voices.bin', 'tokens.txt', 'lexicon-us-en.txt', 'lexicon-gb-en.txt', 'LICENSE'];
let voiceDownload = null;

// Geeft de map met het stemmodel terug en haalt het de eerste keer op (ongeveer 350 MB).
function voiceModel({ signal, onPercent }) {
  const target = file('kokoro');
  if (VOICE_FILES.every((name) => fs.existsSync(path.join(target, name)))) return Promise.resolve(target);
  // Een voorbeeld beluisteren en een animatie maken mogen niet allebei gaan downloaden.
  voiceDownload ??= (async () => {
    const archive = file('kokoro.tar.bz2');
    const unpacked = `${target}.bezig`;
    try {
      await download(VOICE_URL, archive, VOICE_SHA256, { signal, onPercent });
      fs.rmSync(unpacked, { recursive: true, force: true });
      fs.mkdirSync(unpacked, { recursive: true });
      await run(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xjf', archive, '-C', unpacked, '--strip-components=1', ...VOICE_FILES.map((name) => `*/${name}`)], { signal });
      fs.rmSync(target, { recursive: true, force: true });
      fs.renameSync(unpacked, target);
      return target;
    } finally {
      fs.rmSync(unpacked, { recursive: true, force: true });
      fs.rmSync(archive, { force: true });
    }
  })().finally(() => { voiceDownload = null; });
  return voiceDownload;
}

module.exports = { ytDlp, ffmpeg, voiceModel, download };
