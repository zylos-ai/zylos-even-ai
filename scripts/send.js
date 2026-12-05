#!/usr/bin/env node
/**
 * C4 send interface for zylos-even-ai.
 *
 * Usage:
 *   node scripts/send.js glasses "reply text"
 *
 * Hands the reply to the running service over loopback
 * (POST http://127.0.0.1:<port>/internal/reply, X-Internal-Token header).
 * The service answers the oldest waiting glasses request, or keeps the text
 * in its late list for the next question. Media is not supported.
 *
 * Exit codes: 0 success, 1 error (message on stderr).
 */

import { loadConfig } from '../src/lib/config.js';
import { sessionGroupFromEndpoint } from '../src/lib/session-group.js';

const REQUEST_TIMEOUT_MS = 10000;

const args = process.argv.slice(2);
if (args.length < 2) {
  console.error('Usage: send.js glasses <message>');
  process.exit(1);
}

const endpoint = args[0];
const text = args.slice(1).join(' ').trim();

async function send() {
  sessionGroupFromEndpoint(endpoint); // throws for anything but `glasses`
  if (text.startsWith('[MEDIA:')) throw new Error('Media is not supported on Even G2; send plain text only');
  if (!text) throw new Error('Empty message');

  const config = loadConfig();
  if (!config.internal_token) throw new Error('internal_token missing in config.json');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(`http://127.0.0.1:${config.port}/internal/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Internal-Token': config.internal_token },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) throw new Error(`Service returned ${response.status}`);
  console.log(result.delivered === 'request'
    ? 'Delivered to the waiting glasses request.'
    : 'The glasses request for this reply has already ended (timeout or disconnect); the reply will be shown with the next question.');
}

send().then(() => process.exit(0), err => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
