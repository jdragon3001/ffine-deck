// A phone driving the real plugin process over its real WebSocket; each test takes a few hundred ms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startDeck, record } from '../deck/fake-deck.mjs';
import { connectPhone, fakeTailscale, sleep } from './fake-phone.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const NEW = 'com.jacc.claudedeck.new';
const hashOf = t => crypto.createHash('sha256').update(t).digest('hex');
const TOKEN = 'test-token';
const paired = { id: 'p1', name: 'Test phone', login: null, hash: hashOf(TOKEN), pairedAt: 1, lastSeen: 1 };
const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ph-'));

// A deck with one paired phone connected.
async function withPhone(opts, fn) {
  const home = opts.home ?? scratch();
  fs.mkdirSync(path.join(home, '.claude', 'deck'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'deck', 'phones.json'), JSON.stringify([paired]));
  const deck = await startDeck({ ...opts, home });
  let phone;
  try {
    phone = await connectPhone(deck.phonePort, { first: { t: 'hello', token: TOKEN } });
    await phone.until(() => phone.last('deck'), 'the deck');
    await fn(phone, deck);
  } finally { phone?.close(); deck.stop(); }
}
const hidden = deck => { try { return deck.config().hidden ?? []; } catch { return []; } };

test('pairing: turn access on, get a code, trade it for a token; phones.json keeps only a hash, for this user only', async () => {
  const ts = fakeTailscale(scratch());
  const deck = await startDeck({ autoKeys: 2, env: { DECK_TAILSCALE: ts.file } });
  try {
    assert.equal((await deck.api('/api/phone/pair', { body: {} })).status, 400, 'no code while access is off');
    assert.equal((await deck.api('/api/phone/serve', { body: { on: true } })).status, 200);
    assert.ok(ts.calls().includes(`serve --bg --https=${deck.phonePort} http://127.0.0.1:${deck.phonePort}`));
    const offer = JSON.parse((await deck.api('/api/phone/pair', { body: {} })).text);
    assert.equal(offer.address, `wss://mac.tail.ts.net:${deck.phonePort}`);
    assert.match(offer.link, /^agentdeck:\/\/pair\?/);
    const phone = await connectPhone(deck.phonePort, { first: { t: 'pair', code: offer.code, name: 'My <b>iPhone</b>' },
      headers: { 'x-forwarded-for': '100.1.1.1', 'tailscale-user-login': 'me@x.test' } });
    const { token } = await phone.until(() => phone.last('paired'), 'a token');
    await phone.until(() => phone.last('deck'), 'the deck');
    const file = path.join(deck.deckDir, 'phones.json');
    assert.ok(!fs.readFileSync(file, 'utf8').includes(token));
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    // The token works again over Tailscale with the same login, and no other way.
    const again = await connectPhone(deck.phonePort, { first: { t: 'hello', token }, headers: { 'x-forwarded-for': '1', 'tailscale-user-login': 'me@x.test' } });
    await again.until(() => again.last('ready'), 'ready');
    const other = await connectPhone(deck.phonePort, { first: { t: 'hello', token }, headers: { 'x-forwarded-for': '1', 'tailscale-user-login': 'them@x.test' } });
    await other.until(() => other.closed, 'a close');
    assert.equal(other.closed.code, 4001);
    const reused = await connectPhone(deck.phonePort, { first: { t: 'pair', code: offer.code, name: 'x' } });
    await reused.until(() => reused.closed, 'a close');
    assert.equal(reused.closed.code, 4001);
    // Removing it on the setup page disconnects it at once and ends its token.
    const state = JSON.parse((await deck.api('/api/phone')).text);
    assert.equal(state.phones.length, 1);
    assert.equal(state.phones[0].name, 'My biPhoneb');
    assert.ok(state.phones[0].online && !('hash' in state.phones[0]));
    await deck.api('/api/phone/remove', { body: { id: state.phones[0].id } });
    await again.until(() => again.closed, 'the removed phone to be disconnected');
    const gone = await connectPhone(deck.phonePort, { first: { t: 'hello', token }, headers: { 'x-forwarded-for': '1', 'tailscale-user-login': 'me@x.test' } });
    await gone.until(() => gone.closed, 'a close');
    assert.ok(!gone.last('deck'));
  } finally { deck.stop(); }
});

test('another person in the tailnet cannot pair even with the code', async () => {
  const deck = await startDeck({ autoKeys: 1, env: { DECK_TAILSCALE: fakeTailscale(scratch()).file } });
  try {
    await deck.api('/api/phone/serve', { body: { on: true } });
    const { code } = JSON.parse((await deck.api('/api/phone/pair', { body: {} })).text);
    const p = await connectPhone(deck.phonePort, { first: { t: 'pair', code, name: 'x' }, headers: { 'x-forwarded-for': '1', 'tailscale-user-login': 'them@x.test' } });
    await p.until(() => p.closed, 'a close');
    assert.equal(p.closed.reason, 'another account');
    assert.ok(!fs.existsSync(path.join(deck.deckDir, 'phones.json')));
  } finally { deck.stop(); }
});

