// Renders key faces from the live plugin to PNGs for a visual check: node deck/render-key.mjs <outdir>
// One key has the nickname Cosmos, one has no nickname (repo name shows), one is the more key.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { startDeck, record } from './fake-deck.mjs';

const out = process.argv[2] ?? '.';
fs.mkdirSync(out, { recursive: true });
const deck = await startDeck({ autoKeys: 2, config: { nicknames: { cosmos: 'Cosmos' } }, sessions: [
  record('a', { state: 'done', tool: 'codex', where: 'cloud', project: 'acme/cosmos', title: 'Add retry to upload worker',
    jump: { url: 'https://chatgpt.com/codex/tasks/a' } }),
  record('b', { state: 'blocked', project: '/code/ffine-deck', title: 'fix login', updatedAt: Date.now() - 5000 }),
] });
for (const [name, key] of [['repo-name', 'k0'], ['nickname', 'k1']]) {
  fs.writeFileSync(path.join(out, `${name}.svg`), deck.svg(key));
  execFileSync('/opt/homebrew/bin/rsvg-convert', [path.join(out, `${name}.svg`), '-o', path.join(out, `${name}.png`)]);
  console.log(name, JSON.stringify(deck.texts(key)));
}
deck.stop();
