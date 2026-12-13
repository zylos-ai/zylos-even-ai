/**
 * HTTP bridge between the Even App "Custom Agent" endpoint and C4.
 *
 * Public (bearer token):  GET /v1/models, POST /v1/chat/completions
 * Loopback (internal token): POST /internal/reply, used by scripts/send.js
 *
 * Every question waits in a FIFO queue. An entry stays in the queue until the
 * agent's reply for it arrives, even after its HTTP request was answered by a
 * timeout or the client went away (entry.open = false). Each reply takes the
 * oldest entry: if that request is still open it gets the reply, otherwise the
 * reply goes to the persisted late list, which is prepended to the next
 * successful response. A closed entry whose reply never arrives is abandoned
 * after CLOSED_ENTRY_TTL_MS, so one missed reply cannot misalign later ones.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from './config.js';
import { formatMessage } from './format.js';

export const TIMEOUT_TEXT = '还在处理，结果会在你下次提问时一起给你。';
export const LATE_PREFIX = '上次的结果：';
export const STREAM_FIRST = '· 收到，处理中\n';
export const PROGRESS_INTERVAL_MS = 3000;
export const CLOSED_ENTRY_TTL_MS = 5 * 60 * 1000;
const MAX_BODY_BYTES = 1024 * 1024;
const PROBE_HEADER_VALUES = ['content-type', 'accept', 'x-openclaw-agent-id', 'content-length'];

/** Constant-time string comparison (hash both sides so lengths never leak). */
export function tokenMatches(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string' || !expected) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/** Text of the last role:"user" message; content may be a string or text parts. */
export function extractUserText(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== 'user') continue;
    if (typeof m.content === 'string') return m.content.trim();
    if (Array.isArray(m.content)) {
      return m.content.filter(p => p?.type === 'text' && typeof p.text === 'string')
        .map(p => p.text).join('\n').trim();
    }
    return '';
  }
  return '';
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(value));
}

function apiError(res, status, message, code) {
  sendJson(res, status, { error: { message, type: 'invalid_request_error', code } });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req);
  try {
    const value = JSON.parse(raw);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  throw Object.assign(new Error('Request body must be a JSON object'), { status: 400 });
}

/**
 * @param {object} deps
 * @param {() => object} deps.getConfig - Current config (token, internal_token, owner_name, reply_timeout_seconds, stream_mode)
 * @param {string} deps.dataDir - Holds late-replies.json and logs/probe.jsonl
 * @param {(content: string, onReject: (notice: string|null) => void) => void} deps.forward - Deliver to C4
 * @returns {{ handle: (req, res) => void }}
 */
