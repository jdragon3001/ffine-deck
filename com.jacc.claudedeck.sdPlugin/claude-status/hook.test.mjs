// Runs the real hook the way Claude Code does: JSON on stdin, HOME pointed at a scratch folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readSessions } from '../sessions/store.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'hook.mjs');
function run(input) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hook-'));
  const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(input), env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: '' } });
  const dir = path.join(home, '.claude', 'deck', 'sessions');
  return { status: r.status, files: fs.existsSync(dir) ? fs.readdirSync(dir) : [], dir };
}

test('a real hook event writes one valid record through the writer', () => {
  const { files, dir } = run({ hook_event_name: 'UserPromptSubmit', session_id: 's-1', cwd: '/code/cosmos', prompt: 'fix it' });
  assert.deepEqual(files, ['s-1.json']);
  const [r] = readSessions(dir);
  assert.deepEqual([r.tool, r.where, r.state, r.project, r.title], ['claude', 'local', 'working', '/code/cosmos', 'fix it']);
});

test('an event with an unsafe session id writes nothing and the hook still exits 0', () => {
  const r = run({ hook_event_name: 'Stop', session_id: '../evil', cwd: '/c' });
  assert.deepEqual(r.files, []);
  assert.equal(r.status, 0);
});

test('a Claude desktop app session jumps to the Claude app, whatever app launched the hook', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hook-'));
  const env = { ...process.env, HOME: home, CLAUDE_CODE_ENTRYPOINT: 'claude-desktop', __CFBundleIdentifier: 'com.apple.Terminal' };
  spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'd-1', cwd: '/c', prompt: 'hi' }), env });
  const [r] = readSessions(path.join(home, '.claude', 'deck', 'sessions'));
  assert.deepEqual([r.tool, r.where, r.jump.bundle], ['claude', 'local', 'com.anthropic.claudefordesktop']);
});
