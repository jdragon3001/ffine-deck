import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyImage } from './key-image.mjs';
import { decodePng, encodePng, pngDescription } from './png.mjs';

const png = url => Buffer.from(url.split(',')[1], 'base64');
const hex = p => '#' + p.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
// A 4x4 solid red logo.
const red = decodePng(encodePng(4, 4, Buffer.from(Array.from({ length: 16 }, () => [255, 0, 0, 255]).flat())));

test('a key is a 144px PNG the D6 can show, never SVG', () => {
  const url = keyImage({ state: 'working', logo: red });
  assert.ok(url.startsWith('data:image/png;base64,'));
  const img = decodePng(png(url));
  assert.equal(img.width, 144);
  assert.equal(img.height, 144);
});

test('the logo is drawn in the middle and the state colour fills the background', () => {
  const img = decodePng(png(keyImage({ state: 'done', logo: red })));
  assert.equal(hex(img.at(72, 50)), '#ff0000');
  assert.equal(hex(img.at(72, 4)), '#1f9d4f');
});

test('the session title is stored hidden in the PNG and never drawn', () => {
  const url = keyImage({ state: 'done', logo: red, description: 'please edit the hook' });
  assert.equal(pngDescription(png(url)), 'please edit the hook');
});

test('a needs-you key has a red border; a cloud key has a white cloud top-left', () => {
  const blocked = decodePng(png(keyImage({ state: 'blocked', logo: red })));
  assert.equal(hex(blocked.at(72, 3)), '#ff3b47');
  const cloud = decodePng(png(keyImage({ state: 'working', logo: red, cloud: true })));
  const local = decodePng(png(keyImage({ state: 'working', logo: red })));
  assert.notEqual(hex(cloud.at(25, 20)), hex(local.at(25, 20)));
});

test('an idle key is not dimmed: its logo is as bright as on a working key, with no dot', () => {
  const idle = decodePng(png(keyImage({ state: 'idle', logo: red })));
  assert.equal(hex(idle.at(72, 50)), '#ff0000');
  assert.equal(hex(idle.at(124, 20)), hex(idle.at(72, 4)));
});

test('a chosen background colours idle and working keys; needs-you and done keep theirs', () => {
  const at = state => hex(decodePng(png(keyImage({ state, logo: red, bg: '#2244aa' }))).at(72, 4));
  assert.equal(at('working'), '#2244aa');
  assert.equal(at('idle'), '#2244aa');
  assert.equal(at('done'), '#1f9d4f');
  assert.equal(at('blocked'), '#ff3b47');
});

test('a light key gets a dark band behind the name; a dark key does not', () => {
  const band = bg => decodePng(png(keyImage({ state: 'working', logo: red, bg }))).at(72, 136)[0];
  assert.ok(band('#ffffff') < 140, 'white key darkens under the name');
  assert.equal(band('#17171b'), 0x17);
});

test('a wiping key clears from the bottom up', () => {
  const half = decodePng(png(keyImage({ state: 'working', logo: red, wipe: 0.5 })));
  assert.equal(hex(half.at(72, 130)), '#0e0e11', 'the bottom half is cleared');
  assert.equal(hex(half.at(72, 30)), '#ff0000', 'the top half still shows the logo');
  const full = decodePng(png(keyImage({ state: 'working', logo: red, wipe: 1 })));
  assert.equal(hex(full.at(72, 30)), '#0e0e11');
});
