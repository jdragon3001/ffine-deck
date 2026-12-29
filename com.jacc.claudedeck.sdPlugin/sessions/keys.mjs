// The session key: reads the session records and paints each key from the board rules; a key the
// dashboard made a New key starts something instead.
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { DECK_DIR, SESSIONS_DIR, readSessions, removeSession, readConfig, hideSession, readSlots, writeSlots, readSeen, writeSeen } from './store.mjs';
import { URGENCY, visible, layout, mostUrgent, shownState, label, projectName, withBackground } from './board.mjs';
import { logoFor, ownLogo } from './logos.mjs';
import { keyImage, labelColor } from './key-image.mjs';
import { textImage } from './text.mjs';
import { layoutSea, createSeal, stepSea, pressSea, noticeSea, signature as seaSignature, renderSeaKey } from './sea.mjs';
import { encodePng } from './png.mjs';
import { hexRgb } from './key-pixels.mjs';
import { createPet, step as petStep, press as petPress, notice as petNotice, overlay as petOverlay } from './pet-life.mjs';
import { jumpTo, openFolder, openUrl } from './jump.mjs';
import { newFace, startNew } from './launcher.mjs';

// The time the rules use. Tests set DECK_CLOCK to a file holding a time in ms to move the clock.
function now() {
  try { return Number(fs.readFileSync(process.env.DECK_CLOCK, 'utf8')); } catch { return Date.now(); }
}

export const ROWS = 3; // the D6: 5 columns by 3 rows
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

