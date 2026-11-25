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

test('the label sits along the bottom, centred and unclipped', () => {
  for (const img of [nick, repo]) {
    const b = ink(img, [20, 108, 124, 136]);
    assert.ok(b, 'ink in the bottom band');
    assert.ok(b.y1 <= 134 && b.x0 > 20 && b.x1 < 123, JSON.stringify(b));
    assert.ok(Math.abs((b.x0 + b.x1) / 2 - 72) <= 6, 'centred');
  }
});

test('the logo fills the middle, with a clear gap above the label', () => {
  for (const img of [nick, repo]) {
    const b = ink(img, [30, 16, 114, 98]);
    assert.ok(b && b.x1 - b.x0 > 50 && b.y1 - b.y0 > 50, JSON.stringify(b));
    assert.equal(ink(img, [10, 97, 134, 107]), null, 'a clear gap between logo and label');
  }
});

test('the cloud marker sits in the top-left corner only on a cloud session', () => {
  assert.ok(ink(nick, [14, 12, 42, 32]), 'cloud drawn');
  assert.equal(ink(repo, [14, 12, 42, 32]), null, 'a local session has no cloud');
});
