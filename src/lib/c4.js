import fs from 'node:fs';
import { execFile } from 'node:child_process';
import path from 'node:path';

export function getC4ReceivePath() {
  return path.join(process.env.ZYLOS_DIR || path.join(process.env.HOME, 'zylos'),
    '.claude/skills/comm-bridge/scripts/c4-receive.js');
}

export function c4ReceiveSupportsOption(name) {
  try {
    const manifest = JSON.parse(fs.readFileSync(
      path.join(path.dirname(getC4ReceivePath()), 'c4-receive-options.json'), 'utf8'));
    return manifest !== null && typeof manifest === 'object' && !Array.isArray(manifest)
      && manifest.options !== null && typeof manifest.options === 'object'
      && !Array.isArray(manifest.options) && Object.hasOwn(manifest.options, name);
  } catch {
    return false;
  }
}

export function buildC4ReceiveArgs({ source, endpoint, content, sessionGroup }) {
  const args = ['--channel', source, '--endpoint', endpoint, '--json', '--content', content];
  if (sessionGroup != null && sessionGroup !== '' && c4ReceiveSupportsOption('--session-group')) {
    args.push('--session-group', sessionGroup);
  }
  return args;
}

const TRY_LATER = "Sorry, I couldn't take this message right now. Please try again later.";
const MAYBE_LOST = "Sorry, this message may not have reached me. If you don't get a reply in a few minutes, please send it again.";

function parseC4Response(stdout) {
  if (!stdout) return null;
  try { return JSON.parse(stdout.trim()); } catch { return null; }
}

// error.persisted lists rows Core already stored for this message.
function classifyRejection(response) {
  const persisted = response.error.persisted;
  if (!Array.isArray(persisted)) return 'uncertain';
  return persisted.length > 0 ? 'committed' : 'not_stored';
}

/**
 * Forward a message to the agent via c4-receive (communication.md pattern).
 * onReject(notice) is called once when the agent will not answer: with a
 * user-facing notice, or with null when Core already stored the message.
 * No timeout of its own: killing c4-receive after Core stored the message and
 * retrying would deliver it twice.
 */
export function sendToC4(source, endpoint, content, { onReject, sessionGroup } = {}) {
  const args = () => [getC4ReceivePath(), ...buildC4ReceiveArgs({ source, endpoint, content, sessionGroup })];

  // Core's error text is written for the agent: log it, never show it to users.
  const handleRejection = response => {
    const kind = classifyRejection(response);
    console.warn(`[${source}] C4 rejected (${response.error.code}, ${kind}) [group=${sessionGroup}]: ${response.error.message}`);
    if (onReject) onReject(kind === 'committed' ? null : kind === 'not_stored' ? TRY_LATER : MAYBE_LOST);
  };

  execFile(process.execPath, args(), { encoding: 'utf8' }, (error, stdout) => {
    if (!error) {
      console.log(`[${source}] Sent to C4 (${content.length} chars) [group=${sessionGroup}]`);
      return;
    }
    const response = parseC4Response(error.stdout || stdout);
    if (response?.ok === false && response.error?.message) return handleRejection(response);
    console.warn(`[${source}] C4 send failed, retrying: ${error.message}`);
    setTimeout(() => {
      execFile(process.execPath, args(), { encoding: 'utf8' }, (retryError, retryStdout) => {
        if (!retryError) return;
        const retryResponse = parseC4Response(retryError.stdout || retryStdout);
        if (retryResponse?.ok === false && retryResponse.error?.message) return handleRejection(retryResponse);
        console.error(`[${source}] C4 send failed after retry: ${retryError.message}`);
        if (onReject) onReject(MAYBE_LOST);
      });
    }, 2000);
  });
}
