// Pure: the seal's aquarium. In seal mode the empty keys are one body of water laid over the deck (keys
// KEY px square, GAP px apart, positions in deck pixels): pale blue at the surface, deepening gradually
// (deeper the more rows are open), soft light rays, a bright wavy surface on the top row, and a seabed
// (sand, rocks, swaying kelp) on every empty key with no empty key below it. Bubbles drift up and pop at
// the surface. All of it is pixel art like the other pets, in cells of CELL px with flat colours and dark
// outlines. The seal is a 3D shape looked up once per cell, so it can still roll, loop and turn.
//
// layoutSea(keys, water)          the water and seabed for the empty keys ({ context, row, column }), or null;
//                                 with `water` false the seal swims over the plain keys: no water, seabed or bubbles
// createSeal(rand)                a seal
// stepSea(sea, seal, dt, rand)    moves bubbles, kelp and the seal on by dt ms
// pressSea / noticeSea            a press on an empty key / something happening on another key
// signature(sea, seal, context)   changes whenever what that key shows changes
// renderSeaKey(sea, seal, context, bg) the key's 144 x 144 RGBA pixels (`bg`: a plain key's own [r, g, b])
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
const PLAIN = [14, 14, 17]; // an empty key without water
export const CELL = 3, CELLS = KEY / CELL;
const SURFACE = [178, 230, 252], DEEP = [38, 112, 184], WATER_STEPS = 9;
const FOAM = [255, 255, 255], FOAM_SOFT = [222, 246, 255];
const SAND = [240, 217, 160], SAND_LIT = [253, 238, 196], SAND_DEEP = [219, 189, 128];
const ROCK = [134, 144, 158], ROCK_LIT = [176, 186, 198], ROCK_EDGE = [62, 70, 88];
const KELP = [86, 178, 102], KELP_LIT = [146, 216, 130], KELP_EDGE = [28, 84, 66];
const SEAL = { lit: [176, 192, 208], back: [138, 156, 176], shade: [106, 123, 145], belly: [240, 244, 247], bellyShade: [204, 215, 226],
  flipper: [92, 108, 130], edge: [38, 46, 64], eye: [24, 26, 38], blush: [255, 158, 176] };

// One cell of a key, in its own columns and rows.
function dot(px, cx, cy, c) {
  if (cx < 0 || cy < 0 || cx >= CELLS || cy >= CELLS) return;
  for (let y = cy * CELL; y < (cy + 1) * CELL; y++) for (let x = cx * CELL; x < (cx + 1) * CELL; x++) px.set([c[0], c[1], c[2], 255], (y * KEY + x) * 4);
}
const cellOf = v => Math.floor(v / CELL);

// ---------------------------------------------------------------------------------------------------
// The water and seabed for a set of empty keys.

