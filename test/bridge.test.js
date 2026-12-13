import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createBridge, CLOSED_ENTRY_TTL_MS, PROGRESS_INTERVAL_MS } from '../src/lib/bridge.js';

const TOKEN = 'public-token-for-tests-0123456789abcdef';
const INTERNAL = 'internal-token-for-tests-0123456789abcdef';

async function startBridge(t, overrides = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'even-ai-'));
  const config = { token: TOKEN, internal_token: INTERNAL, owner_name: 'owner',
    reply_timeout_seconds: 30, stream_mode: 'auto', ...overrides };
  const forwarded = [];
  const waiters = [];
  const bridge = createBridge({
    getConfig: () => config,
    dataDir,
    forward(content) {
      forwarded.push(content);
      waiters.splice(0).forEach(fn => fn());
    },
  });
  const server = http.createServer(bridge.handle);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await fs.promises.rm(dataDir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    config,
    dataDir,
    server,
    forwardedCount: n => new Promise(resolve => {
      const check = () => (forwarded.length >= n ? resolve() : waiters.push(check));
      check();
    }),
    ask: async text => {
      const res = await fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'openclaw', messages: [{ role: 'user', content: text }] }),
      });
      return (await res.json()).choices[0].message.content;
    },
    reply: async text => (await fetch(`${base}/internal/reply`, {
      method: 'POST',
      headers: { 'X-Internal-Token': INTERNAL, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })).json(),
    stream: signal => fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'openclaw', messages: [{ role: 'user', content: 'question' }], stream: true }),
      signal,
    }),
    fetch: (p, init) => fetch(`${base}${p}`, init),
  };
}

