// New keys: what a key set to start something shows, and what its press does (start it, or open the picker).
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { readConfig } from './store.mjs';
import { launch } from './jump.mjs';
import { keyImage } from './key-image.mjs';
import { logoFor } from './logos.mjs';
import { decodePng } from './png.mjs';

// kind -> [the tool whose logo it shows, the key's title]
export const NEW_LOOK = {
  ask: [null, 'New'],
  'claude-code': ['claude', 'Claude Code'],
  codex: ['codex', 'Codex'],
  'claude-chat': ['claude', 'Claude chat'],
  'chatgpt-chat': ['chatgpt', 'ChatGPT'],
};

// "Ask me each time" can start anything, so it shows the Agent Deck logo rather than one app's.
const DECK_LOGO = new URL('../images/plugin@2x.png', import.meta.url);
let deckLogo;
const logoOf = kind => (kind === 'ask' ? (deckLogo ??= decodePng(fs.readFileSync(DECK_LOGO))) : logoFor(NEW_LOOK[kind]?.[0] ?? 'claude'));

const faces = new Map(); // kind + colour -> PNG
export function newFace(kind, bg = null) {
  const key = `${kind}|${bg}`;
  if (!faces.has(key)) faces.set(key, keyImage({ state: 'new', logo: logoOf(kind), plus: true, bg }));
  return { image: faces.get(key), title: NEW_LOOK[kind]?.[1] ?? 'New' };
}

const OPENER = process.env.DECK_OPENER ?? '/usr/bin/open';
const CHROME = process.env.DECK_CHROME ?? '/Applications/Google Chrome.app';

// The picker: a small window with no browser bar (Chrome's app mode), or a browser tab without Chrome.
export function openPicker(url) {
  const args = fs.existsSync(CHROME) ? ['-na', CHROME, '--args', `--app=${url}`, '--window-size=460,620'] : [url];
  execFile(OPENER, args, () => {});
}

// What pressing a New key of `kind` does; `repo` comes from the picker.
export function startNew(kind, { repo = null, setupUrl } = {}) {
  if (kind === 'ask') return openPicker(new URL('new', setupUrl).href);
  const c = readConfig();
  launch(kind, { repo, claudeOpen: c.claudeOpen ?? c.newMode ?? 'terminal', codexOpen: c.codexOpen ?? 'app' });
}
