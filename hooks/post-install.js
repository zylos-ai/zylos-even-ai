#!/usr/bin/env node
/**
 * Post-install hook for zylos-even-ai (also runs on every reinstall).
 *
 * - Creates the data and logs directories
 * - Creates config.json with defaults when missing
 * - Generates `token` and `internal_token` only when missing (never printed)
 */

import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_PATH, DATA_DIR, DEFAULT_CONFIG, ensureSecrets, writeJsonAtomic } from '../src/lib/config.js';

try {
  fs.mkdirSync(path.join(DATA_DIR, 'logs'), { recursive: true });
  const exists = fs.existsSync(CONFIG_PATH);
  const config = exists ? JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) : { ...DEFAULT_CONFIG };
  const generated = ensureSecrets(config);
  if (!exists || generated.length > 0) writeJsonAtomic(CONFIG_PATH, config);
  console.log(`[post-install] config.json ${exists ? 'kept' : 'created'}`
    + (generated.length ? `; generated ${generated.join(', ')} (stored in config.json, not shown)` : ''));
} catch (err) {
  console.error(`[post-install] ${err.message}`);
  process.exit(1);
}
