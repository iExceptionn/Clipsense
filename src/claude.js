const { app, safeStorage } = require('electron');
const Anthropic = require('@anthropic-ai/sdk');
const fs = require('node:fs');
const path = require('node:path');
const settings = require('./settings');

const MODEL = 'claude-opus-5-5';
const MODELS = { auto: MODEL, fable: 'claude-fable-5-2', opus: MODEL, sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' };

let apiKey = null;

const keyFile = () => path.join(app.getPath('userData'), 'claude.key');

function createClient(key, options = {}) {
  return new Anthropic({
    apiKey: key,
    // Vast ingesteld, zodat omgevingsvariabelen op de pc de sleutel niet ergens anders heen sturen.
    authToken: null,
    baseURL: 'https://api.anthropic.com',
    timeout: 20_000,
    maxRetries: 1,
    ...options,
  });
}

// De sleutel staat versleuteld op schijf, gekoppeld aan het Windows-account van de gebruiker.
function load() {
  try {
    apiKey = safeStorage.decryptString(fs.readFileSync(keyFile()));
  } catch (error) {
    apiKey = null;
    if (error.code !== 'ENOENT') console.error('Opgeslagen Claude-sleutel is onleesbaar');
  }
}

// De interface krijgt nooit de hele sleutel, alleen het einde ter herkenning.
function getState() {
  return { connected: apiKey !== null, keyEnd: apiKey ? apiKey.slice(-4) : null };
}

// Geeft null terug als het gelukt is, anders een foutcode voor de interface.
async function connect(input) {
  const key = String(input ?? '').trim();
  if (!/^sk-ant-[\w-]{20,}$/.test(key)) return 'claudeKeyFormat';
  if (!safeStorage.isEncryptionAvailable()) return 'claudeNoEncryption';
  try {
    // Modelgegevens opvragen controleert de sleutel zonder dat het tokens kost.
    await createClient(key).models.retrieve(MODEL);
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return 'claudeKeyInvalid';
    if (error instanceof Anthropic.PermissionDeniedError || error instanceof Anthropic.NotFoundError) return 'claudeKeyNoAccess';
    if (error instanceof Anthropic.APIConnectionError) return 'claudeOffline';
    console.error('Claude koppelen mislukt, status:', error.status);
    return 'claudeUnavailable';
  }
  fs.writeFileSync(keyFile(), safeStorage.encryptString(key));
  apiKey = key;
  return null;
}

function disconnect() {
  fs.rmSync(keyFile(), { force: true });
  apiKey = null;
}

// Stelt Claude een vraag en geeft het antwoord terug in de vorm van het schema.
async function ask({ system, content, schema, signal, quality, onUsage, maxTokens = 32_000 }) {
  const fail = (code) => Object.assign(new Error(code), { code });
  if (!apiKey) throw fail('claudeNotConnected');
  const model = MODELS[settings.get().claudeModel];
  let message;
  try {
    message = await createClient(apiKey, { timeout: 10 * 60_000 }).beta.messages.stream({
      model,
      max_tokens: maxTokens,
      thinking: { type: 'adaptive' },
      output_config: { effort: quality === 'quick' ? 'medium' : 'high', format: { type: 'json_schema', schema } },
      // Weigert het veiligheidsfilter onterecht, dan neemt een ander model de vraag over. Haiku kent dat niet.
      ...(model !== MODELS.haiku && { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      // De regels blijven binnen een opdracht gelijk; uit de cache zijn ze goedkoper.
      ...(system && { system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] }),
      messages: [{ role: 'user', content }],
    }, { signal }).finalMessage();
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) throw fail('claudeKeyInvalid');
    if (error instanceof Anthropic.PermissionDeniedError || error instanceof Anthropic.NotFoundError) throw fail('claudeKeyNoAccess');
    if (error instanceof Anthropic.RateLimitError) throw fail('claudeLimit');
    if (error instanceof Anthropic.APIConnectionError) throw fail('claudeOffline');
    throw error;
  }
  const { input_tokens: input = 0, cache_read_input_tokens: read = 0, cache_creation_input_tokens: written = 0, output_tokens: output = 0 } = message.usage ?? {};
  onUsage?.({ input: input + read + written, output });
  if (message.stop_reason !== 'end_turn') throw new Error(`Claude stopte met ${message.stop_reason}`);
  return JSON.parse(message.content.filter((block) => block.type === 'text').map((block) => block.text).join(''));
}

module.exports = { load, getState, connect, disconnect, ask };