export function createBridge({ getConfig, dataDir, forward }) {
  const latePath = path.join(dataDir, 'late-replies.json');
  const probePath = path.join(dataDir, 'logs', 'probe.jsonl');
  fs.mkdirSync(path.dirname(probePath), { recursive: true });

  let queue = [];
  let late = [];
  try {
    if (fs.existsSync(latePath)) late = JSON.parse(fs.readFileSync(latePath, 'utf8'));
    if (!Array.isArray(late)) late = [];
  } catch (err) {
    console.error(`[even-ai] Failed to read late replies: ${err.message}`);
  }

  function saveLate() {
    try { writeJsonAtomic(latePath, late); } catch (err) {
      console.error(`[even-ai] Failed to save late replies: ${err.message}`);
    }
  }

  function probe(record) {
    fs.appendFile(probePath, JSON.stringify(record) + '\n', err => {
      if (err) console.error(`[even-ai] Failed to write probe log: ${err.message}`);
    });
  }

  function handleReply(text) {
    const now = Date.now();
    queue = queue.filter(e => e.open || now - e.closedAt <= CLOSED_ENTRY_TTL_MS);
    const entry = queue.shift();
    if (entry?.open) {
      entry.finish('replied', text);
      return 'request';
    }
    late.push({ time: new Date().toISOString(), text });
    saveLate();
    return 'late';
  }

  function handleChat(req, res, body, record) {
    const config = getConfig();
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const text = extractUserText(body.messages);
    Object.assign(record, {
      stream: body.stream ?? null,
      model: body.model ?? null,
      message_count: messages.length,
      roles: messages.map(m => m?.role ?? null),
      user_text_length: text.length,
    });
    if (!text) {
      apiError(res, 400, 'No user message text', 'empty_message');
      return probe({ ...record, status: 400 });
    }

    const model = typeof body.model === 'string' && body.model ? body.model : 'openclaw';
    const streamMode = ['auto', 'force', 'off'].includes(config.stream_mode) ? config.stream_mode : 'auto';
    const sse = streamMode === 'force' || (streamMode === 'auto' && body.stream === true);
    const timeoutSeconds = Number(config.reply_timeout_seconds) > 0 ? Number(config.reply_timeout_seconds) : 280;
    const id = `chatcmpl-${crypto.randomBytes(12).toString('hex')}`;
    const created = Math.floor(Date.now() / 1000);
    const started = Date.now();
    const chunk = (delta, finishReason = null) => `data: ${JSON.stringify({
      id, object: 'chat.completion.chunk', created, model,
      choices: [{ index: 0, delta, finish_reason: finishReason }],
    })}\n\n`;

    let timer = null;
    let ticker = null;
    const entry = { open: true };
    entry.finish = (outcome, content) => {
      if (!entry.open) return;
      entry.open = false;
      entry.closedAt = Date.now();
      clearTimeout(timer);
      clearInterval(ticker);
      const elapsed = Date.now() - started;
      const result = { ...record, mode: sse ? 'sse' : 'json', outcome, elapsed_ms: elapsed };
      if (outcome === 'client_closed') return probe({ ...result, disconnect_ms: elapsed });

      const shown = late.slice();
      const full = shown.map(l => `${LATE_PREFIX}${l.text}\n\n`).join('') + content;
      res.once('finish', () => {
        if (shown.length === 0) return;
        late = late.filter(l => !shown.includes(l));
        saveLate();
      });
      if (sse) {
        res.write(chunk({ content: full }));
        res.write(chunk({}, 'stop'));
        res.end('data: [DONE]\n\n');
      } else {
        sendJson(res, 200, {
          id, object: 'chat.completion', created, model,
          choices: [{ index: 0, message: { role: 'assistant', content: full }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        });
      }
      probe({ ...result, status: 200 });
    };

    queue.push(entry);
    timer = setTimeout(() => entry.finish('timeout', TIMEOUT_TEXT), timeoutSeconds * 1000);
    res.on('close', () => entry.finish('client_closed'));

    if (sse) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no',
      });
      res.write(chunk({ role: 'assistant', content: STREAM_FIRST }));
      let step = 0;
      ticker = setInterval(() => res.write(chunk({ content: `· 步骤 ${++step}\n` })), PROGRESS_INTERVAL_MS);
    }

    forward(formatMessage({ userName: config.owner_name || 'owner', text }), notice => {
      if (notice === null) return; // Core stored it: the agent will answer
      // Nothing will answer this entry: drop it so it cannot take another reply.
      const index = queue.indexOf(entry);
      if (index >= 0) queue.splice(index, 1);
      entry.finish('rejected', notice);
    });
  }

  async function handleInternal(req, res, pathname) {
    // Caddy proxies the whole prefix to this port; internal routes are loopback-only.
    if (req.headers['x-forwarded-for'] || req.headers['x-forwarded-prefix']) {
      return apiError(res, 404, 'Not found', 'not_found');
    }
    if (!tokenMatches(req.headers['x-internal-token'], getConfig().internal_token)) {
      return apiError(res, 401, 'Invalid internal token', 'invalid_api_key');
    }
    if (req.method !== 'POST' || pathname !== '/internal/reply') {
      return apiError(res, 404, 'Not found', 'not_found');
    }
    const body = await readJson(req);
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) return apiError(res, 400, 'Empty reply text', 'empty_message');
    sendJson(res, 200, { ok: true, delivered: handleReply(text) });
  }

  async function handlePublic(req, res, pathname) {
    const record = {
      time: new Date().toISOString(),
      method: req.method,
      path: pathname,
      user_agent: req.headers['user-agent'] ?? null,
      header_names: Object.keys(req.headers),
      headers: Object.fromEntries(PROBE_HEADER_VALUES
        .filter(name => req.headers[name] !== undefined).map(name => [name, req.headers[name]])),
    };
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1]?.trim();
    if (!tokenMatches(bearer, getConfig().token)) {
      apiError(res, 401, 'Invalid API key', 'invalid_api_key');
      return probe({ ...record, status: 401 });
    }
    if (req.method === 'GET' && pathname === '/v1/models') {
      sendJson(res, 200, { object: 'list', data: [{ id: 'openclaw', object: 'model', owned_by: 'zylos' }] });
      return probe({ ...record, status: 200 });
    }
    if (req.method === 'POST' && pathname === '/v1/chat/completions') {
      let body;
      try {
        body = await readJson(req);
      } catch (err) {
        probe({ ...record, status: err.status || 400 });
        throw err;
      }
      return handleChat(req, res, body, record);
    }
    apiError(res, 404, 'Not found', 'not_found');
    probe({ ...record, status: 404 });
  }

  function handle(req, res) {
    req.on('error', () => {});
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    let pathname;
    try { pathname = new URL(req.url, 'http://localhost').pathname; } catch { pathname = ''; }
    if (req.method === 'GET' && pathname === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('User-agent: *\nDisallow: /\n');
    }
    const route = pathname.startsWith('/internal/') ? handleInternal : handlePublic;
    route(req, res, pathname).catch(err => {
      if (!err.status) console.error(`[even-ai] Request failed: ${err.message}`);
      if (!res.headersSent) apiError(res, err.status || 500, err.status ? err.message : 'Internal error', 'bad_request');
    });
  }

  return { handle };
}