test('auth rejects a bad token on public and internal routes', async t => {
  const b = await startBridge(t);
  assert.equal((await b.fetch('/v1/models', { headers: { Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await b.fetch('/v1/models', { headers: { Authorization: `Bearer ${TOKEN}` } })).status, 200);
  const internal = await b.fetch('/internal/reply', {
    method: 'POST', headers: { 'X-Internal-Token': 'wrong' }, body: '{"text":"x"}',
  });
  assert.equal(internal.status, 401);
});

test('successful and unauthorized responses carry the noindex header', async t => {
  const b = await startBridge(t);
  for (const [token, status] of [[TOKEN, 200], ['wrong', 401]]) {
    const response = await b.fetch('/v1/models', { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, status);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    await response.body.cancel();
  }
});

test('robots.txt disallows all crawlers', async t => {
  const b = await startBridge(t);
  const response = await b.fetch('/robots.txt');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(await response.text(), 'User-agent: *\nDisallow: /\n');
});

test('SSE responds with streaming and noindex headers', { timeout: 1000 }, async t => {
  const b = await startBridge(t);
  const response = await b.stream();
  try {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'text/event-stream');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-accel-buffering'), 'no');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(response.headers.get('content-encoding'), null);
  } finally {
    await response.body.cancel();
  }
});

test('the first SSE event acknowledges the question before a reply arrives', { timeout: 1000 }, async t => {
  const b = await startBridge(t);
  const response = await b.stream();
  let text = '';
  for await (const part of response.body.pipeThrough(new TextDecoderStream())) {
    text += part;
    if (text.includes('\n\n')) break;
  }
  assert.ok(text.includes('\n\n'));
  const firstEvent = text.split('\n\n')[0];
  assert.ok(firstEvent.startsWith('data: '));
  const chunk = JSON.parse(firstEvent.slice('data: '.length));
  assert.equal(chunk.object, 'chat.completion.chunk');
  assert.equal(chunk.model, 'openclaw');
  assert.deepEqual(chunk.choices, [
    { index: 0, delta: { role: 'assistant', content: '· 收到，处理中\n' }, finish_reason: null },
  ]);
});

test('an SSE client disconnect clears its reply timeout and progress interval', { timeout: 1000 }, async t => {
  const b = await startBridge(t, { reply_timeout_seconds: 41 });
  const startTimeout = t.mock.method(globalThis, 'setTimeout');
  const startInterval = t.mock.method(globalThis, 'setInterval');
  const stopTimeout = t.mock.method(globalThis, 'clearTimeout');
  const stopInterval = t.mock.method(globalThis, 'clearInterval');
  const controller = new AbortController();
  const incoming = once(b.server, 'request');
  await b.stream(controller.signal);
  const [, serverResponse] = await incoming;

  const timeout = startTimeout.mock.calls.find(call => call.arguments[1] === 41_000)?.result;
  const interval = startInterval.mock.calls.find(call => call.arguments[1] === PROGRESS_INTERVAL_MS)?.result;
  t.after(() => {
    clearTimeout(timeout);
    clearInterval(interval);
  });
  assert.ok(timeout);
  assert.ok(interval);
  assert.equal(stopTimeout.mock.calls.some(call => call.arguments[0] === timeout), false);
  assert.equal(stopInterval.mock.calls.some(call => call.arguments[0] === interval), false);

  const closed = once(serverResponse, 'close');
  controller.abort();
  await closed;
  assert.ok(stopTimeout.mock.calls.some(call => call.arguments[0] === timeout));
  assert.ok(stopInterval.mock.calls.some(call => call.arguments[0] === interval));
});

test('internal replies reject either Caddy forwarding header even with a valid token', async t => {
  const b = await startBridge(t);
  for (const forwarded of [{ 'X-Forwarded-For': '192.0.2.1' }, { 'X-Forwarded-Prefix': '/even' }]) {
    const response = await b.fetch('/internal/reply', {
      method: 'POST',
      headers: { 'X-Internal-Token': INTERNAL, 'Content-Type': 'application/json', ...forwarded },
      body: JSON.stringify({ text: 'answer' }),
    });
    assert.equal(response.status, 404, Object.keys(forwarded)[0]);
    await response.body.cancel();
  }
  assert.deepEqual(await b.reply('answer'), { ok: true, delivered: 'late' });
});

test('a reply resolves the oldest open pending request', async t => {
  const b = await startBridge(t);
  const first = b.ask('first question');
  await b.forwardedCount(1);
  const second = b.ask('second question');
  await b.forwardedCount(2);
  assert.deepEqual(await b.reply('answer one'), { ok: true, delivered: 'request' });
  assert.equal(await first, 'answer one');
  assert.deepEqual(await b.reply('answer two'), { ok: true, delivered: 'request' });
  assert.equal(await second, 'answer two');
});

test('timeout goes to the late list, which is prepended to the next response and cleared', async t => {
  const b = await startBridge(t, { reply_timeout_seconds: 0.2 });
  assert.equal(await b.ask('slow question'), '还在处理，结果会在你下次提问时一起给你。');
  assert.deepEqual(await b.reply('slow answer'), { ok: true, delivered: 'late' });
  const latePath = path.join(b.dataDir, 'late-replies.json');
  assert.equal(JSON.parse(fs.readFileSync(latePath, 'utf8'))[0].text, 'slow answer');

  b.config.reply_timeout_seconds = 30;
  const next = b.ask('next question');
  await b.forwardedCount(2);
  await b.reply('next answer');
  assert.equal(await next, '上次的结果：slow answer\n\nnext answer');
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(JSON.parse(fs.readFileSync(latePath, 'utf8')), []);
});

test('a closed request whose reply never came is dropped, so later replies pair correctly again', async t => {
  const b = await startBridge(t, { reply_timeout_seconds: 0.2 });
  assert.equal(await b.ask('question with a missed reply'), '还在处理，结果会在你下次提问时一起给你。');
  const realNow = Date.now.bind(Date);
  t.mock.method(Date, 'now', () => realNow() + CLOSED_ENTRY_TTL_MS + 1000);

  b.config.reply_timeout_seconds = 30;
  const next = b.ask('next question');
  await b.forwardedCount(2);
  assert.deepEqual(await b.reply('next answer'), { ok: true, delivered: 'request' });
  assert.equal(await next, 'next answer');
});

test('a reply for a just-closed request is still late when the next question is already open', async t => {
  const b = await startBridge(t, { reply_timeout_seconds: 0.2 });
  assert.equal(await b.ask('first question'), '还在处理，结果会在你下次提问时一起给你。');
  b.config.reply_timeout_seconds = 30;
  const second = b.ask('second question');
  await b.forwardedCount(2);
  assert.deepEqual(await b.reply('first answer'), { ok: true, delivered: 'late' });
  assert.deepEqual(await b.reply('second answer'), { ok: true, delivered: 'request' });
  assert.equal(await second, '上次的结果：first answer\n\nsecond answer');
});
