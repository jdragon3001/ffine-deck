// Pure: the deck pet's behaviour. It lives on the empty keys: sits, blinks and fidgets, wanders to a
// neighbouring empty key (walking across the gap, drawn half on each key) or hops up or down a row, and
// naps after a quiet spell. A press on its key makes it happy; a press on another empty key calls it
// over. It hops with a sparkle when a session finishes and shows a "!" when one needs you. With no
// empty keys it is away, and comes back with a puff when one frees up.
//
// `step(pet, dt, world)` advances it by dt ms; world is { keys: [{ context, row, column }] } (the empty
// keys) and `rand` () -> 0..1. `overlay(pet, context)` is what one key draws: sprite rows, position, effects.
import { frame, effect, SCALE, W, H } from './pets.mjs';

export const KEY = 144;
const PW = W * SCALE, PH = H * SCALE;      // 64 x 56 on the key
const GROUND = 126;                         // the pet's feet, px from the key's top
const SPEED = 0.026;                        // px per ms while walking (about a key every 5.5 s)
const STRIDE = 140;                         // ms per walking frame
const HOP_MS = 900, HAPPY_MS = 1600, ALERT_MS = 1800, PUFF_MS = 450;
const NAP_AFTER = 4 * 60e3;                 // quiet this long and it curls up

const pick = (rand, list) => list[Math.floor(rand() * list.length) % list.length];
const between = (rand, a, b) => a + rand() * (b - a);

export function createPet(kind, rand = Math.random) {
  return { kind, at: null, x: (KEY - PW) / 2, left: false, mode: 'away', t: 0, next: between(rand, 6e3, 14e3),
    blinkIn: between(rand, 2e3, 5e3), blink: 0, fidget: 0, quiet: 0, fx: [], walk: null, hop: null };
}

const keyOf = (world, context) => world.keys.find(k => k.context === context);
const neighbour = (world, k, dc, dr = 0) => world.keys.find(o => o.row === k.row + dr && o.column === k.column + dc);
const puff = (pet, context) => pet.fx.push({ name: 'puff', at: context, x: KEY / 2, y: GROUND - 24, age: 0, life: PUFF_MS });

function settle(pet, mode = 'sit') { pet.mode = mode; pet.t = 0; pet.walk = null; pet.hop = null; }

// Appear on an empty key (with a puff) when it has none, or its key was taken.
function place(pet, world, rand) {
  if (!world.keys.length) { if (pet.at) settle(pet, 'away'); pet.at = null; return; }
  if (pet.at && keyOf(world, pet.at)) return;
  const k = pick(rand, world.keys);
  pet.at = k.context; pet.x = (KEY - PW) / 2; pet.left = rand() < 0.5;
  puff(pet, k.context);
  settle(pet);
}

function startWalk(pet, world, dc) {
  const from = keyOf(world, pet.at), to = from && neighbour(world, from, dc);
  if (!to) return false;
  pet.left = dc < 0;
  pet.walk = { to: to.context, dc };
  if (pet.mode !== 'walk') pet.t = 0;
  pet.mode = 'walk';
  return true;
}
function startHop(pet, world, dr) {
  const from = keyOf(world, pet.at), to = from && neighbour(world, from, 0, dr);
  if (!to) return false;
  pet.hop = { from: pet.at, to: to.context };
  pet.mode = 'hop'; pet.t = 0;
  return true;
}

// Something to do after sitting a while: wander left or right, hop a row, or stay put.
function wander(pet, world, rand) {
  const options = [[-1, 0], [1, 0], [-1, 0], [1, 0], [0, -1], [0, 1]].filter(([dc, dr]) => {
    const k = keyOf(world, pet.at); return k && neighbour(world, k, dc, dr);
  });
  if (!options.length || rand() < 0.25) return;
  const [dc, dr] = pick(rand, options);
  if (dc) startWalk(pet, world, dc); else startHop(pet, world, dr);
}

