// Runs the real Codex hook the way Codex does: one JSON payload on stdin per event, HOME on a scratch folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readSessions } from '../sessions/store.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOKS = { claude: path.join(HERE, '../claude-status/hook.mjs'), codex: path.join(HERE, 'hook.mjs') };
const send = (hook, home, input) => spawnSync(process.execPath, [hook], { input, env: { ...process.env, HOME: home } });
const sessionsOf = home => path.join(home, '.claude', 'deck', 'sessions');
const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'codex-hook-'));

test('a Codex turn reports working, then blocked on an approval request, then done', () => {
  const home = scratch();
  const seen = [];
  const base = { session_id: 'thr_1', turn_id: 't1', cwd: '/code/cosmos', model: 'gpt', transcript_path: null };
  for (const e of [
    { hook_event_name: 'UserPromptSubmit', prompt: 'fix the build' },
    { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'rm -rf x', description: 'delete' } },
    { hook_event_name: 'SomethingNew' },
    { hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'done' },
  ]) {
    assert.equal(send(HOOKS.codex, home, JSON.stringify({ ...base, ...e })).status, 0);
    const [r] = readSessions(sessionsOf(home));
    seen.push([r.state, r.tool, r.where]);
  }
  assert.deepEqual(seen, [['working', 'codex', 'local'], ['blocked', 'codex', 'local'], ['blocked', 'codex', 'local'], ['done', 'codex', 'local']]);
});

test('a Codex session with no host app in its environment jumps to the Codex app', () => {
  const home = scratch();
  const env = { ...process.env, HOME: home }; delete env.__CFBundleIdentifier; delete env.TERM_PROGRAM;
  spawnSync(process.execPath, [HOOKS.codex], { input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'thr_2', cwd: '/c' }), env });
  const [r] = readSessions(sessionsOf(home));
  assert.equal(r.jump.bundle, 'com.openai.codex');
});

for (const [name, hook] of Object.entries(HOOKS)) {
  test(`the ${name} hook exits 0 and writes nothing on malformed input`, () => {
    const home = scratch();
    for (const bad of ['{not json', '', '[]', '{"hook_event_name":"Stop"}']) {
      assert.equal(send(hook, home, bad).status, 0);
    }
    assert.equal(fs.existsSync(sessionsOf(home)), false);
  });

  test(`the ${name} hook finishes a valid event in under 200 ms`, () => {
    const home = scratch();
    const input = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'timed', cwd: '/c', prompt: 'x' });
    send(hook, home, input); // warm the disk cache; the first event also walks the process table
    const times = [1, 2, 3].map(() => { const t = performance.now(); send(hook, scratch(), input); return performance.now() - t; });
    assert.ok(Math.min(...times) < 200, `took ${times.map(Math.round)} ms`);
  });
}
