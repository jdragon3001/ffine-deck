// Renders key faces from the live plugin to PNGs for a visual check: node deck/render-key.mjs <outdir>
// k0 is a blocked local Claude key with no nickname (the repo name shows); k1 is a done cloud
// Codex key in a repo nicknamed Cosmos.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startDeck, record } from './fake-deck.mjs';
import { decodePng } from './png.mjs';

// Returns { 'repo-name': { texts, png }, nickname: { texts, png } }; png is the file written.
export async function renderKeys(out) {
  fs.mkdirSync(out, { recursive: true });
  const deck = await startDeck({ autoKeys: 2, config: { nicknames: { cosmos: 'Cosmos' } }, sessions: [
    record('a', { state: 'done', tool: 'codex', where: 'cloud', project: 'acme/cosmos', title: 'Add retry to upload worker',
      jump: { url: 'https://chatgpt.com/codex/tasks/a' } }),
    record('b', { state: 'blocked', project: '/code/ffine-deck', title: 'fix login' }),
  ] });
  const result = {};
  try {
    for (const [name, key] of [['repo-name', 'k0'], ['nickname', 'k1']]) {
      const svg = path.join(out, `${name}.svg`), png = path.join(out, `${name}.png`);
      fs.writeFileSync(svg, deck.svg(key));
      execFileSync('/opt/homebrew/bin/rsvg-convert', [svg, '-o', png]);
      result[name] = { texts: deck.texts(key), png };
    }
  } finally { deck.stop(); }
  return result;
}

// The PNG as text, 1 column per pixel and 1 row per 2 pixels: '#' where the pixel differs from the
// key's background colour, so the label, title and markers can be read without an image viewer.
function ascii(png) {
  const img = decodePng(fs.readFileSync(png));
  const bg = img.at(72, 38);
  const on = (x, y) => { const p = img.at(x, y); return p[3] === 255 && Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > 60; };
  const rows = [];
  for (let y = 10; y < 134; y += 2) { // inside the 10 px margin, clear of the corners and border
    let row = '';
    for (let x = 10; x < 134; x++) row += on(x, y) ? (on(x, y + 1) ? '#' : '^') : (on(x, y + 1) ? 'v' : ' ');
    rows.push(row.trimEnd());
  }
  const hex = '#' + img.at(72, 38).slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
  return `background ${hex}\n${rows.join('\n')}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [name, r] of Object.entries(await renderKeys(process.argv[2] ?? '.'))) {
    process.stdout.write(`== ${name}: ${r.png}\ntexts ${JSON.stringify(r.texts)}\n${ascii(r.png)}\n`);
  }
}
