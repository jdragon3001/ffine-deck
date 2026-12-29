import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPet, step, press, notice, overlay, KEY, GAP, PITCH } from './pet-life.mjs';

// A fixed sequence instead of Math.random, so every run behaves the same.
const seeded = (n = 7) => () => (n = (n * 16807) % 2147483647) / 2147483647;
const spot = (context, row, column) => ({ context, row, column });
const FLOOR = 126 - 56; // a standing pet's top on a top-row key
// Puts the pet on `context`, sitting, at x within that key.
function stand(pet, world, rand, context, x = 40) {
  step(pet, 50, world, rand);
  const k = world.keys.find(k => k.context === context);
  Object.assign(pet, { at: context, x: k.column * PITCH + x, y: k.row * PITCH + FLOOR, orient: 'floor', mode: 'sit', queue: [], act: null, fx: [] });
}
const watch = (pet, world, rand, ms, each = () => {}) => { for (let t = 0; t < ms; t += 50) { step(pet, 50, world, rand); each(t); } };
const untilSettled = (pet, world, rand, each) => { for (let t = 0; t < 30000 && !(pet.mode === 'sit' && t > 100); t += 50) { step(pet, 50, world, rand); each?.(t); } };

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

test('called along the row, the cat walks through the gap, shown on each side; the dog gallops there faster', () => {
  const time = kind => {
    const rand = seeded(), world = { keys: [spot('a', 0, 0), spot('b', 0, 1), spot('c', 0, 2)] }, pet = createPet(kind, rand);
    stand(pet, world, rand, 'a');
    press(pet, world, 'c');
    let onBoth = false, poses = new Set(), t = 0;
    untilSettled(pet, world, rand, at => {
      t = at;
      const a = overlay(pet, world, 'a'), b = overlay(pet, world, 'b');
      if (a?.rows && b?.rows) onBoth = true;
    });
    assert.ok(onBoth, `${kind}: half on each key while crossing`);
    assert.equal(pet.at, 'c');
    return t;
  };
  const cat = time('cat'), dog = time('dog');
  assert.ok(dog < cat * 0.6, `the dog runs (${dog} ms) where the cat walks (${cat} ms)`);
  assert.equal(PITCH, KEY + GAP);
});

test('a cat\'s jump down a row is one smooth arc that rises first and lands with dust', () => {
  const rand = seeded(), world = { keys: [spot('top', 0, 1), spot('below', 1, 1)] }, pet = createPet('cat', rand);
  stand(pet, world, rand, 'top');
  press(pet, world, 'below');
  const ys = []; let dust = false;
  untilSettled(pet, world, rand, () => { ys.push(pet.y); if (pet.fx.some(f => f.name === 'dust')) dust = true; });
  assert.ok(Math.min(...ys) < PITCH * 0 + FLOOR - 10, 'it rises first');
  const steps = ys.slice(1).map((y, i) => Math.abs(y - ys[i]));
  assert.ok(Math.max(...steps) < 30, `no big leaps between frames (largest ${Math.round(Math.max(...steps))} px)`);
  assert.equal(pet.at, 'below');
  assert.equal(Math.round(pet.y), PITCH + FLOOR);
  assert.ok(dust);
});

test('between rows the dog leaps: front up rising, front down coming in, then lands', () => {
  const rand = seeded(), world = { keys: [spot('top', 0, 1), spot('below', 1, 2)] }, pet = createPet('dog', rand);
  stand(pet, world, rand, 'top');
  press(pet, world, 'below');
  const order = [];
  untilSettled(pet, world, rand, () => { const p = pet.act?.pose; if (pet.act?.type === 'jump' && p && order.at(-1) !== p) order.push(p); });
  assert.deepEqual(order.filter(p => p !== 'crouch'), ['leapUp', 'leapDown', 'land'], 'rises front first, comes down front paws first, lands');
});

test('the gecko never jumps: it climbs the wall through the gap to the next row', () => {
  const rand = seeded(), world = { keys: [spot('top', 0, 1), spot('below', 1, 1)] }, pet = createPet('gecko', rand);
  stand(pet, world, rand, 'top');
  press(pet, world, 'below');
  const orients = new Set(); let jumped = false;
  untilSettled(pet, world, rand, () => {
    orients.add(pet.orient);
    if (pet.act?.type === 'jump') jumped = true;
  });
  assert.ok(!jumped, 'no jumping');
  assert.ok(orients.has('wallR') || orients.has('wallL'), 'it climbed a wall');
  assert.equal(pet.at, 'below', 'and it is on the lower key, perched wherever it likes');
});

