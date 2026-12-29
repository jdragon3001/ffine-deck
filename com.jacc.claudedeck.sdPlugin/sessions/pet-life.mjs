// Pure: the deck pet's behaviour. It lives on the empty keys of a deck whose keys are KEY px square with
// GAP px between them (the real deck's gap is about a fifth of a key), and moves in deck-wide pixels, so
// going from key to key it passes through the gap, out of sight for a moment as if under the frame.
//
// Each animal gets around its own way:
//   cat    walks; changes rows with a springy jump (crouch, arc, land).
//   dog    gallops (stretched out, bunched up, with a bounce); leaps between rows front legs first.
//   gecko  creeps; never jumps: climbs the side wall, through the gap, onto the next key, and likes to
//          hang from a key's ceiling for a while.
//   robot  rolls on two wheels; flies between rows (straight or diagonal) on a little jetpack.
// It sits, blinks and fidgets, and every few seconds paces, wanders a key or two, looks over its shoulder
// or does its own thing. It is curious about keys you press and sessions that arrive, finish or need you.
// A press on its key makes it happy; a press on another empty key calls it over. It naps after a quiet
// spell, and is away when no key is empty, coming back with a puff.
//
// The pet is a sprite box (top-left x, y in deck pixels) facing one of four ways: 'floor' (feet down),
// 'wallL' / 'wallR' (feet against that wall, `up` says which way its head points), 'ceiling' (feet up).
// The world: { keys: [{ context, row, column }] } (the empty keys) and { all } (every key).
import { frame, effect, SCALE, W, H, rotateCW, rotateCCW, flipV } from './pets.mjs';

export const KEY = 144, GAP = 29, PITCH = KEY + GAP;
const PW = W * SCALE, PH = H * SCALE;      // 64 x 56 standing; 56 x 64 on a wall
const GROUND = 126;                         // feet, px below a key's top
const INSET = 4;                            // how close it gets to a wall or the ceiling
const NAP_AFTER = 4 * 60e3;
const CURIOUS_GAP = 1500;

// px per ms for each way of moving, and ms per animation frame
const SPEED = { walk: 0.028, run: 0.06, crawl: 0.022, climb: 0.02, roll: 0.032, jet: 0.07 };
const FRAME_MS = { walk: 130, run: 95, crawl: 150, climb: 150, roll: 120, jet: 90 };
const GAIT = { cat: 'walk', dog: 'run', gecko: 'crawl', robot: 'roll' };

const pick = (rand, list) => list[Math.floor(rand() * list.length) % list.length];
const between = (rand, a, b) => a + rand() * (b - a);
const ox = k => k.column * PITCH, oy = k => k.row * PITCH; // a key's top-left in deck pixels
const floorY = k => oy(k) + GROUND - PH;
const homeX = k => ox(k) + (KEY - PW) / 2;
const size = orient => (orient === 'wallL' || orient === 'wallR' ? { w: PH, h: PW } : { w: PW, h: PH });

export function createPet(kind, rand = Math.random) {
  return { kind, x: 0, y: 0, orient: 'floor', left: false, up: true, at: null, mode: 'away', t: 0, queue: [], act: null,
    next: between(rand, 2e3, 5e3), blinkIn: between(rand, 2e3, 5e3), blink: 0, quiet: 0, curiousAt: -1e9, clock: 0, fx: [] };
}

const keyOf = (world, context) => world.keys.find(k => k.context === context);
const anyKey = (world, context) => (world.all ?? world.keys).find(k => k.context === context);
const center = pet => { const { w, h } = size(pet.orient); return { x: pet.x + w / 2, y: pet.y + h / 2 }; };
const fx = (pet, name, x, y, life, rise = false) => pet.fx.push({ name, X: x, Y: y, age: 0, life, rise });
function above(pet) {
  const c = center(pet);
  if (pet.orient !== 'floor') return { x: c.x - 8, y: c.y - 8 };
  return { x: pet.left ? pet.x + 6 : pet.x + PW - 22, y: pet.y - 6 };
}
const dust = pet => { const c = center(pet); fx(pet, 'dust', c.x - 8, pet.y + size(pet.orient).h - 12, 380); };
const puff = pet => { const c = center(pet); fx(pet, 'puff1', c.x - 8, c.y - 8, 450); };