export function layoutSea(keys, water = true) {
  if (!keys.length) return null;
  const top = Math.min(...keys.map(k => k.row)), bottom = Math.max(...keys.map(k => k.row));
  const sea = {
    keys, water, top: top * PITCH, bottom: bottom * PITCH + KEY,
    depth: (bottom - top + 1) / 3, // three open rows reach the deepest blue
    floor: new Map(),              // context -> { rocks, kelp } for keys that are seabed
    bubbles: [], clock: 0, base: new Map(), id: keys.map(k => k.context).sort().join('|'),
  };
  if (water) for (const k of keys) {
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
  const px = new Uint8Array(KEY * KEY * 4);
  for (let cy = 0; cy < CELLS; cy++) for (let cx = 0; cx < CELLS; cx++) {
    const X = ox(k) + (cx + 0.5) * CELL, Y = oy(k) + (cy + 0.5) * CELL;
    // Bands of blue, each dotting into the next.
    const at = clamp((Y - sea.top) / (sea.bottom - sea.top)) * Math.min(1, sea.depth) * WATER_STEPS, part = at % 1;
    let step = Math.floor(at);
    if (part > 0.86 && (cx + cy) % 2 === 0) step++;
    if (at < WATER_STEPS * 0.45 && Math.sin((X * 0.62 + Y * 0.28) / 23) > 0.94) step -= 0.6; // slanting light
    let c = mixc(SURFACE, DEEP, clamp(step / WATER_STEPS));
    if (k.row * PITCH === sea.top) { // the wavy surface
      const s = 1 + Math.round(1 + Math.sin(X * 0.075) * 0.9 + Math.sin(X * 0.031 + 2) * 0.6);
      if (cy < s) c = FOAM_SOFT;
      if (cy === s) c = FOAM;
    }
    dot(px, cx, cy, c.map(Math.round));
  }
  const floor = sea.floor.get(k.context);
  if (floor) {
    for (const r of floor.rocks) {
      const inside = (cx, cy) => Math.hypot((ox(k) + (cx + 0.5) * CELL - r.x) / r.rx, ((cy + 0.5) * CELL - (KEY - 19)) / r.ry) < 1;
      for (let cy = CELLS - 14; cy < CELLS; cy++) for (let cx = 0; cx < CELLS; cx++) {
        if (inside(cx, cy)) dot(px, cx, cy, !inside(cx - 1, cy - 2) ? ROCK_LIT : ROCK);
        else if (inside(cx - 1, cy) || inside(cx + 1, cy) || inside(cx, cy + 1)) dot(px, cx, cy, ROCK_EDGE);
      }
    }
    for (let cx = 0; cx < CELLS; cx++) {
      const top = cellOf(sandTop(k, ox(k) + (cx + 0.5) * CELL) - oy(k));
      for (let cy = top; cy < CELLS; cy++) {
        const speck = (((ox(k) / CELL | 0) + cx) * 7 + cy * 13) % 19 === 0;
        dot(px, cx, cy, cy === top ? SAND_LIT : speck || cy >= CELLS - 1 ? SAND_DEEP : SAND);
      }
    }
  }
  sea.base.set(k.context, px);
  return px;
}

// ---------------------------------------------------------------------------------------------------
// The seal swims like a real swimmer, with momentum: a heading (the screen angle it travels at), a speed
// and a turn rate that eases towards where it wants to go, so its path always curves smoothly. A loop or
// spiral swells its turn rate and lets it fade again, so it flows in and out. It bends away from the
// surface, the seabed and the sides before it reaches them, and may swim behind keys with sessions on
// them (out of sight there). Moving, it turns round in a wide arc; nearly still, it turns on the spot
// towards you. Its body is drawn in 3D from `face` (which way it looks), `yaw` (turning round), the pitch
// of its heading and its roll.

export function createSeal(rand = Math.random) {
  return { x: null, y: null, h: 0, sp: 0, w: 0, face: 1, yaw: 0, pitch: 0, roll: 0, trickRoll: 0, phase: 0,
    mode: 'cruise', plan: [], step: null, t: 0, next: between(rand, 2e3, 5e3), blink: 0, blinkIn: 3000, quiet: 0,
    breath: between(rand, 6e3, 12e3), fx: [] };
}

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const keyAt = (sea, X, Y) => sea.keys.find(k => X >= ox(k) - GAP / 2 && X < ox(k) + KEY + GAP / 2 && Y >= oy(k) - GAP / 2 && Y < oy(k) + KEY + GAP / 2);
const spotIn = (k, rand, m = 34) => ({ x: ox(k) + between(rand, m, KEY - m), y: oy(k) + between(rand, m - 6, KEY - m - 10) });
const restSpot = (sea, k, rand) => ({ x: ox(k) + between(rand, 36, KEY - 36), y: sandTop(k, ox(k) + KEY / 2) - 12 });
// Where the water is: from the surface to the deepest seabed, from the first open column to the last.
function bounds(sea) {
  const xs = sea.keys.map(ox);
  return { left: Math.min(...xs) + 24, right: Math.max(...xs) + KEY - 24, top: sea.top + 20, bottom: sea.bottom - 17 };
}

function bubble(sea, X, Y, r, rand, rise = between(rand, 18, 30)) {
  if (sea.water) sea.bubbles.push({ x: X, y: Y, r, rise, wob: rand() * 6.28, age: 0 });
}
function say(seal, name, life = 1500) { seal.fx.push({ name, age: 0, life }); }
const nose = seal => ({ x: seal.x + Math.cos(seal.h) * 32, y: seal.y + Math.sin(seal.h) * 32 });

// A plan is a list of steps: { go: {x, y}, speed } swims there; { trick, ms } a roll, loop, spiral, twirl
// or breath; { hold, ms, face } stays put (resting or looking); { chase: bubble } pops a bubble.
function plan(seal, steps) { seal.plan = steps; seal.step = null; seal.mode = 'plan'; seal.t = 0; }

function choose(sea, seal, rand) {
  const floors = sea.keys.filter(k => sea.floor.has(k.context));
  const topRow = sea.keys.filter(k => k.row * PITCH === sea.top);
  const r = rand();
  if (r < 0.30) plan(seal, [{ go: spotIn(pick(rand, sea.keys), rand), speed: between(rand, 36, 58) }]);
  else if (r < 0.40) plan(seal, [{ trick: 'roll', ms: 1000 }]);
  else if (r < 0.55) plan(seal, [{ trick: 'loop', ms: 1500 }]);
  else if (r < 0.62) plan(seal, [{ trick: 'spiral', ms: 1700 }]);
  else if (r < 0.70 && floors.length) { // a dive to the seabed, then a glide back up
    const k = pick(rand, floors);
    plan(seal, [{ go: restSpot(sea, k, rand), speed: 95 }, { go: spotIn(k, rand), speed: 40 }]);
  } else if (r < 0.78 && topRow.length) { // up to breathe at the surface
    const k = pick(rand, topRow);
    plan(seal, [{ go: { x: ox(k) + between(rand, 36, KEY - 36), y: oy(k) + 26 }, speed: 55 }, { trick: 'breathe', ms: 1500 }]);
  } else if (r < 0.90 && floors.length) { // a rest on the sand
    const k = pick(rand, floors);
    plan(seal, [{ go: restSpot(sea, k, rand), speed: 32 }, { hold: 'rest', ms: between(rand, 5e3, 10e3) }]);
  } else if (sea.bubbles.length) { // chase a bubble and pop it with its nose
    plan(seal, [{ chase: sea.bubbles[Math.floor(rand() * sea.bubbles.length)], speed: 70, ms: 3500 }]);
  } else plan(seal, [{ trick: 'roll', ms: 1000 }]);
}

// Ease the turn rate and speed towards a wanted heading and speed, bending away from the water's edges.
function steer(sea, seal, wantH, wantSp, dt) {
  const ds = dt / 1000, b = bounds(sea);
  const ahead = { x: seal.x + Math.cos(seal.h) * 36, y: seal.y + Math.sin(seal.h) * 36 };
  let px = 0, py = 0;
  if (ahead.y < b.top + 10) py += b.top + 10 - ahead.y;
  if (ahead.y > b.bottom - 10) py -= ahead.y - b.bottom + 10;
  if (ahead.x < b.left) px += b.left - ahead.x;
  if (ahead.x > b.right) px -= ahead.x - b.right;
  if (px || py) wantH += wrap(Math.atan2(py, px) - wantH) * Math.min(1, Math.hypot(px, py) / 24);
  // Nearly still and wanting to go the other way: turn round on the spot (towards you, in 3D) rather
  // than swinging its heading over the top.
  if (seal.sp < 12 && Math.abs(wrap(wantH - seal.h)) > Math.PI / 2) { seal.h = wrap(Math.PI - seal.h); seal.w = 0; }
  const diff = wrap(wantH - seal.h);
  seal.w += (clamp(diff * 3.2, -2.6, 2.6) - seal.w) * Math.min(1, ds * 5);
  seal.sp += (wantSp - seal.sp) * Math.min(1, ds * 2.2);
}

// Towards (x, y), weaving gently when far off, slowing to arrive. True when there.
function swimTo(sea, seal, to, speed, dt) {
  const dx = to.x - seal.x, dy = to.y - seal.y, d = Math.hypot(dx, dy);
  const weave = Math.sin(seal.t / 650) * 0.42 * smooth(30, 100, d);
  steer(sea, seal, Math.atan2(dy, dx) + weave, Math.min(speed, d * 1.5 + 4), dt);
  return d < 6;
}

// A raised-cosine pulse over a trick: its value integrates to 1 across the trick, starting and ending at 0,
// so a loop or roll eases in and out. fraction(p) is how much of the whole has happened by p (0..1).
const pulse = p => 1 - Math.cos(2 * Math.PI * p);
const fraction = p => p - Math.sin(2 * Math.PI * p) / (2 * Math.PI);

function stepSeal(sea, seal, dt, rand) {
  const b = bounds(sea);
  // First time, or the water it was in has gone far from it: appear in an empty key with a few bubbles.
  if (seal.x == null || seal.x < b.left - 80 || seal.x > b.right + 80 || seal.y < b.top - 80 || seal.y > b.bottom + 80) {
    const k = pick(rand, sea.keys);
    Object.assign(seal, spotIn(k, rand), { sp: 0, w: 0, mode: 'cruise', plan: [], step: null });
    for (let i = 0; i < 4; i++) bubble(sea, seal.x + between(rand, -14, 14), seal.y + between(rand, -8, 8), between(rand, 1.5, 3), rand);
  }
  const ds = dt / 1000;
  seal.t += dt; seal.quiet += dt;
  for (const f of seal.fx) f.age += dt;
  seal.fx = seal.fx.filter(f => f.age < f.life);
  seal.blink = Math.max(0, seal.blink - dt);
  if ((seal.blinkIn -= dt) <= 0) { seal.blink = 140; seal.blinkIn = between(rand, 2500, 6000); }

  let locked = false; // a loop keeps its facing all the way round
  seal.trickRoll = 0;
  if (seal.mode === 'sleep') {
    steer(sea, seal, seal.face > 0 ? 0 : Math.PI, 0, dt);
    seal.y += Math.sin(seal.t / 900) * 0.04 * dt / 16; // floating, belly up
    if (seal.t % 2400 < dt) say(seal, 'z', 2200);
  } else if (seal.mode === 'plan') {
    if (!seal.step) { seal.step = seal.plan.shift() ?? null; seal.stepT = 0; }
    const s = seal.step;
    if (!s) { seal.mode = 'cruise'; seal.next = between(rand, 2500, 6000); }
    else {
      seal.stepT += dt;
      const p = clamp(seal.stepT / (s.ms ?? 1));
      let done = false;
      if (s.go) {
        done = swimTo(sea, seal, s.go, s.speed, dt);
        // Now and then a little loop-de-loop on the way, then on it goes.
        if (!done && s.speed < 90 && Math.hypot(s.go.x - seal.x, s.go.y - seal.y) > 80 && seal.sp > 25 && rand() < dt / 8000) {
          seal.plan.unshift({ trick: 'loop', ms: 1200 }, s);
          seal.step = null;
        }
      } else if (s.chase) {
        const bb = s.chase, n = nose(seal);
        done = swimTo(sea, seal, bb, s.speed, dt) || bb.popped || seal.stepT > s.ms;
        if (!bb.popped && Math.hypot(bb.x - n.x, bb.y - n.y) < 9) { bb.popped = true; bb.age = 0; done = true; }
      } else if (s.hold) {
        const faceH = s.face != null ? (s.face >= seal.x ? 0 : Math.PI) : (seal.face > 0 ? 0 : Math.PI);
        steer(sea, seal, faceH, 0, dt);
        if (s.hold === 'rest') seal.y += Math.sin(seal.t / 700) * 0.02 * dt / 16;
        done = p >= 1;
      } else if (s.trick === 'loop' || s.trick === 'spiral') {
        // Its turn rate swells and fades through one full turn: nose up first (down near the surface).
        if (s.sign == null) s.sign = (seal.y - sea.top > 60 ? -1 : 1) * seal.face;
        locked = true;
        seal.w = s.sign * (2 * Math.PI / (s.ms / 1000)) * pulse(p);
        seal.sp += (Math.max(55, seal.sp) - seal.sp) * Math.min(1, ds * 3);
        if (s.trick === 'spiral') seal.trickRoll = 2 * Math.PI * fraction(p);
        if (seal.stepT % 280 < dt) bubble(sea, seal.x - Math.cos(seal.h) * 26, seal.y - Math.sin(seal.h) * 26, between(rand, 1.4, 2.4), rand);
        done = p >= 1;
      } else if (s.trick === 'roll' || s.trick === 'twirl') {
        steer(sea, seal, seal.h, s.trick === 'twirl' ? 18 : 34, dt);
        seal.trickRoll = 2 * Math.PI * fraction(p);
        done = p >= 1;
      } else if (s.trick === 'breathe') {
        // Nose up at the surface, a breath out (a little burst of bubbles), then on.
        steer(sea, seal, -Math.PI / 2 + (seal.face > 0 ? 0.45 : -0.45), 4, dt);
        if (p > 0.35 && !s.puffed) { s.puffed = true; const n = nose(seal); for (let i = 0; i < 5; i++) bubble(sea, n.x + between(rand, -4, 4), n.y, between(rand, 1.5, 3.5), rand, between(rand, 30, 50)); }
        done = p >= 1;
      }
      if (done && seal.step === s) seal.step = null;
    }
  } else { // cruising: glide on, slowing, then choose what next
    steer(sea, seal, seal.h + Math.sin(seal.t / 1500) * 0.3, 10, dt);
    if ((seal.next -= dt) <= 0) choose(sea, seal, rand);
    if (seal.quiet > 4 * 60e3) { seal.mode = 'sleep'; seal.t = 0; }
  }

  // Move along its heading.
  seal.h = wrap(seal.h + seal.w * ds);
  seal.x += Math.cos(seal.h) * seal.sp * ds;
  seal.y += Math.sin(seal.h) * seal.sp * ds;
  // A last soft limit, should steering not be enough: the water's surface and seabed.
  if (seal.y < sea.top + 14) seal.y += (sea.top + 14 - seal.y) * Math.min(1, ds * 8);
  if (seal.y > sea.bottom - 12) seal.y -= (seal.y - sea.bottom + 12) * Math.min(1, ds * 8);

  // Which way it looks flips as its heading passes straight up or down, where both look the same;
  // its body then turns round towards you (yaw) over half a second.
  const c = Math.cos(seal.h);
  if (!locked) { if (c > 0.08) seal.face = 1; else if (c < -0.08) seal.face = -1; }
  const yawTo = seal.face > 0 ? 0 : -Math.PI, dy = yawTo - seal.yaw;
  seal.yaw += Math.sign(dy) * Math.min(Math.abs(dy), ds * Math.PI / 0.5);
  // Pitch: its heading measured from the way it faces, kept continuous (a loop goes all the way round).
  const rel = seal.face > 0 ? seal.h : Math.PI - seal.h;
  seal.pitch += wrap(rel - seal.pitch);
  if (!locked && Math.abs(seal.pitch) > Math.PI) seal.pitch = wrap(seal.pitch);
  // Roll: it banks into turns, adds any trick, and floats belly up asleep.
  const bank = clamp(-seal.w * 0.16 * seal.face, -0.5, 0.5);
  const sleepRoll = seal.mode === 'sleep' ? Math.PI : 0;
  seal.roll += (bank + seal.trickRoll + sleepRoll - seal.roll) * (seal.trickRoll ? 1 : Math.min(1, ds * 4));
  // Flippers beat faster when it swims fast.
  seal.phase += dt * (0.0045 + seal.sp * 0.00016);
  if ((seal.breath -= dt) <= 0) { seal.breath = between(rand, 6e3, 12e3); const n = nose(seal); bubble(sea, n.x, n.y - 2, 2.2, rand); }
}

// A press on an empty key: on the seal's key a happy twirl with a heart; elsewhere it swims over fast.
export function pressSea(sea, seal, context, rand = Math.random) {
  if (!sea || !seal || seal.x == null) return;
  const k = keyOf(sea, context);
  if (!k) return;
  seal.quiet = 0;
  if (seal.mode === 'sleep') seal.mode = 'cruise';
  const twirl = [{ trick: 'twirl', ms: 1000 }, { hold: 'look', ms: 900 }];
  if (keyAt(sea, seal.x, seal.y) === k) { say(seal, 'heart', 1600); plan(seal, twirl); return; }
  plan(seal, [{ go: { x: ox(k) + KEY / 2, y: oy(k) + KEY / 2 - 6 }, speed: 115 }, ...twirl]);
  seal.fx.push({ name: 'heart', age: -900, life: 2500 });
}

// Something happened on another key: it swims to the empty key beside it (or as near as it can), faces it,
// and shows a "?", a sparkle (a session finished) or a "!" (one needs you).
export function noticeSea(sea, seal, all, context, kind = 'look') {
  if (!sea || !seal || seal.x == null) return;
  const target = all.find(k => k.context === context);
  if (!target || keyOf(sea, context)) return;
  if (kind === 'look' && seal.lastLook != null && seal.t - seal.lastLook < 1500) return;
  seal.lastLook = seal.t; seal.quiet = 0;
  if (seal.mode === 'sleep') seal.mode = 'cruise';
  const near = [...sea.keys].sort((a, b) => Math.hypot(a.row - target.row, a.column - target.column) - Math.hypot(b.row - target.row, b.column - target.column))[0];
  const cx = ox(target) + KEY / 2, side = cx > ox(near) + KEY / 2 ? 1 : cx < ox(near) + KEY / 2 ? -1 : 0;
  const go = { x: ox(near) + KEY / 2 + side * 26, y: oy(near) + KEY / 2 + clamp(oy(target) - oy(near), -1, 1) * 22 };
  say(seal, kind === 'done' ? 'sparkle' : kind === 'blocked' ? 'bang' : 'question', 2600);
  plan(seal, [{ go, speed: 85 }, { hold: 'look', face: cx, ms: 1500 }, ...(kind === 'done' ? [{ trick: 'twirl', ms: 1000 }] : [])]);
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

// ---------------------------------------------------------------------------------------------------
// What changes on a key from moment to moment, so it is only redrawn when needed.

// The seal as drawn: its place on the cell grid, and its angles and strokes in steps, like frames.
const stepTo = (v, n) => Math.round(v / (2 * Math.PI) * n) * (2 * Math.PI / n);
function pose(seal) {
  const flat = Math.abs(wrap(seal.roll)) < 0.55; // banking into a turn is too slight to show
  return { x: Math.round(seal.x / CELL) * CELL, y: Math.round(seal.y / CELL) * CELL,
    yaw: stepTo(seal.yaw, 8), pitch: stepTo(seal.pitch, 16), roll: flat ? 0 : stepTo(seal.roll, 8),
    phase: stepTo(seal.phase % (2 * Math.PI), 6), paddle: stepTo((seal.phase * 0.5) % (2 * Math.PI), 6),
    shut: seal.blink > 0 || seal.mode === 'sleep' };
}
const kelpTime = sea => Math.floor(sea.clock / 200) * 200;

export function signature(sea, seal, context) {
  const k = keyOf(sea, context);
  if (!k) return '';
  const parts = [sea.id];
  if (sea.floor.get(context)?.kelp.length) parts.push(kelpTime(sea));
  for (const b of sea.bubbles) if (b.x > ox(k) - 12 && b.x < ox(k) + KEY + 12 && b.y > oy(k) - 12 && b.y < oy(k) + KEY + 12) parts.push(`${cellOf(b.x - ox(k))},${cellOf(b.y - oy(k))},${b.popped ? Math.floor(b.age / 90) : ''}`);
  if (seal?.x != null && seal.x > ox(k) - 60 && seal.x < ox(k) + KEY + 60 && seal.y > oy(k) - 60 && seal.y < oy(k) + KEY + 60) {
    parts.push(JSON.stringify(pose(seal)), seal.face, seal.fx.map(x => `${x.name}${Math.floor(x.age / 120)}`).join());
  }
  return parts.join(';');
}

// ---------------------------------------------------------------------------------------------------
// Drawing.

const smin = (a, b, k) => { const h = clamp(0.5 + 0.5 * (b - a) / k); return mix(b, a, h) - k * h * (1 - h); };

// Kelp: a stem swaying more towards its tip, with leaves to either side in turn.
function drawKelp(px, k, strand, clock) {
  const foot = CELLS - 5, tall = Math.round(strand.h / CELL), cells = new Map();
  const put = (x, y, c) => cells.set(`${x},${y}`, [x, y, c]);
  const stem = i => Math.round((strand.x - ox(k)) / CELL + Math.sin(clock / 1100 + strand.phase - i / tall * 3) * 2.6 * (i / tall) ** 1.2);
  for (let i = 0; i <= tall; i++) {
    const x = stem(i), y = foot - i;
    if (i > 2 && i < tall - 1 && i % 4 === 0) {
      const side = i % 8 ? 1 : -1, near = side > 0 ? x + 2 : x - 1;
      put(near, y, KELP); put(near + side, y - 1, KELP); put(near + side, y, KELP); put(near + 2 * side, y - 1, KELP_LIT); put(near + 2 * side, y - 2, KELP_LIT);
    }
    put(x, y, KELP_LIT);
    if (i < tall) put(x + 1, y, KELP);
  }
  for (const [x, y] of cells.values()) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!cells.has(`${x + dx},${y + dy}`)) dot(px, x + dx, y + dy, KELP_EDGE);
  for (const [x, y, c] of cells.values()) dot(px, x, y, c);
}

const BUBBLES = [['w'], ['wl', 'lb'], ['.ll.', 'lw.l', 'l..l', '.ll.']]; // small to big
const BUBBLE_COLORS = { w: [255, 255, 255], l: [214, 242, 255], b: [160, 214, 245] };
function drawBubble(px, k, b) {
  const cx = cellOf(b.x - ox(k)), cy = cellOf(b.y - oy(k));
  if (b.popped) { // four drops flying apart
    const d = 1 + Math.floor(b.age / 90);
    for (const [x, y] of [[-d, -d], [d, -d], [-d, d], [d, d]]) dot(px, cx + x, cy + y, BUBBLE_COLORS.l);
    return;
  }
  const rows = BUBBLES[b.r < 1.9 ? 0 : b.r < 3.2 ? 1 : 2], half = rows.length >> 1;
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') dot(px, cx + x - half, cy + y - half, BUBBLE_COLORS[c]); }));
}

// The seal in 3D, in its own frame: x towards its nose, y towards its belly, z out of its right side:
// blended ellipsoids for the body, a big round head, muzzle, hips and two back flippers, and two front
// flippers. Each cell takes one flat colour from where its ray lands; the face is set on top in whole cells.
const sq = Math.sqrt;
function sdE3(x, y, z, rx, ry, rz) { // an ellipsoid's distance (a close bound)
  const ax = x / rx, ay = y / ry, az = z / rz, bx = ax / rx, by = ay / ry, bz = az / rz;
  const k0 = sq(ax * ax + ay * ay + az * az), k1 = sq(bx * bx + by * by + bz * bz);
  return k1 > 0 ? k0 * (k0 - 1) / k1 : -Math.min(rx, ry, rz);
}
const HEAD = [17, -5, 0], HEAD_R = 15;
function sealBody(x, y, z, a) {
  y += Math.sin(a.phase - x * 0.1) * a.bend * smooth(4, -34, x); // the swimming wave, growing to the tail
  let d = sdE3(x + 2, y - 3, z, 22, 16, 15);
  const hx = x - HEAD[0], hy = y - HEAD[1];
  d = smin(d, sq(hx * hx + hy * hy + z * z) - HEAD_R, 4);
  d = smin(d, sdE3(x - 29.5, y, z, 5.5, 5.5, 8), 1.5);
  d = smin(d, sdE3(x + 21, y - 3, z, 12, 8, 8.5), 6);
  const fy = y - 1 - a.flutter * 3 * clamp(-(x + 26) / 10);
  for (let side = -1; side <= 1; side += 2) { // back flippers, splayed and fluttering together
    const fx0 = x + 35, fz0 = z - side * 4, c = a.splayC, sn = side * a.splayS;
    d = smin(d, sdE3(fx0 * c - fz0 * sn, fy, fx0 * sn + fz0 * c, 8, 4, 5), 1.5);
  }
  return d;
}
function sealFlippers(x, y, z, a) { // front flippers, one each side, paddling
  const px = x - 1, py = y - 8, u = px * a.padC + py * a.padS, v = -px * a.padS + py * a.padC;
  return Math.min(sdE3(u, v - 6, z - 14, 4.5, 10, 3), sdE3(u, v - 6, z + 14, 4.5, 10, 3));
}

// Points on the head, for the eyes and cheeks: from its centre towards (dx, dy, dz).
const onHead = (dx, dy, dz) => { const n = Math.hypot(dx, dy, dz); return [HEAD[0] + dx / n * HEAD_R, HEAD[1] + dy / n * HEAD_R, dz / n * HEAD_R]; };
const EYE = onHead(5, -2, 9), CHEEK = onHead(3.2, 5.5, 9), NOSE = [34, -1, 0];

// Its rotation from its own frame to the screen (x right, y down, z towards you): yaw about the vertical
// (its face towards you as it goes negative), then pitch (nose down positive), then roll about its length.
function orientation(p) {
  const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw), cp = Math.cos(p.pitch), sp = Math.sin(p.pitch), cr = Math.cos(p.roll), sr = Math.sin(p.roll);
  const Rz = [[cp, -sp, 0], [sp, cp, 0], [0, 0, 1]], Rx = [[1, 0, 0], [0, cr, -sr], [0, sr, cr]], Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]];
  const mul = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  return mul(Ry, mul(Rz, Rx));
}

