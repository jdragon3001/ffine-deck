// Plugin entry: routes each deck event to the action that owns the key.
import { connect } from './deck/connection.mjs';
import { claudeKeys } from './sessions/keys.mjs';
import { newSession } from './sessions/jump.mjs';
import { startSources } from './sessions/cloud/sources.mjs';

const settingsOf = new Map(); // context -> settings, for the "New Claude session" key

const actions = {
  'com.jacc.claudedeck.session': null, // filled below, once the connection exists
  'com.jacc.claudedeck.new': {
    willAppear: ({ context, payload }) => settingsOf.set(context, payload.settings ?? {}),
    didReceiveSettings: ({ context, payload }) => settingsOf.set(context, payload.settings ?? {}),
    keyUp: ({ context }) => newSession(settingsOf.get(context)?.mode ?? 'terminal'),
  },
};

const deck = connect(msg => actions[msg.action]?.[msg.event]?.(msg));
actions['com.jacc.claudedeck.session'] = claudeKeys(deck);
// DECK_SOURCES (JSON) overrides the source options in tests: { claudeBase, token, codexBin }.
startSources(JSON.parse(process.env.DECK_SOURCES ?? '{}')); // cloud Claude and Codex sessions, polled into the same session store