export function step(pet, dt, world, rand = Math.random) {
  if (pet.kind === 'none') return pet;
  place(pet, world, rand);
  for (const f of pet.fx) f.age += dt;
  pet.fx = pet.fx.filter(f => f.age < f.life);
  if (!pet.at) return pet;
  pet.t += dt;
  pet.quiet += dt;

  if (pet.mode === 'walk') {
    pet.x += SPEED * dt * pet.walk.dc;
    const crossed = pet.walk.dc > 0 ? pet.x > KEY : pet.x + PW < 0;
    if (crossed || !keyOf(world, pet.walk.to)) {
      if (keyOf(world, pet.walk.to)) { pet.at = pet.walk.to; pet.x += pet.walk.dc > 0 ? -KEY : KEY; }
      else pet.x = Math.min(Math.max(pet.x, 0), KEY - PW);
      pet.walk.arrived = true;
    }
    // Once on the new key it walks on to the next one if it was called further, else to about the middle and sits.
    if (pet.walk?.arrived && pet.walk.goal && pet.at !== pet.walk.goal) {
      const { goal, dc } = pet.walk;
      if (startWalk(pet, world, dc)) pet.walk.goal = goal; else { settle(pet); }
    } else if (pet.walk?.arrived && Math.abs(pet.x - (KEY - PW) / 2) < 3) { settle(pet); pet.next = between(rand, 10e3, 30e3); }
    return pet;
  }
  if (pet.mode === 'hop') {
    if (pet.t >= HOP_MS / 2 && pet.at === pet.hop.from) pet.at = keyOf(world, pet.hop.to) ? pet.hop.to : pet.at;
    if (pet.t >= HOP_MS) { settle(pet); pet.next = between(rand, 10e3, 30e3); }
    return pet;
  }
  if (pet.mode === 'happy' && pet.t >= HAPPY_MS) settle(pet);
  if (pet.mode === 'alert' && pet.t >= ALERT_MS) settle(pet);
  if (pet.mode === 'sleep') {
    if (pet.t % 2600 < dt) pet.fx.push({ name: 'z', at: pet.at, x: pet.left ? pet.x + 8 : pet.x + PW - 14, y: GROUND - PH - 2, age: 0, life: 2400, rise: true });
    return pet;
  }
  if (pet.mode !== 'sit') return pet;

  // Sitting: blink now and then, fidget less often, wander after a while, nap when all is quiet.
  pet.blinkIn -= dt;
  if (pet.blink > 0) pet.blink -= dt;
  if (pet.blinkIn <= 0) { pet.blink = 160; pet.blinkIn = between(rand, 2.5e3, 6e3); }
  if (pet.fidget > 0) pet.fidget -= dt;
  else if (rand() < dt / 11e3) pet.fidget = 700;
  if (pet.quiet > NAP_AFTER) { settle(pet, 'sleep'); return pet; }
  pet.next -= dt;
  if (pet.next <= 0) { pet.next = between(rand, 12e3, 35e3); wander(pet, world, rand); }
  return pet;
}

// A press on an empty key: on the pet's key, it is happy; elsewhere it comes over (walking along the
// row if every key between is empty, hopping one row, or with a puff from further away).
export function press(pet, world, context) {
  pet.quiet = 0;
  const target = keyOf(world, context);
  if (!target || pet.kind === 'none') return pet;
  if (!pet.at) { pet.at = context; puff(pet, context); settle(pet); return pet; }
  if (pet.at === context) {
    settle(pet, 'happy');
    pet.fx.push({ name: 'heart', at: context, x: pet.left ? pet.x + 4 : pet.x + PW - 24, y: GROUND - PH - 4, age: 0, life: HAPPY_MS, rise: true });
    return pet;
  }
  const from = keyOf(world, pet.at);
  if (from.row === target.row) {
    const dc = Math.sign(target.column - from.column);
    const between_ = world.keys.filter(k => k.row === from.row && (k.column - from.column) * dc > 0 && (k.column - target.column) * dc <= 0);
    if (between_.length === Math.abs(target.column - from.column)) { settle(pet); startWalk(pet, world, dc); pet.walk.goal = context; return pet; }
  }
  if (from.column === target.column && Math.abs(from.row - target.row) === 1) { settle(pet); startHop(pet, world, target.row - from.row); return pet; }
  puff(pet, pet.at);
  pet.at = context; pet.x = (KEY - PW) / 2;
  puff(pet, context);
  settle(pet, 'happy');
  return pet;
}

