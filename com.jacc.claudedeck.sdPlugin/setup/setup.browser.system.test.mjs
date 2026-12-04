// The setup page driven in a real Chromium, against the real plugin and the fake deck:
// every change is made with the page's own controls and checked on the deck.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright-core';
import { startDeck, record } from '../deck/fake-deck.mjs';
import { connectPhone, fakeTailscale } from '../remote/fake-phone.mjs';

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

// The five controls of criterion 3, each tried with a first change, a second valid one and a reversal.
const SEED = [
  record('h', { title: 'HID1', state: 'blocked', project: '/code/hid' }),
  record('a', { title: 'AAA', project: '/code/alpha' }), record('b', { title: 'BBB', project: '/code/beta' }),
  record('c', { tool: 'codex', where: 'cloud', title: 'CLOUDX', project: 'o/r', jump: { url: 'https://x.test/1' } }),
  record('o', { title: 'ONOTHER', device: 'other', project: '/code/o' }),
  record('x', { title: 'GONE1', project: '/code/x' }), record('y', { title: 'GONE2', project: '/code/y' })];
const control = (name, fn) => test(`control: ${name}`, () => withPage({ autoKeys: 8, sessions: SEED }, async (page, deck) => {
  await deck.until(() => shows(deck, 'HID1') && shows(deck, 'GONE1'), 'first paint');
  await fn(page, deck);
}));

control('a pin shows only its repo, re-pins to another repo, and clearing it frees the key', async (page, deck) => {
  await page.locator('#deck [data-row="0"][data-col="1"]').click(); // the second key, in the deck picture
  const pin = page.locator('#key-panel input[name=pin]');
  const only = (title, others) => deck.until(() => deck.texts('k1').includes(title) && !others.some(t => deck.texts('k1').includes(t)), `only ${title} on k1`);
  await pin.fill('/code/beta'); await pin.press('Enter');
  await only('BBB', ['AAA', 'CLOUDX', 'ONOTHER', 'GONE1']);
  await pin.fill('/code/alpha'); await pin.press('Enter');
  await only('AAA', ['BBB', 'CLOUDX', 'ONOTHER', 'GONE1']);
  await pin.fill(''); await pin.press('Enter');
  await deck.until(() => deck.config().pins.k1 === undefined && shows(deck, 'BBB'), 'the key to be free again');
});

control('Codex cloud off removes cloud Codex, on brings it back, other sources stay', async (page, deck) => {
  const box = page.locator('#sources label', { hasText: 'Codex, cloud' }).locator('input');
  await box.uncheck();
  await deck.until(() => !shows(deck, 'CLOUDX'), 'cloud Codex to leave');
  assert.ok(shows(deck, 'AAA'));
  await box.check();
  await deck.until(() => shows(deck, 'CLOUDX'), 'cloud Codex to return');
  await page.locator('#sources label', { hasText: 'Claude Code, this Mac' }).locator('input').uncheck();
  await deck.until(() => !shows(deck, 'AAA') && shows(deck, 'CLOUDX'), 'only local Claude to leave');
});

control('a session hidden by a real long-press is unhidden, and hidden again, from the page', async (page, deck) => {
  const holder = [...deck.images.keys()].find(c => deck.texts(c).includes('HID1'));
  await deck.press(holder, 1000); // a real long-press: keyDown, then keyUp 1000 ms later
  await deck.until(() => !shows(deck, 'HID1'), 'the long-press to hide HID1');
  assert.deepEqual(deck.config().hidden, ['h']);
  await page.reload();
  const row = page.locator('#sessions .row', { hasText: 'HID1' });
  await row.getByRole('button', { name: 'Unhide' }).click();
  await deck.until(() => shows(deck, 'HID1'), 'HID1 to return');
  await row.getByRole('button', { name: 'Hide' }).click();
  await deck.until(() => !shows(deck, 'HID1'), 'HID1 to be hidden again');
});

control('hiding a device removes its sessions, showing it brings them back', async (page, deck) => {
  const box = page.locator('#devices label', { hasText: 'other' }).locator('input');
  await box.uncheck();
  await deck.until(() => !shows(deck, 'ONOTHER'), 'the device\'s session to leave');
  assert.ok(shows(deck, 'AAA'));
  await box.check();
  await deck.until(() => shows(deck, 'ONOTHER'), 'the device\'s session to return');
});

