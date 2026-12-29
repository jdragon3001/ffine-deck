// Each test starts the real plugin process against the fake deck, then drives its setup page's server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startDeck, record } from '../deck/fake-deck.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const shows = (deck, text) => [...deck.images.keys()].some(c => deck.texts(c).some(t => t.includes(text)));
async function withDeck(opts, fn) {
  const deck = await startDeck(opts);
  try { await fn(deck); } finally { deck.stop(); }
}
const SETUP = 'com.jacc.claudedeck.setup';
const set = (deck, patch) => deck.api('/api/config', { body: patch });

test('the setup page answers 200 and the inspector links to it', () =>
  withDeck({ autoKeys: 1 }, async deck => {
    const res = await deck.api('/');
    assert.equal(res.status, 200);
    assert.match(res.text, /<html/i);
    const inspector = fs.readFileSync(path.join(ROOT, 'inspector', 'index.html'), 'utf8');
    assert.match(inspector, /href="http:\/\/127\.0\.0\.1:\d+\/"/);
  }));

test('pressing a Deck setup key hands the setup page URL to the opener', () =>
  withDeck({ keys: [{ context: 's0', row: 0, column: 0, action: SETUP }, { context: 'k0', row: 0, column: 1 }] }, async deck => {
    await deck.press('s0');
    await deck.until(() => deck.opened().includes(deck.setupUrl), 'the opener to get the setup URL');
  }));

test('a nickname set on the page shows on that repo\'s key within 2 seconds', () =>
  withDeck({ autoKeys: 2, sessions: [record('a', { project: '/code/payments' })] }, async deck => {
    assert.equal((await set(deck, { nicknames: { payments: 'Cosmos' } })).status, 200);
    const t0 = Date.now();
    await deck.until(() => shows(deck, 'Cosmos'), 'the nickname');
    assert.ok(Date.now() - t0 < 2000);
  }));

test('a pin makes its key show only that repo\'s sessions', () =>
  withDeck({ autoKeys: 2, sessions: [
    record('a', { project: '/code/alpha', title: 'AAA', state: 'blocked' }),
    record('b', { project: '/code/beta', title: 'BBB' })] }, async deck => {
    await deck.until(() => deck.texts('k0').includes('AAA'), 'first paint');
    await set(deck, { pins: { k1: '/code/beta' } });
    await deck.until(() => deck.texts('k1').includes('BBB'), 'beta on the pinned key');
    assert.ok(!deck.texts('k0').includes('BBB'));
    await set(deck, { pins: { k1: '/code/gamma' } });
    await deck.until(() => !shows(deck, 'BBB') || !deck.texts('k1').includes('BBB'), 'k1 to leave beta');
    assert.ok(!deck.texts('k1').includes('AAA'), 'a pinned key never takes other repos');
  }));

test('turning Codex cloud off removes cloud Codex sessions and keeps the rest', () =>
  withDeck({ autoKeys: 3, sessions: [
    record('c', { tool: 'codex', where: 'cloud', title: 'CLOUDX', project: 'o/r', jump: { url: 'https://x.test/1' } }),
    record('l', { tool: 'codex', where: 'local', title: 'LOCALX' })] }, async deck => {
    await deck.until(() => shows(deck, 'CLOUDX') && shows(deck, 'LOCALX'), 'first paint');
    await set(deck, { off: ['codex:cloud'] });
    await deck.until(() => !shows(deck, 'CLOUDX'), 'cloud Codex to leave');
    assert.ok(shows(deck, 'LOCALX'));
    await set(deck, { off: [] });
    await deck.until(() => shows(deck, 'CLOUDX'), 'cloud Codex to return');
  }));

test('unhiding a session returns it to the deck', () =>
  withDeck({ autoKeys: 2, config: { hidden: ['h'] }, sessions: [record('h', { title: 'HIDDEN1' }), record('v', { title: 'SHOWN1' })] }, async deck => {
    await deck.until(() => shows(deck, 'SHOWN1'), 'first paint');
    assert.ok(!shows(deck, 'HIDDEN1'));
    await set(deck, { hidden: [] });
    await deck.until(() => shows(deck, 'HIDDEN1'), 'the session to return');
  }));

test('hiding a device removes its sessions', () =>
  withDeck({ autoKeys: 3, sessions: [record('m', { device: 'mac', title: 'ONMAC' }), record('o', { device: 'other', title: 'ONOTHER' })] }, async deck => {
    await deck.until(() => shows(deck, 'ONMAC') && shows(deck, 'ONOTHER'), 'first paint');
    await set(deck, { hiddenDevices: ['other'] });
    await deck.until(() => !shows(deck, 'ONOTHER'), 'the device\'s sessions to leave');
    assert.ok(shows(deck, 'ONMAC'));
  }));

