// The "Claude session" key: watches the session files the hook writes and paints each key.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DECK_DIR, assignKeys, mostUrgent, shownState, projectName } from './state.mjs';
import { keyImage } from './key-image.mjs';
import { jumpTo, openFolder } from './jump.mjs';

const SESSIONS_DIR = path.join(DECK_DIR, 'sessions');

function alive(pid) {
  if (!pid) return true; // unknown: trust the file until SessionEnd removes it
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Reads every session file; deletes the ones whose Claude process has died without SessionEnd.
function readSessions() {
  let names = [];
  try { names = fs.readdirSync(SESSIONS_DIR).filter(n => n.endsWith('.json')); } catch {}
  const sessions = [];
  for (const n of names) {
    const file = path.join(SESSIONS_DIR, n);
    try {
      const s = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (alive(s.claudePid)) sessions.push(s);
      else fs.rmSync(file, { force: true });
    } catch {}
  }
  return sessions;
}

export function claudeKeys(deck) {
  const keys = new Map();   // context -> { context, folder, row, column }
  const seen = {};          // session id -> time its key was last pressed
  const painted = new Map(); // context -> last image sent, to skip repaints
  let sessions = [];
  let assigned = new Map();
  let blink = false;

  function paint() {
    assigned = assignKeys([...keys.values()], sessions);
    for (const key of keys.values()) {
      const list = assigned.get(key.context) ?? [];
      const top = mostUrgent(list, seen);
      const state = top ? shownState(top, seen[top.id]) : 'empty';
      const image = keyImage({
        state: top ? state : (key.folder ? 'idle' : 'empty'),
        name: key.folder ? projectName(key.folder) : top ? projectName(top.cwd) : '',
        detail: !top ? (key.folder ? 'no session' : '') : state === 'blocked' ? 'needs you' : (top.title ?? ''),
        count: list.length,
        blink: state === 'working' && blink,
      });
      if (painted.get(key.context) !== image) {
        painted.set(key.context, image);
        deck.setImage(key.context, image);
      }
    }
  }

  function refresh() { sessions = readSessions(); paint(); }

  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  let timer;
  fs.watch(SESSIONS_DIR, () => { clearTimeout(timer); timer = setTimeout(refresh, 50); });
  setInterval(() => { blink = !blink; paint(); }, 800);
  setInterval(refresh, 5000); // catches sessions whose process died

  const remember = ({ context, payload }) => {
    keys.set(context, {
      context,
      folder: (payload.settings?.folder ?? '').trim().replace(/^~(?=\/|$)/, os.homedir()),
      row: payload.coordinates?.row ?? 0,
      column: payload.coordinates?.column ?? 0,
    });
    painted.delete(context);
    deck.setTitle(context, ''); // the image carries the text
    refresh();
  };

  return {
    willAppear: remember,
    didReceiveSettings: remember,
    willDisappear: ({ context }) => { keys.delete(context); painted.delete(context); paint(); },
    keyUp: ({ context }) => {
      const top = mostUrgent(assigned.get(context) ?? [], seen);
      if (top) { seen[top.id] = Date.now(); paint(); jumpTo(top); }
      else if (keys.get(context)?.folder) openFolder(keys.get(context).folder);
    },
  };
}
