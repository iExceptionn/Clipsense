// Speelt een animatie beeld voor beeld af in een verborgen venster en maakt er een video van.
const { BrowserWindow, nativeImage, protocol, session } = require('electron');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { run } = require('../clipper/process');

const SCHEME = 'clipsense-animation';
const FPS = 30;
const SAMPLE_RATE = 48_000;
const SOUND_TIMEOUT_MS = 60_000;
const LOAD_TIMEOUT_MS = 60_000;
const FRAME_TIMEOUT_MS = 20_000;
const THREE_DIR = path.dirname(require.resolve('three'));
// De addons van three.js die de animatie krijgt. Ze importeren 'three'; dat wordt hier de eigen kopie.
// In de geïnstalleerde app staan ze in three-addons (zie electron-builder.config.js).
const ADDONS_DIR = [path.join(__dirname, '..', '..', 'three-addons'), path.join(THREE_DIR, '..', 'examples', 'jsm')].find((dir) => fs.existsSync(dir));
const FONT_DIR = path.join(__dirname, '..', 'fonts');
const FILES = {
  'index.html': path.join(__dirname, 'stage', 'index.html'),
  'stage.js': path.join(__dirname, 'stage', 'stage.js'),
  'archivo.woff2': path.join(__dirname, '..', 'fonts', 'archivo-latin-standard-normal.woff2'),
  'three.module.js': path.join(THREE_DIR, 'three.module.js'),
  'three.core.js': path.join(THREE_DIR, 'three.core.js'),
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png' };
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:";

// Moet gebeuren voordat Electron klaar is met starten.
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true } }]);

// Fouten in de code van Claude; die krijgt hij terug om ze te verbeteren.
class AnimationError extends Error {}

function withTimeout(promise, milliseconds, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('Geannuleerd'));
    const timer = setTimeout(() => reject(new AnimationError('The animation did not respond in time')), milliseconds);
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    });
  });
}

