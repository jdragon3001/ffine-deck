// Pure: one key face (see key-pixels.mjs) as a 144px PNG data URL.
import { encodePng } from './png.mjs';
import { keyPixels, SIZE } from './key-pixels.mjs';

export { labelColor } from './key-pixels.mjs';

// `title` (the key's name) and `description` (the session's title) are stored hidden in the PNG, for tests
// and screen readers; they are never drawn.
export function keyImage({ title = '', description = '', ...look } = {}) {
  return 'data:image/png;base64,' + encodePng(SIZE, SIZE, keyPixels(look), { Title: title, Description: description }).toString('base64');
}
