// Gives the deck the logo Terminal Coder shows for each project: copies it from the project's folder into
// ~/.claude/deck/logos/, where every host can read it.
// Terminal Coder is optional: nothing here loads it, and without it a project's own logo file is used.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { LOGO_DIR, PROJECTS_FILE, toPng } from './logos.mjs';
import { projectName } from './board.mjs';
import { knownRepos } from '../setup/server.mjs';

// The same search, in the same order, as findLogo in Terminal Coder's src/logo.js, so a key and a
// notification show the same picture. A logo set in Terminal Coder is saved as .vscode/logo.<ext>.
const DIRS = ['.vscode', '', 'public', 'assets', 'static', 'app', 'src/app', 'src/assets',
  'public/images', 'assets/images', 'images', 'img', 'resources', 'docs', '.github', 'build'];
const NAMES = ['logo', 'icon', 'apple-touch-icon', 'favicon', 'brand', 'mark'];
const EXTS = ['.png', '.svg', '.jpg', '.jpeg', '.webp', '.ico'];
const PATTERN = new RegExp(`^(${NAMES.join('|')})([-_.@][\\w.@-]*)?(${EXTS.map(e => '\\' + e).join('|')})$`, 'i');

function rank(file) {
  const lower = file.toLowerCase();
  return NAMES.findIndex(n => lower.startsWith(n)) * 100 + EXTS.indexOf(path.extname(lower)) * 10 + Math.min(file.length, 9);
}

export function findLogo(root) {
  for (const dir of DIRS) {
    let entries;
    try { entries = fs.readdirSync(path.join(root, dir)); } catch { continue; }
    const hits = entries.filter(f => PATTERN.test(f)).sort((a, b) => rank(a) - rank(b));
    if (hits.length) return { source: path.join(root, dir, hits[0]), uploaded: dir === '.vscode' };
  }
  return null;
}

export function syncProjectLogos() {
  let old = {};
  try { old = JSON.parse(fs.readFileSync(PROJECTS_FILE, 'utf8')); } catch {}
  const next = {};
  for (const root of knownRepos()) {
    const repo = projectName(root);
    if (next[repo]) continue; // two folders of one name: the one used last
    try { fs.readdirSync(root); } catch { if (old[repo]) next[repo] = old[repo]; continue; } // no access now: keep what it had
    const found = findLogo(root);
    if (!found) continue;
    const mtime = Math.round(fs.statSync(found.source).mtimeMs);
    if (old[repo]?.source === found.source && old[repo].mtime === mtime) { next[repo] = old[repo]; continue; }
    let file = `project-${crypto.createHash('sha1').update(found.source).digest('hex').slice(0, 12)}-${mtime}.png`;
    try { toPng(found.source, path.join(LOGO_DIR, file)); } catch { file = null; } // unreadable: the tool's logo, until it changes
    next[repo] = { ...found, mtime, file };
  }
  if (JSON.stringify(next) === JSON.stringify(old)) return;
  fs.mkdirSync(LOGO_DIR, { recursive: true });
  fs.writeFileSync(`${PROJECTS_FILE}.tmp`, JSON.stringify(next));
  fs.renameSync(`${PROJECTS_FILE}.tmp`, PROJECTS_FILE);
  const used = new Set(Object.values(next).map(p => p.file));
  for (const { file } of Object.values(old)) if (file && !used.has(file)) fs.rmSync(path.join(LOGO_DIR, file), { force: true });
}
