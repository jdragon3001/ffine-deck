// Lays out every D6 profile the fifine Control Deck app has: a New session key in the bottom-right
// corner and Agent session keys on every other key that is empty or already ours. Keys holding
// anything else are left alone. Run with the app quit (install.sh does that); each changed file is
// backed up first. The app names keys "column,row" and counts rows from the bottom.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const PROFILES = path.join(os.homedir(), 'Library', 'Application Support', 'HotSpot', 'StreamDock', 'profiles');
const COLUMNS = 5, ROWS = 3;
const NEW_AT = `${COLUMNS - 1},0`; // bottom-right
const OURS = /^com\.jacc\.claudedeck\./;
const TITLE = { TitleAlignment: 'bottom', FontSize: '12' }; // the same on every key, so names match in size

// The app's action ids look like r2y39n73-1hr5-91oj-f06w-3tj532868eze.
const actionId = () => {
  const s = Array.from(crypto.randomBytes(32), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
};
const action = (uuid, name, image) => ({
  ActionID: actionId(), Controller: '', Name: name, Settings: {}, State: 0, States: [{ Image: image, ...TITLE }], UUID: uuid,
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
      if (actions[at] && !OURS.test(actions[at].UUID)) continue;
      const [uuid, name, image] = at === NEW_AT
        ? ['com.jacc.claudedeck.new', 'New session', 'images/new']
        : ['com.jacc.claudedeck.session', 'Agent session', 'images/session'];
      if (actions[at]?.UUID === uuid) {
        const states = actions[at].States?.length ? actions[at].States : [{ Image: image }];
        if (states.every(st => st.TitleAlignment === TITLE.TitleAlignment && st.FontSize === TITLE.FontSize)) continue;
        actions[at] = { ...actions[at], States: states.map(st => ({ ...st, ...TITLE })) };
        added++;
        continue;
      }
      actions[at] = action(uuid, name, image);
      added++;
    }
  }
  if (!added) continue;
  fs.copyFileSync(file, `${file}.before-agent-deck`);
  fs.writeFileSync(file, JSON.stringify({ ...m, Actions: actions }, null, 4) + '\n');
  changed++;
  process.stdout.write(`    ${m.Name ?? dir}: laid out ${added} keys\n`);
}
if (!changed) process.stdout.write('    The deck is already laid out.\n');
