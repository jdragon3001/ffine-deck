import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cloudLink, codexThreadLink } from './jump.mjs';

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