function drawSeal(px, k, seal) {
  const p = pose(seal), midX = Math.round((p.x - ox(k)) / CELL), midY = Math.round((p.y - oy(k)) / CELL), R = 16; // cells
  if (midX < -R || midX > CELLS + R || midY < -R || midY > CELLS + R) return;
  const M = orientation(p), pad = 0.95 + Math.sin(p.paddle) * 0.45;
  const a = { phase: p.phase, flutter: Math.sin(p.phase), bend: 2.2, padC: Math.cos(pad), padS: Math.sin(pad), splayC: Math.cos(0.35), splayS: Math.sin(0.35) };
  const D = [-M[2][0], -M[2][1], -M[2][2]], FAR = 48;
  const colour = (cx, cy) => { // the cell's colour, or null where it misses the seal
    const sx = (cx + 0.5) * CELL, sy = (cy + 0.5) * CELL;
    const o = [0, 1, 2].map(j => M[0][j] * sx + M[1][j] * sy + M[2][j] * FAR);
    for (let i = 0, t = 0; i < 48 && t < 2 * FAR; i++) {
      const x = o[0] + D[0] * t, y = o[1] + D[1] * t, z = o[2] + D[2] * t;
      const body = sealBody(x, y, z, a), flip = sealFlippers(x, y, z, a), d = Math.min(body, flip);
      if (d < 0.3) {
        if (flip < body) return SEAL.flipper;
        const h = 0.5, n = [sealBody(x + h, y, z, a) - sealBody(x - h, y, z, a), sealBody(x, y + h, z, a) - sealBody(x, y - h, z, a), sealBody(x, y, z + h, a) - sealBody(x, y, z - h, a)];
        const up = -(M[1][0] * n[0] + M[1][1] * n[1] + M[1][2] * n[2]) / (Math.hypot(...n) || 1); // 1 faces the surface, -1 the seabed
        const pale = y > 6 || (x > 27 && y > -3.5); // belly and muzzle
        if (pale) return up < -0.72 ? SEAL.bellyShade : SEAL.belly;
        return up > 0.72 ? SEAL.lit : up < -0.45 ? SEAL.shade : SEAL.back;
      }
      t += Math.max(d * 0.9, 0.4);
    }
    return null;
  };
  const cells = new Map();
  for (let cy = -R; cy < R; cy++) for (let cx = -R; cx < R; cx++) {
    if (Math.hypot(cx + 0.5, cy + 0.5) > R) continue;
    const c = colour(cx, cy);
    if (c) cells.set(`${cx},${cy}`, [cx, cy, c]);
  }
  for (const [cx, cy] of cells.values()) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!cells.has(`${cx + dx},${cy + dy}`)) dot(px, midX + cx + dx, midY + cy + dy, SEAL.edge);
  for (const [cx, cy, c] of cells.values()) dot(px, midX + cx, midY + cy, c);

  // The face: each mark shows while its side of the head is towards you.
  const mark = ([x, y, z], least, cellsOf) => {
    const at = r => M[r][0] * x + M[r][1] * y + M[r][2] * z;
    const facing = (at(2) - M[2][0] * HEAD[0] - M[2][1] * HEAD[1]) / HEAD_R;
    if (facing < least) return;
    const cx = Math.round(at(0) / CELL), cy = Math.round(at(1) / CELL);
    for (const [dx, dy, c] of cellsOf) if (cells.has(`${cx + dx},${cy + dy}`)) dot(px, midX + cx + dx, midY + cy + dy, c);
  };
  const E = SEAL.eye, eye = p.shut ? [[-1, 0, E], [0, 0, E], [1, 0, E]] : [[-1, -1, FOAM], [0, -1, E], [-1, 0, E], [0, 0, E], [-1, 1, E], [0, 1, E]];
  for (const side of [1, -1]) {
    mark([CHEEK[0], CHEEK[1], side * CHEEK[2]], 0.35, [[-1, 0, SEAL.blush], [0, 0, SEAL.blush]]);
    mark([EYE[0], EYE[1], side * EYE[2]], 0.2, eye);
  }
  mark(NOSE, -0.35, Math.abs(Math.sin(p.yaw)) > 0.9 ? [[-1, 0, E], [0, 0, E]] : [[Math.cos(p.yaw) * Math.cos(p.pitch) > 0.3 ? -1 : 0, 0, E]]);
}

