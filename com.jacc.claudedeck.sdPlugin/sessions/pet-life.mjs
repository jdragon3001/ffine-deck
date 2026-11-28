// Pure: the deck pet's behaviour. It lives on the empty keys of a deck where keys are KEY px square with
// GAP px between them (the real deck's gap is about a fifth of a key), and moves in deck-wide pixels: it
// walks along a row through the gap between two empty keys (out of sight while in the gap, as if under
// the frame) and jumps between rows in one arc (crouch, fly, land with a little dust).
//
// It sits, blinks and fidgets; every few seconds it paces, wanders a key or two, looks over its shoulder
// or does its own thing (the cat grooms and stretches, the dog wags and bows, the gecko does push-ups and
// flicks its tongue, the robot scans and beeps). It is curious: when you press a key, or a session lands,
// finishes or needs you, it goes to look (from an empty key next to it) with a "?", a sparkle or a "!".
// A press on its own key makes it happy; a press on another empty key calls it over. It naps after a quiet
// spell and is away when no key is empty, coming back with a puff.
//
// The world: { keys: [{ context, row, column }] } (the empty keys) and { all: [...] } (every key).
// `step(pet, dt, world, rand)` advances it dt ms; `overlay(pet, world, context)` is what one key draws.
import { frame, effect, SCALE, W, H } from './pets.mjs';

export const KEY = 144, GAP = 29, PITCH = KEY + GAP;
const PW = W * SCALE, PH = H * SCALE;      // 64 x 56
const GROUND = 126;                         // feet, px below a key's top
const SPEED = 0.034;                        // px per ms walking: across a key and its gap in about 5 s
const STRIDE = 130;                         // ms per walking frame
const NAP_AFTER = 4 * 60e3;
const CURIOUS_GAP = 1500;                   // at most one curious trip this often

const pick = (rand, list) => list[Math.floor(rand() * list.length) % list.length];
const between = (rand, a, b) => a + rand() * (b - a);
const ox = k => k.column * PITCH, oy = k => k.row * PITCH; // a key's top-left in deck pixels
const home = k => ({ X: ox(k) + (KEY - PW) / 2, Y: oy(k) + GROUND });

export function createPet(kind, rand = Math.random) {
  return { kind, X: 0, Y: 0, at: null, left: false, mode: 'away', t: 0, queue: [], act: null,
    next: between(rand, 2e3, 5e3), blinkIn: between(rand, 2e3, 5e3), blink: 0, quiet: 0, curiousAt: -1e9, clock: 0, fx: [] };
}

const keyOf = (world, context) => world.keys.find(k => k.context === context);
const anyKey = (world, context) => (world.all ?? world.keys).find(k => k.context === context);
const fx = (pet, name, X, Y, life, rise = false) => pet.fx.push({ name, X, Y, age: 0, life, rise });
const above = pet => ({ X: pet.left ? pet.X + 6 : pet.X + PW - 22, Y: pet.Y - PH - 6 });

// Moves between neighbouring empty keys: along the row (walk), or to the row above or below, straight
// or diagonal (jump). A route is a list of keys from the pet's key to `goal`, found breadth first.
function neighbours(world, k) {
  return world.keys.filter(o => o !== k && Math.abs(o.row - k.row) <= 1 && Math.abs(o.column - k.column) <= 1
    && !(o.row === k.row && Math.abs(o.column - k.column) !== 1));
}
function route(world, from, goal, limit = 6) {
  const prev = new Map([[from.context, null]]), queue = [from];
  while (queue.length) {
    const k = queue.shift();
    if (k.context === goal.context) {
      const path = [];
      for (let c = k; c; c = prev.get(c.context)) path.unshift(c);
      return path.length - 1 <= limit ? path : null;
    }
    for (const n of neighbours(world, k)) if (!prev.has(n.context)) { prev.set(n.context, k); queue.push(n); }
  }
  return null;
}

// The actions that walk or jump along `path` (from the pet's own key), arriving at `endX` on the last key.
function travel(pet, path, endX = null) {
  const acts = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], last = i === path.length - 1;
    const X = last && endX != null ? endX : home(b).X;
    if (a.row === b.row) acts.push({ type: 'walk', toX: X, key: b.context });
    else acts.push({ type: 'jump', to: { X, Y: oy(b) + GROUND }, key: b.context });
  }
  return acts;
}

