// Each test starts the real plugin process against the fake deck, so each takes a few hundred ms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startDeck, record } from './fake-deck.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const ago = ms => Date.now() - ms;
const shows = (deck, text) => [...deck.images.keys()].some(c => deck.texts(c).some(t => t.includes(text)));
async function withDeck(opts, fn) {
  const deck = await startDeck(opts);
  try { await fn(deck); } finally { deck.stop(); }
}

test('a session 25 hours quiet, fed alone with free keys left, is shown on no key', () =>
  withDeck({ autoKeys: 3, sessions: [record('old', { title: 'OLDONE', updatedAt: ago(25 * HOUR) })] }, async deck => {
    await new Promise(r => setTimeout(r, 400)); // a few paints, so a late repaint would show
    assert.ok(!shows(deck, 'OLDONE'));
    assert.ok(['k0', 'k1', 'k2'].every(c => deck.texts(c).join('') === '')); // every key blank
  }));

test('a session 23 hours quiet, fed alone, is shown', () =>
  withDeck({ autoKeys: 3, sessions: [record('fresh', { title: 'FRESHONE', updatedAt: ago(23 * HOUR) })] }, async deck => {
    await deck.until(() => shows(deck, 'FRESHONE'), 'the fresh session');
  }));

test('a session leaves the deck when the clock passes 24 hours since its last activity', () =>
  withDeck({ autoKeys: 3, sessions: [record('a', { title: 'AAA', updatedAt: Date.now() })] }, async deck => {
    await deck.until(() => shows(deck, 'AAA'), 'the session');
    deck.setClock(deck.clock() + 23 * HOUR);
    await new Promise(r => setTimeout(r, 1000));
    assert.ok(shows(deck, 'AAA'));
    deck.setClock(deck.clock() + 2 * HOUR);
    await deck.until(() => !shows(deck, 'AAA'), 'the session to leave');
  }));

test('a pressed done session leaves when the clock reaches 61 minutes with no update', () =>
  withDeck({ autoKeys: 3, sessions: [record('d', { title: 'DONE1', state: 'done' })] }, async deck => {
    const t0 = deck.clock();
    await deck.until(() => shows(deck, 'DONE1'), 'the session');
    await deck.press('k0');                       // minute 0
    deck.setClock(t0 + 59 * MIN);
    await new Promise(r => setTimeout(r, 1000));
    assert.ok(shows(deck, 'DONE1'), 'still there at minute 59');
    deck.setClock(t0 + 61 * MIN);
    await deck.until(() => !shows(deck, 'DONE1'), 'the pressed session to leave at minute 61');
  }));

test('a pressed session that is updated at minute 30 is still shown at minute 61', () =>
  withDeck({ autoKeys: 3, sessions: [record('d', { title: 'DONE2', state: 'done' })] }, async deck => {
    const t0 = deck.clock();
    await deck.until(() => shows(deck, 'DONE2'), 'the session');
    await deck.press('k0');                       // minute 0
    deck.setClock(t0 + 30 * MIN);
    deck.put(record('d', { title: 'DONE2', state: 'working', updatedAt: t0 + 30 * MIN }));   // an update at minute 30
    await new Promise(r => setTimeout(r, 500));
    deck.setClock(t0 + 61 * MIN);
    await new Promise(r => setTimeout(r, 1500));  // several paints
    assert.ok(shows(deck, 'DONE2'), 'still there at minute 61');
    deck.setClock(t0 + 91 * MIN);                 // 61 minutes after the update
    await deck.until(() => !shows(deck, 'DONE2'), 'it to leave once quiet for an hour');
  }));

test('holding a key for a second hides that session and the next one takes the key', () =>
  withDeck({ autoKeys: 2, sessions: [
    record('a', { title: 'AAA', state: 'blocked' }), record('b', { title: 'BBB', state: 'idle' })] }, async deck => {
    await deck.until(() => deck.texts('k0').includes('AAA') && deck.texts('k1').includes('BBB'), 'first paint');
    await deck.press('k0', 1000);
    await deck.until(() => deck.texts('k0').includes('BBB'), 'the next session on key 0');
    assert.deepEqual(deck.config().hidden, ['a']);
    assert.ok(!shows(deck, 'AAA'));
  }));

