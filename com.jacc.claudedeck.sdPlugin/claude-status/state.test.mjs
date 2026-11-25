import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextState, shownState, mostUrgent, assignKeys } from './state.mjs';
import { keyImage } from './key-image.mjs';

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

test('done shows until the key is pressed after the session finished', () => {
  const s = { state: 'done', updatedAt: 100 };
  assert.equal(shownState(s), 'done');
  assert.equal(shownState(s, 50), 'done');
  assert.equal(shownState(s, 150), 'idle');
});

test('a key with several sessions shows the one that needs the person most', () => {
  const list = [
    { id: 'a', state: 'working', updatedAt: 1 },
    { id: 'b', state: 'blocked', updatedAt: 2 },
    { id: 'c', state: 'done', updatedAt: 3 },
  ];
  assert.equal(mostUrgent(list).id, 'b');
  assert.equal(mostUrgent([list[0], list[2]]).id, 'c');
  assert.equal(mostUrgent([list[0], list[2]], { c: 10 }).id, 'a'); // seen done counts as idle
});

test('pinned keys own their folder; auto keys fill in key order, oldest session first', () => {
  const keys = [
    { context: 'auto2', folder: '', row: 1, column: 0 },
    { context: 'auto1', folder: '', row: 0, column: 3 },
    { context: 'pin', folder: '/code/app/', row: 0, column: 0 },
  ];
  const sessions = [
    { id: 'x', cwd: '/code/other', startedAt: 2 },
    { id: 'y', cwd: '/code/app/web', startedAt: 3 },
    { id: 'z', cwd: '/code/apple', startedAt: 1 }, // not inside /code/app
  ];
  const out = assignKeys(keys, sessions);
  assert.deepEqual(out.get('pin').map(s => s.id), ['y']);
  assert.deepEqual(out.get('auto1').map(s => s.id), ['z']);
  assert.deepEqual(out.get('auto2').map(s => s.id), ['x']);
});

test('key image is an SVG data URL with the project name escaped', () => {
  const url = keyImage({ state: 'blocked', name: 'a<b', detail: 'needs you' });
  const svg = Buffer.from(url.split(',')[1], 'base64').toString();
  assert.ok(url.startsWith('data:image/svg+xml;base64,'));
  assert.match(svg, /a&#60;b/);
  assert.match(svg, /needs you/);
});
