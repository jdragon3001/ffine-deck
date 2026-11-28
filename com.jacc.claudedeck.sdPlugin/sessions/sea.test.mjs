import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutSea, createSeal, stepSea, pressSea, noticeSea, renderSeaKey, signature, KEY, PITCH } from './sea.mjs';

const seeded = (n = 7) => () => (n = (n * 16807) % 2147483647) / 2147483647;
const grid = (rows, skip = []) => {
  const keys = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < 5; c++) if (!skip.includes(`${r},${c}`)) keys.push({ context: `k${r}${c}`, row: r, column: c });
  return keys;
};
const px = (img, x, y) => [...img.subarray((y * KEY + x) * 4, (y * KEY + x) * 4 + 4)];
const brightness = p => p[0] + p[1] + p[2];
const run = (sea, seal, ms, rand, each = () => {}) => { for (let t = 0; t < ms; t += 66) { stepSea(sea, seal, 66, rand); each(t); } };

test('the seabed is on every empty key with no empty key below it, so it follows the open keys', () => {
  const sea = layoutSea(grid(3, ['2,4']));
  assert.ok(sea.floor.has('k20') && sea.floor.has('k23'), 'the bottom row');
  assert.ok(sea.floor.has('k14'), 'above a key with a session, the middle row is the seabed');
  assert.ok(!sea.floor.has('k00') && !sea.floor.has('k10'));
});

test('the water is pale at the surface and deepens gradually, more so the more rows are open', () => {
  const one = layoutSea(grid(1)), three = layoutSea(grid(3));
  const top = renderSeaKey(three, null, 'k02'), bottom = renderSeaKey(three, null, 'k22');
  assert.ok(brightness(px(top, 72, 30)) > brightness(px(bottom, 72, 60)) + 60, 'deeper is darker');
  const shallowBottom = renderSeaKey(one, null, 'k02');
  assert.ok(brightness(px(shallowBottom, 72, 100)) > brightness(px(bottom, 72, 100)), 'one open row stays shallow');
  // Sand at the bottom of a seabed key, sky-blue water above it, rounded corners.
  const [r, g, b] = px(bottom, 72, 138);
  assert.ok(r > g * 0.85 && r > b, 'sand along the bottom');
  assert.equal(px(top, 0, 0)[3], 0, 'rounded corner');
});

test('bubbles rise from the seabed and pop at the surface', () => {
  const rand = seeded(), sea = layoutSea(grid(2));
  let seen = 0, popped = false;
  run(sea, null, 40e3, rand, () => { seen = Math.max(seen, sea.bubbles.length); if (sea.bubbles.some(b => b.popped)) popped = true; });
  assert.ok(seen > 0 && popped);
  for (const b of sea.bubbles) assert.ok(b.y >= sea.top - 1);
});

test('the seal stays in the water and, given a few minutes, does its tricks', () => {
  const rand = seeded(3), sea = layoutSea(grid(3, ['0,0', '0,1'])), seal = createSeal(rand);
  const did = new Set();
  run(sea, seal, 5 * 60e3, rand, () => {
    assert.ok(seal.y >= sea.top + 17 && seal.y <= sea.bottom - 17, 'inside the water');
    const s = seal.step;
    if (s?.trick) did.add(s.trick);
    if (s?.hold) did.add(s.hold);
    if (s?.chase) did.add('chase');
    if (s?.go && s.speed > 90) did.add('dive');
  });
  assert.ok(['roll', 'loop'].every(t => did.has(t)), `tricks: ${[...did].join(', ')}`);
  assert.ok(did.size >= 4, `it did ${[...did].join(', ')}`);
});

test('a press on its key: a twirl and a heart; on another empty key: it swims over', () => {
  const rand = seeded(), sea = layoutSea(grid(1)), seal = createSeal(rand);
  run(sea, seal, 200, rand);
  Object.assign(seal, { x: 72, y: 70, mode: 'cruise', plan: [], step: null });
  pressSea(sea, seal, 'k00', rand);
  run(sea, seal, 300, rand);
  assert.equal(seal.step?.trick, 'twirl');
  assert.ok(seal.fx.some(f => f.name === 'heart'));
  pressSea(sea, seal, 'k04', rand);
  run(sea, seal, 6000, rand);
  assert.ok(seal.x > 4 * PITCH && seal.x < 4 * PITCH + KEY, 'it came over to the far key');
});