// De code komt van een taalmodel en wordt dus niet vertrouwd: een eigen sessie in het geheugen,
// zonder internet, bestanden, rechten of toegang tot de rest van Clipsense.
// Een bestand onder addons/, alleen binnen de map van de addons.
function addon(name) {
  const target = path.resolve(ADDONS_DIR, name.slice('addons/'.length));
  if (!target.startsWith(ADDONS_DIR + path.sep) || path.extname(target) !== '.js' || !fs.existsSync(target)) return null;
  return fs.readFileSync(target, 'utf8').replace(/from ['"]three['"]/g, "from '/three.module.js'");
}

// De 3D-lettertypen als module, want fetch mag niet in het venster.
const font3d = (name) => {
  const weight = name.match(/^font3d-(regular|bold)\.js$/)?.[1];
  return weight ? `export default ${fs.readFileSync(path.join(FONT_DIR, `archivo-3d-${weight}.json`), 'utf8')};` : null;
};

function createSession(code, imageFiles) {
  const partition = session.fromPartition(`animation-${randomUUID()}`);
  partition.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  partition.setPermissionCheckHandler(() => false);
  partition.webRequest.onBeforeRequest(({ url }, callback) => callback({ cancel: !/^(clipsense-animation|data|blob|devtools):/.test(url) }));
  partition.protocol.handle(SCHEME, (request) => {
    const name = new URL(request.url).pathname.slice(1);
    const image = name.match(/^image-(\d+)\.png$/);
    const file = image ? imageFiles[Number(image[1])] : Object.hasOwn(FILES, name) ? FILES[name] : null;
    const generated = name === 'animation.js' ? code : name.startsWith('addons/') ? addon(name) : font3d(name);
    if (generated == null && !file) return new Response(null, { status: 404 });
    return new Response(generated ?? fs.readFileSync(file), {
      headers: { 'content-type': TYPES[path.extname(name)], 'content-security-policy': POLICY },
    });
  });
  return partition;
}

// Opent een animatie. Geeft functies terug om beelden te pakken; sluit hem altijd met close.
async function open({ code, size: [width, height], duration, imageFiles, narration = [], captions = false, signal }) {
  const window = new BrowserWindow({
    show: false, width, height, useContentSize: true, frame: false, skipTaskbar: true,
    webPreferences: {
      session: createSession(code, imageFiles), offscreen: { deviceScaleFactor: 1 }, backgroundThrottling: false,
      sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false,
    },
  });
  const { webContents } = window;
  webContents.setAudioMuted(true);
  webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const close = () => {
    if (window.isDestroyed()) return;
    // Een oneindige lus in de animatie mag het sluiten niet tegenhouden.
    webContents.forcefullyCrashRenderer();
    window.destroy();
  };
  const crashed = new Promise((_resolve, reject) => {
    webContents.once('render-process-gone', () => reject(new AnimationError('The animation crashed or used too much memory')));
  });
  crashed.catch(() => {});
  // Fouten komen als tekst terug, want van een fout uit de pagina blijft de uitleg anders niet bewaard.
  const call = async (expression, milliseconds) => {
    const { error, value } = await withTimeout(Promise.race([crashed, webContents.executeJavaScript(
      `${expression}.then((value) => ({ value: value ?? null }), (error) => ({ error: String(error?.stack ?? error) }))`,
    )]), milliseconds, signal);
    if (error) throw new AnimationError(error.slice(0, 1500));
    return value;
  };
  try {
    await withTimeout(window.loadURL(`${SCHEME}://stage/index.html`), LOAD_TIMEOUT_MS, signal);
    webContents.on('will-navigate', (event) => event.preventDefault());
    webContents.debugger.attach();
    await webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await call(`window.prepare(${JSON.stringify({ width, height, duration, imageCount: imageFiles.length, narration, captions })})`, LOAD_TIMEOUT_MS);
  } catch (error) {
    close();
    throw error;
  }
  // Een JPEG van het beeld op dit tijdstip. Verkleinen gebeurt hier, want een verkleinde schermafbeelding is zwart.
  const frame = async (time, scale = 1) => {
    await call(`window.show(${time})`, FRAME_TIMEOUT_MS);
    const { data } = await withTimeout(Promise.race([crashed, webContents.debugger.sendCommand('Page.captureScreenshot', {
      format: 'jpeg', quality: 96, optimizeForSpeed: true, clip: { x: 0, y: 0, width, height, scale: 1 },
    })]), FRAME_TIMEOUT_MS, signal);
    const image = Buffer.from(data, 'base64');
    return scale === 1 ? image : nativeImage.createFromBuffer(image).resize({ width: Math.round(width * scale), quality: 'best' }).toJPEG(85);
  };
  // Het geluid als ruwe 16-bits stereo op 48 kHz, of null als de animatie geen geluid maakt.
  const sound = async () => {
    // Een lange video heeft meer geluid om te berekenen.
    const data = await call(`window.sound(${JSON.stringify({ duration, sampleRate: SAMPLE_RATE })})`, Math.max(SOUND_TIMEOUT_MS, duration * 3000));
    return typeof data === 'string' ? Buffer.from(data, 'base64') : null;
  };
  return { frame, sound, close };
}

// Het geluid onder de video: muziek en effecten, een stem, of allebei. De muziek gaat zachter als de stem praat.
function audioArgs(sound, voice, duration) {
  if (!sound && !voice) return [];
  const loud = 'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000';
  const voiceInput = sound ? 2 : 1;
  let graph;
  if (sound && voice) {
    graph = `[${voiceInput}:a]aresample=48000,aformat=channel_layouts=stereo,asplit=2[key][talk];`
      + `[1:a]volume=0.7[music];[music][key]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=450[ducked];`
      + `[ducked][talk]amix=inputs=2:duration=first:normalize=0,${loud}[a]`;
  } else if (voice) {
    graph = `[${voiceInput}:a]aresample=48000,aformat=channel_layouts=stereo,apad,${loud}[a]`;
  } else graph = `[1:a]${loud}[a]`;
  return ['-filter_complex', graph, '-map', '0:v', '-map', '[a]', '-c:a', 'aac', '-b:a', '192k', '-t', String(duration)];
}

// sound is ruwe 16-bits stereo op 48 kHz, of null voor een video zonder geluid. voice is een WAV-bestand of null.
async function record({ ffmpeg }, animation, duration, target, { sound, voice, signal, onPercent }) {
  const count = Math.round(duration * FPS);
  const temp = `${target}.bezig.mp4`;
  const soundFile = `${target}.geluid.raw`;
  try {
    if (sound) fs.writeFileSync(soundFile, sound);
    await run(ffmpeg, [
      '-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-',
      ...(sound ? ['-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '2', '-i', soundFile] : []),
      ...(voice ? ['-i', voice] : []),
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '16',
      // Even hard als andere video's op sociale media, zonder dat pieken vervormen.
      ...audioArgs(sound, voice, duration),
      '-movflags', '+faststart', temp,
    ], {
      signal,
      feed: async (input) => {
        for (let i = 0; i < count; i++) {
          const image = await animation.frame(i / FPS);
          if (!input.write(image)) await once(input, 'drain', { signal });
          onPercent(Math.floor(((i + 1) / count) * 100));
        }
      },
    });
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
    fs.rmSync(soundFile, { force: true });
  }
}

module.exports = { open, record, AnimationError };
