// Renders key faces from the live plugin to PNGs for a visual check: node deck/render-key.mjs <outdir>
// k0 is a blocked local Claude key with no nickname (the repo name shows); k1 is a done cloud
// Codex key in a repo nicknamed Cosmos.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startDeck, record } from './fake-deck.mjs';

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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [name, r] of Object.entries(await renderKeys(process.argv[2] ?? '.'))) process.stdout.write(`${name} ${r.png} ${JSON.stringify(r.texts)}\n`);
}