test('curious: something on another key brings the seal beside it, with a "?"', () => {
  const rand = seeded(), keys = grid(2, ['1,2']), sea = layoutSea(keys), seal = createSeal(rand);
  run(sea, seal, 200, rand);
  Object.assign(seal, { x: 72, y: 70, mode: 'cruise', plan: [], step: null });
  const all = [...keys, { context: 'busy', row: 1, column: 2 }];
  noticeSea(sea, seal, all, 'busy', 'look');
  assert.ok(seal.fx.some(f => f.name === 'question'));
  run(sea, seal, 5000, rand);
  const near = Math.hypot(seal.x - (2 * PITCH + 72), seal.y - (PITCH + 72));
  assert.ok(near < 1.5 * PITCH, `it is next to the key (${Math.round(near)} px from its middle)`);
});

test('a key is only redrawn when something on it changes', () => {
  const rand = seeded(), sea = layoutSea(grid(3)), seal = createSeal(rand);
  run(sea, seal, 200, rand);
  Object.assign(seal, { x: 4 * PITCH + 72, y: 72, vx: 0, vy: 0, mode: 'plan', plan: [{ hold: 'rest', ms: 99999 }], step: null });
  const before = signature(sea, seal, 'k01');
  sea.bubbles = [];
  run(sea, seal, 66, () => 0.99); // no new bubbles, kelp only on the bottom row
  assert.equal(signature(sea, seal, 'k01'), before, 'a still, empty key in the middle of the water');
});

test('it never jumps: over five minutes, with session keys among the water, it only ever moves a little at a time', () => {
  const rand = seeded(11), sea = layoutSea(grid(3, ['0,0', '0,1', '1,2', '2,4'])), seal = createSeal(rand);
  run(sea, seal, 200, rand);
  let last = { x: seal.x, y: seal.y }, biggest = 0;
  run(sea, seal, 5 * 60e3, rand, () => {
    biggest = Math.max(biggest, Math.hypot(seal.x - last.x, seal.y - last.y));
    last = { x: seal.x, y: seal.y };
  });
  assert.ok(biggest < 12, `largest move in one frame: ${biggest.toFixed(1)} px`);
});

test('a loop flows: its angle turns a full circle gradually, easing in and out', () => {
  const rand = seeded(), sea = layoutSea(grid(3)), seal = createSeal(rand);
  run(sea, seal, 200, rand);
  Object.assign(seal, { x: 2 * PITCH + 72, y: PITCH + 72, h: 0, sp: 45, w: 0, face: 1, yaw: 0, pitch: 0, mode: 'plan', plan: [{ trick: 'loop', ms: 1500 }], step: null });
  const pitches = [];
  for (let t = 0; t < 1500; t += 33) { stepSea(sea, seal, 33, rand); pitches.push(seal.pitch); }
  const steps = pitches.slice(1).map((p, i) => Math.abs(p - pitches[i]));
  assert.ok(Math.max(...steps) < 0.5, `no sudden turns (largest ${Math.max(...steps).toFixed(2)} rad per frame)`);
  assert.ok(steps[0] < steps[Math.floor(steps.length / 2)] && steps.at(-1) < steps[Math.floor(steps.length / 2)], 'eases in and out');
  assert.ok(Math.abs(Math.abs(pitches.at(-1) - pitches[0]) - 2 * Math.PI) < 0.6 || Math.abs(seal.pitch) < 0.4, 'a full circle, back level');
});

test('turning round, it swings its body towards you (in 3D), not flat', () => {
  const rand = seeded(), sea = layoutSea(grid(1)), seal = createSeal(rand);
  run(sea, seal, 200, rand);
  Object.assign(seal, { x: 3 * PITCH + 72, y: 72, h: 0, sp: 6, face: 1, yaw: 0, mode: 'plan', plan: [{ go: { x: 30, y: 72 }, speed: 40 }], step: null });
  let sawFront = false;
  run(sea, seal, 1500, rand, () => { if (Math.abs(seal.yaw + Math.PI / 2) < 0.4) sawFront = true; });
  assert.ok(sawFront, 'it passes through facing you');
  assert.equal(seal.face, -1);
});