control('Remove deletes a session at once, one at a time', async (page, deck) => {
  const remove = title => page.locator('#sessions .row', { hasText: title }).getByRole('button', { name: 'Remove' }).click();
  await remove('GONE1');
  await deck.until(() => !shows(deck, 'GONE1'), 'GONE1 to leave');
  assert.ok(shows(deck, 'GONE2'));
  assert.ok(!fs.existsSync(path.join(deck.deckDir, 'sessions', 'x.json')));
  await remove('GONE2');
  await deck.until(() => !shows(deck, 'GONE2'), 'GONE2 to leave');
  assert.ok(shows(deck, 'AAA'));
});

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

test('an SVG uploaded as a repo logo is drawn into a PNG and shows on the key', () =>
  withPage({ autoKeys: 1, sessions: [record('a', { project: '/code/payments', title: 'TASKA', state: 'working' })] }, async (page, deck) => {
    const { decodePng } = await import('../sessions/png.mjs');
    const svg = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'svg-')), 'red.svg');
    fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#ff0000"/></svg>');
    const row = page.locator('#nicknames .row', { hasText: 'payments' });
    await row.locator('input[type=file]').setInputFiles(svg);
    const red = () => {
      const img = deck.images.get('k0');
      if (!img) return false;
      const [r, g, b] = decodePng(Buffer.from(img.split(',')[1], 'base64')).at(72, 50);
      return r > 230 && g < 30 && b < 30;
    };
    await deck.until(red, 'the red SVG logo on the key');
    await row.getByRole('button', { name: 'Change logo' }).waitFor();
  }));

test('a repo logo thumbnail loads on the page, with or without its cache-busting stamp', () =>
  withPage({ autoKeys: 1, sessions: [record('a', { project: '/code/payments', title: 'TASKA' })] }, async (page, deck) => {
    await page.locator('#nicknames .row', { hasText: 'payments' }).waitFor();
    for (const url of ['/logos/default-claude.png', '/logos/default-claude.png?v=123']) {
      const res = await page.request.get(new URL(url, deck.setupUrl).href);
      assert.equal(res.headers()['content-type'], 'image/png', url);
    }
  }));

test('naming a key in the panel puts that name on the key; clearing it brings back the repo name', () =>
  withPage({ autoKeys: 2, sessions: [record('a', { project: '/code/payments', title: 'TASKA' })] }, async (page, deck) => {
    await deck.until(() => shows(deck, 'payments'), 'first paint');
    await page.locator('#deck [data-row="0"][data-col="0"]').click();
    const box = page.locator('#key-panel input[name=keyname]');
    await box.fill('Billing'); await box.press('Enter');
    await deck.until(() => shows(deck, 'Billing'), 'Billing on the key');
    await box.fill(''); await box.press('Enter');
    await deck.until(() => shows(deck, 'payments') && !shows(deck, 'Billing'), 'the repo name back');
  }));

test('a source set to leave as soon as pressed drops a pressed key; turning on Claude chats records when', () =>
  withPage({ autoKeys: 2, sessions: [record('a', { title: 'AAA', state: 'done' })] }, async (page, deck) => {
    await deck.until(() => shows(deck, 'AAA'), 'first paint');
    const cfg = () => { try { return deck.config(); } catch { return {}; } };
    await page.getByLabel('When Claude Code, this Mac keys leave').selectOption('press');
    await deck.until(() => cfg().leave?.['claude:local'] === 'press', 'the rule saved');
    await deck.press('k0');
    await deck.until(() => !shows(deck, 'AAA'), 'the pressed key to leave at once');
    await page.locator('#sources label', { hasText: 'Claude chats' }).locator('input').check();
    await deck.until(() => cfg().on?.includes('claude:chat') && Number.isFinite(cfg().onAt?.['claude:chat']), 'Claude chats on, with its time');
  }));