test('left to itself, the gecko sometimes hangs from the ceiling', () => {
  const rand = seeded(5), world = { keys: [spot('a', 0, 0)] }, pet = createPet('gecko', rand);
  stand(pet, world, rand, 'a');
  let ceiling = false;
  watch(pet, world, rand, 120e3, () => { if (pet.orient === 'ceiling') ceiling = true; });
  assert.ok(ceiling);
});

test('the robot rolls along a row and flies between rows on its jetpack, easing in and out', () => {
  const rand = seeded(), world = { keys: [spot('top', 0, 1), spot('below', 1, 2)] }, pet = createPet('robot', rand);
  stand(pet, world, rand, 'top');
  press(pet, world, 'below');
  const gaits = new Set(), speeds = [];
  let last = { x: pet.x, y: pet.y };
  untilSettled(pet, world, rand, () => {
    if (pet.act?.gait) gaits.add(pet.act.gait);
    if (pet.act?.gait === 'jet') speeds.push(Math.hypot(pet.x - last.x, pet.y - last.y));
    last = { x: pet.x, y: pet.y };
  });
  assert.ok(gaits.has('jet') && !gaits.has('jump'));
  assert.ok(speeds[1] < Math.max(...speeds) * 0.7, 'it starts gently');
  assert.equal(pet.at, 'below');
});

test('pressed on its own key it is happy, with a heart', () => {
  for (const kind of ['cat', 'dog', 'gecko', 'robot']) {
    const rand = seeded(), world = { keys: [spot('k0', 0, 0)] }, pet = createPet(kind, rand);
    stand(pet, world, rand, 'k0');
    press(pet, world, 'k0');
    let heart = false;
    watch(pet, world, rand, 2500, () => { if (pet.fx.some(f => f.name === 'heart')) heart = true; });
    assert.ok(heart, kind);
  }
});

test('curious: a press on a session key brings it to the empty key beside it, facing it, with a "?"', () => {
  const rand = seeded();
  const world = { keys: [spot('a', 0, 0), spot('b', 0, 1)], all: [spot('a', 0, 0), spot('b', 0, 1), spot('s', 1, 2)] };
  const pet = createPet('dog', rand);
  stand(pet, world, rand, 'a'); pet.left = true;
  notice(pet, world, 's', 'look');
  let asked = false;
  untilSettled(pet, world, rand, () => { if (pet.fx.some(f => f.name === 'question')) asked = true; });
  assert.equal(pet.at, 'b', 'it went next to the pressed key');
  assert.equal(pet.left, false, 'facing it');
  assert.ok(asked);
});

test('after a long quiet spell it naps, with z\'s; a press wakes it', () => {
  const rand = seeded(), world = { keys: [spot('k0', 0, 0)] }, pet = createPet('cat', rand);
  stand(pet, world, rand, 'k0');
  watch(pet, world, rand, 4 * 60e3 + 20e3);
  assert.equal(pet.mode, 'sleep');
  watch(pet, world, rand, 3000);
  assert.ok(overlay(pet, world, 'k0').fx.length, 'a z floats up');
  press(pet, world, 'k0');
  assert.equal(pet.mode, 'busy');
});

test('each pet keeps itself busy: in a minute it moves about and does things', () => {
  for (const kind of ['cat', 'dog', 'gecko', 'robot']) {
    const rand = seeded(3), world = { keys: [spot('a', 0, 0), spot('b', 0, 1), spot('c', 1, 1)] }, pet = createPet(kind, rand);
    const did = new Set(), keys = new Set();
    watch(pet, world, rand, 60e3, () => { if (pet.act) did.add(pet.act.type === 'pose' ? pet.act.pose : pet.act.gait ?? pet.act.type); keys.add(pet.at); });
    assert.ok(did.size >= 3, `${kind} did ${[...did].join(', ')}`);
    assert.ok(keys.size >= 2, `${kind} visited more than one key`);
  }
});

test('called from far away it pops over with a puff; set to none there is no pet', () => {
  const rand = seeded(), world = { keys: [spot('a', 0, 0), spot('b', 2, 4)] }, pet = createPet('cat', rand);
  stand(pet, world, rand, 'a');
  press(pet, world, 'b');
  assert.equal(pet.at, 'b');
  assert.ok(pet.fx.filter(f => f.name === 'puff1').length >= 2);
  const none = createPet('none', rand);
  step(none, 50, world, rand);
  assert.equal(overlay(none, world, 'a'), null);
});

test('the gecko perches on walls and ceilings as well as floors', () => {
  const rand = seeded(9), world = { keys: [spot('a', 0, 0), spot('b', 0, 1), spot('c', 1, 1)] }, pet = createPet('gecko', rand);
  stand(pet, world, rand, 'a');
  const rests = new Set();
  watch(pet, world, rand, 180e3, () => { if (pet.mode === 'sit') rests.add(pet.orient); });
  assert.ok(rests.size >= 3, `it rested on ${[...rests].join(', ')}`);
});

