// Each test starts the real plugin process against the fake deck, so each takes a few hundred ms.
import { decodePng } from '../sessions/png.mjs';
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
    await new Promise(r => setTimeout(r, 300));   // let the press land before the clock moves
    deck.setClock(t0 + 59 * MIN);
    await new Promise(r => setTimeout(r, 1000));
    assert.ok(shows(deck, 'DONE1'), 'still there at minute 59');
    deck.setClock(t0 + 61 * MIN);
    await deck.until(() => !shows(deck, 'DONE1'), 'the pressed session to leave at minute 61');
  }));

test('a working session never leaves; once done, the hour starts only at a new press', () =>
  withDeck({ autoKeys: 3, sessions: [record('d', { title: 'DONE2', state: 'done' })] }, async deck => {
    const t0 = deck.clock();
    await deck.until(() => shows(deck, 'DONE2'), 'the session');
    await deck.press('k0');                       // minute 0
    await new Promise(r => setTimeout(r, 300));   // let the press land before the clock moves
    deck.setClock(t0 + 30 * MIN);
    deck.put(record('d', { title: 'DONE2', state: 'working', updatedAt: t0 + 30 * MIN })); // it starts working again
    deck.setClock(t0 + 200 * MIN);
    await new Promise(r => setTimeout(r, 1500));  // several paints
    assert.ok(shows(deck, 'DONE2'), 'working: still there 170 minutes later');
    deck.put(record('d', { title: 'DONE2', state: 'done', updatedAt: t0 + 200 * MIN })); // done again, not yet pressed
    deck.setClock(t0 + 300 * MIN);
    await new Promise(r => setTimeout(r, 1500));
    assert.ok(shows(deck, 'DONE2'), 'done but not pressed since: waits for a press');
    await deck.press('k0');                       // minute 300
    await new Promise(r => setTimeout(r, 300));
    deck.setClock(t0 + 359 * MIN);
    await new Promise(r => setTimeout(r, 1000));
    assert.ok(shows(deck, 'DONE2'), '59 minutes after the press');
    deck.setClock(t0 + 361 * MIN);
    await deck.until(() => !shows(deck, 'DONE2'), 'it to leave 61 minutes after the press');
  }));

test('holding a key for a second hides that session; the session after it moves back to fill the gap', () =>
  withDeck({ autoKeys: 2, sessions: [
    record('a', { title: 'AAA', state: 'blocked' }), record('b', { title: 'BBB', state: 'idle' })] }, async deck => {
    await deck.until(() => deck.texts('k0').includes('AAA') && deck.texts('k1').includes('BBB'), 'first paint');
    await deck.press('k0', 1000);
    await deck.until(() => !shows(deck, 'AAA'), 'the held session to leave');
    assert.deepEqual(deck.config().hidden, ['a']);
    assert.ok(Number.isFinite(deck.config().hiddenAt.a), 'when it was hidden is kept');
    await deck.until(() => deck.texts('k0').includes('BBB'), 'BBB to move back to the first key');
  }));

