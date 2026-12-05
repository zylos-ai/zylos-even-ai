import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { isValidSessionGroup, sessionGroupFromEndpoint } from '../src/lib/session-group.js';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/session-group.js');

test('accepts names Core accepts', () => {
  for (const name of ['dm-8101553026', 'group-1001234567890:topic-42', 'a', 'A.b_c:d-e', 'x'.repeat(95)]) {
    assert.equal(isValidSessionGroup(name), true, name);
  }
});

test('rejects names Core rejects', () => {
  for (const name of ['', '-group', ':topic', '_a', 'a b', 'a/b', 'dm-é', 'x'.repeat(96), null, 42]) {
    assert.equal(isValidSessionGroup(name), false, String(name));
  }
});

test('CLI requires exactly one endpoint argument', () => {
  for (const args of [[], ['a', 'b']]) {
    assert.throws(() => execFileSync(process.execPath, [script, ...args], { stdio: 'pipe' }),
      err => err.status === 1 && /Usage:/.test(err.stderr.toString()));
  }
});

test('maps glasses to its session group; library and CLI agree, anything else fails', () => {
  assert.equal(sessionGroupFromEndpoint('glasses'), 'glasses');
  assert.ok(isValidSessionGroup('glasses'));
  assert.equal(execFileSync(process.execPath, [script, 'glasses'], { stdio: 'pipe' }).toString(), 'glasses\n');
  for (const endpoint of ['', 'Glasses', 'glasses|x', 'dm-1']) {
    assert.throws(() => sessionGroupFromEndpoint(endpoint), endpoint);
    assert.throws(() => execFileSync(process.execPath, [script, endpoint], { stdio: 'pipe' }),
      err => err.status === 1 && err.stdout.toString() === '' && /Error:/.test(err.stderr.toString()));
  }
});