// A session finished ('done') or needs the person ('blocked').
export function react(pet, kind) {
  if (!pet.at || pet.mode === 'walk' || pet.mode === 'hop') return pet;
  pet.quiet = 0;
  const y = GROUND - PH - 4, x = pet.left ? pet.x + 4 : pet.x + PW - 24;
  if (kind === 'done') { settle(pet, 'happy'); pet.fx.push({ name: 'sparkle', at: pet.at, x, y, age: 0, life: HAPPY_MS, rise: true }); }
  if (kind === 'blocked') { settle(pet, 'alert'); pet.fx.push({ name: 'bang', at: pet.at, x, y, age: 0, life: ALERT_MS }); }
  return pet;
}

function pose(pet) {
  switch (pet.mode) {
    case 'walk': return `walk${1 + (Math.floor(pet.t / STRIDE) % 4)}`;
    case 'hop': return 'walk2';
    case 'sleep': return Math.floor(pet.t / 1300) % 2 ? 'sleep2' : 'sleep1';
    case 'happy': return 'happy';
    case 'alert': return 'alert';
    default: return pet.blink > 0 ? 'blink' : pet.fidget > 0 ? 'fidget' : 'sit';
  }
}

// What `context` shows of the pet: { rows, x, y, fx: [{ rows, x, y, alpha }] }, or null.
export function overlay(pet, world, context) {
  if (!pet.at || pet.kind === 'none') return null;
  const here = keyOf(world, context), home = keyOf(world, pet.at);
  if (!here || !home) return null;
  let x = null, y = GROUND - PH;
  if (pet.mode === 'hop') {
    // Up and out of the top of one key, then down into the other.
    const half = HOP_MS / 2, rise = 30;
    if (context === pet.hop.from && pet.t < half) y -= (pet.t / half) ** 2 * (GROUND + 10) + rise * Math.sin(Math.PI * pet.t / half);
    else if (context === pet.hop.to && pet.t >= half) y -= (1 - (pet.t - half) / half) ** 2 * (GROUND + 10);
    else return fxOnly(pet, context);
    x = pet.x;
  } else if (context === pet.at) x = pet.x;
  else if (here.row === home.row && Math.abs(here.column - home.column) === 1) {
    // Half on the neighbouring key while crossing over.
    const shifted = pet.x - (here.column - home.column) * KEY;
    if (shifted > -PW && shifted < KEY) x = shifted;
  }
  if (pet.mode === 'happy') y -= Math.max(0, Math.sin(Math.min(1, pet.t / 500) * Math.PI)) * 10; // one small hop
  const fx = fxFor(pet, context);
  if (x === null) return fx.length ? { rows: null, x: 0, y: 0, fx } : null;
  return { rows: frame(pet.kind, pose(pet), pet.left), x: Math.round(x), y: Math.round(y), fx };
}
function fxFor(pet, context) {
  return pet.fx.filter(f => f.at === context).map(f => {
    const p = f.age / f.life;
    const name = f.name === 'puff' ? (p < 0.5 ? 'puff1' : 'puff2') : f.name;
    return { rows: effect(name), x: Math.round(f.x), y: Math.round(f.y - (f.rise ? p * 18 : 0)), alpha: p > 0.7 ? (1 - p) / 0.3 : 1 };
  });
}
const fxOnly = (pet, context) => { const fx = fxFor(pet, context); return fx.length ? { rows: null, x: 0, y: 0, fx } : null; };
