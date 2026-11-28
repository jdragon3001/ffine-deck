// Pure: the seal's aquarium. In seal mode the empty keys are one body of water laid over the deck (keys
// KEY px square, GAP px apart, positions in deck pixels): pale blue at the surface, deepening gradually
// (deeper the more rows are open), soft light rays, a bright wavy surface on the top row, and a seabed
// (sand, rocks, swaying kelp) on every empty key with no empty key below it. Bubbles drift up and pop at
// the surface. The seal is drawn from smooth shapes, not pixels, so it can roll, loop and turn gracefully:
// a plump grey body with a pale belly, big eyes, whiskers, fluttering back flippers and a paddling front one.
//
// layoutSea(keys)                 the water and seabed for the empty keys ({ context, row, column }), or null
// createSeal(rand)                a seal
// stepSea(sea, seal, dt, rand)    moves bubbles, kelp and the seal on by dt ms
// pressSea / noticeSea            a press on an empty key / something happening on another key
// signature(sea, seal, context)   changes whenever what that key shows changes
// renderSeaKey(sea, seal, context) the key's 144 x 144 RGBA pixels
import { effect } from './pets.mjs';

export const KEY = 144, GAP = 29, PITCH = KEY + GAP;
const ox = k => k.column * PITCH, oy = k => k.row * PITCH;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const between = (rand, a, b) => a + rand() * (b - a);
const pick = (rand, list) => list[Math.floor(rand() * list.length) % list.length];
function seeded(text) { // a small repeatable random per key, so its rocks and kelp never move about
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

// Colours
const SURFACE = [184, 233, 255], DEEP = [38, 118, 190];
const SAND = [240, 219, 168], SAND_DEEP = [212, 185, 128], SAND_DOT = [196, 166, 112];
const ROCK = [126, 136, 146], ROCK_LIT = [170, 180, 190], ROCK_DARK = [92, 100, 110];
const KELP = [84, 168, 104], KELP_DARK = [46, 116, 72];
const SEAL = { back: [122, 139, 156], belly: [228, 235, 240], spot: [98, 114, 130], edge: [56, 68, 84], eye: [22, 28, 38],
  nose: [40, 44, 54], blush: [255, 146, 168], flipper: [104, 120, 137], muzzle: [212, 222, 230] };

// ---------------------------------------------------------------------------------------------------
// The water and seabed for a set of empty keys.

export function layoutSea(keys) {
  if (!keys.length) return null;
  const top = Math.min(...keys.map(k => k.row)), bottom = Math.max(...keys.map(k => k.row));
  const sea = {
    keys, top: top * PITCH, bottom: bottom * PITCH + KEY,
    depth: (bottom - top + 1) / 3, // three open rows reach the deepest blue
    floor: new Map(),              // context -> { rocks, kelp } for keys that are seabed
    bubbles: [], clock: 0, base: new Map(), id: keys.map(k => k.context).sort().join('|'),
  };
  for (const k of keys) {
    if (keys.some(o => o.column === k.column && o.row === k.row + 1)) continue;
    const r = seeded(k.context);
    const rocks = Array.from({ length: Math.floor(r() * 2.6) }, () => ({ x: ox(k) + between(r, 18, KEY - 18), rx: between(r, 7, 14), ry: between(r, 5, 9) }));
    const kelp = Array.from({ length: 1 + Math.floor(r() * 2.2) }, () => ({ x: ox(k) + between(r, 16, KEY - 16), h: between(r, 50, 100), phase: r() * 6.28, w: between(r, 2.6, 3.4) }));
    sea.floor.set(k.context, { rocks, kelp });
  }
  return sea;
}
const keyOf = (sea, context) => sea.keys.find(k => k.context === context);
const sandTop = (k, X) => oy(k) + KEY - 15 + Math.sin(X * 0.07) * 2 + Math.sin(X * 0.023 + 1) * 2;
const inWater = (sea, X, Y) => sea.keys.some(k => X >= ox(k) && X < ox(k) + KEY && Y >= oy(k) && Y < oy(k) + KEY);

// The still part of a key (water, light, sand, rocks), drawn once.
function base(sea, k) {
  if (sea.base.has(k.context)) return sea.base.get(k.context);
  const px = Buffer.alloc(KEY * KEY * 4);
  const floor = sea.floor.get(k.context);
  for (let y = 0; y < KEY; y++) for (let x = 0; x < KEY; x++) {
    const X = ox(k) + x, Y = oy(k) + y, i = (y * KEY + x) * 4;
    const t = clamp((Y - sea.top) / (sea.bottom - sea.top)) * Math.min(1, sea.depth);
    let c = mixc(SURFACE, DEEP, smooth(0, 1, t) * 0.92);
    // Soft diagonal light rays, fading with depth.
    const ray = Math.max(0, Math.sin((X * 0.62 + Y * 0.28) / 23)) ** 6 * (1 - t) * 0.10;
    c = mixc(c, [255, 255, 255], ray);
    // A bright, gently wavy surface along the top of the top row.
    if (k.row * PITCH === sea.top) {
      const s = 4 + Math.sin(X * 0.055) * 1.6 + Math.sin(X * 0.017 + 2) * 1.2;
      if (y < s) c = mixc(c, [235, 250, 255], 0.45);
      c = mixc(c, [255, 255, 255], clamp(1 - Math.abs(y - s) / 1.4) * 0.7);
    }
    if (floor) {
      for (const r of floor.rocks) { // rocks bedded in the sand, lit from above left
        const cy = oy(k) + KEY - 12, d = Math.hypot((X - r.x) / r.rx, (Y - cy) / r.ry);
        if (d < 1) {
          const lit = clamp(((r.x - X) / r.rx + (cy - Y) / r.ry) * 0.5 + 0.35);
          c = mixc(c, mixc(ROCK_DARK, ROCK_LIT, lit), clamp((1 - d) * r.ry));
        }
      }
      const st = sandTop(k, X);
      if (Y > st - 1) {
        const a = clamp(Y - st + 1);
        let sc = mixc(SAND, SAND_DEEP, clamp((Y - st) / 15));
        if (((X * 73856093) ^ (Y * 19349663)) % 23 === 0) sc = SAND_DOT; // speckles
        c = mixc(c, sc, a);
      }
    }
    px.set([Math.round(c[0]), Math.round(c[1]), Math.round(c[2]), 255], i);
  }
  sea.base.set(k.context, px);
  return px;
}

// ---------------------------------------------------------------------------------------------------
// The seal: position (deck pixels, its middle), velocity, and how it is turned.

export function createSeal(rand = Math.random) {
  return { x: null, y: null, vx: 0, vy: 0, turn: 1, pitch: 0, roll: 0, phase: 0, mode: 'cruise', target: null, plan: [],
    t: 0, next: between(rand, 2e3, 5e3), blink: 0, blinkIn: 3000, quiet: 0, breath: between(rand, 6e3, 12e3), fx: [], speed: 42 };
}

const keyAt = (sea, X, Y) => sea.keys.find(k => X >= ox(k) - GAP / 2 && X < ox(k) + KEY + GAP / 2 && Y >= oy(k) - GAP / 2 && Y < oy(k) + KEY + GAP / 2);
const spotIn = (k, rand, m = 34) => ({ x: ox(k) + between(rand, m, KEY - m), y: oy(k) + between(rand, m - 6, KEY - m - 10) });
const restSpot = (sea, k, rand) => ({ x: ox(k) + between(rand, 36, KEY - 36), y: sandTop(k, ox(k) + KEY / 2) - 11 });

function bubble(sea, X, Y, r, rand, rise = between(rand, 18, 30)) {
  sea.bubbles.push({ x: X, y: Y, r, rise, wob: rand() * 6.28, age: 0 });
}
function say(seal, name, life = 1500) { seal.fx.push({ name, age: 0, life }); }

// A plan is a list of steps: { go: {x, y}, speed } swims there; { trick, ms } does a trick in place;
// { hold, ms } stays put (resting or looking); { face: x } turns towards x.
function plan(seal, steps) { seal.plan = steps; seal.step = null; seal.mode = 'plan'; seal.t = 0; }

function choose(sea, seal, rand) {
  const here = keyAt(sea, seal.x, seal.y) ?? sea.keys[0];
  const floors = sea.keys.filter(k => sea.floor.has(k.context));
  const topRow = sea.keys.filter(k => k.row * PITCH === sea.top);
  const r = rand();
  if (r < 0.32) plan(seal, [{ go: spotIn(pick(rand, sea.keys), rand), speed: between(rand, 36, 56) }]);
  else if (r < 0.42) plan(seal, [{ trick: 'roll', ms: 950 }]);
  else if (r < 0.56) plan(seal, [{ trick: 'loop', ms: 1300 }]);
  else if (r < 0.62) plan(seal, [{ trick: 'spiral', ms: 1500 }]);
  else if (r < 0.70 && floors.length) { // a dive to the seabed, then glide back up
    const k = pick(rand, floors);
    plan(seal, [{ go: restSpot(sea, k, rand), speed: 95 }, { go: spotIn(k, rand), speed: 40 }]);
  } else if (r < 0.78 && topRow.length) { // up to breathe at the surface
    const k = pick(rand, topRow);
    plan(seal, [{ go: { x: ox(k) + between(rand, 36, KEY - 36), y: oy(k) + 24 }, speed: 55 }, { trick: 'breathe', ms: 1400 }]);
  } else if (r < 0.90 && floors.length) { // a rest on the sand
    const k = pick(rand, floors);
    plan(seal, [{ go: restSpot(sea, k, rand), speed: 32 }, { hold: 'rest', ms: between(rand, 5e3, 10e3) }]);
  } else if (sea.bubbles.length) { // chase a bubble and pop it with its nose
    plan(seal, [{ chase: sea.bubbles[Math.floor(rand() * sea.bubbles.length)], speed: 70, ms: 3500 }]);
  } else plan(seal, [{ trick: 'roll', ms: 950 }]);
  void here;
}

// Swim towards (x, y): steer the velocity round gently, slowing to arrive.
function swim(seal, to, speed, dt) {
  const dx = to.x - seal.x, dy = to.y - seal.y, d = Math.hypot(dx, dy);
  const want = Math.min(speed, d * 1.6 + 6);
  // Far off it weaves in gentle S-curves rather than a straight line; close in it heads straight there.
  const weave = Math.sin(seal.t / 650) * 0.45 * smooth(25, 90, d);
  const ux = d > 0 ? dx / d : 0, uy = d > 0 ? dy / d : 0;
  const dvx = (ux * Math.cos(weave) - uy * Math.sin(weave)) * want, dvy = (ux * Math.sin(weave) + uy * Math.cos(weave)) * want;
  const k = Math.min(1, dt / 1000 * 2.6);
  seal.vx += (dvx - seal.vx) * k; seal.vy += (dvy - seal.vy) * k;
  seal.x += seal.vx * dt / 1000; seal.y += seal.vy * dt / 1000;
  return d < 5;
}

export function stepSea(sea, seal, dt, rand = Math.random) {
  if (!sea) return;
  sea.clock += dt;
  // Bubbles: now and then from the seabed (kelp tips and rocks); each rises with a wobble and pops at the surface.
  if (rand() < dt / 2600) {
    const floors = [...sea.floor.entries()];
    if (floors.length) {
      const [context, f] = pick(rand, floors), k = keyOf(sea, context);
      const from = f.kelp.length && rand() < 0.6 ? pick(rand, f.kelp) : null;
      bubble(sea, from ? from.x : ox(k) + between(rand, 20, KEY - 20), from ? oy(k) + KEY - 14 - from.h * between(rand, 0.4, 1) : oy(k) + KEY - 16, between(rand, 2, 4.2), rand);
    }
  }
  for (const b of sea.bubbles) { b.age += dt; b.y -= b.rise * dt / 1000; b.x += Math.sin(b.age / 260 + b.wob) * 0.12 * dt / 16; }
  sea.bubbles = sea.bubbles.filter(b => {
    if (b.y - b.r > sea.top + 3 && !b.popped) return true;
    if (!b.popped) { b.popped = true; b.age = 0; b.y = Math.max(b.y, sea.top + 4); }
    return b.age < 260; // the pop: a little ring that spreads and fades
  });
  if (seal) stepSeal(sea, seal, dt, rand);
}

function stepSeal(sea, seal, dt, rand) {
  if (seal.x == null || !keyAt(sea, seal.x, seal.y)) { // first time, or its water dried up under it: appear in a key
    const k = pick(rand, sea.keys);
    Object.assign(seal, spotIn(k, rand), { vx: 0, vy: 0, mode: 'cruise', plan: [], step: null });
    for (let i = 0; i < 4; i++) bubble(sea, seal.x + between(rand, -14, 14), seal.y + between(rand, -8, 8), between(rand, 1.5, 3), rand);
  }
  seal.t += dt; seal.quiet += dt;
  for (const f of seal.fx) f.age += dt;
  seal.fx = seal.fx.filter(f => f.age < f.life);
  seal.blink = Math.max(0, seal.blink - dt);
  if ((seal.blinkIn -= dt) <= 0) { seal.blink = 140; seal.blinkIn = between(rand, 2500, 6000); }

  const speed = Math.hypot(seal.vx, seal.vy);
  let rolling = false, looping = false;

  if (seal.mode === 'sleep') {
    seal.vx *= 0.95; seal.vy *= 0.95;
    seal.y += Math.sin(seal.t / 900) * 0.04 * dt / 16; // floating, belly up
    seal.roll += (Math.PI - seal.roll) * Math.min(1, dt / 900);
    if (seal.t % 2400 < dt) say(seal, 'z', 2200);
  } else if (seal.mode === 'plan') {
    if (!seal.step) { seal.step = seal.plan.shift() ?? null; seal.stepT = 0; if (seal.step?.trick === 'loop' || seal.step?.trick === 'spiral') seal.loopFrom = { x: seal.x, y: seal.y, dir: Math.sign(seal.turn) || 1 }; }
    const s = seal.step;
    if (!s) { seal.mode = 'cruise'; seal.next = between(rand, 2500, 6000); }
    else {
      seal.stepT += dt;
      let done = false;
      if (s.go) {
        done = swim(seal, s.go, s.speed, dt);
        // Now and then a little loop-de-loop on the way, then on it goes.
        if (!done && s.speed < 90 && Math.hypot(s.go.x - seal.x, s.go.y - seal.y) > 70 && rand() < dt / 9000 && seal.y - sea.top > 70) {
          seal.plan.unshift({ trick: 'loop', ms: 1100, small: true }, s);
          seal.step = null;
          return;
        }
      }
      else if (s.chase) {
        const b = s.chase;
        done = swim(seal, { x: b.x - Math.sign(seal.turn) * 30, y: b.y }, s.speed, dt) || b.popped || seal.stepT > s.ms;
        if (!b.popped && Math.hypot(b.x - (seal.x + Math.sign(seal.turn) * 34), b.y - seal.y) < 8) { b.popped = true; b.age = 0; done = true; }
      } else if (s.hold) {
        seal.vx *= 0.9; seal.vy *= 0.9;
        if (s.hold === 'rest') seal.y += Math.sin(seal.t / 700) * 0.02 * dt / 16;
        if (s.face != null && Math.sign(s.face - seal.x) !== Math.sign(seal.turn)) seal.vx = Math.sign(s.face - seal.x) * 4;
        done = seal.stepT >= s.ms;
      } else if (s.trick === 'roll' || s.trick === 'twirl') {
        rolling = true;
        const p = clamp(seal.stepT / s.ms);
        seal.roll = Math.PI * 2 * smooth(0, 1, p);
        seal.vx += (Math.sign(seal.turn) * 30 - seal.vx) * 0.05; seal.vy *= 0.9;
        seal.x += seal.vx * dt / 1000; seal.y += seal.vy * dt / 1000;
        done = p >= 1;
        if (done) seal.roll = 0;
      } else if (s.trick === 'loop' || s.trick === 'spiral') {
        // A forward loop: round a circle above (or below, near the surface) while the body turns with it;
        // the spiral twists all the way round as it goes.
        looping = true;
        const p = clamp(seal.stepT / s.ms), a = Math.PI * 2 * smooth(0, 1, p), R = s.small ? 18 : 24, f = seal.loopFrom;
        if (s.trick === 'spiral') { rolling = true; seal.roll = Math.PI * 2 * smooth(0.1, 0.9, p); }
        const up = f.y - sea.top > 2 * R + 20 ? -1 : 1;
        seal.x = f.x + f.dir * Math.sin(a) * R + f.dir * p * 30;
        seal.y = f.y + up * (1 - Math.cos(a)) * R;
        seal.vx = f.dir * (Math.cos(a) * R * 4 + 30); seal.vy = up * Math.sin(a) * R * 4;
        seal.loopAngle = up < 0 ? -a : a;
        if (seal.stepT % 300 < dt) bubble(sea, seal.x - f.dir * 20, seal.y, between(rand, 1.5, 2.5), rand);
        done = p >= 1;
      } else if (s.trick === 'breathe') {
        seal.vx *= 0.9; seal.vy = (sea.top + 22 - seal.y) * 2;
        seal.y += seal.vy * dt / 1000;
        if (seal.stepT > 500 && !s.puffed) { s.puffed = true; for (let i = 0; i < 5; i++) bubble(sea, seal.x + Math.sign(seal.turn) * 30 + between(rand, -4, 4), seal.y - 6, between(rand, 1.5, 3.5), rand, between(rand, 30, 50)); }
        done = seal.stepT >= s.ms;
      }
      if (done) seal.step = null;
    }
  } else { // cruising: drift on, then choose what next
    seal.vx *= 0.985; seal.vy *= 0.985;
    seal.x += seal.vx * dt / 1000; seal.y += seal.vy * dt / 1000;
    if ((seal.next -= dt) <= 0) choose(sea, seal, rand);
    if (seal.quiet > 4 * 60e3) { seal.mode = 'sleep'; seal.t = 0; }
  }

  // Stay in the water: a key's edge pushes back gently (it can swim behind keys with sessions on them,
  // but the water spans from the top row's surface to the bottom of the deepest open row).
  if (seal.y < sea.top + 18) { seal.y = sea.top + 18; seal.vy = Math.max(0, seal.vy); }
  if (seal.y > sea.bottom - 18) { seal.y = sea.bottom - 18; seal.vy = Math.min(0, seal.vy); }

  // Turning round, the way a seal does: up and over in a half loop with a half twist (down and under
  // near the surface), coming out upright and facing the other way.
  const dir = Math.sign(seal.turn) || 1;
  if (!seal.uturn && !looping && !rolling && seal.mode !== 'sleep' && seal.vx * dir < -8) {
    seal.uturn = { t: 0, from: dir, sense: seal.y - sea.top > 60 ? -1 : 1, ms: 760 };
  }
  if (seal.uturn) {
    const u = seal.uturn;
    u.t += dt;
    const p = smooth(0, 1, u.t / u.ms);
    seal.turn = u.from;
    seal.pitch = u.sense * Math.PI * p;
    seal.roll = Math.PI * smooth(0.15, 0.85, u.t / u.ms);
    seal.y += u.sense * Math.sin(Math.PI * clamp(u.t / u.ms)) * 0.9 * dt / 16;
    if (u.t >= u.ms) { seal.turn = -u.from; seal.pitch = 0; seal.roll = 0; seal.uturn = null; }
  }
  // Nose follows its path up and down (a loop sets it directly).
  const pitchWant = looping ? seal.loopAngle : speed > 8 && seal.mode !== 'sleep' ? clamp(Math.atan2(seal.vy, Math.abs(seal.vx) + 4) * 0.85, -1.1, 1.1) : 0;
  if (!seal.uturn) seal.pitch += (pitchWant - seal.pitch) * (looping ? 1 : Math.min(1, dt / 220));
  if (!rolling && !seal.uturn && seal.mode !== 'sleep') seal.roll *= Math.max(0, 1 - dt / 300);
  // Flippers: faster when it is swimming fast.
  seal.phase += dt * (0.0045 + speed * 0.00016);
  // An occasional breath out while swimming.
  if ((seal.breath -= dt) <= 0) { seal.breath = between(rand, 6e3, 12e3); bubble(sea, seal.x + Math.sign(seal.turn) * 32, seal.y - 2, 2.2, rand); }
}

// A press on an empty key: on the seal's key a happy twirl with a heart; elsewhere it swims there fast.
export function pressSea(sea, seal, context, rand = Math.random) {
  if (!sea || !seal || seal.x == null) return;
  const k = keyOf(sea, context);
  if (!k) return;
  seal.quiet = 0;
  if (seal.mode === 'sleep') seal.roll = 0;
  const here = keyAt(sea, seal.x, seal.y);
  const twirl = [{ trick: 'twirl', ms: 900 }, { hold: 'look', ms: 900 }];
  if (here === k) { say(seal, 'heart', 1600); plan(seal, twirl); return; }
  plan(seal, [{ go: { x: ox(k) + KEY / 2, y: oy(k) + KEY / 2 - 6 }, speed: 120 }, ...twirl]);
  seal.fx.push({ name: 'heart', age: -900, life: 2500 });
}

// Something happened on another key: it swims to the empty key beside it (or as close as it can get),
// faces it, and shows a "?", a sparkle (a session finished) or a "!" (one needs you).
export function noticeSea(sea, seal, all, context, kind = 'look') {
  if (!sea || !seal || seal.x == null) return;
  const target = all.find(k => k.context === context);
  if (!target || keyOf(sea, context)) return;
  if (kind === 'look' && seal.lastLook && seal.t - seal.lastLook < 1500) return;
  seal.lastLook = seal.t; seal.quiet = 0;
  if (seal.mode === 'sleep') seal.roll = 0;
  const near = [...sea.keys].sort((a, b) => Math.hypot(a.row - target.row, a.column - target.column) - Math.hypot(b.row - target.row, b.column - target.column))[0];
  const cx = ox(target) + KEY / 2, side = cx > ox(near) + KEY / 2 ? 1 : cx < ox(near) + KEY / 2 ? -1 : 0;
  const go = { x: ox(near) + KEY / 2 + side * 26, y: oy(near) + KEY / 2 + clamp(oy(target) - oy(near), -1, 1) * 22 };
  say(seal, kind === 'done' ? 'sparkle' : kind === 'blocked' ? 'bang' : 'question', 2600);
  plan(seal, [{ go, speed: 85 }, { hold: 'look', face: cx, ms: 1500 }, ...(kind === 'done' ? [{ trick: 'twirl', ms: 900 }] : [])]);
}

// ---------------------------------------------------------------------------------------------------
// What changes on a key from moment to moment, so it is only redrawn when needed.

export function signature(sea, seal, context) {
  const k = keyOf(sea, context);
  if (!k) return '';
  const parts = [sea.id];
  const f = sea.floor.get(context);
  if (f?.kelp.length) parts.push(Math.floor(sea.clock / 120)); // kelp sways at about 8 frames a second
  for (const b of sea.bubbles) if (b.x > ox(k) - 8 && b.x < ox(k) + KEY + 8 && b.y > oy(k) - 8 && b.y < oy(k) + KEY + 8) parts.push(`${Math.round(b.x)},${Math.round(b.y)},${b.popped ? Math.round(b.age / 40) : ''}`);
  if (seal?.x != null && seal.x > ox(k) - 60 && seal.x < ox(k) + KEY + 60 && seal.y > oy(k) - 60 && seal.y < oy(k) + KEY + 60) {
    parts.push(seal.x.toFixed(0), seal.y.toFixed(0), seal.turn.toFixed(2), seal.pitch.toFixed(2), seal.roll.toFixed(2), (seal.phase % 6.283).toFixed(1), seal.blink > 0 ? 'b' : '', seal.mode,
      seal.fx.map(x => `${x.name}${Math.round(x.age / 60)}`).join());
  }
  return parts.join(';');
}

// ---------------------------------------------------------------------------------------------------
// Drawing.

const sdEllipse = (x, y, rx, ry) => (Math.hypot(x / rx, y / ry) - 1) * Math.min(rx, ry);
const smin = (a, b, k) => { const h = clamp(0.5 + 0.5 * (b - a) / k); return mix(b, a, h) - k * h * (1 - h); };
const rot = (x, y, a) => [x * Math.cos(a) + y * Math.sin(a), -x * Math.sin(a) + y * Math.cos(a)];
function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, t = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy));
  return Math.hypot(px - ax - vx * t, py - ay - vy * t);
}

