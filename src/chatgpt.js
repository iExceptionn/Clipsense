// Koppeling met het ChatGPT-abonnement van de gebruiker via "Sign in with ChatGPT".
// Beschreven op https://developers.openai.com/siwc/token-sharing-open-source/sign-in
const { app, safeStorage, shell } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const settings = require('./settings');

const ISSUER = 'https://auth.openai.com';
const AUTHORIZE_URL = `${ISSUER}/api/accounts/authorize`;
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`;
const REVOKE_URL = `${ISSUER}/api/accounts/oauth/revoke`;
const KEYS_URL = `${ISSUER}/.well-known/jwks.json`;
const RESOURCE = 'https://api.openai.com/v1';
// Hiermee meldt een app zich de eerste keer aan; daarna geldt het eigen nummer dat OpenAI teruggeeft.
const NEW_CLIENT = 'dynamic_agent_client';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const CALLBACK_PATH = '/auth/callback';
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 20_000;
const CLOCK_SKEW_SECONDS = 60;
// Het verlengbewijs is 30 dagen geldig; elke verlenging begint die opnieuw.
const RENEW_INTERVAL_MS = 12 * 60 * 60_000;
const DEAD_SESSION = [
  'invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused',
];

// hostId hoort bij deze installatie. account blijft na uitloggen bewaard, zonder tokens, zodat
// opnieuw inloggen geen nieuwe registratie bij OpenAI maakt.
let store = { hostId: null, account: null, welcomed: false };
let attempt = null;
let renewing = null;

const file = () => path.join(app.getPath('userData'), 'chatgpt.key');
const fail = (code) => Object.assign(new Error(code), { code });
const random = () => crypto.randomBytes(32).toString('base64url');

function load() {
  try {
    store = { ...store, ...JSON.parse(safeStorage.decryptString(fs.readFileSync(file()))) };
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Opgeslagen ChatGPT-koppeling is onleesbaar');
  }
}

// Versleuteld met het Windows-account van de gebruiker. Via een tijdelijk bestand, want een half
// geschreven bestand zou de koppeling kosten.
function save() {
  fs.writeFileSync(`${file()}.tmp`, safeStorage.encryptString(JSON.stringify(store)));
  fs.renameSync(`${file()}.tmp`, file());
}

// De interface krijgt nooit tokens te zien. status: signedOut | noPlan | ready
function getState() {
  const { account } = store;
  const signedIn = Boolean(account?.refreshToken);
  return {
    status: !signedIn ? 'signedOut' : account.scopes.includes(PLAN_SCOPE) ? 'ready' : 'noPlan',
    email: account?.email || null,
    known: Boolean(account),
    waiting: attempt !== null,
  };
}

async function post(url, fields) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST', body: new URLSearchParams(fields), redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw fail('chatgptOffline');
  }
  const body = await response.json().catch(() => ({}));
  if (response.ok) return body;
  const reason = typeof body.error === 'string' ? body.error : body.error?.code;
  throw Object.assign(fail(response.status >= 500 ? 'chatgptOffline' : 'chatgptFailed'), { reason, status: response.status });
}

// Controleert of het ID-token echt van OpenAI komt en bij deze aanvraag hoort.
async function verifyIdToken(token, { clientId, nonce }) {
  const [header, payload, signature] = String(token).split('.');
  const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  const { alg, kid } = decode(header);
  if (alg !== 'RS256') throw new Error('Onverwachte ondertekening van het ID-token');
  const response = await fetch(KEYS_URL, { redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const jwk = (await response.json()).keys.find((key) => key.kid === kid && key.kty === 'RSA');
  if (!jwk) throw new Error('Onbekende sleutel onder het ID-token');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  if (!crypto.verify('RSA-SHA256', Buffer.from(`${header}.${payload}`), key, Buffer.from(signature, 'base64url'))) {
    throw new Error('Handtekening van het ID-token klopt niet');
  }
  const claims = decode(payload);
  const checks = {
    iss: claims.iss === ISSUER,
    aud: [claims.aud].flat().includes(clientId),
    exp: claims.exp > Date.now() / 1000 - CLOCK_SKEW_SECONDS,
    nonce: claims.nonce === nonce,
    sub: typeof claims.sub === 'string',
  };
  const wrong = Object.keys(checks).filter((name) => !checks[name]);
  if (wrong.length) throw new Error(`Inhoud van het ID-token klopt niet (${wrong.join(', ')})`);
  return claims;
}

function sessionFrom(answer) {
  if (!answer.access_token || !answer.refresh_token) throw new Error(`OpenAI gaf geen volledige sessie terug (${Object.keys(answer).join(', ')})`);
  return {
    accessToken: answer.access_token,
    refreshToken: answer.refresh_token,
    expiresAt: Date.now() + Number(answer.expires_in) * 1000,
  };
}

// Wacht op deze pc op het antwoord dat de browser na het inloggen terugstuurt.
// De browser krijgt pas antwoord via respond (een pagina) of redirect (een volgend adres), als
// bekend is hoe het verder gaat.
function listen(state, signal) {
  return new Promise((ready, reject) => {
    let finish;
    const callback = new Promise((resolve, rejectCallback) => { finish = { resolve, reject: rejectCallback }; });
    // Wordt pas na het openen van de browser afgewacht; een eerdere fout is dan al bekend.
    callback.catch(() => {});
    const server = http.createServer((request, response) => {
      const url = new URL(request.url, 'http://127.0.0.1');
      // Alleen het antwoord op deze aanvraag telt; al het andere laat de wachtrij ongemoeid.
      if (request.method !== 'GET' || url.pathname !== CALLBACK_PATH || url.searchParams.get('state') !== state) {
        response.writeHead(404).end();
        return;
      }
      finish.resolve({
        params: url.searchParams,
        respond: (page) => response.headersSent || response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', connection: 'close' }).end(page),
        redirect: (href) => response.writeHead(302, { location: href, 'cache-control': 'no-store', connection: 'close' }).end(),
      });
    });
    const close = () => {
      server.close();
      finish.reject(signal.reason);
    };
    signal.addEventListener('abort', close, { once: true });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => ready({ port: server.address().port, callback }));
  });
}

// openPage brengt de browser naar het inlogadres; onCallback krijgt de manier om de browser te antwoorden.
async function authorize({ account, askConsent, signal, openPage, onCallback }) {
  const state = random();
  const nonce = random();
  const verifier = random();
  const { port, callback } = await listen(state, signal);
  const redirectUri = `http://127.0.0.1:${port}${CALLBACK_PATH}`;
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: account?.clientId ?? NEW_CLIENT,
    ...(!account && { agent_name_hint: 'Clipsense' }),
    ...(account?.email && { login_hint: account.email }),
    // id_token_hint is optioneel en blijft weg: Windows opent geen adressen boven 2081 tekens.
    ...(askConsent && { prompt: 'consent' }),
    ext_agent_host_id: store.hostId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SCOPES,
    resource: RESOURCE,
    state,
    nonce,
    code_challenge_method: 'S256',
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
  }).toString();
  await openPage(url.href);

  const { params: result, respond, redirect } = await callback;
  onCallback({ respond, redirect });
  if (result.get('error')) {
    throw Object.assign(fail(result.get('error') === 'access_denied' ? 'chatgptDenied' : 'chatgptFailed'), { reason: result.get('error') });
  }
  if (result.has('iss') && result.get('iss') !== ISSUER) throw new Error('Antwoord komt niet van OpenAI');
  const clientId = result.get('client_id') ?? account?.clientId;
  if (!clientId || clientId === NEW_CLIENT || (account && clientId !== account.clientId)) throw new Error(`OpenAI gaf geen geldig appnummer terug (${[...result.keys()].join(', ')})`);

  let answer;
  try {
    answer = await post(TOKEN_URL, {
      grant_type: 'authorization_code', client_id: clientId, code: result.get('code') ?? '', code_verifier: verifier,
      redirect_uri: redirectUri, resource: RESOURCE,
    });
  } catch (error) {
    // Het uitgegeven nummer blijft geldig, ook als deze code niet werkt.
    throw Object.assign(error, { clientId });
  }
  const claims = await verifyIdToken(answer.id_token, { clientId, nonce });
  if (account?.subject && claims.sub !== account.subject) throw fail('chatgptOtherAccount');
  return {
    clientId,
    subject: claims.sub,
    email: claims.email ?? '',
    scopes: String(answer.scope ?? '').split(' '),
    ...sessionFrom(answer),
  };
}