// The key the pet is on: the one whose square, widened by half the gap, holds its middle.
function keyUnder(world, pet) {
  const c = center(pet);
  return world.keys.find(k => c.x >= ox(k) - GAP / 2 && c.x < ox(k) + KEY + GAP / 2 && c.y >= oy(k) - GAP / 2 && c.y < oy(k) + KEY + GAP / 2);
}

// Moves between neighbouring empty keys. The gecko only goes straight (along a row, or up or down a wall);
// the others can also change rows diagonally.
function neighbours(pet, world, k) {
  return world.keys.filter(o => {
    const dr = Math.abs(o.row - k.row), dc = Math.abs(o.column - k.column);
    if (o === k || dr > 1 || dc > 1) return false;
    if (pet.kind === 'gecko') return dr + dc === 1;
    return !(dr === 0 && dc !== 1);
  });
}
function route(pet, world, from, goal, limit = 6) {
  const prev = new Map([[from.context, null]]), queue = [from];
  while (queue.length) {
    const k = queue.shift();
    if (k.context === goal.context) {
      const path = [];
      for (let c = k; c; c = prev.get(c.context)) path.unshift(c);
      return path.length - 1 <= limit ? path : null;
    }
    for (const n of neighbours(pet, world, k)) if (!prev.has(n.context)) { prev.set(n.context, k); queue.push(n); }
  }
  return null;
}

// The gecko's surfaces in a key, each a line its sprite box moves along: the floor and ceiling (by x), and
// the two walls (by y). Corners join the floor and ceiling to each wall.
const SURF = {
  floor:   k => ({ at: p => ({ x: p, y: floorY(k) }), lo: ox(k) + INSET, hi: ox(k) + KEY - PW - INSET }),
  ceiling: k => ({ at: p => ({ x: p, y: oy(k) + INSET }), lo: ox(k) + INSET, hi: ox(k) + KEY - PW - INSET }),
  wallR:   k => ({ at: p => ({ x: ox(k) + KEY - PH - INSET, y: p }), lo: oy(k) + INSET, hi: oy(k) + GROUND - PW }),
  wallL:   k => ({ at: p => ({ x: ox(k) + INSET, y: p }), lo: oy(k) + INSET, hi: oy(k) + GROUND - PW }),
};
const along = orient => (orient === 'floor' || orient === 'ceiling' ? 'x' : 'y');
const CORNERS = { // [surface A, its end, surface B, its end]
  'floor>wallR': ['hi', 'hi'], 'floor>wallL': ['lo', 'hi'], 'ceiling>wallR': ['hi', 'lo'], 'ceiling>wallL': ['lo', 'lo'],
  'wallR>floor': ['hi', 'hi'], 'wallL>floor': ['hi', 'lo'], 'wallR>ceiling': ['lo', 'hi'], 'wallL>ceiling': ['lo', 'lo'],
};

