#!/usr/bin/env node
/**
 * zylos-even-ai
 *
 * Even Realities G2 glasses channel: serves the Even App "Custom Agent"
 * OpenAI-compatible endpoint on 127.0.0.1 and bridges each question to the
 * Zylos agent via C4. See docs/DESIGN.md.
 */

import http from 'node:http';
import { createBridge } from './lib/bridge.js';
import { sendToC4 } from './lib/c4.js';
import { DATA_DIR, loadConfig } from './lib/config.js';
import { ENDPOINT, sessionGroupFromEndpoint } from './lib/session-group.js';

const config = loadConfig();
console.log(`[even-ai] Starting, data directory: ${DATA_DIR}`);

if (!config.enabled) {
  console.log('[even-ai] Component disabled in config, exiting.');
  process.exit(0);
}
if (!config.token || !config.internal_token) {
  console.error('[even-ai] token / internal_token missing in config.json; run hooks/post-install.js');
  process.exit(1);
}

const bridge = createBridge({
  getConfig: loadConfig,
  dataDir: DATA_DIR,
  forward(content, onReject) {
    sendToC4('even-ai', ENDPOINT, content, { onReject, sessionGroup: sessionGroupFromEndpoint(ENDPOINT) });
  },
});

const server = http.createServer(bridge.handle);
server.on('error', err => {
  console.error(`[even-ai] Server error: ${err.message}`);
  process.exit(1); // PM2 restarts with its own bounded retries
});
server.listen(config.port, '127.0.0.1', () => {
  console.log(`[even-ai] Listening on 127.0.0.1:${config.port}`);
});

function shutdown() {
  console.log('[even-ai] Shutting down...');
  server.close();
  server.closeAllConnections();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
