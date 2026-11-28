// Plugin entry: routes each deck event to the action that owns the key.
import { connect } from './deck/connection.mjs';
import { claudeKeys, ROWS } from './sessions/keys.mjs';
import { openUrl } from './sessions/jump.mjs';
import { newFace, startNew } from './sessions/launcher.mjs';
import { readConfig } from './sessions/store.mjs';
import { startSources } from './sessions/cloud/sources.mjs';
import { serveSetup, DEFAULT_PORT } from './setup/server.mjs';

const setupPort = Number(process.env.DECK_SETUP_PORT ?? DEFAULT_PORT);
const setupUrl = `http://127.0.0.1:${setupPort}/`;
const LONG_PRESS_MS = 800;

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

const actions = {
  'com.jacc.claudedeck.session': null, // filled below, once the connection exists
  'com.jacc.claudedeck.new': {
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
  'com.jacc.claudedeck.setup': {
    keyUp: () => openUrl(setupUrl),
  },
};

const deck = connect(msg => actions[msg.action]?.[msg.event]?.(msg));
const sessionKeys = claudeKeys(deck, { setupUrl });
actions['com.jacc.claudedeck.session'] = sessionKeys;

// The setup page's picture of the deck: the session keys plus the New keys, each with what it starts.
function preview() {
  const p = sessionKeys.preview();
  const extra = p.real ? [...newKeys].map(([context, k]) => ({ context, ...k })) : [{ context: 'new-preview', row: ROWS - 1, column: 4 }];
  const taken = new Set(extra.map(k => `${k.row},${k.column}`));
  return { real: p.real, keys: [...p.keys.filter(k => !taken.has(`${k.row},${k.column}`)),
    ...extra.map(k => ({ ...k, ...lookOf(k.context), launcher: kindOf(k.context) }))] };
}

serveSetup({ port: setupPort, preview,
  keys: () => [...sessionKeys.list(), ...[...newKeys].map(([context, k]) => ({ context, ...k, folder: '', action: 'new' }))],
  launch: (kind, repo, open) => startNew(kind, { repo, open, setupUrl }) });
// DECK_SOURCES (JSON) overrides the source options in tests: { claudeBase, token, codexBin }.
startSources(JSON.parse(process.env.DECK_SOURCES ?? '{}')); // cloud Claude and Codex sessions, polled into the same session store
