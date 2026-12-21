// Natuurlijke stemmen met Qwen3-TTS (Apache 2.0) op een NVIDIA-videokaart.
// Qwen draait alleen in Python. Daarom haalt Clipsense bij de installatie een eigen Python-omgeving op met uv:
// niets op de pc van de gebruiker zelf verandert, en weghalen is de map tools/qwen verwijderen.
// De worker (qwen/worker.py) blijft na gebruik even open, zodat een tweede vraag niet opnieuw hoeft te laden.
const { app } = require('electron');
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const tools = require('../clipper/tools');
const { run } = require('../clipper/process');

const UV_URL = 'https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-pc-windows-msvc.zip';
const UV_SHA256 = '4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f';
const PYTHON = '3.12';
// Vaste versies, zodat de installatie bij iedereen hetzelfde is. cu128 werkt van de RTX 20- tot en met de 50-serie.
const TORCH_INDEX = 'https://download.pytorch.org/whl/cu128';
const TORCH = ['torch==2.11.0', 'torchaudio==2.11.0'];
const PACKAGES = ['qwen-tts==0.1.1', 'transformers==4.57.3', 'accelerate==1.12.0', 'huggingface-hub==0.36.2', 'soundfile==0.14.0'];
const SETUP = 1; // Hoog dit op als de pakketten veranderen; dan installeert Clipsense opnieuw.
const ENV_BYTES = 4.9e9;
const MODELS = {
  'base-1.7b': { repo: 'Qwen/Qwen3-TTS-12Hz-1.7B-Base', revision: 'fd4b254389122332181a7c3db7f27e918eec64e3', bytes: 4.3e9 },
  'base-0.6b': { repo: 'Qwen/Qwen3-TTS-12Hz-0.6B-Base', revision: '5d83992436eae1d760afd27aff78a71d676296fc', bytes: 2.4e9 },
  design: { repo: 'Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign', revision: '5ecdb67327fd37bb2e042aab12ff7391903235d3', bytes: 4.3e9 },
};
// Kleiner dan dit past niet; tot ongeveer 8 GB wordt het kleinere model gebruikt.
const MIN_VRAM_GB = 5.5;
const LARGE_VRAM_GB = 7.5;
const IDLE_MS = 90_000;
const START_TIMEOUT_MS = 120_000;

const root = () => path.join(app.getPath('userData'), 'tools', 'qwen');
const at = (...parts) => path.join(root(), ...parts);
const python = () => at('env', 'Scripts', 'python.exe');
const fail = (code) => Object.assign(new Error(code), { code });

// ---------- Videokaart ----------

let gpuCheck = null;
// De NVIDIA-videokaart met het meeste geheugen, of null.
function gpu() {
  gpuCheck ??= (async () => {
    try {
      const smi = path.join(process.env.SystemRoot, 'System32', 'nvidia-smi.exe');
      const { stdout } = await promisify(execFile)(fs.existsSync(smi) ? smi : 'nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 15_000 });
      const cards = stdout.trim().split(/\r?\n/).map((line) => {
        const [name, memory] = line.split(',').map((part) => part.trim());
        return { name, vram: Number(memory) / 1024 };
      }).filter(({ vram }) => vram > 0);
      return cards.sort((a, b) => b.vram - a.vram)[0] ?? null;
    } catch {
      return null;
    }
  })();
  return gpuCheck;
}

const baseModel = (card) => (card.vram >= LARGE_VRAM_GB ? 'base-1.7b' : 'base-0.6b');

// ---------- Installeren ----------

const readyFile = () => at('ready.json');
const ready = () => {
  try {
    return JSON.parse(fs.readFileSync(readyFile(), 'utf8'));
  } catch {
    return null;
  }
};
// Pas na een geslaagde download staat dit bestand er; een afgebroken download telt dus niet.
const hasModel = (name) => fs.existsSync(at('models', name, 'clipsense-complete'));

async function status() {
  const card = await gpu();
  const installed = ready()?.setup === SETUP && card && hasModel(baseModel(card));
  return {
    gpu: card && { name: card.name, vram: Math.round(card.vram) },
    usable: Boolean(card && card.vram >= MIN_VRAM_GB),
    installed: Boolean(installed),
    designer: hasModel('design'),
    // Ongeveer, in GB: omgeving plus het model dat bij deze videokaart past.
    size: card ? Math.round((ENV_BYTES + MODELS[baseModel(card)].bytes) / 1e9) : null,
    installing: installing ? { ...progressState } : null,
  };
}

function folderSize(dir) {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      total += entry.isDirectory() ? folderSize(full) : fs.statSync(full, { throwIfNoEntry: false })?.size ?? 0;
    }
  } catch {}
  return total;
}

