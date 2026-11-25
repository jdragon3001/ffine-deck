import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyImage } from './key-image.mjs';

const svgOf = url => Buffer.from(url.split(',')[1], 'base64').toString();

test('key image is an SVG data URL with the label escaped', () => {
  const url = keyImage({ state: 'blocked', title: 'fix', label: 'a<b' });
  assert.ok(url.startsWith('data:image/svg+xml;base64,'));
  assert.match(svgOf(url), /a&#60;b/);
});

test('a cloud Codex session shows the title, the label, a Codex marker and a cloud marker', () => {
  const svg = svgOf(keyImage({ state: 'done', title: 'ship it', label: 'Cosmos', tool: 'codex', cloud: true }));
  assert.match(svg, />Cosmos</);
  assert.match(svg, />ship it</);
  assert.match(svg, />Codex</);
  assert.match(svg, /id="cloud"/);
});

test('a local Claude session has no cloud marker', () => {
  const svg = svgOf(keyImage({ state: 'working', title: 't', label: 'x', tool: 'claude' }));
  assert.match(svg, />Claude</);
  assert.doesNotMatch(svg, /id="cloud"/);
});

test('the more key shows its text', () => {
  assert.match(svgOf(keyImage({ state: 'more', title: '+16 more' })), />\+16 more</);
});
