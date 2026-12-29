// Renders real key faces with rsvg-convert and reads the PNG pixels: where the ink falls, not just what text exists.
// Each run starts the plugin and a converter, so it takes a few hundred ms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderKeys } from './render-key.mjs';
import { decodePng } from './png.mjs';

// The bounding box of solid pixels that differ from the key's background colour inside a region.
// Regions stay inside the 10 px margin, clear of the rounded corners and the blocked key border (the bottom band starts 20 px in).
function ink(img, [x0, y0, x1, y1]) {
  const bg = img.at(72, 101); // empty face between the logo and the label
  let box = null;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = img.at(x, y);
      const far = Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > 60;
      if (p[3] === 255 && far) {
        box = box ? { x0: Math.min(box.x0, x), x1: Math.max(box.x1, x), y0: Math.min(box.y0, y), y1: Math.max(box.y1, y) }
          : { x0: x, x1: x, y0: y, y1: y };
      }
    }
  }
  return box;
}
const hex = p => '#' + p.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');

const keys = await renderKeys(fs.mkdtempSync(path.join(os.tmpdir(), 'render-')));
const nick = decodePng(fs.readFileSync(keys.nickname.png));
const repo = decodePng(fs.readFileSync(keys['repo-name'].png));

test('the nickname key reads Cosmos; the key with no nickname reads its repo name', () => {
  assert.ok(keys.nickname.texts.includes('Cosmos'));
  assert.ok(keys['repo-name'].texts.includes('ffine-deck'));
  assert.ok(!keys['repo-name'].texts.includes('Cosmos'));
});

test('each key is painted in its state colour', () => {
  assert.equal(hex(nick.at(72, 2)), '#1f9d4f'); // done
  assert.equal(hex(repo.at(72, 12)), '#3a0b10'); // blocked
});

test('the bottom band stays clear for the title the app draws there', () => {
  for (const img of [nick, repo]) assert.equal(ink(img, [24, 104, 120, 134]), null);
});

test('the logo fills the middle, with a clear gap above the label', () => {
  for (const img of [nick, repo]) {
    const b = ink(img, [30, 16, 114, 98]);
    assert.ok(b && b.x1 - b.x0 > 50 && b.y1 - b.y0 > 50, JSON.stringify(b));
    assert.equal(ink(img, [10, 97, 134, 107]), null, 'a clear gap between logo and label');
  }
});

test('the top-left badge is a cloud on a cloud session and a terminal prompt on a local one', () => {
  const cloudTop = [24, 14, 32, 22]; // inside the cloud, and above the prompt's underscore
  assert.ok(ink(nick, cloudTop), 'cloud drawn');
  assert.ok(ink(repo, [14, 12, 42, 32]), 'prompt drawn');
  assert.equal(ink(repo, cloudTop), null, 'a local session has no cloud');
});
