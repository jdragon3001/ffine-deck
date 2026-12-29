import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visible, layout, mostUrgent, shownState, label, withBackground } from './board.mjs';

const H = 3600e3;
const now = 100 * H;
const s = (id, state, ageH = 0, extra = {}) => ({ id, state, project: '/c/' + id, startedAt: 1, updatedAt: now - ageH * H, ...extra });

test('a session with no activity for over 24 hours leaves; 23 hours stays', () => {
  const out = visible([s('old', 'idle', 25), s('new', 'idle', 23)], { now });
  assert.deepEqual(out.map(x => x.id), ['new']);
});

test('a pressed session leaves 1 hour after the press or its last activity, whichever is later', () => {
  const list = [s('a', 'done', 3), s('b', 'done', 3), s('c', 'done', 3)];
  const HOUR = 3600e3;
  // a was pressed 61 minutes ago, c just now: pressing an old session never makes it vanish at once
  const out = visible(list, { now, seen: { a: now - 61 * 60e3, c: now } });
  assert.deepEqual(out.map(x => x.id), ['b', 'c']);
  assert.deepEqual(visible([s('d', 'done', 0.5)], { now, seen: { d: now - 2 * HOUR } }).map(x => x.id), ['d']);
});

test('headless sessions (claude -p, the Agent SDK) are hidden unless turned on; terminals and apps show', () => {
  const via = (id, entrypoint) => s(id, 'working', 0, { jump: { entrypoint } });
  const list = [via('p', 'sdk-cli'), via('ts', 'sdk-ts'), via('term', 'cli'), via('app', 'claude-desktop'), via('ext', 'claude-vscode'), s('cloud', 'working')];
  assert.deepEqual(visible(list, { now }).map(x => x.id), ['term', 'app', 'ext', 'cloud']);
  assert.equal(visible(list, { now, headless: true }).length, 6);
});

test('a hidden session comes back when the person sends it a new prompt, not on its own activity', () => {
  const hiddenAt = { a: now - H };
  const opts = { now, hidden: ['a'], hiddenAt };
  assert.deepEqual(visible([s('a', 'working', 0, { promptedAt: now - 2 * H })], opts), [], 'still busy with the old prompt: stays hidden');
  assert.equal(visible([s('a', 'working', 0, { promptedAt: now - 60e3 })], opts).length, 1, 'a prompt after hiding brings it back');
  assert.deepEqual(visible([s('a', 'working', 0, { promptedAt: now })], { now, hidden: ['a'] }), [], 'hidden with no time stays hidden');
});

test('hidden ids never show', () => {
  assert.deepEqual(visible([s('a', 'idle'), s('b', 'idle')], { now, hidden: ['a'] }).map(x => x.id), ['b']);
});

test('a done session counts as idle once pressed, and blocked outranks done', () => {
  assert.equal(shownState(s('a', 'done'), now), 'idle');
  assert.equal(mostUrgent([s('a', 'done'), s('b', 'blocked'), s('c', 'working')]).id, 'b');
});

const autoKeys = n => Array.from({ length: n }, (_, i) => ({ context: 'k' + i, folder: '', row: 0, column: i }));
const twenty = () => Array.from({ length: 20 }, (_, i) =>
  s('s' + i, ['idle', 'working', 'blocked', 'done'][i % 4], i / 10));

test('20 sessions on 5 auto keys: 4 sessions and a "+16 more" key, oldest first', () => {
  const list = twenty();
  const { assigned, more } = layout(autoKeys(5), list);
  assert.deepEqual(more, { context: 'k4', count: 16 });
  assert.deepEqual(assigned.get('k4'), []);
  const oldest = [...list].sort((a, b) => a.startedAt - b.startedAt).slice(0, 4).map(x => x.id);
  assert.deepEqual(['k0', 'k1', 'k2', 'k3'].map(k => assigned.get(k)[0].id), oldest);
});

test('a session keeps its key while others change state; when one leaves the rest move back; a new one goes last', () => {
  const keys = autoKeys(5);
  const list = twenty().slice(0, 3);
  const ids = r => keys.map(k => r.assigned.get(k.context)[0]?.id ?? '-');
  const [a, b, c] = list.map(x => x.id);
  const first = layout(keys, list);
  assert.deepEqual(ids(first), [a, b, c, '-', '-']);
  // c becomes urgent: nothing moves
  const urgent = list.map(x => (x.id === c ? { ...x, state: 'blocked' } : x));
  const second = layout(keys, urgent, { slots: first.slots });
  assert.deepEqual(ids(second), [a, b, c, '-', '-']);
  // a leaves: b and c move back to fill the gap
  const third = layout(keys, urgent.slice(1), { slots: second.slots });
  assert.deepEqual(ids(third), [b, c, '-', '-', '-']);
  // a newcomer, even an older one, goes after them
  const fourth = layout(keys, [{ ...list[0], id: 'new', startedAt: 0 }, ...urgent.slice(1)], { slots: third.slots });
  assert.deepEqual(ids(fourth), [b, c, 'new', '-', '-']);
});

