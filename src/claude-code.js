// Koppeling met de Claude Code die de gebruiker zelf heeft geïnstalleerd. Inloggen gebeurt
// volledig in Claude Code; Clipsense leest alleen de status en ziet geen inloggegevens.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseUsage } = require('./claude-usage');
const { run } = require('./clipper/process');
const settings = require('./settings');

const STATUS_TIMEOUT_MS = 20_000;

// Zonder hulpmiddelen, instellingen en bewaarde gesprekken van de gebruiker.
const ISOLATED = ['--tools', '', '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence'];

// status: unknown | missing | signedOut | ready | error
let state = { status: 'unknown', plan: null };
let usageSupported = true;

// Een API-sleutel op de pc zou anders voorgaan op het abonnement.
const subscriptionEnv = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC_|CLAUDECODE$)/i.test(name)));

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
async function ask(question) {
  // Een zelf gekozen model wordt nooit stilletjes vervangen.
  const { claudeModel } = settings.get();
  if (claudeModel !== 'auto') return askModel(claudeModel, question);
  if (question.quality !== 'best') return askModel('sonnet', question);
  try {
    return await askModel('opus', question);
  } catch (error) {
    // Niet elk abonnement heeft Opus, en Opus heeft soms een eigen limiet.
    if (question.signal?.aborted || error.code === 'claudeNotConnected') throw error;
    return askModel('sonnet', question);
  }
}

async function askModel(model, { system, content, schema, signal, quality, onUsage }) {
  const fail = (code) => Object.assign(new Error(code), { code });
  const executable = findExecutable();
  if (!executable) throw fail('claudeNotConnected');
  // Een eigen systeemprompt vervangt die van Claude Code: die is voor programmeren en kost bij elke beurt duizenden tokens.
  // Via een bestand, want een opdrachtregel heeft een maximale lengte.
  const systemFile = system ? path.join(os.tmpdir(), `clipsense-system-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`) : null;
  let output;
  try {
    if (systemFile) fs.writeFileSync(systemFile, system);
    output = await run(executable, [
      '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--json-schema', JSON.stringify(schema), '--model', model,
      ...(quality === 'quick' ? [] : ['--effort', 'high']),
      ...(systemFile ? ['--system-prompt-file', systemFile] : []),
      ...ISOLATED,
    ], { input: `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`, signal, env: subscriptionEnv(), cwd: os.tmpdir() });
  } catch (error) {
    if (signal?.aborted || !error.stdout?.length) throw error;
    output = error.stdout;
  } finally {
    if (systemFile) fs.rmSync(systemFile, { force: true });
  }
  // Elke regel is een bericht; het laatste met type result is het antwoord.
  const answer = output.toString('utf8').split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line))
    .findLast(({ type }) => type === 'result') ?? {};
  if (answer.usage) {
    const { input_tokens: input = 0, cache_read_input_tokens: read = 0, cache_creation_input_tokens: written = 0, output_tokens: output = 0 } = answer.usage;
    onUsage?.({ input: input + read + written, output });
  }
  if (answer.structured_output) return answer.structured_output;
  const text = String(answer.result ?? '');
  if (/limit/i.test(text)) throw fail('claudeLimit');
  if (/log ?in|auth/i.test(text)) throw fail('claudeNotConnected');
  if (/model/i.test(text)) throw fail('claudeModelUnavailable');
  throw new Error(`Claude Code gaf geen bruikbaar antwoord: ${text.slice(0, 200)}`);
}

// Het verbruik van het abonnement, zoals Claude Code het zelf toont met /usage. Dat kost geen tokens.
// Geeft null terug als het niet bekend is.
async function getUsage() {
  const executable = usageSupported && findExecutable();
  if (!executable) return null;
  try {
    const output = await run(executable, ['-p', '/usage', '--output-format', 'json', '--model', 'haiku', ...ISOLATED], {
      signal: AbortSignal.timeout(STATUS_TIMEOUT_MS), env: subscriptionEnv(), cwd: os.tmpdir(), input: '',
    });
    const answer = JSON.parse(output.toString('utf8'));
    // Kent deze versie het commando niet, dan is het als vraag aan Claude gesteld. Doe dat niet nog eens.
    if (answer.num_turns > 0) {
      usageSupported = false;
      return null;
    }
    const limits = parseUsage(String(answer.result ?? ''));
    return limits.length ? { limits, at: Date.now() } : null;
  } catch (error) {
    console.error('Verbruik van Claude opvragen mislukt:', error.message);
    return null;
  }
}

module.exports = { ask, getUsage, refresh, signIn, getState: () => state };
