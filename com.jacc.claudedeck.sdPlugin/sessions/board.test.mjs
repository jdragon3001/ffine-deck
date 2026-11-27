import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visible, layout, mostUrgent, shownState, label } from './board.mjs';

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

test('a session keeps its key while others come, go or change state; a new one takes the first free key', () => {
  const keys = autoKeys(5);
  const list = twenty().slice(0, 3);
  const first = layout(keys, list);
  const keyOf = (r, id) => [...r.assigned].find(([, ss]) => ss.some(x => x.id === id))?.[0];
  const [a, b, c] = list.map(x => x.id);
  // a leaves and c becomes urgent: b and c stay exactly where they were
  const urgent = list.slice(1).map(x => (x.id === c ? { ...x, state: 'blocked' } : x));
  const second = layout(keys, urgent, { slots: first.slots });
  assert.equal(keyOf(second, b), keyOf(first, b));
  assert.equal(keyOf(second, c), keyOf(first, c));
  // a newcomer fills the freed first key, top-left first
  const third = layout(keys, [...urgent, { ...list[0], id: 'new', startedAt: Date.now() }], { slots: second.slots });
  assert.equal(keyOf(third, 'new'), keyOf(first, a));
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

test('label is the nickname for the repo, else the repo name', () => {
  assert.equal(label('/code/cosmos', { cosmos: 'Cosmos HQ' }), 'Cosmos HQ');
  assert.equal(label('/code/cosmos', {}), 'cosmos');
  assert.equal(label('acme/cosmos', {}), 'cosmos');
});
