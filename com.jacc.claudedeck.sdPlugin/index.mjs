// Plugin entry, started by the fifine app: joins the deck's host (host/join.mjs), or hosts it.
import { connect } from './deck/connection.mjs';
import { join } from './host/join.mjs';

const keys = new Map(); // context -> its willAppear, with its latest settings: the keys to show a host that starts later
const app = connect(msg => {
  if (msg.event === 'willAppear' || msg.event === 'didReceiveSettings') keys.set(msg.context, { ...msg, event: 'willAppear' });
  if (msg.event === 'willDisappear') keys.delete(msg.context);
  link.event(msg);
});
const link = join({ send: app.send, present: () => [...keys.values()] });