test('the phone port serves no setup page or API, refuses web pages and unpaired phones, and tells them nothing', () =>
  withPhone({ autoKeys: 1, sessions: [record('a', { title: 'SECRET' })] }, async (_, deck) => {
    for (const p of ['/', '/api/state', '/api/launch', '/app.js']) {
      assert.equal((await fetch(`http://127.0.0.1:${deck.phonePort}${p}`)).status, 404);
    }
    const web = await connectPhone(deck.phonePort, { headers: { origin: 'https://evil.test' } });
    assert.equal(web.refused, 403);
    const stranger = await connectPhone(deck.phonePort, { first: { t: 'press', context: 'k0', id: 'a' } });
    await stranger.until(() => stranger.closed, 'a close');
    assert.deepEqual(stranger.got, []);
    const wrong = await connectPhone(deck.phonePort, { first: { t: 'hello', token: 'nope' } });
    await wrong.until(() => wrong.closed, 'a close');
    assert.deepEqual(wrong.got, []);
    assert.equal(deck.opened().length, 0);
  }));

test('the phone shows the deck\'s own faces, and follows a change within a second', () =>
  withPhone({ autoKeys: 3, sessions: [record('a', { title: 'AAA', project: '/code/alpha', state: 'done' })] }, async (phone, deck) => {
    const k = phone.key('alpha');
    assert.equal(k.image, deck.images.get('k0'), 'the very same image');
    assert.deepEqual([k.kind, k.id, k.row, k.column], ['session', 'a', 0, 0]);
    assert.equal(phone.last('deck').live, true);
    deck.put(record('a', { title: 'AAA', project: '/code/alpha', state: 'working' }));
    const t0 = Date.now();
    await phone.until(() => phone.key('alpha').dim, 'a blinking working key');
    assert.ok(Date.now() - t0 < 1000);
    assert.notEqual(phone.key('alpha').dim, phone.key('alpha').image);
    const sent = phone.got.length;
    await sleep(2500); // several blinks: the phone blinks by itself, so nothing is sent
    assert.equal(phone.got.length, sent);
  }));

test('a phone press does what the deck\'s press does: opens the session on the Mac and counts as seen', () =>
  withPhone({ autoKeys: 2, sessions: [record('a', { title: 'AAA', state: 'done', where: 'cloud', tool: 'codex', project: 'o/alpha', jump: { url: 'https://x.test/1' } })] }, async (phone, deck) => {
    const before = deck.images.get('k0');
    assert.equal((await phone.ask({ t: 'press', context: 'k0', id: 'a' })).result, 'ok');
    await deck.until(() => deck.opened().includes('https://x.test/1'), 'the session to open');
    await deck.until(() => deck.images.get('k0') !== before, 'the deck\'s own key to go idle');
    await phone.until(() => phone.keys.get('k0').image === deck.images.get('k0'), 'the phone to match');
  }));

test('a press on a key whose session has since moved does nothing', () =>
  withPhone({ autoKeys: 2, sessions: [record('a', { title: 'AAA' }), record('b', { title: 'BBB' })] }, async (phone, deck) => {
    assert.equal((await phone.ask({ t: 'press', context: 'k0', id: 'b' })).result, 'moved');
    assert.equal((await phone.ask({ t: 'hide', context: 'k0', id: 'b' })).result, 'moved');
    assert.equal((await phone.ask({ t: 'press', context: 'nope', id: 'a' })).result, 'moved');
    assert.deepEqual(hidden(deck), []);
  }));

test('a hold on the phone hides the session, and a lost connection mid-hold hides nothing', () =>
  withPhone({ autoKeys: 2, sessions: [record('a', { title: 'AAA', project: '/code/alpha' }), record('b', { title: 'BBB', project: '/code/beta' })] }, async (phone, deck) => {
    assert.equal((await phone.ask({ t: 'hide', context: 'k0', id: 'a' })).result, 'ok');
    assert.deepEqual(hidden(deck), ['a']);
    await phone.until(() => phone.keys.get('k0').id === 'b', 'the next session to move up');
    phone.ws.terminate();
    await sleep(1200);
    assert.deepEqual(hidden(deck), ['a']);
  }));