// The seal in its own frame: nose towards +u, belly towards +v, its middle at the origin. Returns the
// colour and coverage there, or null.
function sealAt(u, v, s) {
  const flutter = Math.sin(s.phase), paddle = Math.sin(s.phase * 0.5);
  // The body flexes in a wave that grows towards the tail.
  v += Math.sin(s.phase - u * 0.1) * s.bend * smooth(4, -34, u);
  // A plump body, a big round head with a short muzzle, tapering to the hips.
  const body = sdEllipse(u, v - 1, 20, 13);
  const head = Math.hypot(u - 17, v + 3) - 12.5;
  const muzzle = sdEllipse(u - 27, v - 1, 5.5, 4.2);
  const hips = sdEllipse(u + 18, v - 2, 12, 7);
  let shape = smin(smin(smin(body, head, 6), muzzle, 3.5), hips, 7);
  // Back flippers: a pair trailing close behind, each widening to its tip, fluttering together.
  const spread = 0.16 + flutter * 0.22;
  for (const sgn of [1, -1]) {
    const [fu, fv] = rot(u + 30, v - 2.5, sgn * spread);
    shape = smin(shape, sdEllipse(fu + 5, fv, 7.5, 2.6 + clamp((-fu - 2) / 8) * 1.4), 2.2);
  }
  // The front flipper, under the chest, paddling slowly.
  const front = (() => { const [fu, fv] = rot(u - 4, v - 9.5, 1.0 + paddle * 0.42); return sdEllipse(fu, fv - 4, 3.3, 7.8); })();
  const cover = clamp(0.5 - shape), frontCover = clamp(0.5 - front);
  if (cover <= 0 && frontCover <= 0) return null;
  // Colour: a soft grey back, pale belly and muzzle, a few faint spots, rosy cheeks.
  let c = mixc(SEAL.back, SEAL.belly, smooth(-4, 10, v));
  for (const [su, sv, r] of [[-3, -8, 1.8], [7, -10, 1.3], [-12, -5, 1.6], [-20, -2, 1.2]]) c = mixc(c, SEAL.spot, clamp(r + 0.5 - Math.hypot(u - su, v - sv)) * 0.5);
  c = mixc(c, SEAL.muzzle, clamp(1 - sdEllipse(u - 27.5, v - 1.5, 5, 3.6) / 1.5) * 0.7);
  c = mixc(c, SEAL.blush, clamp(3.2 - Math.hypot(u - 20.5, v - 2)) * 0.42);
  // An outline just inside the edge.
  c = mixc(c, SEAL.edge, clamp(1 - Math.abs(shape + 0.9) / 0.9) * 0.55);
  // Big eye with two sparkles (or closed in a blink), nose, a little "w" mouth, whiskers.
  const eye = s.blink ? sdEllipse(u - 21, v + 5, 3.2, 0.6) : Math.hypot(u - 21, v + 5) - 3.3;
  c = mixc(c, SEAL.eye, clamp(0.5 - eye));
  if (!s.blink) {
    c = mixc(c, [255, 255, 255], clamp(1.1 - Math.hypot(u - 22.3, v + 6.3)));
    c = mixc(c, [255, 255, 255], clamp(0.6 - Math.hypot(u - 20, v + 3.7)) * 0.8);
  }
  c = mixc(c, SEAL.nose, clamp(0.5 - sdEllipse(u - 31.6, v + 0.6, 2.1, 1.5)));
  const mouth = Math.min(segDist(u, v, 29.6, 2.6, 31, 3.6), segDist(u, v, 31, 3.6, 32.3, 2.6));
  c = mixc(c, SEAL.edge, clamp(0.6 - mouth) * 0.75);
  for (const [ex, ey] of [[37, -0.8], [37.5, 2.6], [36, 5.8]]) c = mixc(c, SEAL.edge, clamp(0.6 - segDist(u, v, 29, 1.5, ex, ey)) * 0.45);
  let alpha = cover;
  if (frontCover > 0) { // the front flipper sits over the body
    const fc = mixc(SEAL.flipper, SEAL.edge, clamp(1 - Math.abs(front + 0.8) / 0.8) * 0.5);
    c = mixc(c, fc, frontCover);
    alpha = Math.max(alpha, frontCover);
  }
  return { c, a: alpha };
}