// From state s (orient, x, y, in key k) to surface `goal` at position p in the same key: along the surface
// to a corner, round it, and on. Returns the actions and the new state.
function geckoWithin(s, k, goal, p) {
  const acts = [];
  const order = s.orient === goal ? [goal]
    : CORNERS[`${s.orient}>${goal}`] ? [s.orient, goal]
    : s.orient === 'floor' || s.orient === 'ceiling' ? [s.orient, s.x > ox(k) + KEY / 2 - PW / 2 ? 'wallR' : 'wallL', goal]
    : [s.orient, 'floor', goal];
  let cur = { ...s };
  for (let i = 0; i < order.length - 1; i++) {
    const A = order[i], B = order[i + 1], [endA, endB] = CORNERS[`${A}>${B}`];
    const to = SURF[A](k).at(SURF[A](k)[endA]);
    acts.push({ type: 'move', to, gait: A === 'floor' || A === 'ceiling' ? 'crawl' : 'climb' });
    const at = SURF[B](k).at(SURF[B](k)[endB]);
    acts.push({ type: 'orient', orient: B, up: B.startsWith('wall') ? endB === 'hi' : undefined, at });
    cur = { orient: B, ...at };
  }
  const S = SURF[goal](k), q = Math.min(S.hi, Math.max(S.lo, p ?? (S.lo + S.hi) / 2));
  const to = S.at(q);
  acts.push({ type: 'move', to, gait: goal === 'floor' || goal === 'ceiling' ? 'crawl' : 'climb' });
  return { acts, state: { orient: goal, ...to } };
}

// Where a gecko settles on arriving: perched on a wall, hanging from the ceiling, or on the floor.
function geckoPerch(rand, k, orient) {
  const r = rand();
  if (r < 0.35) { const side = orient === 'wallL' ? 'wallL' : 'wallR'; return { orient: side, p: oy(k) + between(rand, INSET + 6, GROUND - PW - 6) }; }
  if (r < 0.65) return { orient: 'ceiling', p: ox(k) + between(rand, INSET, KEY - PW - INSET) };
  return { orient: 'floor', p: ox(k) + between(rand, INSET, KEY - PW - INSET) };
}

// Along `path` from wherever it is: rows along the floor or ceiling it is on (through the gap), rows
// up or down a wall; ending at `goal` ({ orient, p }) or a perch of its choosing.
let geckoRand = Math.random;
function geckoTravel(pet, path, goal = null) {
  let s = { orient: pet.orient, x: pet.x, y: pet.y };
  const acts = [];
  const push = r => { acts.push(...r.acts); s = r.state; };
  // Each step ends at the edge where the next one starts (never the middle of a key on the way); only
  // the last key gets a perch.
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], next = path[i + 1];
    if (a.row === b.row) {
      if (s.orient !== 'floor' && s.orient !== 'ceiling') push(geckoWithin(s, a, s.y < oy(a) + KEY / 2 - PW / 2 ? 'ceiling' : 'floor', s.x));
      const S = SURF[s.orient](b), right = b.column > a.column;
      // Just inside the key it comes into, or across it to the far edge if the row goes on.
      const to = S.at(next && next.row === b.row ? (right ? S.hi : S.lo) : (right ? S.lo : S.hi));
      acts.push({ type: 'move', to, gait: 'crawl', key: b.context });
      s = { orient: s.orient, ...to };
    } else {
      const down = b.row > a.row;
      if (!s.orient.startsWith('wall')) push(geckoWithin(s, a, s.x > ox(a) + KEY / 2 - PW / 2 ? 'wallR' : 'wallL', down ? SURF.wallR(a).hi : SURF.wallR(a).lo));
      const S = SURF[s.orient](b);
      // Just over the edge into the next key, or on to its far end if the climb goes on.
      const to = S.at(next && next.column === b.column && next.row !== b.row ? (down ? S.hi : S.lo) : (down ? S.lo : S.hi));
      acts.push({ type: 'move', to, gait: 'climb', key: b.context });
      s = { orient: s.orient, ...to };
    }
  }
  const last = path[path.length - 1];
  const g = goal ?? geckoPerch(geckoRand, last, s.orient);
  push(geckoWithin(s, last, g.orient, g.p));
  return acts;
}

