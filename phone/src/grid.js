// Pure: where the deck's keys go on the screen. Landscape is the deck itself (5 by 3); portrait is the same keys in the
// same reading order, 3 wide.
export function arrange(keys, { columns = 5, rows = 3, portrait = false } = {}) {
  if (!portrait) return { columns, rows, keys };
  const wide = 3, tall = Math.ceil((columns * rows) / wide);
  return { columns: wide, rows: tall, keys: keys.map(k => { const i = k.row * columns + k.column; return { ...k, row: Math.floor(i / wide), column: i % wide }; }) };
}

// The largest square key, and the gap (a fifth of a key, as on the deck, but never wide), that fit the space.
export function fit({ columns, rows }, width, height) {
  const size = Math.floor(Math.min(width / (columns + 0.12 * (columns - 1)), height / (rows + 0.12 * (rows - 1))));
  return { size: Math.max(40, Math.min(size, 190)), gap: Math.round(Math.max(4, Math.min(size * 0.12, 22))) };
}
