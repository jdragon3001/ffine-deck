// The setup page driven in a real Chromium, against the real plugin and the fake deck:
// every change is made with the page's own controls and checked on the deck.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright-core';
import { startDeck, record } from '../deck/fake-deck.mjs';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser.close(); });

async function withPage(opts, fn, viewport = { width: 1000, height: 900 }) {
  const deck = await startDeck(opts);
  const page = await browser.newPage({ viewport });
  try { await page.goto(deck.setupUrl); await fn(page, deck); } finally { await page.close(); deck.stop(); }
}
const shows = (deck, text) => [...deck.images.keys()].some(c => deck.texts(c).includes(text));

// Each test below runs over 100 ms because it starts a real plugin process and a browser
test('typing a nickname in the page puts it on the repo\'s key within 2 seconds', () =>
  withPage({ autoKeys: 3, sessions: [record('a', { project: '/code/payments', title: 'TASKA' })] }, async (page, deck) => {
    const box = page.locator('#nicknames .row', { hasText: 'payments' }).getByPlaceholder('Nickname');
    await box.waitFor();
    const t0 = Date.now();
    await box.fill('Cosmos');
    await box.press('Enter');
    await deck.until(() => shows(deck, 'Cosmos'), 'Cosmos on a key');
    assert.ok(Date.now() - t0 < 2000, `took ${Date.now() - t0} ms`);
  }));

test('changing then clearing a nickname in the page follows on the key', () =>
  withPage({ autoKeys: 2, sessions: [record('a', { project: '/code/payments', title: 'TASKA' })] }, async (page, deck) => {
    const box = page.locator('#nicknames .row', { hasText: 'payments' }).getByPlaceholder('Nickname');
    const labelled = text => deck.texts('k0').includes(text);
    await box.fill('Cosmos'); await box.press('Enter');
    await deck.until(() => labelled('Cosmos'), 'Cosmos');
    await box.fill('Orbit'); await box.press('Enter');
    await deck.until(() => labelled('Orbit') && !labelled('Cosmos'), 'Orbit to replace Cosmos');
    await box.fill(''); await box.press('Enter');
    await deck.until(() => labelled('payments') && !labelled('Orbit'), 'the repo name to return');
    assert.deepEqual(deck.config().nicknames, {});
  }));

test('the page\'s pin, source, unhide, device and remove controls each change the deck', () =>
  withPage({ autoKeys: 8, sessions: [
    record('h', { title: 'HID1', state: 'blocked', project: '/code/hid' }),
    record('a', { title: 'AAA', project: '/code/alpha' }), record('b', { title: 'BBB', project: '/code/beta' }),
    record('c', { tool: 'codex', where: 'cloud', title: 'CLOUDX', project: 'o/r', jump: { url: 'https://x.test/1' } }),
    record('o', { title: 'ONOTHER', device: 'other', project: '/code/o' }), record('x', { title: 'GONE1', project: '/code/x' })] },
  async (page, deck) => {
    await deck.until(() => shows(deck, 'HID1') && shows(deck, 'GONE1'), 'first paint');
    const holder = [...deck.images.keys()].find(c => deck.texts(c).includes('HID1'));
    await deck.press(holder, 1000); // a real long-press: keyDown, then keyUp 1000 ms later
    await deck.until(() => !shows(deck, 'HID1'), 'the long-press to hide HID1');
    assert.deepEqual(deck.config().hidden, ['h']);
    await page.reload();

    const pin = page.locator('#pins input').nth(1); // the second key
    await pin.fill('/code/beta');
    await pin.press('Enter');
    await deck.until(() => deck.texts('k1').includes('BBB'), 'beta on the pinned key');
    assert.ok(!['AAA', 'CLOUDX', 'ONOTHER', 'GONE1'].some(t => deck.texts('k1').includes(t)), 'only beta on it');

    await page.locator('#sources label', { hasText: 'Codex, cloud' }).locator('input').uncheck();
    await deck.until(() => !shows(deck, 'CLOUDX'), 'cloud Codex to leave');
    assert.ok(shows(deck, 'AAA'));

    await page.locator('#sessions .row', { hasText: 'HID1' }).getByRole('button', { name: 'Unhide' }).click();
    await deck.until(() => shows(deck, 'HID1'), 'HID1 to return');

    await page.locator('#devices label', { hasText: 'other' }).locator('input').uncheck();
    await deck.until(() => !shows(deck, 'ONOTHER'), 'the hidden device\'s session to leave');
    assert.ok(shows(deck, 'AAA'));

    await page.locator('#sessions .row', { hasText: 'GONE1' }).getByRole('button', { name: 'Remove' }).click();
    await deck.until(() => !shows(deck, 'GONE1'), 'GONE1 to leave');
    assert.ok(!fs.existsSync(path.join(deck.deckDir, 'sessions', 'x.json')));
  }));

test('at 360px wide the filled page has no horizontal scroll', () => {
  const long = 'Unbreakable'.repeat(8); // 88 characters with no place to break the line
  return withPage({ autoKeys: 2, sessions: [
    record('s1', { tool: 'codex', where: 'cloud', device: `${long}device-one`, project: `owner/${long}repository`, title: `${long.repeat(3)}session title`, jump: { url: 'https://x.test/1' } }),
    record('s2', { device: `${long}device-two`, project: `/code/${long}second`, title: 'a long session title that could overflow the narrow screen '.repeat(2) })] },
  async page => {
    await page.locator('#sessions .row', { hasText: 'device-two' }).waitFor();
    assert.ok(await page.locator('#devices label').count() >= 2 && await page.locator('#sessions .row').count() >= 2);
    const shot = path.join(os.tmpdir(), 'deck-setup-360.png');
    await page.screenshot({ path: shot, fullPage: true });
    assert.ok(fs.statSync(shot).size > 0);
    const [doc, view] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.equal(view, 360);
    assert.equal(doc, view);
  }, { width: 360, height: 800 });
});