// The gecko's idle moves: stay put and look about, shift along where it is, or move to another surface
// of its key (and from the floor, sometimes wander).
function geckoIdle(pet, world, rand, k) {
  geckoRand = rand;
  const r = rand(), s = { orient: pet.orient, x: pet.x, y: pet.y };
  const poses = list => list.map(([pose, ms]) => ({ type: 'pose', pose, ms }));
  if (r < 0.3) { begin(pet, pick(rand, [poses([['fidget', 260], ['sit', 500], ['fidget', 260]]), poses([['bob', 220], ['sit', 220], ['bob', 220], ['sit', 300]])])); return; }
  if (r < 0.5) { const S = SURF[s.orient](k); begin(pet, geckoWithin(s, k, s.orient, between(rand, S.lo, S.hi)).acts); return; }
  if (r < 0.75) { const g = geckoPerch(rand, k, s.orient); begin(pet, geckoWithin(s, k, g.orient, g.p).acts); return; }
  const reach = world.keys.filter(o => o !== k).map(o => route(pet, world, k, o, 2)).filter(Boolean);
  if (reach.length) begin(pet, geckoTravel(pet, pick(rand, reach)));
}

// The moves that take it along `path` (a list of keys starting with its own), ending at `endX` on the last.
function travel(pet, path, endX = null) {
  if (pet.kind === 'gecko') return geckoTravel(pet, path, endX != null ? { orient: 'floor', p: endX } : null);
  const acts = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], last = i === path.length - 1;
    const x = last && endX != null ? endX : homeX(b), y = floorY(b);
    if (a.row === b.row) {
      acts.push({ type: 'move', to: { x, y }, gait: GAIT[pet.kind] ?? 'walk', key: b.context });
    } else if (pet.kind === 'gecko') {
      // Over to the right-hand wall, up or down it through the gap, and back onto the floor.
      const up = b.row < a.row, wallX = ox(a) + KEY - PH - INSET;
      acts.push({ type: 'move', to: { x: ox(a) + KEY - PW - INSET, y: floorY(a) }, gait: 'crawl' });
      acts.push({ type: 'orient', orient: 'wallR', up, at: { x: wallX, y: oy(a) + GROUND - PW } });
      acts.push({ type: 'move', to: { x: wallX, y: oy(b) + GROUND - PW }, gait: 'climb', key: b.context });
      acts.push({ type: 'orient', orient: 'floor', at: { x: ox(b) + KEY - PW - INSET, y: floorY(b) } });
      acts.push({ type: 'move', to: { x, y }, gait: 'crawl', key: b.context });
    } else if (pet.kind === 'robot') {
      acts.push({ type: 'move', to: { x, y }, gait: 'jet', key: b.context });
    } else {
      acts.push({ type: 'jump', to: { x, y }, style: pet.kind, key: b.context });
    }
  }
  return acts;
}

function begin(pet, acts) { pet.queue = acts; pet.act = null; pet.mode = 'busy'; pet.t = 0; }
function settle(pet, mode = 'sit') { pet.mode = mode; pet.t = 0; pet.queue = []; pet.act = null; }
function standOn(pet, k, x = homeX(k)) { pet.orient = 'floor'; pet.x = x; pet.y = floorY(k); pet.at = k.context; }

// Appear on an empty key (with a puff) when it has none; move off a key a session took, to an empty
// neighbour if there is one, else pop over to another empty key.
function place(pet, world, rand) {
  if (!world.keys.length) { pet.at = null; if (pet.mode !== 'away') settle(pet, 'away'); return; }
  if (pet.at && keyOf(world, pet.at)) return;
  const was = pet.at && anyKey(world, pet.at);
  if (was && pet.mode !== 'away' && pet.orient === 'floor') {
    const near = neighbours(pet, { keys: [...world.keys, was] }, was);
    if (near.length) {
      const to = pick(rand, near);
      begin(pet, travel(pet, [was, to]));
      pet.at = to.context;
      return;
    }
  }
  const k = pick(rand, world.keys);
  standOn(pet, k); pet.left = rand() < 0.5;
  puff(pet);
  settle(pet);
}

