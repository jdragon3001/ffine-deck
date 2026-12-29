// The deck's pet, living on the phone's empty keys: the same code the Mac runs, drawn here so no frames cross the network.
import { layoutSea, createSeal, stepSea, pressSea, noticeSea, signature, renderSeaKey } from '../../com.jacc.claudedeck.sdPlugin/sessions/sea.mjs';
import { createPet, step, press, notice, overlay } from '../../com.jacc.claudedeck.sdPlugin/sessions/pet-life.mjs';
import { keyPixels, hexRgb, SIZE } from '../../com.jacc.claudedeck.sdPlugin/sessions/key-pixels.mjs';

const FRAME_MS = 66;
const PETS = ['cat', 'dog', 'gecko', 'robot'];

// `canvases` is a Map of context -> canvas, kept by the page.
export function createWater(canvases) {
  let kind = 'none', empty = [], all = [], sea = null, seal = null, pet = null, last = new Map(), at = 0, raf = 0, shape = '';
  const spot = k => ({ context: k.context, row: k.row, column: k.column });
  const put = (context, pixels) => {
    const ctx = canvases.get(context)?.getContext('2d');
    if (ctx) ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength), SIZE, SIZE), 0, 0);
  };
  function draw() {
    for (const k of empty) {
      const over = pet ? overlay(pet, { keys: empty }, k.context) : null;
      const sig = sea ? signature(sea, seal, k.context) : JSON.stringify([k.bg, over]);
      if (last.get(k.context) === sig || !canvases.get(k.context)) continue;
      last.set(k.context, sig);
      put(k.context, sea ? renderSeaKey(sea, seal, k.context, k.bg ? hexRgb(k.bg) : undefined) : keyPixels({ state: 'empty', bg: k.bg, pet: over }));
    }
  }
  function tick(t) {
    raf = requestAnimationFrame(tick);
    if (t - at < FRAME_MS) return;
    const dt = Math.min(t - at, 500);
    at = t;
    if (sea) stepSea(sea, seal, dt);
    if (pet) step(pet, dt, { keys: empty, all });
    if (sea || pet) draw();
  }
  return {
    // The keys as laid out on this screen. The animal swims or walks on through a change.
    set(petKind, keys, water = true) { // without `water` the seal swims over the plain keys
      empty = keys.filter(k => k.kind === 'empty').map(k => ({ ...spot(k), bg: k.bg }));
      all = keys.map(spot);
      const now = JSON.stringify([petKind, empty, water]);
      if (now !== shape) {
        shape = now;
        last = new Map();
        if (petKind !== kind) { kind = petKind; pet = PETS.includes(kind) ? createPet(kind) : null; seal = null; }
        if (kind === 'seal') { sea = layoutSea(empty, water); seal ??= createSeal(); } else sea = null;
      }
      draw();
    },
    redraw() { last = new Map(); draw(); },
    press(context) { if (sea) pressSea(sea, seal, context); else if (pet) press(pet, { keys: empty, all }, context); },
    notice(context, what) { if (sea) noticeSea(sea, seal, all, context, what); else if (pet) notice(pet, { keys: empty, all }, context, what); },
    run(on) { cancelAnimationFrame(raf); if (on) { at = performance.now(); raf = requestAnimationFrame(tick); } },
  };
}