function begin(pet, acts) { pet.queue = acts; pet.act = null; pet.mode = 'busy'; pet.t = 0; }
function settle(pet, mode = 'sit') { pet.mode = mode; pet.t = 0; pet.queue = []; pet.act = null; }

// Appear on an empty key (with a puff) when it has none or its key was taken; move off a key that a
// session took (jumping or walking to an empty neighbour if there is one).
function place(pet, world, rand) {
  if (!world.keys.length) { pet.at = null; if (pet.mode !== 'away') settle(pet, 'away'); return; }
  const mine = pet.at && keyOf(world, pet.at);
  if (mine) return;
  const was = pet.at && anyKey(world, pet.at);
  const near = was && neighbours({ keys: [...world.keys, was] }, was).filter(k => k !== was);
  if (was && near?.length && pet.mode !== 'away') {
    const to = pick(rand, near);
    pet.at = to.context;
    begin(pet, travel(pet, [was, to]));
    return;
  }
  const k = pick(rand, world.keys);
  ({ X: pet.X, Y: pet.Y } = home(k));
  pet.at = k.context; pet.left = rand() < 0.5;
  fx(pet, 'puff1', pet.X + PW / 2 - 8, pet.Y - 30, 450);
  settle(pet);
}

// The pet's own repertoire, as pose sequences.
const SPECIALS = {
  cat: [[['groom', 900], ['blink', 200], ['groom', 700], ['sit', 300]], [['crouch', 1100], ['blink', 250], ['sit', 300]], [['fidget', 500], ['sit', 300], ['fidget', 500]]],
  dog: [[['fidget', 160], ['sit', 160], ['fidget', 160], ['sit', 160], ['fidget', 160], ['sit', 160]], [['crouch', 900], ['happy', 500], ['sit', 300]]],
  gecko: [[['bob', 220], ['sit', 220], ['bob', 220], ['sit', 220], ['bob', 220], ['sit', 300]], [['fidget', 260], ['sit', 400], ['fidget', 260]]],
  robot: [[['scan', 500], ['sit', 300], ['fidget', 500], ['sit', 300]], [['beep', 300], ['sit', 200], ['beep', 300]]],
};

function idle(pet, world, rand) {
  const k = keyOf(world, pet.at);
  const roll = rand();
  if (roll < 0.28) { // pace about its own key
    const X = ox(k) + between(rand, 6, KEY - PW - 6);
    if (Math.abs(X - pet.X) > 18) begin(pet, [{ type: 'walk', toX: X, key: k.context }]);
  } else if (roll < 0.62) { // wander a key or two
    const reach = world.keys.filter(o => o !== k).map(o => route(world, k, o, 2)).filter(Boolean);
    if (reach.length) begin(pet, travel(pet, pick(rand, reach), null));
  } else if (roll < 0.76) { // a look over its shoulder
    begin(pet, [{ type: 'face', left: !pet.left }, { type: 'pose', pose: 'sit', ms: between(rand, 700, 1400) }, { type: 'face', left: pet.left }]);
  } else { // its own thing
    const seq = pick(rand, SPECIALS[pet.kind] ?? SPECIALS.cat);
    begin(pet, seq.map(([pose, ms]) => ({ type: 'pose', pose, ms })));
    if (pet.kind === 'robot' && seq[0][0] === 'beep') fx(pet, 'note', above(pet).X, above(pet).Y, 1200, true);
  }
}

