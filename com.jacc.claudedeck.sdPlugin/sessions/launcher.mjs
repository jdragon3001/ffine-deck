// New keys: what a key set to start something shows, and what its press does (start it, or open the picker).
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { readConfig } from './store.mjs';
import { launch } from './jump.mjs';
import { keyImage, labelColor } from './key-image.mjs';
import { textImage } from './text.mjs';
import { logoFor } from './logos.mjs';

// kind -> [the tool whose logo it shows, the key's title]
export const NEW_LOOK = {
  ask: [null, 'New'],
  'claude-code': ['claude', 'Claude Code'],
  codex: ['codex', 'Codex'],
  'claude-chat': ['claude', 'Claude chat'],
  'chatgpt-chat': ['chatgpt', 'ChatGPT'],
};

// "Ask me each time" can start anything, so it shows a little pixel robot rather than one app's logo.
const BOT = [
  '.......aa.......',
  '.......ss.......',
  '..dddddddddddd..',
  '.dhhhhhhhhhhhhd.',
  'gdhhhhhhhhhhhhdg',
  'gdhheeehheeehhdg',
  'gdhhepehhepehhdg',
  '.dhhhhhhhhhhhhd.',
  '.dhhhmmmmmmhhhd.',
  '.dhhhhhhhhhhhhd.',
  '..dddddddddddd..',
  '....dbbbbbbd....',
  '..dbbbbbbbbbbd..',
  '..dbbbccbbbbbd..',
  '..dddddddddddd..',
  '................',
];
const BOT_COLORS = { a: [47, 211, 107], s: [138, 143, 152], d: [30, 33, 64], h: [108, 120, 232], g: [108, 120, 232],
  e: [255, 255, 255], p: [30, 33, 64], m: [47, 211, 107], b: [139, 92, 246], c: [242, 201, 76] };
const bot = (() => {
  const px = Buffer.alloc(16 * 16 * 4);
  BOT.forEach((row, y) => [...row].forEach((ch, x) => {
    if (!BOT_COLORS[ch]) return;
    px.set([...BOT_COLORS[ch], 255], (y * 16 + x) * 4);
  }));
  return { width: 16, height: 16, px, at: (x, y) => [...px.subarray((y * 16 + x) * 4, (y * 16 + x) * 4 + 4)] };
})();
const logoOf = kind => (kind === 'ask' ? bot : logoFor(NEW_LOOK[kind]?.[0] ?? 'claude'));

const faces = new Map(); // kind + colour -> PNG
export function newFace(kind, bg = null) {
  const key = `${kind}|${bg}`;
  const title = NEW_LOOK[kind]?.[1] ?? 'New';
  if (!faces.has(key)) faces.set(key, keyImage({ state: 'new', logo: logoOf(kind), plus: true, bg, title, label: textImage(title, labelColor({ state: 'new', bg })) }));
  return { image: faces.get(key), title: NEW_LOOK[kind]?.[1] ?? 'New' };
}

const OPENER = process.env.DECK_OPENER ?? '/usr/bin/open';
const CHROME = process.env.DECK_CHROME ?? '/Applications/Google Chrome.app';

// The picker: a small window with no browser bar (Chrome's app mode), or a browser tab without Chrome.
export function openPicker(url) {
  const args = fs.existsSync(CHROME) ? ['-na', CHROME, '--args', `--app=${url}`, '--window-size=440,520'] : [url];
  execFile(OPENER, args, () => {});
}

// Whether a press asks first, and what the picker is preset to: { kind, open } (each may be null), or null when it just starts.
// `context` is the key, for its own settings: whether a Claude Code or Codex key asks which repo
// (launchPick), and where it opens (launchOpen).
export function asksFirst(kind, context = null) {
  const c = readConfig();
  const picks = context && c.launchPick?.[context] && (kind === 'claude-code' || kind === 'codex');
  return kind === 'ask' || picks ? { kind: kind === 'ask' ? null : kind, open: (context && c.launchOpen?.[context]) ?? null } : null;
}

// What pressing a New key does. `repo` and `open` come from the picker.
export function startNew(kind, { repo = null, open = null, context = null, setupUrl } = {}) {
  const c = readConfig();
  const keyOpen = open ?? (context ? c.launchOpen?.[context] : null);
  if (kind === 'ask' || (!repo && asksFirst(kind, context))) {
    const url = new URL('new', setupUrl);
    if (kind !== 'ask') url.searchParams.set('kind', kind);
    if (keyOpen) url.searchParams.set('open', keyOpen);
    return openPicker(url.href);
  }
  launch(kind, { repo, claudeOpen: kind === 'claude-code' && keyOpen ? keyOpen : c.claudeOpen ?? c.newMode ?? 'terminal',
    codexOpen: kind === 'codex' && keyOpen && keyOpen !== 'tab' ? keyOpen : c.codexOpen ?? 'app' });
}
