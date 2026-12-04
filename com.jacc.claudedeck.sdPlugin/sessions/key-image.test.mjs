import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyImage, labelColor } from './key-image.mjs';
import { decodePng, encodePng, pngDescription, pngText } from './png.mjs';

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

test('a needs-you key has a red border; a badge top-left tells cloud, code and chat apart', () => {
  const blocked = decodePng(png(keyImage({ state: 'blocked', logo: red })));
  assert.equal(hex(blocked.at(72, 3)), '#ff3b47');
  const at = badge => decodePng(png(keyImage({ state: 'working', logo: red, badge })));
  const plain = at(null), cloud = at('cloud'), code = at('code'), chat = at('chat');
  assert.notEqual(hex(cloud.at(25, 20)), hex(plain.at(25, 20)));
  assert.notEqual(hex(code.at(17, 17)), hex(plain.at(17, 17)));   // the prompt's chevron
  assert.notEqual(hex(code.at(30, 26)), hex(plain.at(30, 26)));   // and its underscore
  assert.notEqual(hex(chat.at(24, 19)), hex(plain.at(24, 19)));   // the bubble's middle
  assert.equal(hex(code.at(24, 19)), hex(plain.at(24, 19)));      // which the prompt leaves empty
  assert.notEqual(hex(chat.at(17, 29)), hex(plain.at(17, 29)));   // the bubble's tail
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

test('no band along the bottom; the name is dark grey on a light key and white on a dark or coloured one', () => {
  assert.equal(hex(decodePng(png(keyImage({ state: 'working', logo: red, bg: '#ffffff' }))).at(72, 136)), '#ffffff', 'the bottom stays the key colour');
  assert.equal(labelColor({ state: 'working', bg: '#ffffff' }), '#1d1d1f');
  assert.equal(labelColor({ state: 'idle', bg: '#f2c94c' }), '#1d1d1f');
  assert.equal(labelColor({ state: 'working' }), '#ffffff');
  assert.equal(labelColor({ state: 'done', bg: '#ffffff' }), '#ffffff', 'done keys are green whatever the colour');
});

test('the name image is drawn centred along the bottom, and its text is kept in the PNG', () => {
  const name = decodePng(encodePng(20, 10, Buffer.from(Array.from({ length: 200 }, () => [0, 0, 255, 255]).flat())));
  const url = keyImage({ state: 'working', logo: red, title: 'Billing', label: name });
  const img = decodePng(png(url));
  assert.equal(hex(img.at(72, 131)), '#0000ff', 'inside the name box');
  assert.notEqual(hex(img.at(72, 120)), '#0000ff', 'above it');
  assert.equal(pngText(png(url), 'Title'), 'Billing');
});

test('a wiping key clears from the bottom up', () => {
  const half = decodePng(png(keyImage({ state: 'working', logo: red, wipe: 0.5 })));
  assert.equal(hex(half.at(72, 130)), '#0e0e11', 'the bottom half is cleared');
  assert.equal(hex(half.at(72, 30)), '#ff0000', 'the top half still shows the logo');
  const full = decodePng(png(keyImage({ state: 'working', logo: red, wipe: 1 })));
  assert.equal(hex(full.at(72, 30)), '#0e0e11');
});
