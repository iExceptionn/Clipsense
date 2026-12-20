// Koppeling met de Claude Code die de gebruiker zelf heeft geïnstalleerd. Inloggen gebeurt
// volledig in Claude Code; Clipsense leest alleen de status en ziet geen inloggegevens.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const STATUS_TIMEOUT_MS = 20_000;

// status: unknown | missing | signedOut | ready | error
let state = { status: 'unknown', plan: null };

function findExecutable() {
  const candidates = [
    path.join(os.homedir(), '.local', 'bin', 'claude.exe'),
    ...(process.env.PATH ?? '').split(path.delimiter).filter(path.isAbsolute).map((dir) => path.join(dir, 'claude.exe')),
    path.join(process.env.APPDATA ?? os.homedir(), 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
  ];
  return candidates.find((file) => fs.existsSync(file)) ?? null;
}

function readStatus(executable) {
  return new Promise((resolve, reject) => {
    execFile(executable, ['auth', 'status', '--json'], { timeout: STATUS_TIMEOUT_MS, windowsHide: true }, (error, stdout) => {
      // Uitgelogd geeft exitcode 1, maar wel geldige JSON.
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(error ?? new Error('Onverwachte uitvoer van claude auth status'));
      }
    });
  });
}

async function refresh() {
  const executable = findExecutable();
  if (!executable) {
    state = { status: 'missing', plan: null };
    return;
  }
  try {
    const { loggedIn, subscriptionType } = await readStatus(executable);
    state = loggedIn === true
      ? { status: 'ready', plan: typeof subscriptionType === 'string' ? subscriptionType : null }
      : { status: 'signedOut', plan: null };
  } catch (error) {
    console.error('Status van Claude Code opvragen mislukt:', error.message);
    state = { status: 'error', plan: null };
  }
}

// Opent de eigen inlogprocedure van Claude Code in een zichtbaar venster.
function signIn() {
  const executable = findExecutable();
  if (!executable) return;
  spawn('cmd.exe', ['/d', '/s', '/c', `"start "Claude Code" "${executable}" auth login"`], {
    windowsVerbatimArguments: true,
    windowsHide: true,
    stdio: 'ignore',
  }).on('error', (error) => console.error('Inlogvenster openen mislukt:', error.message));
}

module.exports = { refresh, signIn, getState: () => state };
