/**
 * Configuration for zylos-even-ai.
 *
 * Everything lives in ~/zylos/components/even-ai/config.json. The service reads
 * the file on every request (requests are rare), so edits apply without a
 * watcher; a port change needs a restart.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.join(process.env.HOME, 'zylos/components/even-ai');
export const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

export const DEFAULT_CONFIG = {
  enabled: true,
  port: 3436,
  owner_name: 'owner',
  reply_timeout_seconds: 280,
  stream_mode: 'auto', // auto | force | off
};

/** Secret fields generated on install when missing. Never printed or logged. */
export const SECRET_FIELDS = ['token', 'internal_token'];

/**
 * Read config.json merged over the defaults. Returns the defaults when the
 * file is missing or unreadable (logged to stderr).
 * @returns {object}
 */
export function loadConfig() {
  try {
    if (!fs.existsSync(CONFIG_PATH)) return { ...DEFAULT_CONFIG };
    return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) };
  } catch (err) {
    console.error(`[even-ai] Failed to load config: ${err.message}`);
    return { ...DEFAULT_CONFIG };
  }
}

/** Atomic JSON write (tmp + rename). Throws on failure. */
export function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

/**
 * Fill missing secrets with random url-safe tokens (32 bytes). Existing values
 * are kept.
 * @param {object} config - Mutated in place
 * @returns {string[]} Names of the fields that were generated
 */
export function ensureSecrets(config) {
  const generated = [];
  for (const field of SECRET_FIELDS) {
    if (typeof config[field] === 'string' && config[field]) continue;
    config[field] = crypto.randomBytes(32).toString('base64url');
    generated.push(field);
  }
  return generated;
}
