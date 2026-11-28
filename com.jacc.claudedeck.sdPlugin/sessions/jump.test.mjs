import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cloudLink, codexThreadLink, claudeAppSession } from './jump.mjs';

test('a Claude cloud session opens in the Claude app when it is installed, else in the browser', () => {
  assert.equal(cloudLink('https://claude.ai/code/cse_1', true), 'claude://claude.ai/code/cse_1');
  assert.equal(cloudLink('https://claude.ai/code/cse_1', false), 'https://claude.ai/code/cse_1');
  assert.equal(cloudLink('https://chatgpt.com/codex/tasks/t', true), 'https://chatgpt.com/codex/tasks/t');
});

test('a Codex app session opens its own conversation; a Codex terminal session does not get a link', () => {
  const id = '01a21fe8-1c94-73d3-bd8f-f83948e65e8c';
  assert.equal(codexThreadLink({ id, tool: 'codex', jump: { bundle: 'com.openai.codex' } }), `codex://threads/${id}`);
  assert.equal(codexThreadLink({ id, tool: 'codex', jump: { bundle: 'com.googlecode.iterm2' } }), null);
  assert.equal(codexThreadLink({ id: 'thr_2', tool: 'codex', jump: { bundle: 'com.openai.codex' } }), null);
});

test('a Claude Code session in the Claude app is found by its Claude Code id, else the newest in its folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-sessions-'));
  const put = (id, extra) => {
    fs.mkdirSync(path.join(dir, 'acct', 'org'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'acct', 'org', `${id}.json`), JSON.stringify({ sessionId: id, ...extra }));
  };
  put('local_aaa', { cliSessionId: 'cli-1', cwd: '/code/x', lastActivityAt: 1 });
  put('local_bbb', { cwd: '/code/y', lastActivityAt: 5 });
  put('local_ccc', { cwd: '/code/y/sub', lastActivityAt: 9 });
  put('local_old', { cliSessionId: 'cli-2', cwd: '/code/z', isArchived: true });
  assert.equal(claudeAppSession('cli-1', '/code/x', dir), 'local_aaa');
  assert.equal(claudeAppSession('cli-9', '/code/y', dir), 'local_ccc', 'newest in the folder');
  assert.equal(claudeAppSession('cli-2', '/code/z', dir), null, 'an archived session is not opened');
  assert.equal(claudeAppSession('cli-1', '/code/x', path.join(dir, 'missing')), null);
});

test('starting something new sends each app the link that was checked to work', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-'));
  const log = path.join(dir, 'opened.txt'), stub = path.join(dir, 'open.sh');
  fs.writeFileSync(stub, `#!/bin/sh\necho "$@" >> "${log}"\n`, { mode: 0o755 });
  Object.assign(process.env, { DECK_OPENER: stub, DECK_CODE: stub, DECK_CHATGPT_APP: dir });
  const { launch } = await import(`./jump.mjs?launch=${Date.now()}`); // a fresh copy that sees the stub
  launch('codex', { repo: '/code/my app', codexOpen: 'app' });
  launch('chatgpt-chat');
  launch('claude-code', { repo: '/code/my app', claudeOpen: 'app' });
  launch('claude-chat');
  // Each link goes through a separate stand-in process; wait for all four to write (slow on a busy machine).
  const lines = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []);
  for (let i = 0; i < 100 && lines().length < 4; i++) await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(lines().sort(), [
    '-b com.openai.codex codex://threads/new?mode=chat',
    '-b com.openai.codex codex://threads/new?mode=codex&path=%2Fcode%2Fmy%20app',
    'claude://claude.ai/new',
    'claude://code/new?folder=%2Fcode%2Fmy%20app&source=desktop_action',
  ]);
});