test('the picker starts Claude Code in the repo chosen, and refuses a repo it does not know', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-'));
  return withPage({ autoKeys: 1, sessions: [record('a', { project: repo, title: 'TASKA' })], config: { claudeOpen: 'terminal' } }, async (page, deck) => {
    await page.goto(new URL('new', deck.setupUrl).href);
    await page.getByRole('radio', { name: /Claude Code/ }).click();
    await page.getByRole('option', { name: new RegExp(path.basename(repo)) }).click();
    await page.getByRole('button', { name: /Start/ }).click();
    await deck.until(() => deck.opened().includes(repo), 'VS Code opened on the repo');
    await deck.until(() => fs.existsSync(path.join(deck.deckDir, 'focus.json')), 'the companion asked to start claude');
    const ask = JSON.parse(fs.readFileSync(path.join(deck.deckDir, 'focus.json'), 'utf8'));
    assert.deepEqual([ask.kind, ask.folder, ask.command], ['new-terminal', repo, 'claude']);
    const bad = await deck.api('/api/launch', { body: { kind: 'claude-code', repo: '/etc' } });
    assert.equal(bad.status, 400);
  });
});

test('a key is made a New key from its panel, and back to showing sessions', () =>
  withPage({ autoKeys: 2, sessions: [record('a', { title: 'AAA' })] }, async (page, deck) => {
    await deck.until(() => shows(deck, 'payments') || deck.images.size >= 2, 'first paint');
    await page.locator('#deck [data-row="0"][data-col="1"]').click();
    await page.locator('#key-panel select[name=role]').selectOption('chatgpt-chat');
    await deck.until(() => deck.texts('k1').includes('ChatGPT'), 'the key reads ChatGPT');
    await page.locator('#key-panel select[name=role]').selectOption('sessions');
    await deck.until(() => !deck.texts('k1').includes('ChatGPT'), 'back to a session key');
  }));

test('the picker opened from a Codex key asks only for the repo, and starts Codex where that key says', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-'));
  return withPage({ autoKeys: 1, sessions: [record('a', { project: repo, title: 'TASKA' })] }, async (page, deck) => {
    await page.goto(new URL('new?kind=codex&open=terminal', deck.setupUrl).href);
    await page.getByRole('heading', { name: 'New Codex session' }).waitFor();
    assert.equal(await page.getByRole('radiogroup', { name: 'What to start' }).count(), 0, 'no choice of kind');
    await page.getByRole('option', { name: new RegExp(path.basename(repo)) }).click();
    await page.getByRole('button', { name: /Start/ }).click();
    await deck.until(() => fs.existsSync(path.join(deck.deckDir, 'focus.json')), 'the companion asked');
    const ask = JSON.parse(fs.readFileSync(path.join(deck.deckDir, 'focus.json'), 'utf8'));
    assert.equal(ask.folder, repo);
    assert.match(ask.command, /codex/);
  });
});

test('the Phones section turns access on, shows a QR code and its code, lists the paired phone, and removes it', () =>
  withPage({ autoKeys: 1, env: { DECK_TAILSCALE: fakeTailscale(fs.mkdtempSync(path.join(os.tmpdir(), 'ts-'))).file } }, async (page, deck) => {
    const phones = page.locator('#phones');
    assert.equal(await phones.getByRole('button', { name: 'Pair a phone' }).count(), 0);
    await phones.getByRole('button', { name: 'Turn on' }).click();
    await phones.getByRole('button', { name: 'Pair a phone' }).click();
    await phones.locator('.qr svg').waitFor();
    if (process.env.PHONE_SHOTS) await page.locator('#sec-phones').screenshot({ path: path.join(process.env.PHONE_SHOTS, 'setup.png') });
    const code = await phones.locator('#pair-code').innerText();
    const phone = await connectPhone(deck.phonePort, { first: { t: 'pair', code, name: 'iPhone' } });
    const row = phones.locator('.row', { hasText: 'iPhone' });
    await row.getByText('Connected').waitFor();
    await phones.locator('.qr').waitFor({ state: 'detached' }); // used up
    await row.getByRole('button', { name: 'Remove' }).click();
    await phone.until(() => phone.closed, 'the phone to be disconnected');
    await row.waitFor({ state: 'detached' });
  }));
