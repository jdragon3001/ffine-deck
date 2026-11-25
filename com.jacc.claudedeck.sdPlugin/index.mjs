// Plugin entry: routes each deck event to the action that owns the key.
import { connect } from './deck/connection.mjs';
import { claudeKeys } from './claude-status/keys.mjs';
import { newSession } from './claude-status/jump.mjs';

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
