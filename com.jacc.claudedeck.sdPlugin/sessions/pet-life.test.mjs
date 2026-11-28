import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPet, step, press, notice, overlay, KEY, GAP, PITCH } from './pet-life.mjs';

// A fixed sequence instead of Math.random, so every run behaves the same.
const seeded = (n = 7) => () => (n = (n * 16807) % 2147483647) / 2147483647;
const spot = (context, row, column) => ({ context, row, column });
const run = (pet, world, ms, rand, each = () => {}) => { for (let t = 0; t < ms; t += 50) { step(pet, 50, world, rand); each(); } };
const settled = pet => pet.mode === 'sit';
const untilSettled = (pet, world, rand, each) => { for (let t = 0; t < 30000 && !(settled(pet) && t > 100); t += 50) { step(pet, 50, world, rand); each?.(); } };

test('the pet appears on an empty key, and is away when there is none', () => {
  const rand = seeded(), pet = createPet('cat', rand);
  step(pet, 50, { keys: [] }, rand);
  assert.equal(pet.at, null);
  const one = { keys: [spot('k2', 0, 2)] };
  step(pet, 50, one, rand);
  assert.equal(pet.at, 'k2');
  assert.ok(overlay(pet, one, 'k2').rows, 'it is drawn on its key');
  step(pet, 50, { keys: [] }, rand);
  assert.equal(pet.at, null, 'its key was taken and none is left');
});

test('called along the row it walks through the gap between keys, shown on each side, and arrives', () => {
  const rand = seeded(), world = { keys: [spot('a', 0, 0), spot('b', 0, 1), spot('c', 0, 2)] }, pet = createPet('dog', rand);
  step(pet, 50, world, rand); pet.at = 'a'; ({ X: pet.X } = { X: 40 }); pet.Y = 126; pet.mode = 'sit';
  press(pet, world, 'c');
  let onBoth = false, xs = [];
  untilSettled(pet, world, rand, () => {
    if (overlay(pet, world, 'a')?.rows && overlay(pet, world, 'b')?.rows) onBoth = true;
    xs.push(pet.X);
  });
  assert.ok(onBoth, 'half on each key while crossing');
  assert.equal(pet.at, 'c');
  assert.ok(xs.every((x, i) => i === 0 || x >= xs[i - 1] - 0.01), 'it only moves forward');
  assert.ok(xs.at(-1) > 2 * PITCH && xs.at(-1) < 2 * PITCH + KEY, 'it ends on the third key');
  // The gap is real distance: crossing one key and its gap takes the same time as one key and its gap.
  assert.equal(PITCH, KEY + GAP);
});

test('a jump to the row below is one smooth arc that rises before it falls, landing with dust', () => {
  const rand = seeded(), world = { keys: [spot('top', 0, 1), spot('below', 1, 1)] }, pet = createPet('cat', rand);
  step(pet, 50, world, rand); pet.at = 'top'; pet.X = PITCH + 40; pet.Y = 126; pet.mode = 'sit';
  press(pet, world, 'below');
  const ys = [], dust = [];
  untilSettled(pet, world, rand, () => { ys.push(pet.Y); if (pet.fx.some(f => f.name === 'dust')) dust.push(1); });
  const top = Math.min(...ys);
  assert.ok(top < 126 - 10, 'it rises first');
  const steps = ys.slice(1).map((y, i) => Math.abs(y - ys[i]));
  assert.ok(Math.max(...steps) < 30, `no big leaps between frames (largest ${Math.round(Math.max(...steps))} px)`);
  assert.equal(pet.at, 'below');
  assert.equal(Math.round(pet.Y), PITCH + 126, 'it lands on the lower key');
  assert.ok(dust.length, 'with a little dust');
});

test('pressed on its own key it hops with a heart', () => {
  const rand = seeded(), world = { keys: [spot('k0', 0, 0)] }, pet = createPet('gecko', rand);
  step(pet, 50, world, rand);
  press(pet, world, 'k0');
  let rose = false, heart = false;
  run(pet, world, 2000, rand, () => { if (pet.Y < 120) rose = true; if (pet.fx.some(f => f.name === 'heart')) heart = true; });
  assert.ok(rose && heart);
});

test('curious: a press on a session key brings it to the empty key beside it, facing it, with a "?"', () => {
  const rand = seeded();
  // Empty keys a and b in the top row; the session key s is below b.
  const world = { keys: [spot('a', 0, 0), spot('b', 0, 1)], all: [spot('a', 0, 0), spot('b', 0, 1), spot('s', 1, 2)] };
  const pet = createPet('dog', rand);
  step(pet, 50, world, rand); pet.at = 'a'; pet.X = 40; pet.Y = 126; pet.mode = 'sit'; pet.left = true;
  notice(pet, world, 's', 'look');
  let asked = false;
  untilSettled(pet, world, rand, () => { if (pet.fx.some(f => f.name === 'question')) asked = true; });
  assert.equal(pet.at, 'b', 'it went next to the pressed key');
  assert.equal(pet.left, false, 'facing it');
  assert.ok(asked, 'with a "?"');
});

test('after a long quiet spell it yawns and naps, with z\'s; a press wakes it', () => {
  const rand = seeded(), world = { keys: [spot('k0', 0, 0)] }, pet = createPet('robot', rand);
  run(pet, world, 4 * 60e3 + 4000, rand);
  assert.equal(pet.mode, 'sleep');
  run(pet, world, 3000, rand);
  assert.ok(overlay(pet, world, 'k0').fx.length, 'a z floats up');
  press(pet, world, 'k0');
  assert.equal(pet.mode, 'busy');
});

test('it keeps itself busy: in a minute it moves and does things, not just sit', () => {
  const rand = seeded(3), world = { keys: [spot('a', 0, 0), spot('b', 0, 1), spot('c', 1, 1)] }, pet = createPet('cat', rand);
  const seen = new Set(), keys = new Set();
  run(pet, world, 60e3, rand, () => { if (pet.act) seen.add(pet.act.type === 'pose' ? pet.act.pose : pet.act.type); keys.add(pet.at); });
  assert.ok(seen.size >= 3, `it did ${[...seen].join(', ')}`);
  assert.ok(keys.size >= 2, 'it visited more than one key');
});

test('called from far away it pops over with a puff; set to none there is no pet', () => {
  const rand = seeded(), world = { keys: [spot('a', 0, 0), spot('b', 2, 4)] }, pet = createPet('cat', rand);
  step(pet, 50, world, rand); pet.at = 'a'; pet.mode = 'sit';
  press(pet, world, 'b');
  assert.equal(pet.at, 'b');
  assert.ok(pet.fx.filter(f => f.name === 'puff1').length >= 2, 'a puff where it was and where it lands');
  const none = createPet('none', rand);
  step(none, 50, world, rand);
  assert.equal(overlay(none, world, 'a'), null);
});
