// Adds the Claude Deck hooks to ~/.claude/settings.json (Claude Code) and ~/.codex/hooks.json (Codex).
// Keeps the first backup of each file it changes, leaves every other setting and hook alone, never adds one twice
// (one already there is pointed at this copy of the project and this Node.js, the one running now),
// and never touches ~/.codex/config.toml (so its notify setting stays exactly as it is).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TARGETS = [
  { file: path.join('.claude', 'settings.json'), hook: process.argv[2], marker: 'claude-status/hook.mjs',
    events: ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop', 'SessionEnd', 'SubagentStart', 'SubagentStop'] },
  { file: path.join('.codex', 'hooks.json'), hook: process.argv[3], marker: 'codex-status/hook.mjs',
    events: ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PostToolUse', 'Stop', 'SessionEnd', 'Interrupt'] },
];

// Read and check every file first, so a bad one stops the install before anything is written.
const plans = TARGETS.map(({ file: rel, hook, marker, events }) => {
  let file = path.join(os.homedir(), rel);
  let config = {};
  if (fs.existsSync(file)) {
    file = fs.realpathSync(file); // a link into someone's dotfiles stays a link
    try {
      config = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (config === null || typeof config !== 'object' || Array.isArray(config)) throw new Error('not a JSON object');
    } catch (e) {
      console.error(`Cannot read ${file}: ${e.message}. Nothing was changed; fix or move that file and run again.`);
      process.exit(1);
    }
  }
  config.hooks ??= {};
  const command = `"${process.execPath}" "${path.resolve(hook)}"`;
  let added = 0, moved = 0;
  for (const event of events) {
    const groups = (config.hooks[event] ??= []);
    const ours = groups.flatMap(g => g.hooks ?? []).filter(h => h.command?.includes(marker));
    for (const h of ours) if (h.command !== command) { h.command = command; moved++; }
    if (ours.length) continue;
    groups.push({ hooks: [{ type: 'command', command, timeout: 5 }] });
    added++;
  }
  return { rel, file, config, added, moved };
});

for (const { rel, file, config, added, moved } of plans) {
  if (added || moved) {
    if (fs.existsSync(file) && !fs.existsSync(`${file}.before-claude-deck`)) fs.copyFileSync(file, `${file}.before-claude-deck`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const mode = fs.existsSync(file) ? fs.statSync(file).mode & 0o777 : 0o600; // it may hold keys: stays as private as it was
    fs.rmSync(`${file}.tmp`, { force: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(config, null, 2) + '\n', { mode });
    fs.renameSync(`${file}.tmp`, file); // atomic, so a crash never leaves half a file
  }
  process.stdout.write(`    ~/${rel}: ${added ? `added to ${added} events` : moved ? 'updated' : 'already in place'}\n`);
}