function drawEffects(px, k, seal) {
  for (const f of seal.fx) {
    const p = f.age / f.life;
    if (p < 0 || (p > 0.8 && Math.floor(f.age / 120) % 2)) continue; // it flickers out
    const cx = cellOf(seal.x + (seal.face >= 0 ? 8 : -24) - ox(k)), cy = cellOf(seal.y - 38 - Math.floor(p * 5) * CELL - oy(k));
    effect(f.name).forEach((row, y) => row.forEach((c, x) => { if (c) dot(px, cx + x, cy + y, c); }));
  }
}

// The key's pixels: its still water and seabed, then kelp, bubbles and the seal, with rounded corners.
export function renderSeaKey(sea, seal, context, bg = PLAIN) {
  const k = keyOf(sea, context);
  const px = sea.water ? base(sea, k).slice() : new Uint8Array(KEY * KEY * 4).map((_, i) => bg[i % 4] ?? 255);
  const f = sea.floor.get(context);
  if (f) for (const strand of f.kelp) drawKelp(px, k, strand, kelpTime(sea));
  for (const b of sea.bubbles) drawBubble(px, k, b);
  if (seal?.x != null) { drawSeal(px, k, seal); drawEffects(px, k, seal); }
  for (const [x0, y0] of [[0, 0], [KEY - 20, 0], [0, KEY - 20], [KEY - 20, KEY - 20]]) { // the key's rounded corners
    for (let y = y0; y < y0 + 20; y++) for (let x = x0; x < x0 + 20; x++) {
      const qx = Math.min(x + 0.5, KEY - x - 0.5), qy = Math.min(y + 0.5, KEY - y - 0.5);
      px[(y * KEY + x) * 4 + 3] = Math.round(clamp(20.5 - Math.hypot(20 - qx, 20 - qy)) * 255);
    }
  }
  return px;
}
