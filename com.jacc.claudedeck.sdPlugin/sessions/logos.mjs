// Key logos as decoded images: each tool's default (taken from the app installed on this Mac), or a
// repo's own logo uploaded on the setup page. All live in ~/.claude/deck/logos/ as 128px PNGs.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DECK_DIR } from './store.mjs';
import { decodePng } from './png.mjs';

export const LOGO_DIR = path.join(DECK_DIR, 'logos');

// Where each default comes from; the first file that exists wins.
const DEFAULT_SOURCES = {
  claude: ['/Applications/Claude.app/Contents/Resources/electron.icns'],
  codex: ['/Applications/ChatGPT.app/Contents/Resources/electron.icns',
    '/Applications/ChatGPT.app/Contents/Resources/icon-codex-dark-color.png'],
  chatgpt: ['/Applications/ChatGPT.app/Contents/Resources/electron.icns'],
};

// Any image macOS can read (png, jpeg, webp, heic, icns) becomes a square-fitted 128px PNG.
export function toPng(source, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  execFileSync('/usr/bin/sips', ['-s', 'format', 'png', '-Z', '128', source, '--out', dest], { stdio: 'ignore', timeout: 10e3 });
  if (!fs.existsSync(dest)) throw new Error('not an image');
}

const cache = new Map(); // file -> { mtime, image }
function load(file) {
  try {
    const { mtimeMs } = fs.statSync(file);
    const hit = cache.get(file);
    if (hit?.mtime === mtimeMs) return hit.image;
    const image = decodePng(fs.readFileSync(file));
    cache.set(file, { mtime: mtimeMs, image });
    return image;
  } catch { return null; }
}

function defaultLogo(tool) {
  const file = path.join(LOGO_DIR, `default-${tool}.png`);
  if (!fs.existsSync(file)) {
    const source = (DEFAULT_SOURCES[tool] ?? []).find(f => fs.existsSync(f));
    try { if (source) toPng(source, file); } catch {}
  }
  return load(file);
}

// The repo's own logo when one was uploaded, else the tool's.
export function logoFor(tool, repo, logos = {}) {
  const own = logos[repo];
  if (own && /^[\w.-]+\.png$/.test(own)) {
    const image = load(path.join(LOGO_DIR, own));
    if (image) return image;
  }
  return tool ? defaultLogo(tool) : null;
}