test('when sessions fit, every auto key shows one and there is no more key', () => {
  const { assigned, more } = layout(autoKeys(5), twenty().slice(0, 5));
  assert.equal(more, null);
  assert.deepEqual(['k0', 'k1', 'k2', 'k3', 'k4'].map(k => assigned.get(k).length), [1, 1, 1, 1, 1]);
});

test('pinned keys own their folder sessions', () => {
  const keys = [{ context: 'pin', folder: '/c/app/', row: 0, column: 0 }, ...autoKeys(1)];
  const list = [s('x', 'idle', 0, { project: '/c/app/web' }), s('z', 'idle', 0, { project: '/c/apple' })];
  const { assigned } = layout(keys, list);
  assert.deepEqual(assigned.get('pin').map(x => x.id), ['x']);
  assert.deepEqual(assigned.get('k0').map(x => x.id), ['z']);
});

test('grouped: a second session of a repo takes the key after its first, and later keys shift along', () => {
  const keys = autoKeys(7);
  const tt = (id, t) => s(id, 'working', 0, { project: '/c/time-tracker', startedAt: t });
  const ids = r => keys.map(k => r.assigned.get(k.context)[0]?.id ?? '-');
  const first = layout(keys, [tt('t1', 1), s('a', 'idle', 0, { startedAt: 2 }), s('b', 'idle', 0, { startedAt: 3 })], { group: true });
  assert.deepEqual(ids(first), ['t1', 'a', 'b', '-', '-', '-', '-']);
  const list = [tt('t1', 1), s('a', 'idle', 0, { startedAt: 2 }), s('b', 'idle', 0, { startedAt: 3 }), tt('t2', 4)];
  const second = layout(keys, list, { slots: first.slots, group: true });
  assert.deepEqual(ids(second), ['t1', 't2', 'a', 'b', '-', '-', '-']);
  // a worktree session of the same repo joins the group; a new repo goes last
  const third = layout(keys, [...list, s('n', 'idle', 0, { startedAt: 5 }), tt('t3', 6)].map(x => x.id === 't3' ? { ...x, project: '/c/time-tracker/.claude/worktrees/step-1' } : x),
    { slots: second.slots, group: true });
  assert.deepEqual(ids(third), ['t1', 't2', 't3', 'a', 'b', 'n', '-']);
});

test('grouped: when the first session of a repo leaves, the group keeps its place', () => {
  const keys = autoKeys(5);
  const ids = r => ['k0', 'k1', 'k2', 'k3', 'k4'].map(k => r.assigned.get(k)[0]?.id ?? '-');
  const list = [s('x1', 'idle', 0, { project: '/c/x', startedAt: 1 }), s('y', 'idle', 0, { startedAt: 2 }), s('x2', 'idle', 0, { project: '/c/x', startedAt: 3 })];
  const first = layout(keys, list, { group: true });
  assert.deepEqual(ids(first), ['x1', 'x2', 'y', '-', '-']);
  assert.deepEqual(ids(layout(keys, list.filter(x => x.id !== 'x1'), { slots: first.slots, group: true })), ['x2', 'y', '-', '-', '-']);
});

test('label is the nickname for the repo, else the repo name', () => {
  assert.equal(label('/code/cosmos', { cosmos: 'Cosmos HQ' }), 'Cosmos HQ');
  assert.equal(label('/code/cosmos', {}), 'cosmos');
  assert.equal(label('acme/cosmos', {}), 'cosmos');
});

test('leave rules: never while working; the clock starts at a press once done; "clear" never leaves on its own', () => {
  const done = s('a', 'done', 0.1, { tool: 'claude', where: 'local' }); // finished 6 minutes ago
  const ids = (list, opts) => visible(list, { now, ...opts }).map(x => x.id);
  const rule = r => ({ leave: { 'claude:local': r } });
  assert.deepEqual(ids([done], { seen: { a: now - 60e3 }, ...rule('press') }), [], 'pressed once done: gone');
  assert.deepEqual(ids([done], { seen: { a: now - 60e3 }, ...rule('press-15') }), ['a'], '1 minute after the press: still there');
  assert.deepEqual(ids([done], { seen: { a: now - 16 * 60e3 }, ...rule('press-15') }), ['a'], 'a press before it finished does not start the clock');
  assert.deepEqual(ids([{ ...done, updatedAt: now - 20 * 60e3 }], { seen: { a: now - 16 * 60e3 }, ...rule('press-15') }), [], '16 minutes after a press once done: gone');
  assert.deepEqual(ids([done], rule('press-15')), ['a'], 'never pressed: waits for a press');
  assert.deepEqual(ids([s('w', 'working', 30, { tool: 'claude', where: 'local' })], { seen: { w: now }, ...rule('press') }), ['w'], 'working, pressed, 30 hours quiet: stays');
  assert.deepEqual(ids([s('c', 'done', 30, { tool: 'claude', where: 'local' })], rule('clear')), ['c'], 'clear: 30 hours quiet and still there');
  assert.deepEqual(ids([s('c', 'done', 30, { tool: 'claude', where: 'local' })], rule('press-1h')), [], 'never pressed, 30 hours quiet: the safety net');
});