// Each pet's own idle moves.
function special(pet, world, rand) {
  const k = keyOf(world, pet.at);
  const poses = list => list.map(([pose, ms]) => ({ type: 'pose', pose, ms }));
  switch (pet.kind) {
    case 'cat': return pick(rand, [
      poses([['groom', 900], ['blink', 200], ['groom', 700], ['sit', 300]]),
      poses([['crouch', 1100], ['blink', 250], ['sit', 300]]),
      poses([['fidget', 500], ['sit', 300], ['fidget', 500]]),
    ]);
    case 'dog': {
      // Zoomies: dashing from wall to wall a few times, then a happy sit.
      const zoom = [];
      for (let i = 0; i < 3; i++) zoom.push({ type: 'move', to: { x: i % 2 ? ox(k) + INSET : ox(k) + KEY - PW - INSET, y: floorY(k) }, gait: 'run' });
      zoom.push({ type: 'move', to: { x: homeX(k), y: floorY(k) }, gait: 'run' }, { type: 'pose', pose: 'happy', ms: 600 });
      return pick(rand, [
        poses([['fidget', 150], ['sit', 150], ['fidget', 150], ['sit', 150], ['fidget', 150], ['sit', 150]]),
        poses([['crouch', 900], ['happy', 500], ['sit', 300]]),
        zoom,
      ]);
    }
    case 'robot': return pick(rand, [
      poses([['scan', 500], ['sit', 300], ['fidget', 500], ['sit', 300]]),
      [{ type: 'fx', name: 'note', rise: true, ms: 1200 }, ...poses([['beep', 300], ['sit', 200], ['beep', 300]])],
      [{ type: 'move', to: { x: pet.x, y: pet.y - 22 }, gait: 'jet' }, { type: 'pose', pose: 'jet', ms: 700 }, { type: 'move', to: { x: pet.x, y: pet.y }, gait: 'jet' }],
    ]);
    default: return [];
  }
}

function idle(pet, world, rand) {
  const k = keyOf(world, pet.at);
  if (pet.kind === 'gecko') { geckoIdle(pet, world, rand, k); return; }
  // The cat curls up for a nap now and then once nobody has touched the deck for a while.
  if (pet.kind === 'cat' && pet.quiet > 45e3 && rand() < 0.35) {
    begin(pet, [{ type: 'pose', pose: 'blink', ms: 900 }, { type: 'pose', pose: 'crouch', ms: 600 }, { type: 'sleep', ms: between(rand, 60e3, 180e3) }]);
    return;
  }
  const roll = rand();
  const gait = GAIT[pet.kind] ?? 'walk';
  if (roll < 0.26) { // pacing about its own key (the dog trots rather than gallops)
    const x = ox(k) + between(rand, INSET + 2, KEY - PW - INSET - 2);
    if (Math.abs(x - pet.x) > 18) begin(pet, [{ type: 'move', to: { x, y: floorY(k) }, gait: gait === 'run' ? 'walk' : gait }]);
  } else if (roll < 0.58) { // wander a key or two
    const reach = world.keys.filter(o => o !== k).map(o => route(pet, world, k, o, 2)).filter(Boolean);
    if (reach.length) begin(pet, travel(pet, pick(rand, reach)));
  } else if (roll < 0.7) { // a look over its shoulder
    begin(pet, [{ type: 'face', left: !pet.left }, { type: 'pose', pose: 'sit', ms: between(rand, 700, 1400) }, { type: 'face', left: pet.left }]);
  } else {
    begin(pet, special(pet, world, rand));
  }
}