// Volgt de groei van een map terwijl er iets naartoe wordt geschreven.
function watch(dir, bytes, onFraction) {
  const timer = setInterval(() => onFraction(Math.min(0.99, folderSize(dir) / bytes)), 2000);
  return () => clearInterval(timer);
}

const uvEnv = () => ({
  ...process.env,
  UV_PYTHON_INSTALL_DIR: at('python'), UV_CACHE_DIR: at('cache'), UV_NO_CONFIG: '1', UV_PYTHON_PREFERENCE: 'only-managed',
});

const wait = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

// Een net geïnstalleerd python.exe kan even op slot zitten terwijl de virusscanner het controleert.
async function runPython(args, options) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run(python(), args, options);
    } catch (error) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || attempt === 10 || options.signal?.aborted) throw error;
      console.error(`Python nog op slot (${error.code}), opnieuw over 3 seconden`);
      await wait(3000);
    }
  }
}

let installing = null;
let progressState = { step: null, percent: 0 };

// Downloadt een model van Hugging Face naar models/<name>, op een vaste versie.
async function fetchModel(name, { signal, onFraction }) {
  if (hasModel(name)) return;
  const { repo, revision, bytes } = MODELS[name];
  const target = at('models', name);
  const stop = watch(target, bytes, onFraction);
  try {
    await runPython(['-I', '-c', 'import sys; from huggingface_hub import snapshot_download; snapshot_download(repo_id=sys.argv[1], revision=sys.argv[2], local_dir=sys.argv[3])', repo, revision, target], {
      signal, env: { ...process.env, HF_HUB_DISABLE_TELEMETRY: '1', HF_HUB_DISABLE_PROGRESS_BARS: '1', PYTHONIOENCODING: 'utf-8' },
    });
  } finally {
    stop();
  }
  if (!fs.existsSync(path.join(target, 'model.safetensors'))) throw new Error(`Model ${name} is niet compleet`);
  fs.writeFileSync(path.join(target, 'clipsense-complete'), revision);
}

