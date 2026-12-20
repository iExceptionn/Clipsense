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

module.exports = { ytDlp, ffmpeg };