test('the dog runs level, without bobbing up and down', () => {
  const rand = seeded(), world = { keys: [spot('a', 0, 0), spot('b', 0, 1)] }, pet = createPet('dog', rand);
  stand(pet, world, rand, 'a');
  press(pet, world, 'b');
  const ys = new Set();
  untilSettled(pet, world, rand, () => { if (pet.act?.gait === 'run') { const o = overlay(pet, world, pet.at); if (o?.rows) ys.add(o.y); } });
  assert.equal(ys.size, 1);
});

test('left alone a while, the cat curls up for a nap and wakes again on its own', () => {
  const rand = seeded(2), world = { keys: [spot('a', 0, 0)] }, pet = createPet('cat', rand);
  stand(pet, world, rand, 'a');
  let slept = -1, woke = -1;
  watch(pet, world, rand, 230e3, t => { if (pet.mode === 'sleep' && slept < 0) slept = t; if (slept >= 0 && woke < 0 && pet.mode !== 'sleep') woke = t; });
  assert.ok(slept > 45e3 && slept < 4 * 60e3, `it napped after ${Math.round(slept / 1000)} s of quiet`);
  assert.ok(woke > slept, 'and woke up by itself');
});

test('pressed along its row, the dog runs straight there, behind keys with sessions, and never jumps', () => {
  const rand = seeded();
  // a and c are empty; b between them has a session; the row below has an empty key it could jump through.
  const world = { keys: [spot('a', 0, 0), spot('c', 0, 2), spot('d', 1, 1)], all: [spot('a', 0, 0), spot('b', 0, 1), spot('c', 0, 2), spot('d', 1, 1)] };
  const pet = createPet('dog', rand);
  stand(pet, world, rand, 'a');
  press(pet, world, 'c');
  let jumped = false, hidden = false;
  untilSettled(pet, world, rand, () => {
    if (pet.act?.type === 'jump') jumped = true;
    if (pet.act?.gait === 'run' && !overlay(pet, world, 'a')?.rows && !overlay(pet, world, 'c')?.rows) hidden = true;
  });
  assert.ok(!jumped, 'no jumping');
  assert.ok(hidden, 'out of sight behind the session key');
  assert.equal(pet.at, 'c');
});

test('on its way, the gecko goes edge to edge, never through the middle of a key it is only passing', () => {
  const rand = seeded(4);
  // a -> b along the row, then up from b to c: at b it should go from where it comes in straight to the wall.
  const world = { keys: [spot('a', 1, 0), spot('b', 1, 1), spot('c', 0, 1)] }, pet = createPet('gecko', rand);
  stand(pet, world, rand, 'a', 40);
  press(pet, world, 'c');
  const middleOfB = PITCH + (144 - 64) / 2;
  let throughMiddle = false;
  untilSettled(pet, world, rand, () => { if (pet.at === 'b' && pet.orient === 'floor' && Math.abs(pet.x - middleOfB) < 2 && pet.act?.type === 'move' && Math.abs(pet.act.to.x - middleOfB) < 2) throughMiddle = true; });
  assert.ok(!throughMiddle, 'no stop in the middle of b');
  assert.equal(pet.at, 'c');
});

test('the gecko is always against a floor, wall or ceiling, whatever happens around it', () => {
  const inKey = v => ((v % PITCH) + PITCH) % PITCH;
  const line = { floor: ['y', FLOOR], ceiling: ['y', 4], wallR: ['x', KEY - 56 - 4], wallL: ['x', 4] };
  const all = Array.from({ length: 15 }, (_, i) => spot(`k${i}`, Math.floor(i / 5), i % 5));
  for (let seed = 1; seed <= 5; seed++) {
    const rand = seeded(seed * 31), happens = seeded(seed * 97), pet = createPet('gecko', rand);
    const world = { keys: all.filter(() => happens() < 0.6), all };
    let last = 'the start';
    watch(pet, world, rand, 300e3, t => {
      if (pet.at) {
        const [axis, at] = line[pet.orient];
        assert.ok(Math.abs(inKey(pet[axis]) - at) < 1, `seed ${seed}, ${t} ms, after ${last}: ${pet.orient} at ${axis} ${Math.round(inKey(pet[axis]))}`);
      }
      if (happens() > 0.01) return;
      const k = all[Math.floor(happens() * 15)], what = happens();
      if (what < 0.4) { last = 'a press'; press(pet, world, k.context); }
      else if (what < 0.8) { last = 'a notice'; notice(pet, world, k.context, 'done'); }
      else { last = 'a key change'; world.keys = world.keys.includes(k) ? world.keys.filter(o => o !== k) : [...world.keys, k]; }
    });
  }
});
