// The deck itself: the session keys, the New keys, the setup page, the cloud sources and the phones. One process
// hosts it (see join.mjs). The fifine app reaches it through `attach`, directly or over the bridge.
import { claudeKeys, ROWS } from '../sessions/keys.mjs';
import { openUrl } from '../sessions/jump.mjs';
import { newFace, startNew, asksFirst } from '../sessions/launcher.mjs';
import { readConfig, readLayout, writeLayout } from '../sessions/store.mjs';
import { lightColor, startLight } from '../sessions/light.mjs';
import { startSources } from '../sessions/cloud/sources.mjs';
import { serveSetup } from '../setup/server.mjs';
import { startPhones } from '../remote/phones-host.mjs';

const LONG_PRESS_MS = 800;
const COLUMNS = 5;
const SESSION = 'com.jacc.claudedeck.session', NEW = 'com.jacc.claudedeck.new', SETUP = 'com.jacc.claudedeck.setup';

// `server` is an http server already listening on the setup port (or null when that port is taken by something else).
export function startHost({ server, setupPort }) {
  const setupUrl = `http://127.0.0.1:${setupPort}/`;
  let sink = null; // sends one message to the fifine app, while it is connected
  const deck = {
    setImage: (context, image) => sink?.({ event: 'setImage', context, payload: { image, target: 0 } }),
    setTitle: (context, title) => sink?.({ event: 'setTitle', context, payload: { title, target: 0 } }),
  };

  // The New key: a press starts what the dashboard set for it (by default it asks with the picker), a hold
  // opens the setup page. Its face follows that setting and the all-keys colour.
  const newKeys = new Map(); // context -> { row, column }, rows counted from the top
  const downAt = new Map();
  const kindOf = context => readConfig().launchers?.[context] ?? 'ask';
  const lookOf = context => newFace(kindOf(context), readConfig().keyColor ?? null);
  const shown = new Map(); // context -> title|image last sent
  function paintNew(context) {
    const { image, title } = lookOf(context);
    if (shown.get(context) === title + image) return;
    shown.set(context, title + image);
    deck.setImage(context, image);
    deck.setTitle(context, ''); // the name is drawn into the image
  }
  setInterval(() => { for (const context of newKeys.keys()) paintNew(context); }, 1000).unref();

  // The deck's keys when it was last connected, so a phone shows the same deck without it; else a deck of 15.
  let layout = readLayout();
  const standIn = () => layout.filter(k => k.action === 'session');
  const standInNew = () => layout.filter(k => k.action === 'new');
  if (!layout.length) layout = Array.from({ length: ROWS * COLUMNS }, (_, i) => ({ context: i === ROWS * COLUMNS - 1 ? 'new-preview' : `preview-${i}`,
    row: Math.floor(i / COLUMNS), column: i % COLUMNS, folder: '', action: i === ROWS * COLUMNS - 1 ? 'new' : 'session' }));
  let layoutTimer;
  function keepLayout() {
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(() => {
      if (!sessionKeys.list().length) return;
      const next = [...sessionKeys.list().map(k => ({ ...k, action: 'session' })), ...[...newKeys].map(([context, k]) => ({ context, ...k, folder: '', action: 'new' }))];
      if (JSON.stringify(next) === JSON.stringify(layout)) return;
      layout = next;
      try { writeLayout(next); } catch {}
    }, 1000);
    layoutTimer.unref();
  }

  let phones = null;
  const sessionKeys = claudeKeys(deck, { setupUrl, standIn, onShow: () => phones?.changed(),
    onNotice: (context, kind) => phones?.notice(context, kind), onState: s => phones?.state(s) });

  const actions = {
    [SESSION]: sessionKeys,
    [NEW]: {
      willAppear: ({ context, payload }) => {
        newKeys.set(context, { row: ROWS - 1 - (payload.coordinates?.row ?? ROWS - 1), column: payload.coordinates?.column ?? 0 });
        shown.delete(context);
        paintNew(context);
      },
      willDisappear: ({ context }) => { newKeys.delete(context); shown.delete(context); },
      keyDown: ({ context }) => downAt.set(context, Date.now()),
      keyUp: ({ context }) => {
        const held = Date.now() - (downAt.get(context) ?? Date.now());
        downAt.delete(context);
        if (held >= LONG_PRESS_MS) openUrl(setupUrl);
        else startNew(kindOf(context), { setupUrl, context });
      },
    },
    [SETUP]: { keyUp: () => openUrl(setupUrl) },
  };
  function onEvent(msg) {
    actions[msg.action]?.[msg.event]?.(msg);
    if (msg.event === 'willAppear' || msg.event === 'willDisappear') { keepLayout(); phones?.changed(); }
  }

  // The fifine app connects: `send` takes messages for it, `present` is the keys it shows now. Returns how it
  // passes events on and how it leaves. A newer connection takes over from an older one.
  function attach(send, present = []) {
    const mine = msg => send(msg);
    const drop = () => { newKeys.clear(); shown.clear(); sessionKeys.clear(); };
    if (sink) drop();
    sink = mine;
    if (present.length) sessionKeys.batch(() => present.forEach(onEvent));
    return {
      event: msg => { if (sink === mine) onEvent(msg); },
      leave: () => { if (sink !== mine) return; sink = null; clearTimeout(layoutTimer); drop(); phones?.changed(); },
    };
  }

  // The setup page's picture of the deck: the session keys plus the New keys, each with what it starts.
  function preview() {
    const p = sessionKeys.preview();
    const extra = p.real ? [...newKeys].map(([context, k]) => ({ context, ...k })) : [{ context: 'new-preview', row: ROWS - 1, column: 4 }];
    const taken = new Set(extra.map(k => `${k.row},${k.column}`));
    return { real: p.real, keys: [...p.keys.filter(k => !taken.has(`${k.row},${k.column}`)),
      ...extra.map(k => ({ ...k, ...lookOf(k.context), launcher: kindOf(k.context) }))] };
  }

  // What a phone shows, and what its presses do. A New key that asks, and "+N more", open on the phone itself.
  function phoneView() {
    const v = sessionKeys.view();
    const real = sessionKeys.list().length > 0;
    const news = real ? [...newKeys].map(([context, k]) => ({ context, ...k })) : standInNew();
    return { pet: v.pet, aquarium: v.aquarium, live: real, columns: COLUMNS, rows: ROWS, keys: [...v.keys, ...news.map(k => ({ context: k.context, row: k.row, column: k.column,
      kind: 'new', title: lookOf(k.context).title, id: null, bg: null, image: lookOf(k.context).image, dim: null, launcher: kindOf(k.context) }))] };
  }
  function phonePress(context, id, hide) {
    const key = phoneView().keys.find(k => k.context === context);
    if (!key) return { result: 'moved' };
    if (key.kind === 'new') {
      if (hide) return { result: 'setup' };
      const ask = asksFirst(key.launcher, context);
      if (ask) return { result: 'picker', ...ask };
      startNew(key.launcher, { setupUrl, context });
      return { result: 'ok' };
    }
    return { result: sessionKeys.remote(context, id, hide) };
  }
  const launch = (kind, repo, open) => startNew(kind, { repo, open, setupUrl });

  phones = startPhones({ view: phoneView, press: phonePress, list: sessionKeys.remoteList, pressSession: sessionKeys.remoteSession, launch });
  if (server) serveSetup({ server, preview, launch, phone: phones.setup,
    keys: () => [...sessionKeys.list(), ...[...newKeys].map(([context, k]) => ({ context, ...k, folder: '', action: 'new' }))] });
  startLight(() => { const { light } = readConfig(); return lightColor(light, light?.status ? sessionKeys.remoteList().map(s => s.state) : []); });
  // DECK_SOURCES (JSON) overrides the source options in tests: { claudeBase, token, codexBin }.
  startSources(JSON.parse(process.env.DECK_SOURCES ?? '{}')); // cloud Claude and Codex sessions, polled into the same session store
  return { attach };
}