test('"+N more" and an asking New key open on the phone, not on the Mac; a preset New key starts at once', () =>
  withPhone({ sessions: Array.from({ length: 4 }, (_, i) => record(`s${i}`, { title: `T${i}`, project: `/code/r${i}` })), config: { launchers: { n2: 'codex' } },
    keys: [{ context: 'k0', row: 0, column: 0 }, { context: 'k1', row: 0, column: 1 }, { context: 'n1', row: 2, column: 4, action: NEW }, { context: 'n2', row: 2, column: 3, action: NEW }] }, async (phone, deck) => {
    await phone.until(() => phone.keys.size === 4, 'every key');
    assert.equal(phone.keys.get('k1').kind, 'more');
    assert.equal((await phone.ask({ t: 'press', context: 'k1', id: null })).result, 'more');
    const list = (await phone.ask({ t: 'list' })).sessions;
    assert.deepEqual(list.map(s => s.name).sort(), ['r0', 'r1', 'r2', 'r3']);
    assert.equal((await phone.ask({ t: 'hideSession', id: 's3' })).result, 'ok');
    assert.deepEqual(hidden(deck), ['s3']);
    assert.equal((await phone.ask({ t: 'pressSession', id: 'gone' })).result, 'moved');
    assert.equal((await phone.ask({ t: 'press', context: 'n1', id: null })).result, 'picker');
    assert.equal((await phone.ask({ t: 'hide', context: 'n1', id: null })).result, 'setup');
    assert.deepEqual(deck.opened(), []);
    assert.equal((await phone.ask({ t: 'press', context: 'n2', id: null })).result, 'ok');
    await deck.until(() => deck.opened().some(l => l.includes('codex://threads/new')), 'Codex to start');
  }));

test('the phone\'s picker starts only known kinds in known repos', async () => {
  const repo = scratch();
  await withPhone({ autoKeys: 1, sessions: [record('a', { project: repo })] }, async (phone, deck) => {
    assert.deepEqual((await phone.ask({ t: 'repos' })).repos, [repo]);
    for (const bad of [{ kind: 'sh' }, { kind: 'codex', repo: '/etc' }, { kind: 'codex', open: 'x' }]) {
      assert.equal((await phone.ask({ t: 'launch', ...bad })).result, 'error');
    }
    assert.deepEqual(deck.opened(), []);
    assert.equal((await phone.ask({ t: 'launch', kind: 'codex', repo })).result, 'ok');
    await deck.until(() => deck.opened().some(l => l.includes(encodeURIComponent(repo))), 'Codex in the repo');
  });
});

test('a phone that floods is cut off; junk and unknown messages are ignored', () =>
  withPhone({ autoKeys: 1 }, async phone => {
    phone.ws.send('{{{'); phone.ws.send('null'); phone.send({ t: 'constructor' }); phone.send({ t: 'press' });
    phone.send({ t: 'ping' });
    await phone.until(() => phone.last('pong'), 'a pong');
    for (let i = 0; i < 60; i++) phone.send({ t: 'ping' });
    await phone.until(() => phone.closed, 'a close');
    assert.equal(phone.closed.code, 4002);
  }));