// The current action moves on by dt; true when it is finished.
function act(pet, a, dt, world) {
  if (a.key && !keyOf(world, a.key)) return 'abort';
  if (a.type === 'hop') { a.type = 'jump'; a.to = { X: pet.X, Y: pet.Y }; } // a jump on the spot
  if (a.type === 'walk') {
    const d = a.toX - pet.X;
    pet.left = d < 0;
    pet.X += Math.sign(d) * Math.min(Math.abs(d), SPEED * dt);
    return Math.abs(a.toX - pet.X) < 0.5;
  }
  if (a.type === 'jump') {
    a.t = (a.t ?? 0) + dt;
    if (!a.from) {
      a.from = { X: pet.X, Y: pet.Y };
      const dist = Math.hypot(a.to.X - a.from.X, a.to.Y - a.from.Y);
      a.air = 450 + dist * 2.4;                                   // a longer jump takes a little longer
      // A parabola from start to landing whose top is 22 px above the higher of the two:
      // Y(f) = Y0 + b f + c f^2 with Y(1) = Y1 and its lowest Y (highest point) = apex.
      const d = a.to.Y - a.from.Y, p = a.from.Y - (Math.min(a.from.Y, a.to.Y) - 22);
      a.c = d + 2 * p + 2 * Math.sqrt(p * (p + d));
      a.b = d - a.c;
      pet.left = a.to.X < a.from.X || (a.to.X === a.from.X && pet.left);
    }
    const CROUCH = 170, LAND = 160;
    if (a.t < CROUCH) { a.pose = 'crouch'; return false; }
    const f = (a.t - CROUCH) / a.air;
    if (f < 1) {
      a.pose = 'jump';
      pet.X = a.from.X + (a.to.X - a.from.X) * f;
      pet.Y = a.from.Y + a.b * f + a.c * f * f;
      return false;
    }
    if (!a.landed) { a.landed = true; pet.X = a.to.X; pet.Y = a.to.Y; fx(pet, 'dust', pet.X + PW / 2 - 8, pet.Y - 12, 380); }
    a.pose = 'crouch';
    return a.t >= CROUCH + a.air + LAND;
  }
  if (a.type === 'face') { pet.left = a.left; return true; }
  if (a.type === 'face-toward') { const k = anyKey(world, a.target); if (k) pet.left = ox(k) + KEY / 2 < pet.X + PW / 2; return true; }
  if (a.type === 'fx') { const p = above(pet); fx(pet, a.name, p.X, p.Y, a.ms ?? 1400, a.rise); return true; }
  if (a.type === 'pose') { a.t = (a.t ?? 0) + dt; return a.t >= a.ms; }
  return true;
}

export function step(pet, dt, world, rand = Math.random) {
  if (pet.kind === 'none') return pet;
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
    if (pet.act.type === 'sleep') { settle(pet, 'sleep'); return pet; }
    const done = act(pet, pet.act, dt, world);
    if (done === 'abort') { settle(pet); return pet; }
    if (pet.act.key && (pet.act.type === 'walk' ? Math.abs(pet.X - home(keyOf(world, pet.act.key)).X) < KEY / 2 : pet.act.landed)) pet.at = pet.act.key;
    if (done) pet.act = null;
    return pet;
  }
  if (pet.mode === 'sleep') {
    if (pet.t % 2600 < dt) fx(pet, 'z', above(pet).X, above(pet).Y + 8, 2400, true);
    return pet;
  }
  if (pet.quiet > NAP_AFTER) { begin(pet, [{ type: 'pose', pose: 'blink', ms: 900 }, { type: 'pose', pose: 'crouch', ms: 500 }]); pet.queue.push({ type: 'sleep' }); }
  if ((pet.next -= dt) <= 0) { pet.next = between(rand, 3e3, 8e3); idle(pet, world, rand); }
  return pet;
}

// Wake (if napping) and do `acts` after what it is doing now, unless it is mid-jump.
function interrupt(pet, acts) {
  pet.quiet = 0;
  if (pet.act?.type === 'jump' && !pet.act.landed) { pet.queue = acts; return; }
  begin(pet, acts);
}

// A press on an empty key: on the pet's key it is happy (a hop and a heart); elsewhere it comes over by
// the shortest way, or with a puff when there is no way within a few moves.
export function press(pet, world, context) {
  const target = keyOf(world, context);
  if (!target || pet.kind === 'none') return pet;
  if (!pet.at) { pet.at = context; ({ X: pet.X, Y: pet.Y } = home(target)); fx(pet, 'puff1', pet.X + PW / 2 - 8, pet.Y - 30, 450); settle(pet); }
  const from = keyOf(world, pet.at) ?? target;
  const happy = [{ type: 'hop' }, { type: 'fx', name: 'heart', rise: true }, { type: 'pose', pose: 'happy', ms: 1300 }];
  if (from === target) { interrupt(pet, happy); return pet; }
  const path = route(world, from, target);
  if (path) { interrupt(pet, [...travel(pet, path), { type: 'fx', name: 'heart', rise: true }, { type: 'pose', pose: 'happy', ms: 1200 }]); return pet; }
  fx(pet, 'puff1', pet.X + PW / 2 - 8, pet.Y - 30, 450);
  pet.at = context; ({ X: pet.X, Y: pet.Y } = home(target));
  fx(pet, 'puff1', pet.X + PW / 2 - 8, pet.Y - 30, 450);
  interrupt(pet, happy);
  return pet;
}