test('removing a session early deletes it and it leaves the deck', () =>
  withDeck({ autoKeys: 2, sessions: [record('x', { title: 'GONE1' }), record('y', { title: 'STAY1' })] }, async deck => {
    await deck.until(() => shows(deck, 'GONE1'), 'first paint');
    assert.equal((await deck.api('/api/remove', { body: { id: 'x' } })).status, 200);
    await deck.until(() => !shows(deck, 'GONE1'), 'the session to leave');
    assert.ok(shows(deck, 'STAY1'));
    assert.ok(!fs.existsSync(path.join(deck.deckDir, 'sessions', 'x.json')));
    assert.equal((await deck.api('/api/remove', { body: { id: '../config' } })).status, 400);
  }));

test('the state the page reads lists sessions, devices and keys', () =>
  withDeck({ autoKeys: 2, sessions: [record('a', { device: 'mac' })] }, async deck => {
    const s = JSON.parse((await deck.api('/api/state')).text);
    assert.deepEqual(s.sessions.map(x => x.id), ['a']);
    assert.deepEqual(s.keys.map(k => k.context).sort(), ['k0', 'k1']);
    assert.ok(s.config.nicknames && s.config.hidden);
  }));

test('a change from another web origin is refused with 403 and the config stays as it was', () =>
  withDeck({ autoKeys: 1, config: { hidden: ['z'], nicknames: {} } }, async deck => {
    const before = fs.readFileSync(path.join(deck.deckDir, 'config.json'), 'utf8');
        const bad = await deck.api('/api/config', { body: { hidden: [] }, headers: { origin: 'https://example.com' } });
    assert.equal(bad.status, 403);
    // fetch cannot forge a Host header, so a DNS-rebinding request is sent with node:http
    const rebound = await new Promise(resolve => {
      const req = http.request({ host: '127.0.0.1', port: new URL(deck.setupUrl).port, path: '/api/config', method: 'POST',
        headers: { host: 'evil.test', 'content-type': 'application/json' } }, res => { res.resume(); resolve(res.statusCode); });
      req.end('{"hidden":[]}');
    });
    assert.equal(rebound, 403);
    assert.equal(fs.readFileSync(path.join(deck.deckDir, 'config.json'), 'utf8'), before);
  }));

test('the server listens on 127.0.0.1 only', () =>
  withDeck({ autoKeys: 1 }, async deck => {
    const port = new URL(deck.setupUrl).port;
    const out = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
    assert.match(out, /127\.0\.0\.1:\d+ \(LISTEN\)/);
    assert.doesNotMatch(out, /\*:\d+|0\.0\.0\.0/);
  }));

test('a bad change is refused with 400 and writes nothing', () =>
  withDeck({ autoKeys: 1 }, async deck => {
    assert.equal((await set(deck, { nicknames: 'nope' })).status, 400);
    assert.equal((await set(deck, { off: [1] })).status, 400);
    assert.ok(!fs.existsSync(path.join(deck.deckDir, 'config.json')));
  }));

const inspectorLink = fs.readFileSync(path.join(ROOT, 'inspector', 'index.html'), 'utf8').match(/href="(http:\/\/127\.0\.0\.1:\d+\/)"/)[1];
const holder = () => spawnSync('lsof', ['-nP', `-iTCP:${new URL(inspectorLink).port}`, '-sTCP:LISTEN', '-Fp'], { encoding: 'utf8' }).stdout.split('\n')[0];
// The port is fixed, so while this Mac's own deck runs, the plugin under test cannot have it.
test('the inspector\'s own link reaches this plugin\'s setup page on the fixed port', { skip: holder() && 'another program, such as a real deck, holds the port' }, () =>
  withDeck({ autoKeys: 1, defaultPort: true }, async deck => {
    const href = inspectorLink;
    assert.equal(holder(), `p${deck.pid}`, 'the plugin under test holds the inspector\'s port');
    const res = await fetch(href);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Deck setup/);
  }));

test('pressing an ordinary session key opens nothing', () =>
  withDeck({ keys: [{ context: 'k0', row: 0, column: 0 }] }, async deck => {
    await deck.press('k0');
    await new Promise(r => setTimeout(r, 500));
    assert.deepEqual(deck.opened(), []);
  }));

test('every config field refuses a wrong shape and an unknown field, and writes nothing', () =>
  withDeck({ autoKeys: 1 }, async deck => {
    for (const bad of [{ pins: { k0: 5 } }, { pins: ['x'] }, { hidden: 'a' }, { hiddenDevices: [null] }, { off: {} },
      { nicknames: { a: 1 } }, { colour: 'red' }, { keyColor: 'red' }, { headless: 'yes' }, { names: { a: 1 } }, { leave: { 'claude:local': 'soon' } }, { on: 'claude:chat' }, { emptyColor: 'blue' }, { emptyColors: { k0: '#123' } }, { colors: { a: '#12345' } }, null, []]) {
      assert.equal((await set(deck, bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await deck.api('/api/remove', { body: { id: '' } })).status, 400);
    assert.equal((await deck.api('/api/remove', { body: {} })).status, 400);
    assert.equal((await deck.api('/api/remove', { body: { id: 5 } })).status, 400);
    assert.ok(!fs.existsSync(path.join(deck.deckDir, 'config.json')));
  }));