// Installeert alles wat nodig is. onProgress krijgt { step, percent }. Een tweede aanroep wacht op de eerste.
function install({ signal, onProgress = () => {} } = {}) {
  installing ??= (async () => {
    const card = await gpu();
    if (!card || card.vram < MIN_VRAM_GB) throw fail('qwenNoGpu');
    const report = (step, from, to) => (fraction) => {
      progressState = { step, percent: Math.round(from + (to - from) * fraction) };
      onProgress({ ...progressState });
    };
    fs.mkdirSync(root(), { recursive: true });
    if (ready()?.setup !== SETUP) {
      const uv = at('uv', 'uv.exe');
      if (!fs.existsSync(uv)) {
        const archive = at('uv.zip');
        await tools.download(UV_URL, archive, UV_SHA256, { signal, onPercent: (percent) => report('qwenStepTools', 0, 2)(percent / 100) });
        fs.mkdirSync(at('uv'), { recursive: true });
        await run(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', at('uv')], { signal });
        fs.rmSync(archive, { force: true });
      }
      report('qwenStepTools', 2, 4)(0);
      fs.rmSync(at('env'), { recursive: true, force: true });
      await run(uv, ['venv', '--python', PYTHON, at('env')], { signal, env: uvEnv() });
      const stop = watch(at('env'), ENV_BYTES, report('qwenStepPython', 4, 55));
      try {
        await run(uv, ['pip', 'install', '--python', python(), ...TORCH, '--index-url', TORCH_INDEX], { signal, env: uvEnv() });
        // torch staat er dan al met CUDA; de rest komt van PyPI.
        await run(uv, ['pip', 'install', '--python', python(), ...PACKAGES], { signal, env: uvEnv() });
      } finally {
        stop();
      }
      // De downloadcache is gigabytes groot en daarna niet meer nodig.
      fs.rmSync(at('cache'), { recursive: true, force: true });
      // Pas klaar als Python echt start; daarna mag ook de worker het zonder wachten starten.
      await runPython(['-I', '-c', 'import torch, qwen_tts'], { signal, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
      fs.writeFileSync(readyFile(), JSON.stringify({ setup: SETUP }));
    }
    await fetchModel(baseModel(card), { signal, onFraction: report('qwenStepModel', 55, 100) });
    report('qwenStepModel', 100, 100)(1);
  })().finally(() => {
    installing = null;
    progressState = { step: null, percent: 0 };
  });
  return installing;
}

// ---------- De worker ----------

let worker = null; // { child, pending: Map, ready: Promise, idle }
let nextId = 1;

function killTree(child) {
  if (child.pid) execFile(path.join(process.env.SystemRoot, 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => {});
}

function stopWorker() {
  if (!worker) return;
  const { child, pending, idle } = worker;
  clearTimeout(idle);
  worker = null;
  killTree(child);
  for (const { reject } of pending.values()) reject(new Error('Stem gestopt'));
}

function startWorker() {
  if (worker) return worker;
  // Python kan niet in app.asar lezen, dus het script komt naast de omgeving te staan.
  const script = at('worker.py');
  const source = fs.readFileSync(path.join(__dirname, 'qwen', 'worker.py'), 'utf8');
  if (!fs.existsSync(script) || fs.readFileSync(script, 'utf8') !== source) fs.writeFileSync(script, source);
  const child = spawn(python(), ['-I', script, at('models')], {
    windowsHide: true,
    env: { ...process.env, HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1', PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1', TOKENIZERS_PARALLELISM: 'false' },
  });
  const pending = new Map();
  let errors = '';
  let rest = '';
  let started;
  const current = { child, pending, idle: null, ready: new Promise((resolve, reject) => { started = { resolve, reject }; }) };
  const timer = setTimeout(() => started.reject(new Error('De stem startte niet op tijd')), START_TIMEOUT_MS);
  child.stdout.on('data', (chunk) => {
    const lines = (rest + chunk.toString('utf8')).split(/\r?\n/);
    rest = lines.pop();
    for (const line of lines.filter((item) => item.startsWith('@@'))) {
      const message = JSON.parse(line.slice(2));
      if (message.ready) {
        clearTimeout(timer);
        if (message.cuda) started.resolve();
        else started.reject(fail('qwenNoGpu'));
        continue;
      }
      const job = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) job?.reject(Object.assign(new Error(message.error), { code: message.error === 'outOfMemory' ? 'qwenMemory' : undefined }));
      else job?.resolve(message.result);
    }
  });
  child.stderr.on('data', (chunk) => { errors = (errors + chunk).slice(-3000); });
  child.on('error', (error) => started.reject(error));
  child.on('close', (code) => {
    clearTimeout(timer);
    const error = new Error(`De stem stopte (${code}): ${errors.trim().split('\n').slice(-3).join(' ')}`);
    started.reject(error);
    for (const { reject } of pending.values()) reject(error);
    if (worker === current) worker = null;
  });
  current.ready.catch(() => {});
  worker = current;
  return current;
}

// Stuurt een opdracht naar de worker. Annuleren stopt de worker, want Qwen kan niet halverwege stoppen.
async function request(action, data, signal) {
  signal?.throwIfAborted();
  const abort = () => stopWorker();
  signal?.addEventListener('abort', abort, { once: true });
  let current;
  try {
    for (let attempt = 1; ; attempt++) {
      current = startWorker();
      clearTimeout(current.idle);
      try {
        await current.ready;
        break;
      } catch (error) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || attempt === 5 || signal?.aborted) throw error;
        stopWorker();
        await wait(3000);
      }
    }
    const id = nextId++;
    return await new Promise((resolve, reject) => {
      current.pending.set(id, { resolve, reject });
      current.child.stdin.write(`${JSON.stringify({ id, action, ...data })}\n`);
    });
  } finally {
    signal?.removeEventListener('abort', abort);
    if (current && worker === current && !current.pending.size) current.idle = setTimeout(stopWorker, IDLE_MS);
  }
}

// ---------- Inspreken ----------

// Een referentie moet een echt bestand zijn; bestanden in app.asar worden eerst gekopieerd.
function realFile(file) {
  if (!file.includes(`app.asar${path.sep}`)) return file;
  const target = at('voices', path.basename(file));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const data = fs.readFileSync(file);
  if (!fs.existsSync(target) || !fs.readFileSync(target).equals(data)) fs.writeFileSync(target, data);
  return target;
}

// Spreekt de zinnen in met de stem van de referentie. Geeft per zin een WAV-bestand in outDir.
async function speak(texts, { ref, refText }, { signal, outDir }) {
  const card = await gpu();
  const state = await status();
  if (!state.installed) throw fail('qwenMissing');
  fs.mkdirSync(outDir, { recursive: true });
  const { files } = await request('speak', { model: baseModel(card), ref: realFile(ref), refText, texts, outDir }, signal);
  return files;
}

// Maakt een nieuwe stem uit een beschrijving. De eerste keer wordt het ontwerpmodel opgehaald.
async function design(description, text, target, { signal, onProgress = () => {} }) {
  if (!(await status()).installed) throw fail('qwenMissing');
  if (!hasModel('design')) {
    await fetchModel('design', { signal, onFraction: (fraction) => onProgress({ step: 'qwenStepDesigner', percent: Math.round(fraction * 100) }) });
    onProgress({ step: null, percent: null });
  }
  await request('design', { model: 'design', description, text, out: target }, signal);
  return target;
}

module.exports = { status, install, speak, design, stop: stopWorker };
