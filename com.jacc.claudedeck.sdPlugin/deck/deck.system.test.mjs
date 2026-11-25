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

test('a session 25 hours quiet is not shown; one 23 hours quiet is', () =>
  withDeck({ sessions: [record('old', { title: 'OLDONE', updatedAt: ago(25 * HOUR) }),
    record('fresh', { title: 'FRESHONE', updatedAt: ago(23 * HOUR) })] }, async deck => {
    await deck.until(() => shows(deck, 'FRESHONE'), 'the fresh session');
    assert.ok(!shows(deck, 'OLDONE'));
  }));

test('a pressed done session leaves after an hour of quiet, and stays when updated within the hour', () =>
  withDeck({ autoKeys: 2, sessions: [
    record('quiet', { title: 'QUIET', state: 'done', updatedAt: ago(61 * MIN) }),
    record('busy', { title: 'BUSY', state: 'done', updatedAt: ago(31 * MIN) })] }, async deck => {
    await deck.until(() => shows(deck, 'QUIET') && shows(deck, 'BUSY'), 'both sessions');
    // pressing a done session turns it idle and re-sorts the keys, so find each key again
    for (const t of ['QUIET', 'BUSY']) await deck.press(['k0', 'k1'].find(c => deck.texts(c).includes(t)));
    await deck.until(() => !shows(deck, 'QUIET'), 'the quiet one to leave');
    assert.ok(shows(deck, 'BUSY'));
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

test('20 sessions on 5 auto keys: last key says +16 more, urgent first, pressing it pages', () => {
  const states = ['idle', 'working', 'blocked', 'done'];
  const sessions = Array.from({ length: 20 }, (_, i) =>
    record(`s${i}`, { title: `T${i}`, state: states[i % 4], updatedAt: ago(i * MIN) }));
  return withDeck({ sessions }, async deck => {
    await deck.until(() => deck.texts('k4').includes('+16 more'), 'the more key');
    const first = ['k0', 'k1', 'k2', 'k3'].map(c => deck.texts(c).find(t => /^T\d+$/.test(t)));
    assert.ok(first.every(t => ['blocked', 'done'].includes(sessions[+t.slice(1)].state)), first.join());
    await deck.press('k4');
    await deck.until(() => ['k0', 'k1', 'k2', 'k3'].every(c => deck.texts(c).find(t => /^T\d+$/.test(t)) !== first[+c[1]]), 'page 2');
  });
});

test('the label is the nickname for the repo, with Codex and cloud markers', () =>
  withDeck({ autoKeys: 1, config: { nicknames: { cosmos: 'Cosmos' } },
    sessions: [record('c1', { tool: 'codex', where: 'cloud', project: 'acme/cosmos',
      jump: { url: 'https://chatgpt.com/codex/tasks/c1' } })] }, async deck => {
    await deck.until(() => deck.texts('k0').includes('Cosmos'), 'the nickname');
    assert.ok(deck.texts('k0').includes('Codex'));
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
