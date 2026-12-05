#!/usr/bin/env node
/**
 * Configure hook for zylos-even-ai.
 *
 * Receives a JSON object on stdin (keys from SKILL.md config, e.g.
 * EVEN_AI_TOKEN), merges it into config.json, then generates `token` and
 * `internal_token` if they are still missing. Never prints values.
 */

import fs from 'node:fs';
import { CONFIG_PATH, DEFAULT_CONFIG, ensureSecrets, writeJsonAtomic } from '../src/lib/config.js';

const COMPONENT_PREFIX = /^EVEN_AI_/;

function readStdin() {
  return new Promise((resolve, reject) => {
    let input = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => { input += chunk; });
    process.stdin.on('end', () => resolve(input));
    process.stdin.on('error', reject);
  });
}

try {
  const raw = (await readStdin()).trim();
  if (!raw) throw new Error('Expected stdin JSON object with collected config values');
  const collected = JSON.parse(raw);
  if (!collected || Array.isArray(collected) || typeof collected !== 'object') {
    throw new Error('Configure input must be a JSON object');
  }

  const config = fs.existsSync(CONFIG_PATH)
    ? JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
    : { ...DEFAULT_CONFIG };
  for (const [name, value] of Object.entries(collected)) {
    if (value === undefined || value === null || value === '') continue;
    config[name.replace(COMPONENT_PREFIX, '').toLowerCase()] = value;
  }
  ensureSecrets(config);
  writeJsonAtomic(CONFIG_PATH, config);
  console.log(`[configure] Wrote config to ${CONFIG_PATH}`);
} catch (err) {
  console.error(`[configure] ${err.message}`);
  process.exit(1);
}