// The current action moves on by dt: true when finished, 'abort' when its key is no longer empty.
function act(pet, a, dt, world) {
  if (a.key && !keyOf(world, a.key)) return 'abort';
  if (a.type === 'hop') {
    // On the spot: a jump for the cat and dog, a push-up for the gecko, a short hover for the robot.
    if (pet.kind === 'gecko') Object.assign(a, { type: 'pose', pose: 'bob', ms: 500 });
    else if (pet.kind === 'robot') Object.assign(a, { type: 'pose', pose: 'jet', ms: 600 });
    else Object.assign(a, { type: 'jump', to: { x: pet.x, y: pet.y }, style: pet.kind, inPlace: true });
  }
  if (a.type === 'move') {
    const dx = a.to.x - pet.x, dy = a.to.y - pet.y, dist = Math.hypot(dx, dy);
    if (pet.orient === 'floor' || pet.orient === 'ceiling') { if (Math.abs(dx) > 0.5) pet.left = dx < 0; }
    else if (Math.abs(dy) > 0.5) pet.up = dy < 0;
    // The jetpack eases in and out; everything else moves at an even pace.
    let v = SPEED[a.gait] ?? SPEED.walk;
    if (a.gait === 'jet') { a.total ??= dist || 1; const f = 1 - dist / a.total; v *= 0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, Math.max(0, f))); }
    const stepLen = Math.min(dist, v * dt);
    if (dist > 0) { pet.x += dx / dist * stepLen; pet.y += dy / dist * stepLen; }
    return dist - stepLen < 0.5;
  }
  if (a.type === 'orient') { pet.orient = a.orient; if (a.up != null) pet.up = a.up; pet.x = a.at.x; pet.y = a.at.y; return true; }
  if (a.type === 'jump') {
    a.t = (a.t ?? 0) + dt;
    if (!a.from) {
      a.from = { x: pet.x, y: pet.y };
      const dist = Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y);
      a.air = (a.style === 'dog' ? 360 : 450) + dist * (a.style === 'dog' ? 2 : 2.4);
      // A parabola whose top is a little above the higher end (a low bound for the dog):
      // y(f) = y0 + b f + c f^2, with y(1) = y1.
      const d = a.to.y - a.from.y, p = a.from.y - (Math.min(a.from.y, a.to.y) - (a.style === 'dog' ? 12 : 22));
      a.c = d + 2 * p + 2 * Math.sqrt(p * (p + d));
      a.b = d - a.c;
      if (a.to.x !== a.from.x) pet.left = a.to.x < a.from.x;
    }
    const CROUCH = a.style === 'dog' ? 130 : 170, LAND = 160;
    if (a.t < CROUCH) { a.pose = 'crouch'; return false; }
    const f = (a.t - CROUCH) / a.air;
    if (f < 1) {
      // The dog rises front first, tilts down front paws first after the top of the arc, and lands
      // gathered; the cat tucks in.
      const apex = Math.min(1, Math.max(0, -a.b / (2 * a.c)));
      a.pose = a.inPlace ? 'happy' : a.style === 'dog' ? (f < apex ? 'leapUp' : f < 0.93 ? 'leapDown' : 'land') : 'jump';
      pet.x = a.from.x + (a.to.x - a.from.x) * f;
      pet.y = a.from.y + a.b * f + a.c * f * f;
      return false;
    }
    if (!a.landed) { a.landed = true; pet.x = a.to.x; pet.y = a.to.y; dust(pet); }
    a.pose = a.inPlace ? 'happy' : a.style === 'dog' ? 'land' : 'crouch';
    return a.t >= CROUCH + a.air + LAND;
  }
  if (a.type === 'face') { pet.left = a.left; return true; }
  if (a.type === 'face-toward') { const k = anyKey(world, a.target); if (k) pet.left = ox(k) + KEY / 2 < center(pet).x; return true; }
  if (a.type === 'fx') { const p = above(pet); fx(pet, a.name, p.x, p.y, a.ms ?? 1400, a.rise); return true; }
  if (a.type === 'pose') { a.t = (a.t ?? 0) + dt; return a.t >= a.ms; }
  return true;
}