// OpenAI schrijft voor om na invalid_grant opnieuw toestemming te vragen met het net uitgegeven
// nummer. Dat gebeurt één keer, in hetzelfde tabblad.
async function authorizeWithRetry(options) {
  let browser;
  const onCallback = (answer) => {
    browser = answer;
    options.onCallback(answer);
  };
  try {
    return await authorize({ ...options, openPage: (href) => shell.openExternal(href), onCallback });
  } catch (error) {
    if (error.reason !== 'invalid_grant' || !error.clientId) throw error;
    const account = options.account ?? { clientId: error.clientId, subject: null, email: '', scopes: [] };
    // Bewaar het nummer, zodat een volgende poging geen nieuwe registratie maakt.
    if (!store.account) {
      store.account = account;
      save();
    }
    return authorize({ ...options, account, openPage: (href) => browser.redirect(href), onCallback });
  }
}

// Opent de inlogpagina in de browser. other: met een ander account dan het vorige.
// getPage geeft de webpagina die de browser na afloop toont, voor gelukt of mislukt.
async function signIn({ other = false, getPage }) {
  if (!safeStorage.isEncryptionAvailable()) return { error: 'chatgptNoEncryption' };
  attempt?.abort(fail('cancelled'));
  const current = new AbortController();
  attempt = current;
  let respond = () => {};
  const timer = setTimeout(() => current.abort(fail('chatgptTimeout')), SIGN_IN_TIMEOUT_MS);
  try {
    if (!store.hostId) {
      store.hostId = `urn:uuid:${crypto.randomUUID()}`;
      save();
    }
    const account = await authorizeWithRetry({
      account: other ? null : store.account, askConsent: !other && getState().status === 'noPlan', signal: current.signal, onCallback: (answer) => { respond = answer.respond; },
    });
    // Geannuleerd terwijl het antwoord al binnenkwam.
    current.signal.throwIfAborted();
    store.account = account;
    models = null;
    const firstTime = !store.welcomed && account.scopes.includes(PLAN_SCOPE);
    if (firstTime) store.welcomed = true;
    save();
    respond(getPage(true));
    return { error: null, firstTime };
  } catch (error) {
    respond(getPage(false));
    if (error.code === 'cancelled') return { error: null, cancelled: true };
    if (!error.code?.startsWith?.('chatgpt')) console.error('Inloggen bij ChatGPT mislukt:', error.message);
    else if (error.reason) console.error('Inloggen bij ChatGPT geweigerd:', error.status, error.reason);
    // detail vertelt welke stap misging; er staan nooit tokens in.
    const detail = [error.status, error.reason ?? (error.code?.startsWith?.('chatgpt') ? null : error.message)].filter(Boolean).join(' ');
    return { error: error.code?.startsWith?.('chatgpt') ? error.code : 'chatgptFailed', detail };
  } finally {
    clearTimeout(timer);
    // Sluit ook de luisteraar op deze pc.
    current.abort(fail('cancelled'));
    if (attempt === current) attempt = null;
  }
}

