// Key names drawn by the deck itself, in the Mac's system font, so their colour can follow the key's
// background (the fifine app draws its own titles in white only). macOS draws each name once through
// AppKit (osascript JavaScript, present on every Mac); the PNG is cached on disk and in memory.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { DECK_DIR } from './store.mjs';
import { decodePng } from './png.mjs';

const CACHE = path.join(DECK_DIR, 'text');
export const MAX_WIDTH = 128; // px of the 144px key

// Draws `text` in `hex` at the largest size from 22 px down to 15 px that fits MAX_WIDTH, cutting it
// short with an ellipsis if even 15 px is too wide. Writes a transparent PNG to argv[3].
const SCRIPT = `ObjC.import('Cocoa');
function run(argv) {
  const [text, hex, maxWidth, out] = argv;
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const color = $.NSColor.colorWithSRGBRedGreenBlueAlpha(rgb[0], rgb[1], rgb[2], 1);
  // An NSString draws itself with attributes; .size is measured the same way.
  const attrsAt = size => {
    const attrs = $.NSMutableDictionary.alloc.init;
    attrs.setObjectForKey($.NSFont.systemFontOfSizeWeight(size, $.NSFontWeightSemibold), $.NSFontAttributeName);
    attrs.setObjectForKey(color, $.NSForegroundColorAttributeName);
    return attrs;
  };
  const make = (s, size) => { const ns = $(s), attrs = attrsAt(size); return { ns, attrs, size: ns.sizeWithAttributes(attrs) }; };
  let size = 22, str = make(text, size);
  while (str.size.width > Number(maxWidth) && size > 15) str = make(text, --size);
  let cut = text;
  while (str.size.width > Number(maxWidth) && cut.length > 1) { cut = cut.slice(0, -1); str = make(cut.trimEnd() + '\u2026', size); }
  const w = Math.ceil(str.size.width) + 2, h = Math.ceil(str.size.height) + 2;
  const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
    null, w, h, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0);
  $.NSGraphicsContext.saveGraphicsState;
  $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep));
  str.ns.drawAtPointWithAttributes($.NSMakePoint(1, 1), str.attrs);
  $.NSGraphicsContext.restoreGraphicsState;
  rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()).writeToFileAtomically($(out), true);
  return 'ok';
}`;

const memory = new Map(); // text|colour -> decoded image, or null when it could not be drawn
export function textImage(text, hex) {
  if (!text) return null;
  const key = `${text}|${hex}`;
  if (memory.has(key)) return memory.get(key);
  let image = null;
  // Test decks skip drawing: the name still travels in the PNG's text chunk, which is what tests read.
  if (process.env.DECK_TEST !== '1') {
    const file = path.join(CACHE, crypto.createHash('sha1').update(`v1|${key}`).digest('hex') + '.png');
    try {
      if (!fs.existsSync(file)) {
        fs.mkdirSync(CACHE, { recursive: true });
        execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SCRIPT, text, hex, String(MAX_WIDTH), file], { timeout: 10e3, stdio: 'ignore' });
      }
      image = decodePng(fs.readFileSync(file));
    } catch {}
  }
  if (memory.size > 300) memory.clear();
  memory.set(key, image);
  return image;
}