test('holding a key wipes it away while held, and the session is gone before the key is let go', () =>
  withDeck({ autoKeys: 2, sessions: [record('a', { title: 'AAA', state: 'working' }), record('b', { title: 'BBB' })] }, async deck => {
    await deck.until(() => deck.texts('k0').includes('AAA'), 'first paint');
    const before = deck.images.get('k0');
    let up = false;
    const released = deck.press('k0', 1600).then(() => { up = true; }); // keyDown now, keyUp in 1.6 s
    await deck.until(() => deck.images.get('k0') !== before, 'the key to start wiping');
    const hidden = () => { try { return deck.config().hidden.includes('a'); } catch { return false; } };
    await deck.until(hidden, 'the session to be hidden');
    assert.ok(!up, 'hidden while the key was still held');
    assert.ok(deck.texts('k0').includes('AAA'), 'the key is not repainted until it is let go');
    await released;
    await deck.until(() => deck.texts('k0').includes('BBB'), 'the next session to move onto the key');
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

test('20 sessions on 5 auto keys: the last key reads +16 more and opens the setup page', () =>
  withDeck({ autoKeys: 5, sessions: Array.from({ length: 20 }, (_, i) =>
    record(`s${i}`, { title: `T${i}`, startedAt: Date.now() - (20 - i) * 1000 })) }, async deck => {
    await deck.until(() => deck.texts('k4').includes('+16 more'), 'the more key');
    assert.deepEqual(['k0', 'k1', 'k2', 'k3'].map(k => deck.texts(k)[1]), ['T0', 'T1', 'T2', 'T3']); // oldest first
    await deck.press('k4');
    await deck.until(() => deck.opened().some(u => u.startsWith('http://127.0.0.1:')), 'the setup page to open');
  }));

test('the label is the nickname for the repo, with the tool logo and a cloud marker', () =>
  withDeck({ autoKeys: 1, config: { nicknames: { cosmos: 'Cosmos' } },
    sessions: [record('c1', { tool: 'codex', where: 'cloud', project: 'acme/cosmos',
      jump: { url: 'https://chatgpt.com/codex/tasks/c1' } })] }, async deck => {
    await deck.until(() => deck.texts('k0').includes('Cosmos'), 'the nickname');
    assert.ok(deck.images.get('k0').startsWith('data:image/png;base64,'), 'a PNG the D6 can show');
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

test('a press is saved, and after a restart a pressed done key is no longer green', async () => {
  const green = (deck, title) => {
    const c = [...deck.images.keys()].find(k => deck.texts(k).some(t => t.includes(title)));
    const img = decodePng(Buffer.from(deck.images.get(c).split(',')[1], 'base64'));
    return img.at(72, 4).slice(0, 3).join() === '31,157,79';
  };
  const done = () => [record('a', { title: 'AAA', state: 'done', updatedAt: Date.now() - 10 * MIN }),
    record('b', { title: 'BBB', state: 'done', updatedAt: Date.now() - 10 * MIN })];
  let saved;
  await withDeck({ autoKeys: 2, sessions: done() }, async deck => {
    await deck.until(() => shows(deck, 'AAA') && green(deck, 'AAA'), 'AAA green');
    const key = [...deck.images.keys()].find(k => deck.texts(k).some(t => t.includes('AAA')));
    await deck.press(key);
    await deck.until(() => fs.existsSync(path.join(deck.deckDir, 'seen.json')), 'the press to be saved');
    saved = JSON.parse(fs.readFileSync(path.join(deck.deckDir, 'seen.json'), 'utf8'));
    assert.deepEqual(Object.keys(saved), ['a']);
  });
  await withDeck({ autoKeys: 2, sessions: done(), seen: saved }, async deck => {
    await deck.until(() => shows(deck, 'AAA') && shows(deck, 'BBB'), 'first paint');
    assert.ok(!green(deck, 'AAA'), 'the pressed session stays pressed');
    assert.ok(green(deck, 'BBB'), 'the unpressed one is still green');
  });
});

test('a key name beats the repo name; empty keys take the empty colour, or their own', () =>
  withDeck({ autoKeys: 3, sessions: [record('a', { title: 'AAA', state: 'working' })],
    config: { names: { a: 'API work' }, emptyColor: '#2244aa', emptyColors: { k2: '#aa4422' } } }, async deck => {
    await deck.until(() => deck.texts('k0').includes('API work'), 'the key name on the session key');
    const bg = c => decodePng(Buffer.from(deck.images.get(c).split(',')[1], 'base64')).at(72, 4).slice(0, 3).join();
    await deck.until(() => deck.images.has('k2'), 'empty keys painted');
    assert.equal(bg('k1'), '34,68,170');
    assert.equal(bg('k2'), '170,68,34');
  }));

test('a key made a New key shows what it starts, takes no session, and starts it when pressed', () =>
  withDeck({ autoKeys: 3, sessions: [record('a', { title: 'AAA' })], config: { launchers: { k1: 'claude-chat', k2: 'ask' } } }, async deck => {
    await deck.until(() => deck.texts('k1').includes('Claude chat') && deck.texts('k2').includes('New'), 'the New keys');
    assert.ok(deck.texts('k0').includes('AAA'), 'the session takes the one key left');
    await deck.press('k1');
    await deck.until(() => deck.opened().includes('claude://claude.ai/new'), 'a new Claude chat');
    await deck.press('k2');
    await deck.until(() => deck.opened().some(l => /\/new$/.test(l)), 'the picker opened');
  }));

test('a ChatGPT chat key brings the ChatGPT app forward and searches for the chat by its title', () =>
  withDeck({ autoKeys: 1, config: { on: ['chatgpt:chat'], onAt: { 'chatgpt:chat': 1 } },
    sessions: [record('cg-1', { tool: 'chatgpt', where: 'chat', title: 'Reading BC Odds', state: 'done', project: 'ChatGPT', jump: { url: 'https://chatgpt.com/c/1' } })] }, async deck => {
    await deck.until(() => deck.texts('k0').some(t => t.includes('Reading BC')), 'the chat key');
    await deck.press('k0');
    await deck.until(() => deck.opened().some(l => l.includes('Reading BC Odds')), 'the search for its title');
    assert.ok(deck.opened().includes('-b com.openai.codex'), 'the app brought forward');
  }));

test('a Claude Code New key set to choose a repo opens the picker on Claude Code; set to start fresh, it starts where the key says', () =>
  withDeck({ autoKeys: 2, config: { launchers: { k0: 'claude-code', k1: 'claude-code' }, launchPick: { k0: true }, launchOpen: { k1: 'app' } } }, async deck => {
    await deck.until(() => deck.texts('k0').includes('Claude Code') && deck.texts('k1').includes('Claude Code'), 'the New keys');
    await deck.press('k0');
    await deck.until(() => deck.opened().some(l => /\/new\?kind=claude-code$/.test(l)), 'the picker, on Claude Code');
    await deck.press('k1');
    await deck.until(() => deck.opened().includes('claude://code/new?source=desktop_action'), 'a new session in the Claude app');
  }));

test('with a pet, it is drawn on one empty key, and pressing another empty key calls it over', () =>
  withDeck({ autoKeys: 2, config: { pet: 'cat' } }, async deck => {
    const hasPet = c => { const img = deck.images.get(c); if (!img) return false;
      const im = decodePng(Buffer.from(img.split(',')[1], 'base64'));
      for (let y = 70; y < 126; y += 2) for (let x = 0; x < 144; x += 2) { const [r, g, b] = im.at(x, y); if (r > 200 && g > 120 && b < 120) return true; } // orange fur
      return false; };
    await deck.until(() => hasPet('k0') !== hasPet('k1'), 'the cat on one of the two empty keys');
    const other = hasPet('k0') ? 'k1' : 'k0';
    await deck.press(other);
    for (let i = 0; i < 100 && !hasPet(other); i++) await new Promise(r => setTimeout(r, 100));
    assert.ok(hasPet(other), 'it came over');
  }));

test('a finished session you are looking at in VS Code is not green: it counts as seen', () =>
  withDeck({ autoKeys: 2, sessions: [
    record('a', { title: 'AAA', state: 'done', updatedAt: Date.now() - 5000, jump: { term: 'vscode', ancestors: [4242, 100] } }),
    record('b', { title: 'BBB', state: 'done', updatedAt: Date.now() - 5000, jump: { term: 'vscode', ancestors: [5151, 100] } })] }, async deck => {
    const green = title => {
      const c = [...deck.images.keys()].find(k => deck.texts(k).some(t => t.includes(title)));
      return decodePng(Buffer.from(deck.images.get(c).split(',')[1], 'base64')).at(72, 4).slice(0, 3).join() === '31,157,79';
    };
    await deck.until(() => shows(deck, 'AAA') && green('AAA') && green('BBB'), 'both green');
    fs.writeFileSync(path.join(deck.deckDir, 'looking.json'), JSON.stringify({ terminal: 4242, host: null, at: Date.now() }));
    await deck.until(() => !green('AAA'), 'the one in front of you is seen');
    assert.ok(green('BBB'), 'the other is still green');
  }));

test('with the seal, empty keys become water and session keys stay as they are', () =>
  withDeck({ autoKeys: 3, sessions: [record('a', { title: 'AAA', state: 'working' })], config: { pet: 'seal' } }, async deck => {
    const blue = c => { const img = deck.images.get(c); if (!img) return false;
      const [r, g, b] = decodePng(Buffer.from(img.split(',')[1], 'base64')).at(72, 20); return b > 200 && b > r + 30; };
    await deck.until(() => blue('k1') && blue('k2'), 'water on the empty keys');
    assert.ok(deck.texts('k0').includes('AAA') && !blue('k0'), 'the session key is untouched');
  }));
