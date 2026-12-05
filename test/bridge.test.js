import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createBridge } from '../src/lib/bridge.js';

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
  t.after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    config,
    dataDir,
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
