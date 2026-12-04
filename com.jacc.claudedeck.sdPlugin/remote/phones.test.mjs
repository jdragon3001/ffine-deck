import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPairing } from './phones.mjs';
import { admit } from './phones-host.mjs';

test('a pairing code works once, in any case and with spaces', () => {
  const p = createPairing();
  const { code } = p.start();
  assert.match(code, /^[A-Z0-9]{10}$/);
  assert.ok(p.redeem(code.toLowerCase().replace(/(.{5})/, '$1 ')));
  assert.ok(!p.redeem(code));
});
test('a code stops working after two minutes, after a newer one, and after five wrong tries', () => {
  let t = 0;
  const p = createPairing(() => t);
  let { code } = p.start();
  t = 2 * 60e3 + 1;
  assert.ok(!p.redeem(code));
  ({ code } = p.start());
  p.start();
  assert.ok(!p.redeem(code));
  ({ code } = p.start());
  for (let i = 0; i < 5; i++) assert.ok(!p.redeem('WRONG'));
  assert.ok(!p.redeem(code));
});
test('nothing is admitted from Funnel, from a web page, or from a tailnet device with no person', () => {
  assert.equal(admit({ 'tailscale-funnel-request': '?1' }), null);
  assert.equal(admit({ origin: 'https://evil.test' }), null);
  assert.equal(admit({ 'x-forwarded-for': '100.1.1.1' }), null);
  assert.deepEqual(admit({ origin: 'capacitor://localhost', 'x-forwarded-for': '100.1.1.1', 'tailscale-user-login': 'me@x.test' }), { login: 'me@x.test' });
  assert.deepEqual(admit({}), { login: null });
});