export function step(pet, dt, world, rand = Math.random) {
  if (pet.kind === 'none') return pet;
  geckoRand = rand;
  pet.clock += dt;
  place(pet, world, rand);
  for (const f of pet.fx) f.age += dt;
  pet.fx = pet.fx.filter(f => f.age < f.life);
  if (!pet.at) return pet;
  pet.t += dt;
  pet.quiet += dt;
  if (pet.blink > 0) pet.blink -= dt;
  if ((pet.blinkIn -= dt) <= 0) { pet.blink = 150; pet.blinkIn = between(rand, 2.2e3, 5.5e3); }

  if (pet.mode === 'busy') {
    if (!pet.act) pet.act = pet.queue.shift() ?? null;
    if (!pet.act) { settle(pet); pet.next = between(rand, 2.5e3, 7e3); return pet; }
    if (pet.act.type === 'sleep') { const ms = pet.act.ms; settle(pet, 'sleep'); pet.wakeAt = ms ?? null; return pet; }
    const done = act(pet, pet.act, dt, world);
    if (done === 'abort') {
      const k = keyOf(world, pet.at);
      if (k && pet.orient !== 'floor') standOn(pet, k);
      settle(pet);
      return pet;
    }
    const under = keyUnder(world, pet);
    if (under) pet.at = under.context;
    if (done) pet.act = null;
    return pet;
  }
  if (pet.mode === 'sleep') {
    if (pet.t % 2600 < dt) { const p = above(pet); fx(pet, 'z', p.x, p.y + 8, 2400, true); }
    // A nap with an end wakes with a stretch; the long nap after real quiet lasts until something happens.
    if (pet.wakeAt != null && pet.t >= pet.wakeAt) { pet.wakeAt = null; pet.quiet = 0; begin(pet, [{ type: 'pose', pose: 'crouch', ms: 700 }, { type: 'pose', pose: 'blink', ms: 300 }]); }
    return pet;
  }
  if (pet.quiet > NAP_AFTER) { begin(pet, [{ type: 'pose', pose: 'blink', ms: 900 }, { type: 'pose', pose: 'crouch', ms: 500 }, { type: 'sleep' }]); return pet; }
  if ((pet.next -= dt) <= 0) { pet.next = between(rand, 3e3, 8e3); idle(pet, world, rand); }
  return pet;
}

// Wake (if napping) and do `acts` (after coming down to the floor), unless it is mid-jump or mid-climb
// to another key, in which case `acts` follow once it gets there.
function interrupt(pet, world, acts) {
  pet.quiet = 0;
  if (pet.act?.type === 'jump' && !pet.act.landed) { pet.queue = acts; return; }
  begin(pet, acts);
}

// A press on an empty key: on the pet's key it is happy; elsewhere it comes over the shortest way, or
// with a puff when there is no way within a few moves.
export function press(pet, world, context) {
  const target = keyOf(world, context);
  if (!target || pet.kind === 'none') return pet;
  if (!pet.at) { standOn(pet, target); puff(pet); settle(pet); }
  const from = keyOf(world, pet.at) ?? target;
  const happy = [{ type: 'hop' }, { type: 'fx', name: 'heart', rise: true }, { type: 'pose', pose: 'happy', ms: 1300 }];
  if (from === target) { interrupt(pet, world, happy); return pet; }
  // Along the same row it goes straight there (passing behind keys with sessions, out of sight); else
  // the shortest way over empty keys.
  const path = from.row === target.row ? [from, target] : route(pet, world, from, target);
  if (path) { interrupt(pet, world, [...travel(pet, path), ...happy.slice(1)]); return pet; }
  puff(pet);
  standOn(pet, target);
  puff(pet);
  settle(pet);
  interrupt(pet, world, happy);
  return pet;
}