function cancelSignIn() {
  attempt?.abort(fail('cancelled'));
}

// Verlengt de sessie. Nooit twee keer tegelijk, want elk verlengbewijs werkt maar één keer.
function renew() {
  renewing ??= (async () => {
    const { account } = store;
    if (!account?.refreshToken) return;
    try {
      const answer = await post(TOKEN_URL, {
        grant_type: 'refresh_token', client_id: account.clientId, refresh_token: account.refreshToken, resource: RESOURCE,
      });
      // Ondertussen uitgelogd of met een ander account ingelogd.
      if (store.account !== account) return;
      store.account = { ...account, ...sessionFrom(answer), ...(answer.scope && { scopes: answer.scope.split(' ') }) };
      save();
    } catch (error) {
      console.error('ChatGPT-sessie verlengen mislukt:', error.reason ?? error.message);
      // Alleen bij een echt verlopen of ingetrokken sessie opnieuw laten inloggen, niet bij een storing.
      if (DEAD_SESSION.includes(error.reason) && store.account === account) forgetSession();
    }
  })().finally(() => { renewing = null; });
  return renewing;
}

function forgetSession() {
  const { clientId, subject, email } = store.account;
  store.account = { clientId, subject, email, scopes: [] };
  save();
}

// Geeft null terug als OpenAI het uitloggen heeft bevestigd, anders een foutcode.
async function signOut() {
  await renewing;
  if (!store.account?.refreshToken) return null;
  const { clientId, refreshToken } = store.account;
  forgetSession();
  for (let tries = 0; tries < 3; tries++) {
    if (tries) await new Promise((resolve) => setTimeout(resolve, 1000 * tries));
    try {
      await post(REVOKE_URL, { token: refreshToken, token_type_hint: 'refresh_token', client_id: clientId });
      return null;
    } catch (error) {
      if (error.code !== 'chatgptOffline') break;
    }
  }
  return 'chatgptRevokeFailed';
}

