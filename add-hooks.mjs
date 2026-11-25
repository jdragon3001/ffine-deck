// Adds the Claude Deck hooks to ~/.claude/settings.json (Claude Code) and ~/.codex/hooks.json (Codex).
// Keeps a backup of each file it changes, leaves every other setting and hook alone, never adds one twice,
// and never touches ~/.codex/config.toml (so its notify setting stays exactly as it is).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TARGETS = [
  { file: path.join('.claude', 'settings.json'), hook: process.argv[2], marker: 'claude-status/hook.mjs',
    events: ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop', 'SessionEnd'] },
  { file: path.join('.codex', 'hooks.json'), hook: process.argv[3], marker: 'codex-status/hook.mjs',
    events: ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PostToolUse', 'Stop', 'SessionEnd', 'Interrupt'] },
];

for (const { file: rel, hook, marker, events } of TARGETS) {
  const file = path.join(os.homedir(), rel);
  const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  config.hooks ??= {};
  let added = 0;
  for (const event of events) {
    const groups = (config.hooks[event] ??= []);
    if (groups.some(g => g.hooks?.some(h => h.command?.includes(marker)))) continue;
    groups.push({ hooks: [{ type: 'command', command: `node "${path.resolve(hook)}"`, timeout: 5 }] });
    added++;
  }
  if (added) {
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.before-claude-deck`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
  }
  process.stdout.write(`    ~/${rel}: ${added ? `added to ${added} events` : 'already in place'}\n`);
}
