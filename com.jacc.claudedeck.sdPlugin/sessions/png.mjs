// Pure: reads 8-bit RGB or RGBA, non-interlaced PNGs (what macOS sips writes) and writes RGBA ones; no dependencies.
import zlib from 'node:zlib';

export function decodePng(buf) {
  let pos = 8, width, height, ch = 4;
  const data = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      if (body[8] !== 8 || ![2, 6].includes(body[9]) || body[12] !== 0) throw new Error('only 8-bit RGB(A), non-interlaced PNGs');
      ch = body[9] === 6 ? 4 : 3;
    }
    if (type === 'IDAT') data.push(body);
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  const stride = width * ch, src = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? src[y * stride + i - ch] : 0, b = y ? src[(y - 1) * stride + i] : 0;
      const c = i >= ch && y ? src[(y - 1) * stride + i - ch] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const paeth = pa <= pb ? (pa <= pc ? a : c) : (pb <= pc ? b : c);
      src[y * stride + i] = (line[i] + [0, a, b, (a + b) >> 1, paeth][f]) % 256;
    }
  }
  const px = ch === 4 ? src : Buffer.alloc(width * height * 4, 255);
  if (ch === 3) for (let j = 0; j < width * height; j++) src.copy(px, j * 4, j * 3, j * 3 + 3);
  return { width, height, px, at: (x, y) => [...px.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)] };
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, body) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type, 'ascii'), body]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(tb));
  return Buffer.concat([len, tb, crc]);
};

// `px` is width*height*4 RGBA bytes; `text` is hidden UTF-8 text: a string (stored as Description) or
// { keyword: text } for several, e.g. { Title, Description }.
export function encodePng(width, height, px, text = '') {
  const texts = Object.entries(typeof text === 'string' ? { Description: text } : text).filter(([, v]) => v);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(px.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    ...texts.map(([k, v]) => chunk('iTXt', Buffer.concat([Buffer.from(`${k}\0\0\0\0\0`, 'latin1'), Buffer.from(v, 'utf8')]))),
    chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// The hidden text encodePng stored under `keyword`, or ''.
export function pngText(buf, keyword) {
  for (let pos = 8; pos < buf.length;) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8);
    if (type === 'iTXt') {
      const body = buf.subarray(pos + 8, pos + 8 + len);
      if (body.toString('latin1', 0, keyword.length + 1) === `${keyword}\0`) return body.subarray(keyword.length + 5).toString('utf8');
    }
    pos += 12 + len;
  }
  return '';
}
export const pngDescription = buf => pngText(buf, 'Description');