// --- The background service and the fifine app coming and going.
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
async function startService(home) {
  const setupPort = await freePort(), phonePort = await freePort();
  const deckDir = path.join(home, '.claude', 'deck');
  fs.mkdirSync(path.join(deckDir, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(deckDir, 'phones.json'), JSON.stringify([paired]));
  const ports = { DECK_SETUP_PORT: String(setupPort), DECK_PHONE_PORT: String(phonePort) };
  const child = spawn(process.execPath, [path.join(ROOT, 'service.mjs')], { env: { ...process.env, HOME: home, DECK_TEST: '1', DECK_OPENER: '/usr/bin/true',
    DECK_CODE: '/usr/bin/true', DECK_OSASCRIPT: '/usr/bin/true', DECK_TAILSCALE: '/nonexistent', ...ports }, stdio: 'inherit' });
  for (let i = 0; i < 100 && !fs.existsSync(path.join(deckDir, 'host.sock')); i++) await sleep(30);
  return { child, phonePort, setupPort, ports, deckDir };
}

test('the service serves phones with no fifine app; the app joins it, leaves, and the phone keeps the same deck', async () => {
  const home = scratch(), svc = await startService(home);
  let deck, phone;
  try {
    assert.equal(fs.statSync(path.join(svc.deckDir, 'host.sock')).mode & 0o077, 0, 'the bridge socket is this user\'s only');
    phone = await connectPhone(svc.phonePort, { first: { t: 'hello', token: TOKEN } });
    await phone.until(() => phone.last('deck'), 'the deck');
    assert.deepEqual([phone.last('deck').live, phone.keys.size], [false, 15]);
    deck = await startDeck({ autoKeys: 3, home, env: svc.ports, sessions: [record('a', { title: 'AAA', project: '/code/alpha' }), record('b', { title: 'BBB', project: '/code/beta' })] });
    await deck.until(() => deck.texts('k0').includes('AAA') && deck.texts('k1').includes('BBB'), 'the deck to be drawn by the service');
    await phone.until(() => phone.last('deck').live && phone.keys.size === 3, 'the phone to show the real keys');
    await deck.press('k1', 1000); // a hold on the deck, over the bridge
    await phone.until(() => phone.keys.get('k1').id === null, 'the hold to hide it on both');
    await sleep(1300); // the layout is kept a second after the keys settle
    process.kill(deck.pid);
    await phone.until(() => phone.last('deck').live === false, 'the app to be gone');
    assert.deepEqual([...phone.keys.keys()], ['k0', 'k1', 'k2'], 'the same keys stay on the phone');
    assert.equal(phone.keys.get('k0').id, 'a');
    assert.equal((await phone.ask({ t: 'press', context: 'k0', id: 'a' })).result, 'ok');
  } finally { phone?.close(); svc.child.kill(); deck?.stop(); }
});

test('if the service dies the plugin takes over hosting; every key is still drawn', async () => {
  const home = scratch(), svc = await startService(home);
  let deck, phone;
  try {
    deck = await startDeck({ autoKeys: 2, home, env: svc.ports, sessions: [record('a', { title: 'AAA' })] });
    await deck.until(() => deck.texts('k0').includes('AAA'), 'first paint');
    svc.child.kill('SIGKILL');
    await sleep(800);
    deck.images.clear();
    deck.put(record('a', { title: 'AAA', state: 'done' }));
    await deck.until(() => deck.texts('k0').includes('AAA'), 'the plugin to draw keys itself');
    phone = await connectPhone(svc.phonePort, { first: { t: 'hello', token: TOKEN } });
    await phone.until(() => phone.last('deck')?.live, 'the plugin to serve phones');
  } finally { phone?.close(); svc.child.kill(); deck?.stop(); }
});

test('push: a session that needs you alerts a phone that is away, never with its title, and not one that is connected', async () => {
  const sent = [];
  const apple = http2.createServer();
  apple.on('stream', (stream, h) => { let t = ''; stream.on('data', d => { t += d; }); stream.on('end', () => { sent.push({ h, body: JSON.parse(t) }); stream.respond({ ':status': 200 }); stream.end(); }); });
  await new Promise(r => apple.listen(0, '127.0.0.1', r));
  const home = scratch(), dir = path.join(home, '.claude', 'deck'), keyFile = path.join(home, 'key.p8');
  fs.mkdirSync(dir, { recursive: true });
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  fs.writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }));
  fs.writeFileSync(path.join(dir, 'apns.json'), JSON.stringify({ keyId: 'K1', teamId: 'T1', keyFile, bundleId: 'com.jacc.agentdeck' }));
  try {
    await withPhone({ home, autoKeys: 2, env: { DECK_APNS_BASE: `http://127.0.0.1:${apple.address().port}` }, sessions: [record('a', { title: 'SECRET', project: '/code/alpha', state: 'working' })] }, async (phone, deck) => {
      phone.send({ t: 'push', token: 'ab'.repeat(32), env: 'sandbox' });
      phone.send({ t: 'live', token: 'cd'.repeat(32), env: 'sandbox' });
      await sleep(300);
      deck.put(record('a', { title: 'SECRET', project: '/code/alpha', state: 'done' }));
      await sleep(600);
      assert.equal(sent.filter(s => s.h['apns-push-type'] === 'alert').length, 0, 'connected: the screen shows it');
      phone.close();
      await sleep(200);
      deck.put(record('a', { title: 'SECRET', project: '/code/alpha', state: 'blocked' }));
      await deck.until(() => sent.some(s => s.h['apns-push-type'] === 'alert'), 'the alert');
      const { h, body } = sent.find(s => s.h['apns-push-type'] === 'alert');
      assert.deepEqual(body.aps.alert, { title: 'alpha', body: 'Needs you' });
      assert.equal(h[':path'], `/3/device/${'ab'.repeat(32)}`);
      assert.equal(h['apns-topic'], 'com.jacc.agentdeck');
      const [head, claims, sig] = h.authorization.replace('bearer ', '').split('.');
      assert.ok(crypto.verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
      await deck.until(() => sent.some(s => s.h['apns-push-type'] === 'liveactivity' && s.body.aps['content-state'].blocked === 1), 'the Live Activity update');
      assert.ok(!JSON.stringify(sent.map(s => s.body)).includes('SECRET'));
    });
  } finally { apple.close(); }
});