// Kelp: wide ribbons from the sand up, rippling in a wave that travels up from the base and grows towards
// the tip, twisting as they go (the lighter front, then the darker back, turns to face you).
const RIBBON = [104, 190, 118], RIBBON_BACK = [56, 132, 82], RIBBON_EDGE = [38, 100, 64];
function drawKelp(px, k, strand, clock) {
  const baseY = oy(k) + KEY - 13, h = strand.h, tipY = baseY - h;
  const centre = s => strand.x + Math.sin(clock / 1100 + strand.phase - s * 3.1) * 9 * s ** 1.25 + Math.sin(clock / 1700 + strand.phase * 1.7 - s * 5) * 2.2 * s;
  const twist = s => Math.cos(clock / 1300 + strand.phase - s * 4.2);
  for (let y = Math.max(0, Math.floor(tipY - 2 - oy(k))); y < Math.min(KEY, Math.ceil(baseY - oy(k)) + 1); y++) {
    const Y = oy(k) + y + 0.5, s = clamp((baseY - Y) / h), cx = centre(s), tw = twist(s);
    const half = strand.w * 1.9 * (1 - 0.3 * s) * (0.42 + 0.58 * Math.abs(tw)) * smooth(1.02, 0.86, s);
    for (let x = Math.max(0, Math.floor(cx - half - 2 - ox(k))); x < Math.min(KEY, Math.ceil(cx + half + 2 - ox(k))); x++) {
      const X = ox(k) + x + 0.5, d = Math.abs(X - cx) - half, a = clamp(0.5 - d);
      if (a <= 0) continue;
      let col = mixc(RIBBON_BACK, RIBBON, (tw + 1) / 2);
      col = mixc(col, [190, 238, 190], (1 - Math.abs(X - cx) / Math.max(half, 0.5)) ** 2 * 0.22 * Math.max(0, tw));
      col = mixc(col, RIBBON_EDGE, clamp(1 + d / 1.2) * 0.5);
      const i = (y * KEY + x) * 4;
      for (let j = 0; j < 3; j++) px[i + j] = Math.round(px[i + j] * (1 - a) + col[j] * a);
    }
  }
}

