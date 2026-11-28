// Plugin entry: routes each deck event to the action that owns the key.
import { connect } from './deck/connection.mjs';
import { claudeKeys, ROWS } from './sessions/keys.mjs';
import { newSession, openUrl } from './sessions/jump.mjs';
import { readConfig } from './sessions/store.mjs';
import { keyImage } from './sessions/key-image.mjs';
import { logoFor } from './sessions/logos.mjs';
import { startSources } from './sessions/cloud/sources.mjs';
import { serveSetup, DEFAULT_PORT } from './setup/server.mjs';

const setupPort = Number(process.env.DECK_SETUP_PORT ?? DEFAULT_PORT);
const setupUrl = `http://127.0.0.1:${setupPort}/`;
const LONG_PRESS_MS = 800;

// The "New session" key: a press starts a session (the setup page picks where), a hold opens the setup page.
const newKeys = new Map(); // context -> { row, column }, rows counted from the top
const downAt = new Map();
const newFaces = new Map(); // background colour -> PNG
const newColor = () => readConfig().keyColor ?? null;
const newLook = (bg = newColor()) => {
  if (!newFaces.has(bg)) newFaces.set(bg, keyImage({ state: 'new', logo: logoFor('claude'), plus: true, bg }));
  return newFaces.get(bg);
};
// The New key follows the all-keys colour set on the setup page.
let shownColor = null;
setInterval(() => {
  const bg = newColor();
  if (bg === shownColor) return;
  shownColor = bg;
  for (const context of newKeys.keys()) deck.setImage(context, newLook(bg));
}, 1000).unref();

const actions = {
  'com.jacc.claudedeck.session': null, // filled below, once the connection exists
  'com.jacc.claudedeck.new': {
    willAppear: ({ context, payload }) => {
      newKeys.set(context, { row: ROWS - 1 - (payload.coordinates?.row ?? ROWS - 1), column: payload.coordinates?.column ?? 0 });
      deck.setImage(context, newLook());
      deck.setTitle(context, 'New');
    },
    willDisappear: ({ context }) => newKeys.delete(context),
    keyDown: ({ context }) => downAt.set(context, Date.now()),
    keyUp: ({ context }) => {
      const held = Date.now() - (downAt.get(context) ?? Date.now());
      downAt.delete(context);
      if (held >= LONG_PRESS_MS) openUrl(setupUrl);
      else newSession(readConfig().newMode);
    },
  },
  'com.jacc.claudedeck.setup': {
    keyUp: () => openUrl(setupUrl),
  },
};

const deck = connect(msg => actions[msg.action]?.[msg.event]?.(msg));
const sessionKeys = claudeKeys(deck, { setupUrl });
actions['com.jacc.claudedeck.session'] = sessionKeys;

// The setup page's picture of the deck: the session keys plus the New session key.
function preview() {
  const p = sessionKeys.preview();
  const extra = p.real ? [...newKeys.values()] : [{ row: ROWS - 1, column: 4 }];
  const taken = new Set(extra.map(k => `${k.row},${k.column}`));
  return { real: p.real, keys: [...p.keys.filter(k => !taken.has(`${k.row},${k.column}`)),
    ...extra.map(k => ({ ...k, image: newLook(), title: 'New' }))] };
}

serveSetup({ port: setupPort, keys: sessionKeys.list, preview });
// DECK_SOURCES (JSON) overrides the source options in tests: { claudeBase, token, codexBin }.
startSources(JSON.parse(process.env.DECK_SOURCES ?? '{}')); // cloud Claude and Codex sessions, polled into the same session store
