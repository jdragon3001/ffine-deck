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

test('a turn the person starts goes working then done; a turn background work wakes leaves the key alone', async () => {
  const { step } = await import('./state.mjs');
  const run = (old, events) => events.reduce((o, e) => {
    const c = step(o, e);
    return c && c !== 'gone' ? { ...o, ...c, touched: (o.touched ?? 0) + (c.touch ? 1 : 0) } : o;
  }, old);
  const ev = (hook_event_name, extra = {}) => ({ hook_event_name, ...extra });
  // the person asks: working, then done, counted as activity
  const asked = run({ state: 'idle' }, [ev('UserPromptSubmit', { prompt: 'fix it' }), ev('PreToolUse', { tool_name: 'Bash' }), ev('Stop')]);
  assert.equal(asked.state, 'done'); assert.equal(asked.turn, null); assert.equal(asked.touched, 3);
  // a monitor wakes the finished session (with and without a prompt event): nothing moves
  const notice = '<task-notification> <task-id>b1</task-id> <summary>Monitor event</summary>';
  for (const events of [[ev('UserPromptSubmit', { prompt: notice }), ev('PreToolUse', { tool_name: 'Bash' }), ev('Stop')],
    [ev('PreToolUse', { tool_name: 'Bash' }), ev('PostToolUse'), ev('Stop')]]) {
    const after = run({ state: 'done', turn: null }, events);
    assert.equal(after.state, 'done'); assert.equal(after.touched ?? 0, 0);
  }
  // a woken turn that stops to ask: red, and once answered it ends as done
  const stuck = run({ state: 'idle', turn: null }, [ev('PreToolUse', { tool_name: 'AskUserQuestion' })]);
  assert.equal(stuck.state, 'blocked');
  assert.equal(run(stuck, [ev('PostToolUse'), ev('Stop')]).state, 'done');
});
