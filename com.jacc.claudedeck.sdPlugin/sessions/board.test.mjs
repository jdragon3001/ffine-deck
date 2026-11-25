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

test('a pressed session leaves after 1 hour of no activity, an unpressed one stays', () => {
  const list = [s('a', 'done', 61 / 60), s('b', 'done', 61 / 60), s('c', 'done', 31 / 60)];
  const out = visible(list, { now, seen: { a: now, c: now } });
  assert.deepEqual(out.map(x => x.id), ['b', 'c']);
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

test('20 sessions on 5 auto keys: 4 sessions and a "+16 more" key, urgent ones first', () => {
  const { assigned, more } = layout(autoKeys(5), twenty());
  assert.deepEqual(more, { context: 'k4', count: 16 });
  assert.deepEqual(assigned.get('k4'), []);
  const first = ['k0', 'k1', 'k2', 'k3'].map(k => assigned.get(k)[0]);
  assert.ok(first.every(x => x.state === 'blocked' || x.state === 'done'));
});

test('paging moves to the next sessions and wraps around', () => {
  const keys = autoKeys(5);
  const ids = page => ['k0', 'k1', 'k2', 'k3'].map(k => layout(keys, twenty(), { page }).assigned.get(k)[0]?.id);
  const p0 = ids(0), p1 = ids(1);
  assert.equal(new Set([...p0, ...p1]).size, 8);
  assert.deepEqual(ids(5), p0);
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
