// Koppeling met de Claude Code die de gebruiker zelf heeft geïnstalleerd. Inloggen gebeurt
// volledig in Claude Code; Clipsense leest alleen de status en ziet geen inloggegevens.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run } = require('./clipper/process');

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

// Stelt een vraag via Claude Code. Zonder hulpmiddelen en instellingen van de gebruiker, zodat
// tekst van een videopagina niets op de pc kan uitvoeren.
async function ask({ prompt, schema, signal }) {
  const fail = (code) => Object.assign(new Error(code), { code });
  const executable = findExecutable();
  if (!executable) throw fail('claudeNotConnected');
  // Een API-sleutel op de pc zou anders voorgaan op het abonnement.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC_|CLAUDECODE$)/i.test(name)));
  let output;
  try {
    output = await run(executable, [
      '-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema), '--model', 'sonnet',
      '--tools', '', '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence',
    ], { input: prompt, signal, env, cwd: os.tmpdir() });
  } catch (error) {
    if (signal?.aborted || !error.stdout?.length) throw error;
    output = error.stdout;
  }
  const answer = JSON.parse(output.toString('utf8'));
  if (answer.structured_output) return answer.structured_output;
  const text = String(answer.result ?? '');
  if (/limit/i.test(text)) throw fail('claudeLimit');
  if (/log ?in|auth/i.test(text)) throw fail('claudeNotConnected');
  throw new Error(`Claude Code gaf geen bruikbaar antwoord: ${text.slice(0, 200)}`);
}

module.exports = { ask, refresh, signIn, getState: () => state };
