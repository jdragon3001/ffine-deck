// The built app in a real Chromium, touching its own keys, against the real plugin and the fake deck.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startDeck, record } from '../../com.jacc.claudedeck.sdPlugin/deck/fake-deck.mjs';
import { fakeTailscale } from '../../com.jacc.claudedeck.sdPlugin/remote/fake-phone.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(path.join(ROOT, '../com.jacc.claudedeck.sdPlugin/package.json'))('playwright-core');
const NEW = 'com.jacc.claudedeck.new';
const SHOTS = process.env.PHONE_SHOTS;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let browser, site, origin;
before(async () => {
  browser = await chromium.launch();
  site = http.createServer((req, res) => {
    const f = path.join(ROOT, 'www', req.url === '/' ? 'index.html' : path.basename(req.url));
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] });
    res.end(fs.readFileSync(f));
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${site.address().port}`;
});
after(async () => { await browser.close(); site.close(); });

const PORTRAIT = { width: 402, height: 874 }, LANDSCAPE = { width: 874, height: 402 };
async function withApp(opts, fn, viewport = LANDSCAPE) {
  const ts = fakeTailscale(fs.mkdtempSync(path.join(os.tmpdir(), 'ts-')));
  const deck = await startDeck({ ...opts, env: { DECK_PHONE_ORIGINS: origin, DECK_TAILSCALE: ts.file } });
  const context = await browser.newContext({ viewport, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await deck.api('/api/phone/serve', { body: { on: true } });
    const { code } = JSON.parse((await deck.api('/api/phone/pair', { body: {} })).text);
    await page.goto(origin);
    await page.getByLabel('Address').fill(`ws://127.0.0.1:${deck.phonePort}`);
    await page.getByLabel('Code').fill(code);
    await page.getByRole('button', { name: 'Pair', exact: true }).click();
    await page.locator('.pad .key').first().waitFor();
    await fn(page, deck);
    assert.deepEqual(errors, []);
  } finally { await context.close(); deck.stop(); }
}
const shot = (page, name) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
const key = (page, context) => page.locator(`.key[data-context="${context}"]`);
async function hold(page, context, ms, slide = 0) {
  const b = await key(page, context).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  if (slide) await page.mouse.move(b.x + b.width / 2 + slide, b.y + b.height / 2);
  await sleep(ms);
  await page.mouse.up();
}
const hidden = deck => { try { return deck.config().hidden ?? []; } catch { return []; } };
const FULL = Array.from({ length: 15 }, (_, i) => ({ context: i === 14 ? 'new' : `k${i}`, row: Math.floor(i / 5), column: i % 5, ...(i === 14 ? { action: NEW } : {}) }));
const SEED = [record('a', { title: 'fix login', project: '/code/alpha', state: 'blocked' }), record('b', { title: 'B', project: '/code/beta', state: 'working' }),
  record('c', { title: 'C', project: 'o/gamma', state: 'done', tool: 'codex', where: 'cloud', jump: { url: 'https://x.test/c' } })];

for (const [name, viewport, columns] of [['landscape', LANDSCAPE, 5], ['portrait', PORTRAIT, 3], ['small landscape', { width: 667, height: 375 }, 5], ['small portrait', { width: 375, height: 667 }, 3]]) {
  test(`${name}: every key is on screen, ${columns} wide, showing the deck's own images`, () => withApp({ keys: FULL, sessions: SEED, config: { pet: 'seal' } }, async (page, deck) => {
    await page.locator('.key[data-kind="session"]').nth(2).waitFor();
    const boxes = await page.locator('.pad .key').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, e.scrollWidth]; }));
    assert.equal(boxes.length, 15);
    assert.ok(boxes.every(([l, t, r, b]) => l >= 0 && t >= 0 && r <= viewport.width && b <= viewport.height), JSON.stringify(boxes));
    assert.equal(new Set(boxes.map(b => Math.round(b[0]))).size, columns);
    for (const k of ['k0', 'k2']) assert.equal(await key(page, k).locator('img').first().getAttribute('src'), deck.images.get(k));
    // the aquarium is drawn on the phone: water, and it moves
    const pixels = () => key(page, 'k8').locator('canvas').evaluate(c => c.toDataURL());
    const first = await pixels();
    assert.ok(first.length > 3000, 'drawn');
    let moved = false;
    for (let i = 0; i < 30 && !moved; i++) { await sleep(150); const all = await page.locator('canvas').evaluateAll(cs => cs.map(c => c.toDataURL()).join()); moved = moved || (globalThis.lastSea && globalThis.lastSea !== all); globalThis.lastSea = all; }
    assert.ok(moved, 'the water moves');
    await shot(page, name);
  }, viewport));
}

