// Adds the Claude Deck hook to every event it listens to in ~/.claude/settings.json.
// Keeps a backup, leaves every other setting and hook alone, and never adds it twice.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop', 'SessionEnd'];
const hookFile = path.resolve(process.argv[2]);
const command = `node "${hookFile}"`;
const file = path.join(os.homedir(), '.claude', 'settings.json');

const settings = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
settings.hooks ??= {};
let added = 0;
for (const event of EVENTS) {
  const groups = (settings.hooks[event] ??= []);
  const present = groups.some(g => g.hooks?.some(h => h.command?.includes('claude-status/hook.mjs')));
  if (present) continue;
  groups.push({ hooks: [{ type: 'command', command, timeout: 5 }] });
  added++;
}
if (added) {
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.before-claude-deck`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
}
process.stdout.write((added ? `    Added to ${added} events (backup: ${file}.before-claude-deck)` : '    Already in place') + "\n");
