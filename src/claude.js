const { app, safeStorage } = require('electron');
const Anthropic = require('@anthropic-ai/sdk');
const fs = require('node:fs');
const path = require('node:path');

const MODEL = 'claude-opus-5-5';

let apiKey = null;

const keyFile = () => path.join(app.getPath('userData'), 'claude.key');

function createClient(key) {
  return new Anthropic({
    apiKey: key,
    // Vast ingesteld, zodat omgevingsvariabelen op de pc de sleutel niet ergens anders heen sturen.
    authToken: null,
    baseURL: 'https://api.anthropic.com',
    timeout: 20_000,
    maxRetries: 1,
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

module.exports = { load, getState, connect, disconnect };