// Something happened on another key: pressed or a session arrived ('look'), it finished ('done') or needs
// the person ('blocked'). The pet goes to an empty key beside it if it can in a couple of moves, stops at
// the side nearest it, faces it, and shows a "?", a sparkle with a happy hop, or a "!".
export function notice(pet, world, context, kind = 'look') {
  if (!pet.at || pet.kind === 'none') return pet;
  if (kind === 'look' && pet.clock - pet.curiousAt < CURIOUS_GAP) return pet;
  pet.curiousAt = pet.clock;
  const target = anyKey(world, context), from = keyOf(world, pet.at);
  if (!target || !from || keyOf(world, context)) return pet;
  const beside = world.keys.filter(k => Math.abs(k.row - target.row) <= 1 && Math.abs(k.column - target.column) <= 1);
  const way = beside.map(k => (k.row === from.row ? [from, k].filter((x, i, l) => i === 0 || x !== l[0]) : route(pet, world, from, k, 2)))
    .filter(Boolean).sort((a, b) => a.length - b.length)[0];
  const last = way?.[way.length - 1];
  const edgeX = last && (ox(target) > ox(last) ? ox(last) + KEY - PW - INSET : ox(target) < ox(last) ? ox(last) + INSET : homeX(last));
  const look = kind === 'done'
    ? [{ type: 'face-toward', target: context }, { type: 'fx', name: 'sparkle', rise: true }, { type: 'hop' }, { type: 'pose', pose: 'happy', ms: 1300 }]
    : [{ type: 'face-toward', target: context }, { type: 'fx', name: kind === 'blocked' ? 'bang' : 'question', ms: 1600 }, { type: 'pose', pose: kind === 'blocked' ? 'alert' : 'sit', ms: 1600 }];
  const moves = !way ? [] : way.length > 1 || pet.kind === 'gecko' ? travel(pet, way, edgeX) // the gecko comes down off its wall first
    : [{ type: 'move', to: { x: edgeX, y: floorY(last) }, gait: GAIT[pet.kind] === 'run' ? 'walk' : GAIT[pet.kind] ?? 'walk', key: last.context }];
  interrupt(pet, world, [...moves, ...look]);
  return pet;
}

function pose(pet) {
  const a = pet.act;
  if (pet.mode === 'sleep') return Math.floor(pet.t / 1300) % 2 ? 'sleep2' : 'sleep1';
  if (a?.type === 'move') {
    const n = Math.floor(pet.clock / (FRAME_MS[a.gait] ?? 130));
    if (a.gait === 'run') return `run${1 + (n % 4)}`;
    if (a.gait === 'jet') return n % 2 ? 'jet2' : 'jet1';
    return `walk${1 + (n % 4)}`;
  }
  if (a?.type === 'jump') return a.pose ?? 'crouch';
  if (a?.type === 'pose') {
    if (a.pose === 'jet') return Math.floor(pet.clock / 90) % 2 ? 'jet2' : 'jet1';
    return a.pose === 'sit' && pet.blink > 0 ? 'blink' : a.pose;
  }
  return pet.blink > 0 ? 'blink' : 'sit';
}

// The sprite as drawn: turned so its feet face the wall or ceiling it is on.
function sprite(pet) {
  const p = pose(pet);
  if (pet.orient === 'wallR') return rotateCCW(frame(pet.kind, p, !pet.up));
  if (pet.orient === 'wallL') return rotateCW(frame(pet.kind, p, pet.up));
  if (pet.orient === 'ceiling') return flipV(frame(pet.kind, p, pet.left));
  return frame(pet.kind, p, pet.left);
}

// What `context` shows of the pet: { rows, x, y, fx } in that key's pixels, or null.
export function overlay(pet, world, context) {
  if (!pet.at || pet.kind === 'none') return null;
  const k = keyOf(world, context);
  if (!k) return null;
  const { w, h } = size(pet.orient);
  const x = Math.round(pet.x - ox(k)), y = Math.round(pet.y - oy(k));
  const shows = x > -w && x < KEY && y > -h && y < KEY;
  const fxs = pet.fx.map(f => {
    const p = f.age / f.life;
    const name = f.name === 'puff1' ? (p < 0.5 ? 'puff1' : 'puff2') : f.name;
    return { rows: effect(name), x: Math.round(f.X - ox(k)), y: Math.round(f.Y - oy(k) - (f.rise ? p * 18 : 0)), alpha: p > 0.7 ? (1 - p) / 0.3 : 1 };
  }).filter(f => f.x > -15 && f.x < KEY && f.y > -15 && f.y < KEY);
  if (!shows && !fxs.length) return null;
  return { rows: shows ? sprite(pet) : null, x, y, fx: fxs };
}
