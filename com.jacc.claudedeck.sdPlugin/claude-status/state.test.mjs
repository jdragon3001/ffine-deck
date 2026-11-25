import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextState } from './state.mjs';

const ev = (hook_event_name, extra = {}) => nextState({ hook_event_name, ...extra });

test('hook events move a session through idle, working, blocked and done', () => {
  assert.equal(ev('SessionStart'), 'idle');
  assert.equal(ev('UserPromptSubmit'), 'working');
  assert.equal(ev('PreToolUse', { tool_name: 'Bash' }), 'working');
  assert.equal(ev('PreToolUse', { tool_name: 'AskUserQuestion' }), 'blocked');
  assert.equal(ev('Notification', { notification_type: 'permission_prompt' }), 'blocked');
  assert.equal(ev('PostToolUse'), 'working');
  assert.equal(ev('Stop'), 'done');
  assert.equal(ev('SessionEnd'), 'gone');
});

test('the idle reminder after a finished session keeps it showing done', () => {
  assert.equal(ev('Notification', { notification_type: 'idle_prompt' }), null);
});

test('a Codex approval request blocks the session and an interrupt returns it to idle', () => {
  assert.equal(ev('PermissionRequest', { tool_name: 'Bash' }), 'blocked');
  assert.equal(ev('Interrupt'), 'idle');
});
