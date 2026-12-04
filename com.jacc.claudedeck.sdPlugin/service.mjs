// The background service (launchd starts it at login): hosts the deck so phones work with the fifine app closed.
import { join } from './host/join.mjs';

join();
