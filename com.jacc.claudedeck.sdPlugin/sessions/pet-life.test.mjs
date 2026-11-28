import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPet, step, press, react, overlay, KEY } from './pet-life.mjs';

// A fixed sequence instead of Math.random, so every run behaves the same.
const seeded = (n = 7) => () => (n = (n * 16807) % 2147483647) / 2147483647;
const row = (...cols) => ({ keys: cols.map(c => ({ context: `k${c}`, row: 0, column: c })) });
const run = (pet, world, ms, rand) => { for (let t = 0; t < ms; t += 100) step(pet, 100, world, rand); };

test('the pet appears on an empty key, and is away when there is none', () => {
  const rand = seeded(), pet = createPet('cat', rand);
  step(pet, 100, { keys: [] }, rand);
  assert.equal(pet.at, null);
  step(pet, 100, row(2), rand);
  assert.equal(pet.at, 'k2');
  assert.ok(overlay(pet, row(2), 'k2').rows, 'it is drawn on its key');
  step(pet, 100, { keys: [] }, rand);
  assert.equal(pet.at, null, 'its key was taken and none is left');
});

test('called from the next key, it walks across, drawn on both keys mid-way, then sits there', () => {
  const rand = seeded(), world = row(0, 1, 2), pet = createPet('dog', rand);
  step(pet, 100, world, rand); pet.at = 'k0'; pet.x = 40;
  press(pet, world, 'k2');
  let both = false;
  for (let t = 0; t < 20000 && (pet.at !== 'k2' || pet.mode === 'walk'); t += 100) {
    step(pet, 100, world, rand);
    if (overlay(pet, world, 'k0')?.rows && overlay(pet, world, 'k1')?.rows) both = true;
  }
  assert.ok(both, 'half on each key while crossing');
  assert.equal(pet.at, 'k2');
  assert.equal(pet.mode, 'sit');
  assert.ok(pet.x > 20 && pet.x < KEY - 84, 'it sits near the middle');
});

test('pressed on its own key it is happy, with a heart; a finished session makes it hop with a sparkle', () => {
  const rand = seeded(), world = row(0), pet = createPet('gecko', rand);
  step(pet, 100, world, rand);
  press(pet, world, 'k0');
  assert.equal(pet.mode, 'happy');
  assert.ok(overlay(pet, world, 'k0').fx.length, 'a heart above it');
  run(pet, world, 2000, rand);
  react(pet, 'done');
  assert.equal(pet.mode, 'happy');
  react(pet, 'blocked');
  assert.equal(pet.mode, 'alert');
});

test('after a long quiet spell it naps, with z\'s; a press wakes it', () => {
  const rand = seeded(), world = row(0), pet = createPet('robot', rand);
  run(pet, world, 4 * 60e3 + 1000, rand);
  assert.equal(pet.mode, 'sleep');
  run(pet, world, 3000, rand);
  assert.ok(overlay(pet, world, 'k0').fx.length, 'a z floats up');
  press(pet, world, 'k0');
  assert.equal(pet.mode, 'happy');
});

test('called from far away it pops over with a puff; set to none there is no pet', () => {
  const rand = seeded(), world = { keys: [{ context: 'a', row: 0, column: 0 }, { context: 'b', row: 2, column: 4 }] }, pet = createPet('cat', rand);
  step(pet, 100, world, rand); pet.at = 'a';
  press(pet, world, 'b');
  assert.equal(pet.at, 'b');
  assert.ok(overlay(pet, world, 'a').fx.length && overlay(pet, world, 'b').fx.length, 'a puff on both keys');
  const none = createPet('none', rand);
  step(none, 100, world, rand);
  assert.equal(overlay(none, world, 'a'), null);
});
