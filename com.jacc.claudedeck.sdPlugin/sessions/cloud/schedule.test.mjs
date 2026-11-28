import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INTERVAL, MAX_BACKOFF, WAKE_GAP, after, isWake } from './schedule.mjs';

test('a poller never runs more often than once every 15 seconds', () => {
  assert.ok(INTERVAL >= 15e3);
  assert.equal(after({ fails: 0 }, 1000, true).nextAt, 1000 + INTERVAL);
});

test('each failure doubles the wait, up to a cap, and a success resets it', () => {
  let p = { fails: 0 };
  const waits = [];
  for (let i = 0; i < 12; i++) { p = after(p, 0, false); waits.push(p.nextAt); }
  assert.ok(waits[0] >= 2 * INTERVAL / 2 && waits[1] === 2 * waits[0]);
  assert.equal(waits.at(-1), MAX_BACKOFF);
  assert.deepEqual(after(p, 5, true), { fails: 0, nextAt: 5 + INTERVAL });
});

test('a gap far longer than the timer tick means the Mac slept', () => {
  assert.equal(isWake(0, 5e3), false);
  assert.equal(isWake(0, WAKE_GAP + 1), true);
  assert.ok(WAKE_GAP <= 60e3);
});

test('a chat source is due again 3 s after a run while a reply is being written', async () => {
  const { after: next, CHAT_BUSY_INTERVAL } = await import('./schedule.mjs');
  assert.equal(next({ fails: 0, nextAt: 0 }, 1000, true, CHAT_BUSY_INTERVAL).nextAt, 4000);
});
