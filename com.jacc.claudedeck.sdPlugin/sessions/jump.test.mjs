import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cloudLink } from './jump.mjs';

test('a Claude cloud session opens in the Claude app when it is installed, else in the browser', () => {
  assert.equal(cloudLink('https://claude.ai/code/cse_1', true), 'claude://claude.ai/code/cse_1');
  assert.equal(cloudLink('https://claude.ai/code/cse_1', false), 'https://claude.ai/code/cse_1');
  assert.equal(cloudLink('https://chatgpt.com/codex/tasks/t', true), 'https://chatgpt.com/codex/tasks/t');
});
