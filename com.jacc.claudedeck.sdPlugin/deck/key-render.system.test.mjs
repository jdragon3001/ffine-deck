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
  const bg = img.at(72, 38); // empty face between the markers and the title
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
  assert.equal(hex(repo.at(72, 12)), '#5a0f14'); // blocked
});

test('the label sits along the bottom, centred and unclipped', () => {
  for (const img of [nick, repo]) {
    const b = ink(img, [20, 108, 124, 136]);
    assert.ok(b, 'ink in the bottom band');
    assert.ok(b.y1 <= 134 && b.x0 > 20 && b.x1 < 123, JSON.stringify(b));
    assert.ok(Math.abs((b.x0 + b.x1) / 2 - 72) <= 6, 'centred');
  }
});

test('the title fills the middle, above the label', () => {
  assert.ok(ink(nick, [10, 44, 134, 104]));
  assert.equal(ink(nick, [10, 104, 134, 112]), null, 'a clear gap between title and label');
});

test('the Codex marker and the cloud marker are visible inside the top corners', () => {
  const tool = ink(nick, [10, 10, 72, 38]);
  assert.ok(tool && tool.x0 > 10, JSON.stringify(tool));
  assert.ok(ink(nick, [74, 8, 108, 36]), 'cloud drawn');
  assert.equal(ink(repo, [74, 8, 108, 36]), null, 'a local session has no cloud');
});