// Something happened on another key (`context`): pressed ('look'), a session arrived ('look'), finished
// ('done') or needs the person ('blocked'). It goes to an empty key next to that one, if it can get there
// in a couple of moves, faces it and shows a "?", a sparkle (with a happy hop) or a "!".
export function notice(pet, world, context, kind = 'look') {
  if (!pet.at || pet.kind === 'none') return pet;
  if (kind === 'look' && pet.clock - pet.curiousAt < CURIOUS_GAP) return pet;
  pet.curiousAt = pet.clock;
  const target = anyKey(world, context), from = keyOf(world, pet.at);
  if (!target || !from || keyOf(world, context)) return pet;
  const beside = world.keys.filter(k => Math.abs(k.row - target.row) <= 1 && Math.abs(k.column - target.column) <= 1);
  const ways = beside.map(k => route(world, from, k, 2)).filter(Boolean).sort((a, b) => a.length - b.length);
  // Ends at the side of its key nearest the one it is looking at.
  const way = ways[0];
  const last = way?.[way.length - 1];
  const edgeX = last && (ox(target) > ox(last) ? ox(last) + KEY - PW - 4 : ox(target) < ox(last) ? ox(last) + 4 : home(last).X);
  const look = kind === 'done'
    ? [{ type: 'face-toward', target: context }, { type: 'fx', name: 'sparkle', rise: true }, { type: 'hop' }, { type: 'pose', pose: 'happy', ms: 1300 }]
    : [{ type: 'face-toward', target: context }, { type: 'fx', name: kind === 'blocked' ? 'bang' : 'question', ms: 1600 }, { type: 'pose', pose: kind === 'blocked' ? 'alert' : 'sit', ms: 1600 }];
  const moves = way ? (way.length > 1 ? travel(pet, way, edgeX) : (Math.abs(edgeX - pet.X) > 6 ? [{ type: 'walk', toX: edgeX, key: last.context }] : [])) : [];
  interrupt(pet, [...moves, ...look]);
  return pet;
}

// Older name kept for callers: a session finished or needs you, without knowing which key.
export const react = (pet, kind) => {
  if (!pet.at) return pet;
  interrupt(pet, [{ type: 'fx', name: kind === 'done' ? 'sparkle' : 'bang', rise: kind === 'done', ms: 1500 }, { type: 'pose', pose: kind === 'done' ? 'happy' : 'alert', ms: 1500 }]);
  return pet;
};

function pose(pet) {
  const a = pet.act;
  if (pet.mode === 'sleep') return Math.floor(pet.t / 1300) % 2 ? 'sleep2' : 'sleep1';
  if (a?.type === 'walk') return `walk${1 + (Math.floor(pet.clock / STRIDE) % 4)}`;
  if (a?.type === 'jump' || a?.type === 'hop') return a.pose ?? 'crouch';
  if (a?.type === 'pose') return a.pose === 'sit' && pet.blink > 0 ? 'blink' : a.pose;
  return pet.blink > 0 ? 'blink' : 'sit';
}

// What `context` shows of the pet: { rows, x, y, fx } in that key's pixels, or null.
export function overlay(pet, world, context) {
  if (!pet.at || pet.kind === 'none') return null;
  const k = keyOf(world, context);
  if (!k) return null;
  const x = Math.round(pet.X - ox(k)), y = Math.round(pet.Y - PH - oy(k));
  const shows = x > -PW && x < KEY && y > -PH && y < KEY;
  const fxs = pet.fx.map(f => {
    const p = f.age / f.life;
    const name = f.name === 'puff1' ? (p < 0.5 ? 'puff1' : 'puff2') : f.name;
    return { rows: effect(name), x: Math.round(f.X - ox(k)), y: Math.round(f.Y - oy(k) - (f.rise ? p * 18 : 0)), alpha: p > 0.7 ? (1 - p) / 0.3 : 1 };
  }).filter(f => f.x > -15 && f.x < KEY && f.y > -15 && f.y < KEY);
  if (!shows && !fxs.length) return null;
  return { rows: shows ? frame(pet.kind, pose(pet), pet.left) : null, x, y, fx: fxs };
}