test('a short press does not hide the session', () =>
  withDeck({ autoKeys: 2, sessions: [record('a', { title: 'AAA' }), record('b', { title: 'BBB' })] }, async deck => {
    await deck.until(() => shows(deck, 'AAA') && shows(deck, 'BBB'), 'first paint');
    await deck.press('k1', 200);
    await new Promise(r => setTimeout(r, 300));
    assert.ok(!fs.existsSync(path.join(deck.deckDir, 'config.json')) || !deck.config().hidden?.length);
    assert.ok(shows(deck, 'BBB'));
  }));

// 3 blocked + 1 done + 16 others, so the 4 urgent ones all fit on the first page of 4 session keys.
const twenty = () => Array.from({ length: 20 }, (_, i) => record(`s${i}`, {
  title: `T${i}`, updatedAt: ago(i * MIN),
  state: i === 3 || i === 8 || i === 13 ? 'blocked' : i === 18 ? 'done' : ['idle', 'working'][i % 2],
}));
const keysShow = deck => ['k0', 'k1', 'k2', 'k3'].map(c => deck.texts(c).find(t => /^T\d+$/.test(t)));

test('20 sessions on 5 auto keys: +16 more, every blocked or done one on page 1, the next page follows in order', () => {
  const sessions = twenty();
  // expected order, worked out here: needs-you, then done, then working, then idle; newest first within each
  const rank = { blocked: 3, done: 2, working: 1, idle: 0 };
  const order = [...sessions].sort((a, b) => rank[b.state] - rank[a.state] || b.updatedAt - a.updatedAt).map(s => s.title);
  return withDeck({ sessions }, async deck => {
    await deck.until(() => deck.texts('k4').includes('+16 more'), 'the more key');
    assert.deepEqual(keysShow(deck), order.slice(0, 4));
    assert.deepEqual(new Set(order.slice(0, 4)), new Set(['T3', 'T8', 'T13', 'T18']));
    await deck.press('k4');
    await deck.until(() => keysShow(deck).join() === order.slice(4, 8).join(), 'page 2 to hold sessions 5 to 8');
  });
});

test('the label is the nickname for the repo, with the tool logo and a cloud marker', () =>
  withDeck({ autoKeys: 1, config: { nicknames: { cosmos: 'Cosmos' } },
    sessions: [record('c1', { tool: 'codex', where: 'cloud', project: 'acme/cosmos',
      jump: { url: 'https://chatgpt.com/codex/tasks/c1' } })] }, async deck => {
    await deck.until(() => deck.texts('k0').includes('Cosmos'), 'the nickname');
    assert.match(deck.svg('k0'), /<image href="data:image\/png;base64,/);
    assert.match(deck.svg('k0'), /id="cloud"/);
  }));

test('pressing a cloud key opens its link; pressing a VS Code key writes focus.json', () =>
  withDeck({ autoKeys: 2, sessions: [
    record('cl', { title: 'CLOUD', state: 'blocked', tool: 'codex', where: 'cloud', project: 'acme/x',
      jump: { url: 'https://chatgpt.com/codex/tasks/cl' } }),
    record('vs', { title: 'LOCAL', jump: { term: 'vscode', ancestors: [1] } })] }, async deck => {
    await deck.until(() => deck.texts('k0').includes('CLOUD') && deck.texts('k1').includes('LOCAL'), 'first paint');
    await deck.press('k0');
    await deck.until(() => deck.opened().length === 1, 'the opener call');
    assert.deepEqual(deck.opened(), ['https://chatgpt.com/codex/tasks/cl']);
    await deck.press('k1');
    await deck.until(() => fs.existsSync(path.join(deck.deckDir, 'focus.json')), 'focus.json');
    assert.equal(JSON.parse(fs.readFileSync(path.join(deck.deckDir, 'focus.json'), 'utf8')).id, 'vs');
  }));
