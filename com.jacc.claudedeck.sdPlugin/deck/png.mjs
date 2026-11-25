// Test support: decodes an 8-bit RGBA, non-interlaced PNG (what rsvg-convert writes) to pixels.
import zlib from 'node:zlib';

export function decodePng(buf) {
  let pos = 8, width, height;
  const data = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); }
    if (type === 'IDAT') data.push(body);
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  const stride = width * 4, px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? px[y * stride + i - 4] : 0, b = y ? px[(y - 1) * stride + i] : 0;
      const c = i >= 4 ? (y ? px[(y - 1) * stride + i - 4] : 0) : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const paeth = pa <= pb ? (pa <= pc ? a : c) : (pb <= pc ? b : c);
      const pred = [0, a, b, (a + b) >> 1, paeth][f];
      px[y * stride + i] = (line[i] + pred) % 256;
    }
  }
  return { width, height, at: (x, y) => [...px.subarray(y * stride + x * 4, y * stride + x * 4 + 4)] };
}
