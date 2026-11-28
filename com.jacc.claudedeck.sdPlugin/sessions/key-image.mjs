// Pure: draws one key face as a 144px PNG data URL: a state colour, the tool's or repo's logo,
// a working dot, a needs-you border and a cloud mark. `bg` ("#rrggbb") replaces the background,
// except on needs-you and done keys, whose colour is the point. The repo name is the key's title, which the
// fifine app draws itself, because the D6 shows only plain images (no SVG text or embedded images).
import { encodePng } from './png.mjs';

const SIZE = 144;
const LOOK = {
  empty:   { bg: [14, 14, 17],  logo: 0 },
  idle:    { bg: [23, 23, 27],  logo: 1 },          // like working, without the dot: no dimming
  working: { bg: [23, 23, 27],  logo: 1, dot: [47, 211, 107] },
  blocked: { bg: [58, 11, 16],  logo: 1, dot: [255, 59, 71], border: [255, 59, 71] },
  done:    { bg: [31, 157, 79], logo: 1 },
  more:    { bg: [23, 23, 27],  logo: 0 },
  new:     { bg: [23, 23, 27],  logo: 1 },
};
function drawPet(pet, x, y, paint) {
  if (pet.rows) {
    const sx = Math.floor((x - pet.x) / 4), sy = Math.floor((y - pet.y) / 4);
    if (x >= pet.x && y >= pet.y && sy < pet.rows.length && sx < pet.rows[0].length) { const c = pet.rows[sy][sx]; if (c) paint(c, 1); }
  }
  for (const f of pet.fx ?? []) {
    const sx = Math.floor((x - f.x) / 3), sy = Math.floor((y - f.y) / 3);
    if (x >= f.x && y >= f.y && sy < f.rows.length && sx < f.rows[0].length) { const c = f.rows[sy][sx]; if (c) paint(c, f.alpha ?? 1); }
  }
}
const hexRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const WIPE_EDGE = [255, 59, 71];
const LABEL_BASE = 136; // the bottom of the name's box, 8 px above the key's edge
// Relative luminance (0 black .. 1 white) of an sRGB colour.
const luminance = rgb => {
  const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const LOGO = { x: 38, y: 16, size: 68 }; // above the title band along the bottom

// Coverage (0..1) of pixel (x, y) by a rounded rectangle, with a 1px soft edge.
function inRoundRect(x, y, x0, y0, x1, y1, r) {
  const cx = Math.min(Math.max(x + 0.5, x0 + r), x1 - r), cy = Math.min(Math.max(y + 0.5, y0 + r), y1 - r);
  return Math.min(1, Math.max(0, r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)));
}
const inCircle = (x, y, cx, cy, r) => Math.min(1, Math.max(0, r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)));
const inCloud = (x, y) => Math.max(inCircle(x, y, 17, 22, 5), inCircle(x, y, 25, 18, 7), inCircle(x, y, 33, 22, 5),
  x >= 17 && x < 33 && y >= 22 && y < 27 ? 1 : 0);

// `logo` is a decoded PNG ({ width, height, at }), drawn scaled into a rounded square.
// `description` is stored hidden in the PNG (the session's title, for tests and screen readers); it is never drawn.
// The colour a key's name is drawn in: dark grey on a light key, white on a dark one.
export function labelColor({ state = 'empty', bg = null } = {}) {
  const look = LOOK[state] ?? LOOK.empty;
  const fill = bg && !['blocked', 'done'].includes(state) ? hexRgb(bg) : look.bg;
  return luminance(fill) > 0.45 ? '#1d1d1f' : '#ffffff';
}

// `label` is the key's name drawn as an image (see text.mjs), placed along the bottom; `title` is that
// name as text, stored hidden in the PNG beside `description`.
// `pet` is what the deck pet shows on this key (see pet-life.mjs overlay): sprite rows drawn at 4x
// with their top-left at (x, y), and effects at 3x that may fade.
// `wipe` (0..1) clears the key from the bottom up while it is held to hide its session.
export function keyImage({ state = 'empty', logo = null, cloud = false, blink = false, plus = false, description = '', title = '', label = null, bg = null, wipe = 0, pet = null } = {}) {
  const base = LOOK[state] ?? LOOK.empty;
  const look = bg && !['blocked', 'done'].includes(state) ? { ...base, bg: hexRgb(bg) } : base;
  const px = Buffer.alloc(SIZE * SIZE * 4);
  const blend = (i, [r, g, b], a) => {
    if (a <= 0) return;
    px[i] = px[i] * (1 - a) + r * a; px[i + 1] = px[i + 1] * (1 - a) + g * a; px[i + 2] = px[i + 2] * (1 - a) + b * a;
  };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const bg = inRoundRect(x, y, 0, 0, SIZE, SIZE, 20);
      px[i + 3] = Math.round(bg * 255);
      blend(i, look.bg, 1);
      if (logo && look.logo) {
        const lx = x - LOGO.x, ly = y - LOGO.y;
        const shape = inRoundRect(x, y, LOGO.x, LOGO.y, LOGO.x + LOGO.size, LOGO.y + LOGO.size, 15);
        if (shape > 0 && lx >= 0 && ly >= 0 && lx < LOGO.size && ly < LOGO.size) {
          const p = logo.at(Math.floor(lx * logo.width / LOGO.size), Math.floor(ly * logo.height / LOGO.size));
          blend(i, p, (p[3] / 255) * shape * look.logo);
        }
      }
      if (plus) {
        const d = inCircle(x, y, LOGO.x + LOGO.size - 6, LOGO.y + LOGO.size - 6, 17);
        blend(i, [47, 211, 107], d);
        const bar = (Math.abs(x + 0.5 - (LOGO.x + LOGO.size - 6)) < 2.5 && Math.abs(y + 0.5 - (LOGO.y + LOGO.size - 6)) < 9)
          || (Math.abs(y + 0.5 - (LOGO.y + LOGO.size - 6)) < 2.5 && Math.abs(x + 0.5 - (LOGO.x + LOGO.size - 6)) < 9);
        if (bar) blend(i, [255, 255, 255], 1);
      }
      if (look.border) blend(i, look.border, bg - inRoundRect(x, y, 6, 6, SIZE - 6, SIZE - 6, 15));
      if (look.dot) blend(i, look.dot, inCircle(x, y, 124, 20, 9) * (blink ? 0.3 : 1));
      if (cloud) blend(i, [255, 255, 255], inCloud(x, y) * 0.75);
      if (pet) drawPet(pet, x, y, (rgb, a) => blend(i, rgb, a * bg));
      if (label) {
        const lx = x - Math.round((SIZE - label.width) / 2), ly = y - (LABEL_BASE - label.height);
        if (lx >= 0 && ly >= 0 && lx < label.width && ly < label.height) {
          const p = label.at(lx, ly);
          blend(i, p, p[3] / 255);
        }
      }
      if (wipe > 0) {
        const edge = SIZE * (1 - wipe) - (y + 0.5); // > 0 above the wipe line
        blend(i, LOOK.empty.bg, Math.min(1, Math.max(0, 0.5 - edge)));
        if (wipe < 1) blend(i, WIPE_EDGE, Math.max(0, 1 - Math.abs(edge) / 1.5) * bg);
      }
    }
  }
  return 'data:image/png;base64,' + encodePng(SIZE, SIZE, px, { Title: title, Description: description }).toString('base64');
}
