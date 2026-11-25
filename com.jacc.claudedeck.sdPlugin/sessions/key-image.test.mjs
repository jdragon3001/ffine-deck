import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyImage } from './key-image.mjs';

const svgOf = url => Buffer.from(url.split(',')[1], 'base64').toString();
const drawn = svg => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]);
const LOGO = 'data:image/png;base64,AAAA';

test('key image is an SVG data URL with the label escaped', () => {
  const url = keyImage({ state: 'blocked', label: 'a<b', logo: LOGO });
  assert.ok(url.startsWith('data:image/svg+xml;base64,'));
  assert.match(svgOf(url), /a&#60;b/);
});

test('a session key draws its logo and nickname but never the prompt', () => {
  const svg = svgOf(keyImage({ state: 'done', title: 'please edit the hook', label: 'Cosmos', logo: LOGO, cloud: true }));
  assert.deepEqual(drawn(svg), ['Cosmos']);
  assert.match(svg, /<image href="data:image\/png;base64,AAAA"/);
  assert.match(svg, /id="cloud"/);
  assert.match(svg, /<desc>please edit the hook<\/desc>/); // kept for tests and screen readers only
});

test('a local session has no cloud marker', () => {
  assert.doesNotMatch(svgOf(keyImage({ state: 'working', label: 'x', logo: LOGO })), /id="cloud"/);
});

test('the more key shows its text', () => {
  assert.match(svgOf(keyImage({ state: 'more', title: '+16 more' })), />\+16 more</);
});
