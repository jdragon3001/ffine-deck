// Fills the deck's empty keys with Agent session keys and puts a Deck setup key in one corner,
// in every D6 profile the fifine Control Deck app has. Keys that already hold anything are left
// alone. Run with the app quit (install.sh does that); each changed file is backed up first.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const PROFILES = path.join(os.homedir(), 'Library', 'Application Support', 'HotSpot', 'StreamDock', 'profiles');
const COLUMNS = 5, ROWS = 3;
const SETUP_AT = `${COLUMNS - 1},${ROWS - 1}`; // "column,row", the app's own key format

// The app's action ids look like r2y39n73-1hr5-91oj-f06w-3tj532868eze.
const actionId = () => {
  const s = Array.from(crypto.randomBytes(32), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
};
const action = (uuid, name, image) => ({
  ActionID: actionId(), Controller: '', Name: name, Settings: {}, State: 0, States: [{ Image: image }], UUID: uuid,
});

let changed = 0;
for (const dir of fs.existsSync(PROFILES) ? fs.readdirSync(PROFILES) : []) {
  const file = path.join(PROFILES, dir, 'manifest.json');
  let m;
  try { m = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
  if (!String(m.DeviceUUID ?? '').startsWith('D6')) continue;
  const actions = m.Actions ?? {};
  let added = 0;
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLUMNS; col++) {
      const at = `${col},${row}`;
      if (actions[at]) continue;
      actions[at] = at === SETUP_AT
        ? action('com.jacc.claudedeck.setup', 'Deck setup', 'images/setup')
        : action('com.jacc.claudedeck.session', 'Agent session', 'images/session');
      added++;
    }
  }
  if (!added) continue;
  fs.copyFileSync(file, `${file}.before-agent-deck`);
  fs.writeFileSync(file, JSON.stringify({ ...m, Actions: actions }, null, 4) + '\n');
  changed++;
  process.stdout.write(`    ${m.Name ?? dir}: filled ${added} empty keys\n`);
}
if (!changed) process.stdout.write('    Every key already holds something; nothing changed.\n');