// `setupUrl` is where the "+N more" key sends the person. For phones (see remote/): `standIn()` is the keys
// to show while no deck is connected, `onShow()` runs when what the keys show may have changed, `onNotice(context,
// kind)` when the pet is drawn to a key, and `onState(session)` when a session on the deck finishes or needs the person.
export function claudeKeys(deck, { setupUrl = 'http://127.0.0.1:47821/', standIn = () => [], onShow = () => {}, onNotice = () => {}, onState = () => {} } = {}) {
  const keys = new Map();    // context -> { context, folder, row, column }
  const seen = readSeen();   // session id -> time its key was last pressed, saved across restarts
  const painted = new Map(); // context -> last image sent, to skip repaints
  const downAt = new Map();  // context -> time its key went down
  const holds = new Map();   // context -> { timer, done }: a held session key wiping away
  let sessions = [];
  let config = readConfig();
  let assigned = new Map();
  let more = null;
  let slots = readSlots(); // session id -> the auto key it holds, so sessions never move
  let blink = false;
  // The deck pet, living on the empty keys. Test decks have none unless their config asks for one.
  const petKind = () => config.pet ?? (process.env.DECK_TEST === '1' ? 'none' : 'cat');
  // Seal mode turns the empty keys into an aquarium (sea.mjs); the other pets live in pet-life.mjs.
  const seaMode = () => petKind() === 'seal';
  // With the aquarium off the seal swims over the plain empty keys.
  const water = () => config.aquarium !== false;
  let sea = null, seal = null, seaLast = '';
  const seaFaces = new Map(); // context -> { sig, image }
  function seaFace(context, bg) {
    const sig = seaSignature(sea, seal, context) + (sea.water ? '' : bg), hit = seaFaces.get(context);
    if (hit?.sig === sig) return hit.image;
    const image = 'data:image/png;base64,' + encodePng(144, 144, renderSeaKey(sea, seal, context, bg ? hexRgb(bg) : undefined)).toString('base64');
    seaFaces.set(context, { sig, image });
    return image;
  }
  let pet = createPet(seaMode() ? 'none' : petKind());
  let petWorld = { keys: [] };           // the empty keys, as the last paint laid them out
  const lastState = new Map();           // session id -> state at the last refresh, for the pet's reactions

  // A pin set on the setup page beats the folder in the key's own settings panel.
  const pinned = k => expand(config.pins[k.context] ?? k.folder);

  // The face (PNG) and title of every key in `placed`, from the board rules; touches no deck state.
  // Images are cached by what they show, since drawing a PNG costs a few milliseconds.
  // `still` leaves out what moves (the blink and the pet).
  function facesFor(all, still = false) {
    const faces = new Map();
    // Keys the dashboard made New keys start something; the rest show sessions.
    for (const key of all.filter(k => launcherOf(k.context))) faces.set(key.context, newFace(launcherOf(key.context), config.keyColor ?? null));
    const placed = all.filter(k => !launcherOf(k.context));
    const shown = visible(withBackground(sessions, now()), { now: now(), seen, ...config });
    const result = layout(placed, shown, { slots, group: config.order === 'grouped' });
    for (const key of placed) {
      const list = result.assigned.get(key.context) ?? [];
      const top = mostUrgent(list, seen);
      const state = top ? shownState(top, seen[top.id]) : 'empty';
      if (result.more?.context === key.context) {
        const title = `+${result.more.count} more`;
        faces.set(key.context, { image: face({ state: 'more', bg: config.keyColor ?? null, title }), title });
      } else if (top) {
        // A chat has no repo, so its key reads the chat's own title.
        const own = top.where === 'chat' ? top.title.slice(0, 18) : label(top.project, config.nicknames);
        const name = (config.names?.[top.id] || own) + (list.length > 1 ? ` ×${list.length}` : '');
        // A project's own logo already says it is a coding session, so it needs no terminal prompt.
        const code = ownLogo(projectName(top.project), config.logos) ? null : 'code';
        const look = { state, badge: { cloud: 'cloud', chat: 'chat', local: code }[top.where] ?? null, blink: !still && state === 'working' && blink,
          logo: [top.tool, projectName(top.project)], description: top.title ?? '', bg: colorOf(projectName(top.project)) };
        faces.set(key.context, { image: face({ ...look, title: name }), title: name, look: { ...look, title: name }, id: top.id, chat: top.where === 'chat' });
      } else {
        const bg = config.emptyColors?.[key.context] ?? config.emptyColor ?? null;
        faces.set(key.context, key.folder
          ? { image: face({ state: 'idle', logo: [null, projectName(key.folder)], bg: colorOf(projectName(key.folder)), title: label(key.folder, config.nicknames) }), title: label(key.folder, config.nicknames) }
          : still ? { image: face({ state: 'empty', bg }), title: '', empty: true, bg }
          : { image: sea && seaMode() && sea.keys.some(k => k.context === key.context) ? seaFace(key.context, bg)
              : face({ state: 'empty', bg, pet: petOverlay(pet, petWorld, key.context) }), title: '', empty: true });
      }
    }
    return { ...result, faces };
  }

  // Presses older than two days can no longer matter: every session they could affect has left.
  function press(id) {
    seen[id] = now();
    for (const [k, t] of Object.entries(seen)) if (now() - t > 48 * 3600e3) delete seen[k];
    try { writeSeen(seen); } catch {}
  }

  // Holding a session key wipes it away from the bottom up; when the wipe reaches the top the session
  // is hidden at once, still held. Letting go sooner puts the key back and counts as a press.
  function startHold(context) {
    const top = mostUrgent(assigned.get(context) ?? [], seen);
    const look = facesFor(placedKeys()).faces.get(context)?.look;
    if (!top || !look || more?.context === context) return;
    const start = Date.now();
    const hold = { done: false, timer: setInterval(() => {
      const wipe = Math.min(1, (Date.now() - start) / LONG_PRESS_MS);
      deck.setImage(context, face({ ...look, blink: false, wipe: Math.round(wipe * 12) / 12 }));
      if (wipe < 1) return;
      clearInterval(hold.timer);
      hold.done = true;
      hideSession(top.id);
      refresh();
    }, 60) };
    holds.set(context, hold);
  }

  const launcherOf = context => config.launchers?.[context] ?? null;

  const colorOf = repo => config.colors?.[repo] ?? config.keyColor ?? null;

  const drawn = new Map(); // what a face shows -> PNG data URL
  // `title` is the key's name: drawn into the image, in a colour that stands out from the key.
  function face({ logo, ...look }) {
    if (look.pet) return keyImage(look); // a pet frame: drawn fresh, never cached
    delete look.pet;
    const image = logo ? logoFor(logo[0], logo[1], config.logos) : null;
    const key = JSON.stringify([look, logo, image ? ownLogo(logo[1], config.logos) ?? logo[0] : null]);
    if (!drawn.has(key)) {
      if (drawn.size > 500) drawn.clear();
      drawn.set(key, keyImage({ ...look, logo: image, label: textImage(look.title, labelColor(look)) }));
    }
    return drawn.get(key);
  }

  const placedKeys = () => [...keys.values()].map(k => ({ ...k, folder: pinned(k) }));

  function paint() {
    let faces, next;
    const all = placedKeys();
    ({ assigned, more, faces, slots: next } = facesFor(all));
    const spot = k => ({ context: k.context, row: k.row, column: k.column });
    petWorld = { keys: all.filter(k => faces.get(k.context)?.empty).map(spot), all: all.map(spot) };
    // The aquarium follows the empty keys: laid out again whenever they change (the seal swims on).
    if (seaMode()) {
      const id = petWorld.keys.map(k => k.context).sort().join('|');
      if (!sea || sea.id !== id || sea.water !== water()) { sea = layoutSea(petWorld.keys, water()); seaFaces.clear(); seaLast = ''; } // the ticker repaints with it
      seal ??= createSeal();
    } else if (sea) { sea = null; seal = null; seaFaces.clear(); }
    if (keys.size && JSON.stringify(next) !== JSON.stringify(slots)) { slots = next; try { writeSlots(slots); } catch {} }
    for (const [context, { image, title }] of faces) {
      const last = painted.get(context);
      if (holds.has(context)) continue; // the hold animation owns this key until it is let go
      if (last?.image !== image) deck.setImage(context, image);
      if (!last) deck.setTitle(context, ''); // the name is in the image; the app's own white title would cover it
      painted.set(context, { image, title });
    }
  }

  // What the D6 shows now; with no session keys placed yet, a deck of 15 auto keys stands in.
  function preview() {
    const real = keys.size > 0;
    const placed = real ? placedKeys() : Array.from({ length: 15 }, (_, i) =>
      ({ context: `preview-${i}`, row: Math.floor(i / 5), column: i % 5, folder: '' }));
    const { faces, assigned: on } = facesFor(placed);
    return { real, keys: placed.map(k => ({ context: k.context, row: k.row, column: k.column, ...faces.get(k.context),
      ids: (on.get(k.context) ?? []).map(x => x.id), launcher: launcherOf(k.context) })) };
  }

  // What a phone shows: the deck's keys (or the stand-ins while no deck is connected), each with a still face,
  // its other blink frame (`dim`), what it is, and the session on it (`id`), which a press must name.
  const shownKeys = () => (keys.size ? placedKeys() : standIn());
  function view() {
    const placed = shownKeys();
    const { faces, more: m } = facesFor(placed, true);
    return { pet: petKind(), aquarium: water(), keys: placed.map(k => {
      const f = faces.get(k.context);
      const kind = launcherOf(k.context) ? 'new' : m?.context === k.context ? 'more' : f.id ? 'session' : f.empty ? 'empty' : 'folder';
      return { context: k.context, row: k.row, column: k.column, kind, title: f.title, id: f.id ?? null, state: f.look?.state ?? null, chat: f.chat ?? false, bg: f.bg ?? null,
        image: kind === 'empty' ? null : f.image, dim: f.look?.state === 'working' ? face({ ...f.look, blink: true }) : null, launcher: launcherOf(k.context) };
    }) };
  }

  const onDeck = () => visible(withBackground(sessions, now()), { now: now(), seen, ...config });
  function act(session, hide) {
    if (hide) { hideSession(session.id); return refresh(); }
    press(session.id); paint(); jumpTo(session); onShow();
  }

  // A press or hold made on a phone. The phone names the session it saw on the key, because the keys may have
  // moved on while the press travelled: if that session is no longer the one there, nothing happens ('moved').
  function remote(context, id, hide = false) {
    const key = shownKeys().find(k => k.context === context);
    if (!key) return 'moved';
    const { assigned: on, more: m } = facesFor(shownKeys(), true);
    if (m?.context === context) return 'more';
    const top = mostUrgent(on.get(context) ?? [], seen);
    if ((top?.id ?? null) !== (id ?? null)) return 'moved';
    if (top) act(top, hide);
    else if (key.folder && !hide) openFolder(key.folder);
    return 'ok';
  }

  // The same from the phone's list of sessions, which has no keys.
  function remoteSession(id, hide = false) {
    const s = onDeck().find(x => x.id === id);
    if (!s) return 'moved';
    act(s, hide);
    return 'ok';
  }

  // Every session on the deck, for the phone's "+N more" list; the most urgent first.
  const remoteList = () => onDeck().map(s => ({ id: s.id, tool: s.tool, where: s.where, state: shownState(s, seen[s.id]), updatedAt: s.updatedAt,
    title: s.title ?? '', name: config.names?.[s.id] || (s.where === 'chat' ? s.title : label(s.project, config.nicknames)) }))
    .sort((a, b) => URGENCY[b.state] - URGENCY[a.state] || b.updatedAt - a.updatedAt);

  // What you are looking at in VS Code (the companion writes looking.json while a window has focus): a
  // finished session whose terminal (or Claude chat panel) is in front of you counts as seen, as if pressed.
  function lookedAt() {
    let look;
    try { look = JSON.parse(fs.readFileSync(path.join(DECK_DIR, 'looking.json'), 'utf8')); } catch { return; }
    let changed = false;
    for (const s of sessions) {
      if (s.where !== 'local' || s.state !== 'done' || !(look.at >= s.updatedAt) || seen[s.id] >= s.updatedAt) continue;
      const line = s.jump?.ancestors ?? [];
      const mine = (look.terminal && line.includes(look.terminal)) || (look.host && s.jump?.entrypoint === 'claude-vscode' && line.includes(look.host));
      if (mine) { seen[s.id] = look.at; changed = true; }
    }
    if (changed) try { writeSeen(seen); } catch {}
  }

  function refresh() {
    sessions = loadSessions(); config = readConfig();
    lookedAt();
    if (pet.kind !== (seaMode() ? 'none' : petKind())) pet = createPet(seaMode() ? 'none' : petKind());
    paint();
    // The pet goes to look at a key whose session just arrived, finished or needs you.
    const shown = new Set(onDeck().map(s => s.id));
    const keyFor = id => [...assigned].find(([, list]) => list.some(x => x.id === id))?.[0];
    for (const s of sessions) {
      const was = lastState.get(s.id), at = keyFor(s.id);
      const kind = at && !was && lastState.size ? 'look' : at && was !== s.state && (s.state === 'done' || s.state === 'blocked') ? s.state : null;
      if (kind && seaMode()) noticeSea(sea, seal, petWorld.all, at, kind);
      else if (kind) petNotice(pet, petWorld, at, kind);
      if (kind) onNotice(at, kind);
      if (was && was !== s.state && shown.has(s.id) && (s.state === 'done' || s.state === 'blocked')) onState(s);
      lastState.set(s.id, s.state);
    }
    onShow();
  }

  // Twenty times a second the pet moves on; empty keys repaint only when what they show changed.
  let petAt = Date.now(), petSeen = '';
  setInterval(() => {
    const t = Date.now();
    if (seaMode()) { // the aquarium, at about 15 frames a second
      if (!sea || t - petAt < 66) return;
      stepSea(sea, seal, Math.min(t - petAt, 500));
      petAt = t;
      const now = petWorld.keys.map(k => seaSignature(sea, seal, k.context)).join('#');
      if (now !== seaLast) { seaLast = now; paint(); }
      return;
    }
    const dt = Math.min(t - petAt, 500);
    petAt = t;
    if (pet.kind === 'none') return;
    petStep(pet, dt, petWorld);
    const seen = JSON.stringify(petWorld.keys.map(k => petOverlay(pet, petWorld, k.context)));
    if (seen !== petSeen) { petSeen = seen; paint(); }
  }, 50);

  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  let timer;
  const onChange = () => { clearTimeout(timer); timer = setTimeout(refresh, 50); };
  fs.watch(SESSIONS_DIR, onChange);
  fs.watch(DECK_DIR, onChange); // config.json
  setInterval(() => { blink = !blink; paint(); }, 800);
  setInterval(refresh, 5000); // catches sessions that went quiet or whose process died

  let batching = false;
  const remember = ({ context, payload }) => {
    keys.set(context, {
      context,
      folder: payload.settings?.folder ?? '',
      row: ROWS - 1 - (payload.coordinates?.row ?? ROWS - 1), // the app counts rows from the bottom
      column: payload.coordinates?.column ?? 0,
    });
    painted.delete(context);
    if (!batching) refresh();
  };

  return {
    preview, view, remote, remoteSession, remoteList,
    // All of `fn`'s changes to the keys, painted once at the end.
    batch(fn) { batching = true; try { fn(); } finally { batching = false; } refresh(); },
    // The deck was disconnected: its keys go at once, and the sessions keep their places for when it comes back.
    clear() { for (const hold of holds.values()) clearInterval(hold.timer); holds.clear(); downAt.clear(); keys.clear(); painted.clear(); paint(); onShow(); },
    list: () => [...keys.values()].map(k => ({ context: k.context, row: k.row, column: k.column, folder: pinned(k) })),
    willAppear: remember,
    didReceiveSettings: remember,
    willDisappear: ({ context }) => { keys.delete(context); painted.delete(context); paint(); onShow(); },
    keyDown: ({ context }) => {
      downAt.set(context, Date.now());
      if (!launcherOf(context)) startHold(context);
    },
    keyUp: ({ context }) => {
      const held = Date.now() - (downAt.get(context) ?? Date.now());
      downAt.delete(context);
      const hold = holds.get(context);
      if (hold) { clearInterval(hold.timer); holds.delete(context); painted.delete(context); paint(); }
      if (hold?.done) return; // already hidden while held
      if (launcherOf(context)) return held >= LONG_PRESS_MS ? openUrl(setupUrl) : startNew(launcherOf(context), { setupUrl, context });
      if (more?.context === context) return openUrl(setupUrl); // the setup page lists every session
      const top = mostUrgent(assigned.get(context) ?? [], seen);
      if (top && held >= LONG_PRESS_MS) { hideSession(top.id); refresh(); }
      else if (top) { act(top, false); if (seaMode()) noticeSea(sea, seal, petWorld.all, context, 'look'); else petNotice(pet, petWorld, context, 'look'); } // the pet wonders what you pressed
      else if (keys.has(context) && pinned(keys.get(context))) openFolder(pinned(keys.get(context)));
      else if (petWorld.keys.some(k => k.context === context)) { if (seaMode()) pressSea(sea, seal, context); else petPress(pet, petWorld, context); paint(); } // the pet comes over, or is happy
    },
  };
}