test('a tap opens the session on the Mac; a short hold is still a press', () => withApp({ keys: FULL, sessions: SEED }, async (page, deck) => {
  await key(page, 'k2').tap();
  await deck.until(() => deck.opened().includes('https://x.test/c'), 'the session to open');
  await page.waitForFunction(() => document.querySelector('[data-context="k2"]').dataset.state === 'idle');
  await hold(page, 'k2', 400);
  await deck.until(() => deck.opened().filter(l => l === 'https://x.test/c').length === 2, 'a second press');
  assert.deepEqual(hidden(deck), []);
}));

test('holding wipes a key and hides its session; sliding off does nothing', () => withApp({ keys: FULL, sessions: SEED }, async (page, deck) => {
  await hold(page, 'k1', 1000, 400);
  await sleep(300);
  assert.deepEqual([hidden(deck), deck.opened()], [[], []]);
  const held = hold(page, 'k1', 1100);
  await key(page, 'k1').locator('.wipe').waitFor();
  await shot(page, 'wipe');
  await held;
  await deck.until(() => hidden(deck)[0] === 'b', 'it to be hidden');
  await page.waitForFunction(() => document.querySelector('[data-context="k1"]').getAttribute('aria-label').startsWith('gamma'));
  assert.deepEqual(hidden(deck), ['b'], 'and nothing else');
  assert.deepEqual(deck.opened(), []);
}));

test('a session that changes mid-hold is not hidden', () => withApp({ keys: FULL, sessions: SEED }, async (page, deck) => {
  const held = hold(page, 'k1', 1300);
  await sleep(250);
  fs.rmSync(path.join(deck.deckDir, 'sessions', 'b.json')); // the next session slides under the finger
  await held;
  await sleep(300);
  assert.deepEqual([hidden(deck), deck.opened()], [[], []]);
}));

test('the New key asks on the phone and starts on the Mac', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-'));
  await withApp({ keys: FULL, sessions: [record('a', { project: repo })] }, async (page, deck) => {
    await key(page, 'new').tap();
    await page.getByRole('radio', { name: /Codex/ }).tap();
    await page.getByRole('option').nth(1).waitFor();
    await shot(page, 'picker');
    await page.getByRole('button', { name: /Start/ }).tap();
    await deck.until(() => deck.opened().some(l => l.includes('codex://threads/new') && l.includes(encodeURIComponent(repo))), 'Codex to start in the repo');
    await page.getByRole('alert').getByText('Starting on your Mac').waitFor();
  }, PORTRAIT);
});

test('"+N more" lists every session on the phone; one can be pressed or hidden there', () => withApp({ keys: FULL.slice(0, 2), sessions: SEED }, async (page, deck) => {
  await key(page, 'k1').tap();
  const row = name => page.locator('.sheet .row', { hasText: name });
  await row('alpha').waitFor();
  await shot(page, 'more');
  await row('beta').getByRole('button', { name: 'Hide' }).tap();
  await deck.until(() => hidden(deck)[0] === 'b', 'beta to be hidden');
  await row('gamma').locator('.plain').tap();
  await deck.until(() => deck.opened().includes('https://x.test/c'), 'gamma to open');
}, PORTRAIT));

test('with the Mac gone the keys dim and a tap does nothing; settings unpairs', () => withApp({ keys: FULL, sessions: SEED }, async (page, deck) => {
  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.getByText('Connected').waitFor();
  await shot(page, 'settings');
  await page.getByRole('button', { name: 'Close' }).tap();
  process.kill(deck.pid);
  await page.locator('.stage.off').waitFor();
  await key(page, 'k2').tap();
  await sleep(300);
  assert.deepEqual(deck.opened(), []);
  await shot(page, 'offline');
}));

test('unpairing on the phone forgets it on the Mac too; removing it on the Mac sends the phone back to pairing', async () => {
  await withApp({ keys: FULL }, async (page, deck) => {
    await page.getByRole('button', { name: 'Settings' }).tap();
    await page.getByRole('button', { name: 'Unpair this phone' }).tap();
    await page.getByRole('button', { name: 'Tap again to unpair' }).tap();
    await page.getByLabel('Address').waitFor();
    assert.deepEqual(JSON.parse((await deck.api('/api/phone')).text).phones, []);
    await page.reload();
    await page.getByLabel('Address').waitFor();
  });
  await withApp({ keys: FULL }, async (page, deck) => {
    const [p] = JSON.parse((await deck.api('/api/phone')).text).phones;
    await deck.api('/api/phone/remove', { body: { id: p.id } });
    await page.getByText('no longer paired').waitFor();
    await shot(page, 'unpaired');
  });
});

test('a scanned link asks first, and cancelling keeps the pairing there was', () => withApp({ keys: FULL, sessions: SEED }, async page => {
  await page.evaluate(() => { location.hash = encodeURIComponent('agentdeck://pair?host=wss://evil.test&code=ABCDE23456'); });
  await page.getByText('Pair with this Mac?').waitFor();
  await page.getByText('evil.test').waitFor();
  await shot(page, 'confirm');
  await page.getByRole('button', { name: 'Cancel' }).tap();
  await page.locator('.key[data-kind="session"]').first().waitFor();
}));
