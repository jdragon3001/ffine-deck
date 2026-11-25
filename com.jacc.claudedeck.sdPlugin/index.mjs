// Plugin entry: routes each deck event to the action that owns the key.
import { connect } from './deck/connection.mjs';
import { claudeKeys } from './sessions/keys.mjs';
import { newSession, openUrl } from './sessions/jump.mjs';
import { startSources } from './sessions/cloud/sources.mjs';
import { serveSetup, DEFAULT_PORT } from './setup/server.mjs';

const setupPort = Number(process.env.DECK_SETUP_PORT ?? DEFAULT_PORT);

const settingsOf = new Map(); // context -> settings, for the "New Claude session" key

const actions = {
  'com.jacc.claudedeck.session': null, // filled below, once the connection exists
  'com.jacc.claudedeck.new': {
    willAppear: ({ context, payload }) => settingsOf.set(context, payload.settings ?? {}),
    didReceiveSettings: ({ context, payload }) => settingsOf.set(context, payload.settings ?? {}),
    keyUp: ({ context }) => newSession(settingsOf.get(context)?.mode ?? 'terminal'),
  },
  'com.jacc.claudedeck.setup': {
    keyUp: () => openUrl(`http://127.0.0.1:${setupPort}/`),
  },
};

const deck = connect(msg => actions[msg.action]?.[msg.event]?.(msg));
actions['com.jacc.claudedeck.session'] = claudeKeys(deck);
serveSetup({ port: setupPort, keys: actions['com.jacc.claudedeck.session'].list, preview: actions['com.jacc.claudedeck.session'].preview });
// DECK_SOURCES (JSON) overrides the source options in tests: { claudeBase, token, codexBin }.
startSources(JSON.parse(process.env.DECK_SOURCES ?? '{}')); // cloud Claude and Codex sessions, polled into the same session store
