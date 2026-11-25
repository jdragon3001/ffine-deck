// The "Claude session" key: reads the session records and paints each key from the board rules.
import os from 'node:os';
import fs from 'node:fs';
import { DECK_DIR, SESSIONS_DIR, readSessions, removeSession, readConfig, hideSession } from './store.mjs';
import { visible, layout, mostUrgent, shownState, label, projectName } from './board.mjs';
import { logoFor } from './logos.mjs';
import { keyImage } from './key-image.mjs';
import { jumpTo, openFolder } from './jump.mjs';

// The time the rules use. Tests set DECK_CLOCK to a file holding a time in ms to move the clock.
function now() {
  try { return Number(fs.readFileSync(process.env.DECK_CLOCK, 'utf8')); } catch { return Date.now(); }
}

const LONG_PRESS_MS = 800; // a hold this long hides the session (the app sends a ~1s hold)

function alive(pid) {
  if (!pid) return true; // unknown: trust the record until its source removes it
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Every valid record; a local one whose process has died without cleaning up is deleted.
function loadSessions() {
  return readSessions().filter(s => alive(s.pid) || (removeSession(s.id), false));
}

const expand = folder => folder.trim().replace(/^~(?=\/|$)/, os.homedir());

export function claudeKeys(deck) {
  const keys = new Map();    // context -> { context, folder, row, column }
  const seen = {};           // session id -> time its key was last pressed
  const painted = new Map(); // context -> last image sent, to skip repaints
  const downAt = new Map();  // context -> time its key went down
  let sessions = [];
  let config = readConfig();
  let assigned = new Map();
  let more = null;
  let page = 0;
  let blink = false;

  // A pin set on the setup page beats the folder in the key's own settings panel.
  const pinned = k => expand(config.pins[k.context] ?? k.folder);

  // The face of every key in `placed`, from the board rules; touches no deck state.
  function facesFor(placed) {
    const shown = visible(sessions, { now: now(), seen, ...config });
    const result = layout(placed, shown, { seen, page });
    const faces = new Map();
    for (const key of placed) {
      const top = mostUrgent(result.assigned.get(key.context) ?? [], seen);
      const state = top ? shownState(top, seen[top.id]) : 'empty';
      faces.set(key.context, result.more?.context === key.context
        ? keyImage({ state: 'more', title: `+${result.more.count} more` })
        : top
          ? keyImage({ state, title: top.title, label: label(top.project, config.nicknames),
            logo: logoFor(top.tool, projectName(top.project), config.logos),
            cloud: top.where === 'cloud', count: result.assigned.get(key.context).length, blink: state === 'working' && blink })
          : keyImage({ state: key.folder ? 'idle' : 'empty',
            logo: key.folder ? logoFor(null, projectName(key.folder), config.logos) : '',
            label: key.folder ? label(key.folder, config.nicknames) : '' }));
    }
    return { ...result, faces };
  }

  const placedKeys = () => [...keys.values()].map(k => ({ ...k, folder: pinned(k) }));

  function paint() {
    let faces;
    ({ assigned, more, faces } = facesFor(placedKeys()));
    for (const [context, image] of faces) {
      if (painted.get(context) !== image) {
        painted.set(context, image);
        deck.setImage(context, image);
      }
    }
  }

  // What the D6 shows now; with no session keys placed yet, a deck of 15 auto keys stands in.
  function preview() {
    const real = keys.size > 0;
    const placed = real ? placedKeys() : Array.from({ length: 15 }, (_, i) =>
      ({ context: `preview-${i}`, row: Math.floor(i / 5), column: i % 5, folder: '' }));
    const { faces } = facesFor(placed);
    return { real, keys: placed.map(k => ({ row: k.row, column: k.column, image: faces.get(k.context) })) };
  }

  function refresh() { sessions = loadSessions(); config = readConfig(); paint(); }

  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  let timer;
  const onChange = () => { clearTimeout(timer); timer = setTimeout(refresh, 50); };
  fs.watch(SESSIONS_DIR, onChange);
  fs.watch(DECK_DIR, onChange); // config.json
  setInterval(() => { blink = !blink; paint(); }, 800);
  setInterval(refresh, 5000); // catches sessions that went quiet or whose process died

  const remember = ({ context, payload }) => {
    keys.set(context, {
      context,
      folder: payload.settings?.folder ?? '',
      row: payload.coordinates?.row ?? 0,
      column: payload.coordinates?.column ?? 0,
    });
    painted.delete(context);
    deck.setTitle(context, ''); // the image carries the text
    refresh();
  };

  return {
    preview,
    list: () => [...keys.values()].map(k => ({ context: k.context, row: k.row, column: k.column, folder: pinned(k) })),
    willAppear: remember,
    didReceiveSettings: remember,
    willDisappear: ({ context }) => { keys.delete(context); painted.delete(context); paint(); },
    keyDown: ({ context }) => downAt.set(context, Date.now()),
    keyUp: ({ context }) => {
      const held = Date.now() - (downAt.get(context) ?? Date.now());
      downAt.delete(context);
      if (more?.context === context) { page++; return paint(); }
      const top = mostUrgent(assigned.get(context) ?? [], seen);
      if (top && held >= LONG_PRESS_MS) { hideSession(top.id); refresh(); }
      else if (top) { seen[top.id] = now(); paint(); jumpTo(top); }
      else if (keys.has(context) && pinned(keys.get(context))) openFolder(pinned(keys.get(context)));
    },
  };
}