function drawBubble(px, k, b) {
  const cx = b.x - ox(k), cy = b.y - oy(k);
  const R = b.popped ? b.r + b.age / 30 : b.r, fade = b.popped ? 1 - b.age / 260 : 1;
  for (let y = Math.max(0, Math.floor(cy - R - 2)); y < Math.min(KEY, Math.ceil(cy + R + 2)); y++) {
    for (let x = Math.max(0, Math.floor(cx - R - 2)); x < Math.min(KEY, Math.ceil(cx + R + 2)); x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy), i = (y * KEY + x) * 4;
      const rim = clamp(1 - Math.abs(d - R) / 0.9) * 0.75 * fade;
      const fill = b.popped ? 0 : clamp(R - d) * 0.18;
      const glint = b.popped ? 0 : clamp(1 - Math.hypot(x + 0.5 - (cx - R * 0.4), y + 0.5 - (cy - R * 0.4)) / Math.max(0.8, R * 0.35));
      const a = Math.max(rim, fill, glint * 0.9);
      if (a <= 0) continue;
      const col = glint > rim ? [255, 255, 255] : [225, 246, 255];
      for (let j = 0; j < 3; j++) px[i + j] = Math.round(px[i + j] * (1 - a) + col[j] * a);
    }
  }
}

function drawSeal(px, k, seal, sea) {
  const cx = seal.x - ox(k), cy = seal.y - oy(k);
  if (cx < -60 || cx > KEY + 60 || cy < -60 || cy > KEY + 60) return;
  const dir = seal.turn >= 0 ? 1 : -1;
  const heading = dir > 0 ? seal.pitch : Math.PI - seal.pitch;
  const squash = Math.max(0.34, Math.abs(seal.turn)), rollC = Math.cos(seal.roll);
  const thin = Math.sign(rollC || 1) * Math.max(0.5, Math.abs(rollC)); // never thinner than half, even side-on mid-roll
  const speed = Math.hypot(seal.vx, seal.vy);
  const s = { phase: seal.phase, blink: seal.blink > 0 || seal.mode === 'sleep', bend: 1.2 + Math.min(2.4, speed / 30) };
  // Depth tints the seal a touch, so it sits in the water.
  const tDepth = clamp((seal.y - sea.top) / (sea.bottom - sea.top)) * Math.min(1, sea.depth);
  const tint = mixc(SURFACE, DEEP, tDepth);
  for (let y = Math.max(0, Math.floor(cy - 52)); y < Math.min(KEY, Math.ceil(cy + 52)); y++) {
    for (let x = Math.max(0, Math.floor(cx - 52)); x < Math.min(KEY, Math.ceil(cx + 52)); x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      let u = dx * Math.cos(heading) + dy * Math.sin(heading), v = -dx * Math.sin(heading) + dy * Math.cos(heading);
      if (dir < 0) v = -v; // facing left, its belly stays down
      u /= squash; v /= thin;
      if ((u - 1) * (u - 1) / 2025 + v * v / 484 > 1) continue; // well outside it (nose to tail flippers, ±22 high)
      const hit = sealAt(u, v, s);
      if (!hit) continue;
      const i = (y * KEY + x) * 4, col = mixc(hit.c, tint, 0.12);
      for (let j = 0; j < 3; j++) px[i + j] = Math.round(px[i + j] * (1 - hit.a) + col[j] * hit.a);
    }
  }
}

