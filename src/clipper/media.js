const fs = require('node:fs');
const path = require('node:path');
const { run } = require('./process');

const SIZES = { '9:16': [1080, 1920], '1:1': [1080, 1080], '16:9': [1920, 1080] };
const SAMPLE_RATE = 8000;
// De golfvorm heeft tien waarden per seconde, van 0 tot 255.
const WAVE_RATE = 10;

async function probe({ ffprobe }, file, { signal } = {}) {
  const output = await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', file], { signal });
  const { format, streams = [] } = JSON.parse(output);
  return {
    duration: Number(format?.duration) || 0,
    hasVideo: streams.some((stream) => stream.codec_type === 'video'),
    hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
  };
}

async function waveform({ ffmpeg }, file, { signal }) {
  const levels = [];
  const perBucket = SAMPLE_RATE / WAVE_RATE;
  let sum = 0;
  let count = 0;
  let odd = null;
  await run(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 's16le', '-'], {
    signal,
    onData: (chunk) => {
      const data = odd ? Buffer.concat([odd, chunk]) : chunk;
      const end = data.length - (data.length % 2);
      odd = end < data.length ? data.subarray(end) : null;
      for (let i = 0; i < end; i += 2) {
        sum += data.readInt16LE(i) ** 2;
        if (++count === perBucket) {
          levels.push(Math.sqrt(sum / count));
          sum = 0;
          count = 0;
        }
      }
    },
  });
  const max = levels.reduce((highest, level) => Math.max(highest, level), 1);
  return levels.map((level) => Math.round((level / max) * 255));
}

async function thumbnail({ ffmpeg }, file, target, duration, { signal }) {
  await run(ffmpeg, ['-v', 'error', '-y', '-ss', String(duration * 0.2), '-i', file, '-vf', 'thumbnail=50,scale=320:180:force_original_aspect_ratio=increase,crop=320:180', '-frames:v', '1', target], { signal });
}

function videoFilter(format, { fit, focus }) {
  const [width, height] = SIZES[format];
  if (fit === 'blur') {
    return `split[a][b];[a]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=40[back];`
      + `[b]scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2[front];`
      + '[back][front]overlay=(W-w)/2:(H-h)/2,setsar=1';
  }
  const ratio = width / height;
  return `crop=w='min(iw,ih*${ratio})':h='min(ih,iw/${ratio})':x='(iw-ow)*${focus}':y='(ih-oh)/2',scale=${width}:${height},setsar=1`;
}

// overlay is een doorzichtige PNG op ware grootte met de tekst, getekend door de interface.
async function exportClip({ ffmpeg }, { file, clip, format, overlay, target }, { signal, onPercent }) {
  const length = clip.end - clip.start;
  const temp = `${target}.bezig.mp4`;
  const image = `${target}.tekst.png`;
  try {
    if (overlay) fs.writeFileSync(image, overlay);
    const filter = `[0:v]${videoFilter(format, clip)}${overlay ? '[base];[base][1:v]overlay=0:0' : ''},format=yuv420p[out]`;
    await run(ffmpeg, [
      '-v', 'error', '-y', '-nostats', '-progress', 'pipe:1',
      '-ss', clip.start.toFixed(3), '-t', length.toFixed(3), '-i', file,
      ...(overlay ? ['-i', image] : []),
      '-filter_complex', filter, '-map', '[out]', '-map', '0:a:0?',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', temp,
    ], {
      signal,
      onLine: (line) => {
        const time = line.match(/^out_time_us=(\d+)/);
        if (time) onPercent(Math.min(99, Math.floor((Number(time[1]) / 1e6 / length) * 100)));
      },
    });
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
    fs.rmSync(image, { force: true });
  }
}

// Maakt van een titel een geldige Windows-bestandsnaam.
function safeName(value, fallback) {
  const name = value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '');
  return !name || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? fallback : name;
}

function freePath(dir, name) {
  for (let i = 1; ; i++) {
    const target = path.join(dir, `${name}${i > 1 ? ` (${i})` : ''}.mp4`);
    if (!fs.existsSync(target)) return target;
  }
}

module.exports = { WAVE_RATE, probe, waveform, thumbnail, exportClip, safeName, freePath };