// onChange wordt aangeroepen als de sessie op de achtergrond is verlengd of verlopen.
function start(onChange) {
  load();
  const keepAlive = () => renew().then(onChange);
  keepAlive();
  setInterval(keepAlive, RENEW_INTERVAL_MS);
}

// ---------- Vragen stellen met het abonnement ----------
// Beschreven op https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference
// en preview-limitations: alleen POST /v1/responses, altijd stream en store false.

const RESPONSES_URL = `${RESOURCE}/responses`;
const MODELS_URL = `${RESOURCE}/models`;
const ASK_TIMEOUT_MS = 20 * 60_000;
// Het beste model eerst; welke er zijn, hangt af van het account.
const PREFERRED_MODELS = ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-sol'];
const LIMIT_CODES = ['subscription_sharing_usage_limit_exceeded'];
const NOT_ALLOWED_CODES = [
  'subscription_sharing_user_not_eligible', 'subscription_sharing_invalid_user', 'chatpass_v2_scope_not_authorized', 'chatpass_v2_invalid_authorization_context',
];
let models = null; // { list, at }

async function accessToken() {
  if (getState().status !== 'ready') throw fail('chatgptNotConnected');
  if (store.account.expiresAt - Date.now() < 2 * 60_000) await renew();
  if (getState().status !== 'ready' || store.account.expiresAt <= Date.now()) throw fail('chatgptNotConnected');
  return store.account.accessToken;
}

async function readModels(token, signal) {
  if (!models || Date.now() - models.at > 60 * 60_000) {
    let list = [];
    try {
      const response = await fetch(MODELS_URL, {
        headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)].filter(Boolean)),
      });
      if (response.ok) list = ((await response.json()).data ?? []).filter((item) => !item.visibility || item.visibility === 'list').map(({ id }) => id);
    } catch (error) {
      if (signal?.aborted) throw error;
    }
    // Lukte het niet, dan volgt bij de volgende vraag een nieuwe poging.
    if (!list.length) return [];
    models = { list, at: Date.now() };
  }
  return models.list;
}

async function chooseModel(token, signal) {
  const list = await readModels(token, signal);
  const { chatgptModel } = settings.get();
  if (chatgptModel !== 'auto' && (!list.length || list.includes(chatgptModel))) return chatgptModel;
  return PREFERRED_MODELS.find((id) => list.includes(id))
    ?? list.filter((id) => /^gpt-\d/.test(id)).sort().reverse()[0]
    ?? PREFERRED_MODELS.at(-1);
}

// De modellen waaruit de gebruiker kan kiezen; leeg als ChatGPT niet gekoppeld of niet bereikbaar is.
async function listModels() {
  try {
    return (await readModels(await accessToken())).filter((id) => /^gpt-\d/.test(id)).sort().reverse();
  } catch {
    return [];
  }
}

