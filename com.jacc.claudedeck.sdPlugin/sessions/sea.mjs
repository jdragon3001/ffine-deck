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
  sea.bubbles.push({ x: X, y: Y, r, rise, wob: rand() * 6.28, age: 0 });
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

export function signature(sea, seal, context) {
  const k = keyOf(sea, context);
  if (!k) return '';
  const parts = [sea.id];
  const f = sea.floor.get(context);
  if (f?.kelp.length) parts.push(Math.floor(sea.clock / 120)); // kelp sways at about 8 frames a second
  for (const b of sea.bubbles) if (b.x > ox(k) - 8 && b.x < ox(k) + KEY + 8 && b.y > oy(k) - 8 && b.y < oy(k) + KEY + 8) parts.push(`${Math.round(b.x)},${Math.round(b.y)},${b.popped ? Math.round(b.age / 40) : ''}`);
  if (seal?.x != null && seal.x > ox(k) - 60 && seal.x < ox(k) + KEY + 60 && seal.y > oy(k) - 60 && seal.y < oy(k) + KEY + 60) {
    parts.push(seal.x.toFixed(0), seal.y.toFixed(0), seal.yaw.toFixed(2), seal.pitch.toFixed(2), seal.roll.toFixed(2), (seal.phase % 6.283).toFixed(1), seal.blink > 0 ? 'b' : '', seal.mode,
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

// The seal in 3D, in its own frame: x towards its nose, y towards its belly, z out of its right side.
// It is smoothly blended ellipsoids (body, a big round head, muzzle, hips, two back flippers) with two
// front flippers, traced per pixel and lit from above in front; markings are painted where the ray lands.
const sq = Math.sqrt;
function sdE3(x, y, z, rx, ry, rz) { // an ellipsoid's distance (a close bound)
  const ax = x / rx, ay = y / ry, az = z / rz, bx = ax / rx, by = ay / ry, bz = az / rz;
  const k0 = sq(ax * ax + ay * ay + az * az), k1 = sq(bx * bx + by * by + bz * bz);
  return k1 > 0 ? k0 * (k0 - 1) / k1 : -Math.min(rx, ry, rz);
}
const HEAD = [16, -3.5, 0], HEAD_R = 13.4;
function sealBody(x, y, z, a) {
  y += Math.sin(a.phase - x * 0.1) * a.bend * smooth(4, -34, x); // the swimming wave, growing to the tail
  let d = sdE3(x, y - 1, z, 20, 13.5, 13);
  const hx = x - HEAD[0], hy = y - HEAD[1];
  d = smin(d, sq(hx * hx + hy * hy + z * z) - HEAD_R, 6);
  d = smin(d, sdE3(x - 27, y - 1.2, z, 5.8, 4.4, 5.4), 3.5);
  d = smin(d, sdE3(x + 18, y - 2, z, 12, 7, 7.6), 7);
  // Back flippers: a pair trailing behind, splayed a little sideways, fluttering up and down together.
  const fy = y - 2 - a.flutter * 2.2 * clamp(-(x + 26) / 10);
  for (let side = -1; side <= 1; side += 2) {
    const fx0 = x + 32, fz0 = z - side * 3, c = a.splayC, sn = side * a.splayS;
    const fx = fx0 * c - fz0 * sn, fz = fx0 * sn + fz0 * c;
    d = smin(d, sdE3(fx, fy, fz, 7.5, 2.3, 3.6 + clamp(-fx / 6) * 1.8), 2.2);
  }
  return d;
}
function sealFlippers(x, y, z, a) { // front flippers, one each side, paddling
  const px = x - 4, py = y - 8.5, u = px * a.padC + py * a.padS, v = -px * a.padS + py * a.padC;
  return Math.min(sdE3(u, v - 4.2, z - 11, 3.3, 7.6, 2.1), sdE3(u, v - 4.2, z + 11, 3.3, 7.6, 2.1));
}
const sealScene = (x, y, z, a) => Math.min(sealBody(x, y, z, a), sealFlippers(x, y, z, a));

// Points on the head's surface, for eyes and cheeks: from the head's centre towards (dx, dy, dz).
const onHead = (dx, dy, dz) => { const n = Math.hypot(dx, dy, dz); return [HEAD[0] + dx / n * HEAD_R, HEAD[1] + dy / n * HEAD_R, dz / n * HEAD_R]; };
const EYE = onHead(6.4, -2.8, 7.4), SPARK = onHead(7.2, -3.8, 6.9), SPARK2 = onHead(5.6, -1.9, 7.8), CHEEK = onHead(5, 4.6, 8); // forward enough to see both from the front
const d3 = (x, y, z, p, side) => { const a = x - p[0], b = y - p[1], c = z - side * p[2]; return sq(a * a + b * b + c * c); };

// The colour of its surface at a point (body frame): back and belly, spots, muzzle, cheeks, eyes, nose, mouth.
function sealColour(x, y, z, a, flipper) {
  if (flipper) return SEAL.flipper;
  let c = mixc(SEAL.back, SEAL.belly, smooth(-4, 9, y));
  for (const [sx, sy, sz, r] of [[-3, -12.5, 4, 1.9], [7, -12, -5, 1.4], [-12, -9, -7, 1.6], [-20, -6, 5, 1.3], [2, -13, -1, 1.2]]) {
    c = mixc(c, SEAL.spot, clamp(r + 0.6 - Math.hypot(x - sx, y - sy, z - sz)) * 0.5);
  }
  c = mixc(c, SEAL.muzzle, clamp(1.4 - (Math.hypot((x - 27.5) / 5.4, (y - 1.8) / 4, z / 5.2) - 1) * 4) * 0.75);
  for (let side = -1; side <= 1; side += 2) {
    c = mixc(c, SEAL.blush, clamp(3.6 - d3(x, y, z, CHEEK, side)) * 0.45);
    // Eyes: big and dark with two sparkles; a thin closed line in a blink.
    if (a.blink) c = mixc(c, SEAL.eye, clamp(0.9 - Math.abs(y - EYE[1])) * clamp(3.6 - Math.hypot(x - EYE[0], z - side * EYE[2])));
    else {
      c = mixc(c, SEAL.eye, clamp(3.9 - d3(x, y, z, EYE, side)));
      c = mixc(c, [255, 255, 255], clamp(1.5 - d3(x, y, z, SPARK, side)));
      c = mixc(c, [255, 255, 255], clamp(0.9 - d3(x, y, z, SPARK2, side)) * 0.8);
    }
    // Whisker spots on the sides of the muzzle.
    for (const w of [[28.4, 2.6, 4.4], [29.8, 1.2, 4.6], [27.8, 3.9, 3.9]]) c = mixc(c, SEAL.edge, clamp(0.85 - d3(x, y, z, w, side)) * 0.6);
  }
  c = mixc(c, SEAL.nose, clamp(2.4 - Math.hypot((x - 32.6) / 1.2, y - 0.4, z / 1.4)));
  if (Math.abs(z) < 2.4) c = mixc(c, SEAL.edge, clamp(0.75 - Math.min(segDist(x, y, 29.8, 3.4, 31.2, 4.4), segDist(x, y, 31.2, 4.4, 32.6, 3.4))) * 0.8);
  return c;
}

const LIGHT = (() => { const v = [-0.35, -0.75, 0.56], n = Math.hypot(...v); return v.map(x => x / n); })();
const HALF = (() => { const v = [LIGHT[0], LIGHT[1], LIGHT[2] + 1], n = Math.hypot(...v); return v.map(x => x / n); })();

// Its rotation from its own frame to the screen (x right, y down, z towards you): yaw about the vertical
// (towards you as it goes negative), then pitch (nose down positive), then roll about its length.
function orientation(seal) {
  const cy = Math.cos(seal.yaw), sy = Math.sin(seal.yaw), cp = Math.cos(seal.pitch), sp = Math.sin(seal.pitch), cr = Math.cos(seal.roll), sr = Math.sin(seal.roll);
  const Rz = [[cp, -sp, 0], [sp, cp, 0], [0, 0, 1]], Rx = [[1, 0, 0], [0, cr, -sr], [0, sr, cr]], Ry = [[cy, 0, -sy], [0, 1, 0], [sy, 0, cy]];
  const mul = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  return mul(Ry, mul(Rz, Rx));
}

function drawSeal(px, k, seal, sea) {
  const cx = seal.x - ox(k), cy = seal.y - oy(k);
  if (cx < -50 || cx > KEY + 50 || cy < -50 || cy > KEY + 50) return;
  const M = orientation(seal);
  const paddle = 0.95 + Math.sin(seal.phase * 0.5) * 0.42;
  const a = { phase: seal.phase, flutter: Math.sin(seal.phase), bend: 1.1 + Math.min(2.2, seal.sp / 32), blink: seal.blink > 0 || seal.mode === 'sleep',
    padC: Math.cos(paddle), padS: Math.sin(paddle), splayC: Math.cos(0.3), splayS: Math.sin(0.3) };
  // The ray for a screen pixel, in the seal's frame: start o + t * dir. The seal lies within a capsule
  // along its length (tail flippers to nose), so rays passing wide of it are skipped at once.
  const D = [-M[2][0], -M[2][1], -M[2][2]];
  const tint = mixc(SURFACE, DEEP, clamp((seal.y - sea.top) / (sea.bottom - sea.top)) * Math.min(1, sea.depth));
  const R = 44, CAP0 = -42, CAP1 = 35, CAPR = 18;
  for (let y = Math.max(0, Math.floor(cy - R)); y < Math.min(KEY, Math.ceil(cy + R)); y++) {
    for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(KEY, Math.ceil(cx + R)); x++) {
      const sx = x + 0.5 - cx, sy = y + 0.5 - cy;
      if (sx * sx + sy * sy > R * R) continue;
      // Ray origin in the seal's frame, from in front of it (z = R towards you).
      const o0 = M[0][0] * sx + M[1][0] * sy + M[2][0] * R, o1 = M[0][1] * sx + M[1][1] * sy + M[2][1] * R, o2 = M[0][2] * sx + M[1][2] * sy + M[2][2] * R;
      // Closest approach of the ray to the seal's axis segment: too far, and it misses (bar a soft edge).
      const t0 = -(o0 * D[0] + o1 * D[1] + o2 * D[2]); // ray parameter nearest the seal's middle
      let near = Infinity;
      for (let s = CAP0; s <= CAP1; s += 7) { // sample the axis: cheap and plenty for a skip test
        const ex = o0 + D[0] * t0 - s, ey = o1 + D[1] * t0, ez = o2 + D[2] * t0;
        const along = ex * D[0] + ey * D[1] + ez * D[2];
        const fx = ex - along * D[0], fy = ey - along * D[1], fz = ez - along * D[2];
        near = Math.min(near, sq(fx * fx + fy * fy + fz * fz));
      }
      if (near > CAPR) continue;
      let t = Math.max(0, t0 - 44), d = 0, minD = Infinity, hit = false; // the seal is about 80 long, whichever way it points
      const tEnd = t0 + 44;
      for (let i = 0; i < 40 && t < tEnd; i++) {
        d = sealScene(o0 + D[0] * t, o1 + D[1] * t, o2 + D[2] * t, a);
        if (d < minD) minD = d;
        if (d < 0.25) { hit = true; break; }
        t += Math.max(d * 0.92, 0.4);
      }
      const i4 = (y * KEY + x) * 4;
      if (!hit) { // a soft dark edge just outside the silhouette
        const e = clamp(1 - minD / 0.9) * 0.8;
        if (e > 0) for (let j = 0; j < 3; j++) px[i4 + j] = Math.round(px[i4 + j] * (1 - e) + SEAL.edge[j] * e);
        continue;
      }
      const p0 = o0 + D[0] * t, p1 = o1 + D[1] * t, p2 = o2 + D[2] * t;
      const flipper = sealFlippers(p0, p1, p2, a) < sealBody(p0, p1, p2, a);
      const f = flipper ? sealFlippers : sealBody, h = 0.5;
      const n0 = f(p0 + h, p1, p2, a) - f(p0 - h, p1, p2, a), n1 = f(p0, p1 + h, p2, a) - f(p0, p1 - h, p2, a), n2 = f(p0, p1, p2 + h, a) - f(p0, p1, p2 - h, a);
      const nl = sq(n0 * n0 + n1 * n1 + n2 * n2) || 1;
      const sx3 = (M[0][0] * n0 + M[0][1] * n1 + M[0][2] * n2) / nl, sy3 = (M[1][0] * n0 + M[1][1] * n1 + M[1][2] * n2) / nl, sz3 = (M[2][0] * n0 + M[2][1] * n1 + M[2][2] * n2) / nl;
      const diffuse = Math.max(0, sx3 * LIGHT[0] + sy3 * LIGHT[1] + sz3 * LIGHT[2]);
      const spec = Math.max(0, sx3 * HALF[0] + sy3 * HALF[1] + sz3 * HALF[2]) ** 28 * 0.35;
      let c = sealColour(p0, p1, p2, a, flipper);
      c = c.map(v => v * (0.66 + 0.46 * diffuse));
      c = mixc(c, SEAL.edge, smooth(0.38, 0.0, sz3) * 0.5); // darker towards the silhouette's rim
      c = mixc(c, [255, 255, 255], spec);
      c = mixc(c, tint, 0.1);
      for (let j = 0; j < 3; j++) px[i4 + j] = Math.round(clamp(c[j], 0, 255));
    }
  }
}

function drawEffects(px, k, seal) {
  for (const f of seal.fx) {
    if (f.age < 0) continue;
    const p = f.age / f.life, rows = effect(f.name), S = 3;
    const X = seal.x + (seal.face >= 0 ? 8 : -24) - ox(k), Y = seal.y - 34 - p * 16 - oy(k), alpha = p > 0.7 ? (1 - p) / 0.3 : 1;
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