function drawEffects(px, k, seal) {
  for (const f of seal.fx) {
    if (f.age < 0) continue;
    const p = f.age / f.life, rows = effect(f.name), S = 3;
    const X = seal.x + (seal.turn >= 0 ? 8 : -24) - ox(k), Y = seal.y - 34 - p * 16 - oy(k), alpha = p > 0.7 ? (1 - p) / 0.3 : 1;
    rows.forEach((row, ry) => row.forEach((c, rx) => {
      if (!c) return;
      for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) {
        const x = Math.round(X + rx * S + dx), y = Math.round(Y + ry * S + dy);
        if (x < 0 || y < 0 || x >= KEY || y >= KEY) continue;
        const i = (y * KEY + x) * 4;
        for (let j = 0; j < 3; j++) px[i + j] = Math.round(px[i + j] * (1 - alpha) + c[j] * alpha);
      }
    }));
  }
}

// The key's pixels: its still water and seabed, then kelp, bubbles and the seal, with rounded corners.
export function renderSeaKey(sea, seal, context) {
  const k = keyOf(sea, context);
  const px = Buffer.from(base(sea, k));
  const f = sea.floor.get(context);
  if (f) for (const strand of f.kelp) drawKelp(px, k, strand, sea.clock);
  for (const b of sea.bubbles) drawBubble(px, k, b);
  if (seal?.x != null) { drawSeal(px, k, seal, sea); drawEffects(px, k, seal); }
  for (const [x0, y0] of [[0, 0], [KEY - 20, 0], [0, KEY - 20], [KEY - 20, KEY - 20]]) { // the key's rounded corners
    for (let y = y0; y < y0 + 20; y++) for (let x = x0; x < x0 + 20; x++) {
      const qx = Math.min(x + 0.5, KEY - x - 0.5), qy = Math.min(y + 0.5, KEY - y - 0.5);
      px[(y * KEY + x) * 4 + 3] = Math.round(clamp(20.5 - Math.hypot(20 - qx, 20 - qy)) * 255);
    }
  }
  return px;
}