// Zet de vorm van een Claude-vraag om naar die van de Responses API.
const toInput = (content) => content.map((part) => (part.type === 'image'
  ? { type: 'input_image', image_url: `data:${part.source.media_type};base64,${part.source.data}` }
  : { type: 'input_text', text: part.text }));

// Leest de stroom van gebeurtenissen en geeft de tekst van het antwoord terug.
async function readStream(body) {
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  const handle = (event) => {
    if (event.type === 'response.output_text.delta') text += event.delta ?? '';
    if (event.type === 'response.completed') {
      const done = (event.response?.output ?? []).flatMap((item) => item.content ?? []).filter((part) => part.type === 'output_text').map((part) => part.text).join('');
      const usage = event.response?.usage ?? {};
      return { done: true, text: done || text, usage: { input: usage.input_tokens ?? 0, output: usage.output_tokens ?? 0 } };
    }
    if (event.type === 'response.failed' || event.type === 'error') {
      const error = event.response?.error ?? event.error ?? event;
      throw Object.assign(new Error(`ChatGPT gaf een fout: ${error.code ?? ''} ${error.message ?? ''}`), { reason: error.code, param: error.param });
    }
    if (event.type === 'response.incomplete') throw new Error(`ChatGPT stopte voortijdig: ${event.response?.incomplete_details?.reason ?? ''}`);
    return null;
  };
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = block.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('\n');
      if (!data || data === '[DONE]') continue;
      const result = handle(JSON.parse(data));
      if (result) return result;
    }
  }
  throw new Error('ChatGPT brak het antwoord af');
}

function parseJson(text) {
  const clean = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  return JSON.parse(clean.slice(clean.indexOf('{'), clean.lastIndexOf('}') + 1));
}

// Stelt een vraag met het ChatGPT-abonnement, in dezelfde vorm als claude.ask.
async function ask({ system, content, schema, signal, quality, onUsage }) {
  const token = await accessToken();
  const model = await chooseModel(token, signal);
  const options = { format: true, reasoning: quality !== 'quick' };
  for (let tries = 0; ; tries++) {
    const body = {
      model, stream: true, store: false,
      instructions: (system ? `${system}\n\n` : '') + (options.format
        ? 'Answer with JSON in the requested format.'
        : `Answer with only one JSON object that matches this JSON schema, without any other text:\n${JSON.stringify(schema)}`),
      input: [{ type: 'message', role: 'user', content: toInput(content) }],
      ...(options.format && { text: { format: { type: 'json_schema', name: 'answer', schema, strict: true } } }),
      ...(options.reasoning && { reasoning: { effort: 'high' } }),
    };
    let response;
    try {
      response = await fetch(RESPONSES_URL, {
        method: 'POST', redirect: 'error',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(ASK_TIMEOUT_MS)].filter(Boolean)),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw fail('chatgptOffline');
    }
    try {
      if (!response.ok) {
        const answer = await response.json().catch(() => ({}));
        const { code: reason, param } = answer.error ?? {};
        throw Object.assign(new Error(`ChatGPT antwoordde ${response.status}: ${reason ?? answer.detail ?? ''}`), { status: response.status, reason, param });
      }
      const { text, usage } = await readStream(response.body);
      onUsage?.(usage);
      return parseJson(text);
    } catch (error) {
      if (signal?.aborted) throw error;
      const { reason } = error;
      const param = String(error.param ?? '');
      // Een onderdeel dat dit model of abonnement niet kent: zonder dat opnieuw proberen.
      if (reason === 'subscription_sharing_unsupported_capability' && tries < 2) {
        if (options.reasoning && (param.startsWith('reasoning') || !options.format)) options.reasoning = false;
        else if (options.format) options.format = false;
        else throw error;
        continue;
      }
      if (LIMIT_CODES.includes(reason)) throw fail('chatgptLimit');
      if (NOT_ALLOWED_CODES.includes(reason) || error.status === 401 || error.status === 403) throw fail('chatgptNotConnected');
      if (error.status >= 500 || reason === 'subscription_sharing_usage_unavailable') throw fail('chatgptOffline');
      throw error;
    }
  }
}

module.exports = { start, getState, signIn, cancelSignIn, signOut, ask, listModels };
