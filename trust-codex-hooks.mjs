// Trusts the Claude Deck hook in Codex, so Codex runs it. Codex only runs a hook whose hash is saved
// in ~/.codex/config.toml, and only Codex can compute that hash, so this asks Codex's own app-server
// to list the hooks and to write the trust, the same two calls its /hooks screen makes.
// Exits 3 when the hook is not trusted, so the installer can say what is left to do.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const CODEX = process.env.CODEX_BIN ?? ['/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex',
  ...[...(process.env.PATH ?? '').split(':'), '/opt/homebrew/bin', '/usr/local/bin'].map(dir => path.join(dir, 'codex'))].find(f => fs.existsSync(f));
const CONFIG = path.join(os.homedir(), '.codex', 'config.toml');
const MARKER = 'codex-status/hook.mjs';
const fallback = why => { console.log(`    Not trusted (${why}). In Codex open /hooks (app: Settings > Hooks) and trust the Claude Deck hook.`); process.exit(3); };

if (!CODEX || !fs.existsSync(CODEX)) { console.log('    Codex was not found on this Mac; skipped.'); process.exit(3); }
const server = spawn(CODEX, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'] });
server.on('error', () => fallback('Codex would not start'));
const pending = new Map();
let counter = 0;
readline.createInterface({ input: server.stdout }).on('line', line => {
  let m;
  try { m = JSON.parse(line); } catch { return; } // a log line, not an answer
  pending.get(m.id)?.(m);
});
const call = (method, params) => new Promise((resolve, reject) => {
  const id = ++counter;
  const timer = setTimeout(() => reject(new Error(`${method} timed out`)), 10000);
  pending.set(id, m => { clearTimeout(timer); m.error ? reject(new Error(m.error.message)) : resolve(m.result); });
  server.stdin.write(JSON.stringify({ id, method, params }) + '\n');
});
const deckHooks = async () => (await call('hooks/list', { cwds: [process.cwd()] })).data
  .flatMap(entry => entry.hooks).filter(h => h.command.includes(MARKER));

try {
  await call('initialize', { clientInfo: { name: 'claude-deck-installer', version: '1' } });
  server.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n');
  const todo = (await deckHooks()).filter(h => h.trustStatus !== 'trusted');
  if (todo.length) {
    if (fs.existsSync(CONFIG) && !fs.existsSync(`${CONFIG}.before-claude-deck`)) fs.copyFileSync(CONFIG, `${CONFIG}.before-claude-deck`);
    await call('config/batchWrite', {
      edits: [{ keyPath: 'hooks.state', mergeStrategy: 'upsert',
        value: Object.fromEntries(todo.map(h => [h.key, { trusted_hash: h.currentHash }])) }],
      reloadUserConfig: true,
    });
  }
  const left = (await deckHooks()).filter(h => h.trustStatus !== 'trusted');
  if (left.length) fallback(`${left.length} hooks still untrusted`);
  console.log(`    Codex trusts the deck hook (${todo.length} newly trusted).`);
} catch (e) {
  fallback(e.message);
} finally {
  server.kill();
}
