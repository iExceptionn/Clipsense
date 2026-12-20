// Aanroepen van yt-dlp, gedeeld door YouTube en Twitch.
const fs = require('node:fs');
const path = require('node:path');
const { run } = require('./process');

const COMMON = [
  '--ignore-config', '--no-playlist', '--no-warnings', '--encoding', 'utf-8',
  // YouTube vraagt een JavaScript-motor; de Node in Clipsense zelf volstaat.
  '--js-runtimes', `node:${process.execPath}`,
];
const ENV = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };

function errorCode(error) {
  const text = error.stderr ?? '';
  if (/no space left/i.test(text)) return 'clipDiskFull';
  if (/private video|video unavailable|removed|not available|does not exist|subscriber|members-only|join this channel/i.test(text)) return 'clipUnavailable';
  if (/sign in to confirm|age/i.test(text) && /sign in/i.test(text)) return 'clipBlocked';
  if (/getaddrinfo|timed out|unable to connect|network|resolve host/i.test(text)) return 'clipOffline';
  return 'clipDownloadFailed';
}

async function call(ytDlp, args, options) {
  try {
    return await run(ytDlp, [...COMMON, ...args], { env: ENV, ...options });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw Object.assign(error, { code: errorCode(error) });
  }
}

// args kiest de kwaliteit en verschilt per site.
async function download(ytDlp, ffmpegDir, link, dir, args, { signal, onPercent }) {
  fs.mkdirSync(dir, { recursive: true });
  await call(ytDlp, [
    ...args,
    '--merge-output-format', 'mp4', '--ffmpeg-location', ffmpegDir,
    '--newline', '--progress', '--progress-template', 'download:CLIP %(progress._percent_str)s',
    '--output', path.join(dir, 'video.%(ext)s'), '--', link,
  ], {
    signal,
    onLine: (line) => {
      const percent = line.match(/^CLIP\s+([\d.]+)%/);
      if (percent) onPercent(Math.floor(Number(percent[1])));
    },
  });
  const name = fs.readdirSync(dir).find((item) => /^video\.(mp4|mkv|webm)$/.test(item));
  if (!name) throw Object.assign(new Error('Geen videobestand na het downloaden'), { code: 'clipDownloadFailed' });
  return path.join(dir, name);
}

module.exports = { call, download };
