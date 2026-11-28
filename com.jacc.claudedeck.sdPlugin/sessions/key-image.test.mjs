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

test('an idle key dims its logo', () => {
  const idle = decodePng(png(keyImage({ state: 'idle', logo: red })));
  assert.ok(idle.at(72, 50)[0] < 160);
});

test('a chosen background colours idle and working keys; needs-you and done keep theirs', () => {
  const at = state => hex(decodePng(png(keyImage({ state, logo: red, bg: '#2244aa' }))).at(72, 4));
  assert.equal(at('working'), '#2244aa');
  assert.equal(at('idle'), '#2244aa');
  assert.equal(at('done'), '#1f9d4f');
  assert.equal(at('blocked'), '#ff3b47');
});