test('chats show only once their source is on, only from then, and leave when pressed', () => {
  const chat = (id, state, extra = {}) => s(id, state, 0.1, { tool: 'claude', where: 'chat', ...extra });
  const list = [chat('new', 'done'), chat('old', 'done', { updatedAt: now - 3 * H }), chat('read', 'idle'), chat('busy', 'working')];
  assert.deepEqual(visible(list, { now }), [], 'off by default');
  const on = { now, on: ['claude:chat'], onAt: { 'claude:chat': now - H } };
  assert.deepEqual(visible(list, on).map(x => x.id), ['new', 'read', 'busy'], 'a chat already read in the app keeps its key');
  assert.deepEqual(visible(list, { ...on, seen: { new: now } }).map(x => x.id), ['read', 'busy'], 'a pressed chat leaves at once');
});

test('a key set to leave on press stays when pressed while still answering, and leaves on a press once done', () => {
  const opts = { now, seen: { c: now }, on: ['claude:chat'], onAt: { 'claude:chat': 0 } };
  const chat = state => s('c', state, 0.1, { tool: 'claude', where: 'chat' });
  assert.equal(visible([chat('working')], opts).length, 1, 'still answering: stays');
  assert.equal(visible([chat('done')], opts).length, 0, 'done: the press removes it');
});

test('a finished session shows working while its own subagents or headless runs work; another session in the repo does not', () => {
  const tt = (id, pid, extra = {}) => s(id, 'done', 0.1, { where: 'local', pid, project: '/c/time-tracker', jump: { entrypoint: 'cli', ancestors: [pid, 50] }, ...extra });
  const builder = (id, state) => s(id, state, 0, { where: 'local', pid: 900 + id.length, jump: { entrypoint: 'sdk-cli', ancestors: [900 + id.length, 400, 100, 50] } });
  const simple = tt('simple', 200), lead = tt('lead', 100);
  const out = withBackground([simple, lead, builder('b1', 'working')]);
  assert.equal(out.find(x => x.id === 'lead').state, 'working', 'its headless builder is working');
  assert.equal(out.find(x => x.id === 'simple').state, 'done', 'the other time-tracker session is untouched');
  assert.equal(withBackground([lead, builder('b1', 'done')]).find(x => x.id === 'lead').state, 'done', 'builders finished: done');
  assert.equal(withBackground([tt('agents', 300, { agents: ['a1'] }), simple]).find(x => x.id === 'agents').state, 'working', 'a subagent still running');
});

test('a chat still working after an hour with no update has settled: idle, and it leaves like any quiet session', () => {
  const now = Date.now();
  const chat = (id, hours) => ({ id, tool: 'claude', where: 'chat', device: 'cloud', state: 'working', updatedAt: now - hours * 3600e3 });
  const out = visible([chat('fresh', 0.5), chat('stuck', 3), chat('gone', 48)], { now, on: ['claude:chat'] });
  assert.deepEqual(out.map(s => [s.id, s.state]), [['fresh', 'working'], ['stuck', 'idle']]);
  const local = { id: 'l', tool: 'claude', where: 'local', device: 'mac', state: 'working', updatedAt: now - 48 * 3600e3 };
  assert.equal(visible([local], { now })[0].state, 'working'); // only polled chats: a terminal session reports its own end
});

test('a turn that background work woke shows as working while it runs, then the key is as it was', () => {
  const auto = (id, state, wokenAgo) => s(id, state, 0.5, { where: 'local', tool: 'claude', turn: 'auto', wokenAt: now - wokenAgo });
  const shown = r => withBackground([r], now)[0].state;
  assert.equal(shown(auto('a', 'idle', 60e3)), 'working');
  assert.equal(shown(auto('b', 'done', 60e3)), 'working');
  assert.equal(shown(auto('c', 'blocked', 60e3)), 'blocked', 'waiting for the person beats it');
  assert.equal(shown(auto('d', 'idle', 11 * 60e3)), 'idle', 'interrupted: it never says it ended');
  assert.equal(shown({ ...auto('e', 'done', 60e3), turn: null }), 'done');
  // a key that has already left does not come back for it
  const left = { ...auto('f', 'done', 60e3), updatedAt: now - 3 * H };
  assert.deepEqual(visible(withBackground([left], now), { now, seen: { f: now - 2 * H } }), []);
});
