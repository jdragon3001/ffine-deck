import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAddress, cleanCode, parsePairLink, createLink } from '../src/link.js';
import { arrange, fit } from '../src/grid.js';

test('only secure addresses are taken, and a Tailscale name gets the deck\'s port', () => {
  assert.equal(cleanAddress(' mac.tail.ts.net '), 'wss://mac.tail.ts.net:47822');
  assert.equal(cleanAddress('wss://mac.tail.ts.net:47822/x'), 'wss://mac.tail.ts.net:47822');
  for (const bad of ['', 'ws://mac.tail.ts.net', 'http://x', 'javascript:alert(1)', 'wss://a:b@evil.test', null]) assert.equal(cleanAddress(bad), null, String(bad));
});
test('a scanned link gives the address and code, and anything else gives nothing', () => {
  assert.deepEqual(parsePairLink('agentdeck://pair?host=wss%3A%2F%2Fm.ts.net%3A47822&code=ABCDE23456'), { host: 'wss://m.ts.net:47822', code: 'ABCDE23456' });
  for (const bad of ['agentdeck://open', 'https://x/pair?host=wss://m&code=ABCDE23456', 'agentdeck://pair?host=ws://m.test&code=ABCDE23456', 'agentdeck://pair?host=wss://m.test&code=1']) assert.equal(parsePairLink(bad), null);
  assert.equal(cleanCode('abcde 23456'), 'ABCDE23456');
});
test('portrait keeps reading order, 3 wide; landscape is the deck itself; keys always fit', () => {
  const keys = Array.from({ length: 15 }, (_, i) => ({ context: i, row: Math.floor(i / 5), column: i % 5 }));
  const p = arrange(keys, { portrait: true });
  assert.deepEqual([p.columns, p.rows], [3, 5]);
  assert.deepEqual(p.keys.map(k => k.row * 3 + k.column), keys.map(k => k.context));
  assert.equal(arrange(keys, {}).keys, keys);
  for (const [w, h] of [[320, 450], [800, 320], [1000, 700]]) {
    for (const g of [arrange(keys, { portrait: true }), arrange(keys, {})]) {
      const { size, gap } = fit(g, w, h);
      assert.ok(size * g.columns + gap * (g.columns - 1) <= w + 4 && size * g.rows + gap * (g.rows - 1) <= h + 4, `${w}x${h}`);
    }
  }
});

// A socket the tests hold by the hand.
function fakes() {
  const made = [];
  class Socket { constructor(url) { this.url = url; this.sent = []; made.push(this); } send(t) { this.sent.push(JSON.parse(t)); } close() { this.onclose?.({ code: 1000 }); } say(m) { this.onmessage({ data: JSON.stringify(m) }); } }
  return { made, Socket };
}
test('a press while offline is never kept for later, and a lost connection answers what was asked with nothing', async () => {
  const { made, Socket } = fakes(), seen = [];
  const link = createLink({ host: 'wss://m', token: 't', Socket, on: { status: s => seen.push(s) } });
  assert.equal(await link.ask({ t: 'press' }), null);
  made[0].onopen();
  made[0].say({ t: 'ready' });
  assert.deepEqual(made[0].sent, [{ t: 'hello', token: 't' }]);
  const asked = link.ask({ t: 'press', context: 'k' });
  made[0].onclose({ code: 1006 });
  assert.equal(await asked, null);
  await new Promise(r => setTimeout(r, 600));
  made[1].onopen();
  made[1].say({ t: 'ready' });
  assert.deepEqual(made[1].sent, [{ t: 'hello', token: 't' }], 'only the hello');
  assert.deepEqual(seen, ['connecting', 'on', 'offline', 'connecting', 'on']);
  link.stop();
});
test('a refused phone stops trying', async () => {
  const { made, Socket } = fakes(), seen = [];
  createLink({ host: 'wss://m', token: 't', Socket, on: { status: (s, why) => seen.push([s, why]) } });
  made[0].onclose({ code: 4001, reason: 'not paired' });
  await new Promise(r => setTimeout(r, 600));
  assert.equal(made.length, 1);
  assert.deepEqual(seen.at(-1), ['denied', 'not paired']);
});
