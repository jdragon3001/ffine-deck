// Runs the real install.sh against a scratch HOME, twice, and reads back what it wrote.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const INSTALL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'install.sh');
const NOTIFY = 'notify = [ "/Users/x/Computer Use.app/Contents/MacOS/Client", "turn-ended" ]';
const TOML = `${NOTIFY}\nmodel = "m"\n\n[desktop]\na = true\n`;
const CLAUDE_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop', 'SessionEnd'];
const CODEX_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PostToolUse', 'Stop', 'SessionEnd', 'Interrupt'];

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'install-'));
fs.mkdirSync(path.join(home, 'Library/Application Support/HotSpot/StreamDock/plugins'), { recursive: true });
fs.mkdirSync(path.join(home, '.codex'));
fs.writeFileSync(path.join(home, '.codex/config.toml'), TOML);
fs.mkdirSync(path.join(home, '.claude'));
fs.writeFileSync(path.join(home, '.claude/settings.json'), JSON.stringify({ theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'other' }] }] } }));
const stubs = fs.mkdtempSync(path.join(os.tmpdir(), 'stubs-'));
fs.writeFileSync(path.join(stubs, 'npm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 }); // the plugin's dependency install needs the network
// The real ones would quit and reopen the person's own fifine app, and start a real background service.
for (const tool of ['osascript', 'open', 'launchctl']) fs.writeFileSync(path.join(stubs, tool), `#!/bin/sh\necho "${tool} $@" >> "${stubs}/calls"\nexit 0\n`, { mode: 0o755 });
const install = () => spawnSync('bash', [INSTALL], { env: { ...process.env, HOME: home, CODE: '/none', PATH: `${stubs}:${process.env.PATH}` }, encoding: 'utf8' }); // no VS Code step: it needs the network
const read = f => fs.readFileSync(path.join(home, f), 'utf8');
const countOf = (cfg, event, marker) =>
  (cfg.hooks[event] ?? []).flatMap(g => g.hooks).filter(h => h.command.includes(marker)).length;

let trusted;
test('install.sh registers both tools\' hooks once, backs up what it changed, and leaves notify alone', () => {
  for (let run = 1; run <= 2; run++) {
    const r = install();
    assert.equal(r.status, 0, r.stderr);
    const claude = JSON.parse(read('.claude/settings.json'));
    const codex = JSON.parse(read('.codex/hooks.json'));
    for (const e of CLAUDE_EVENTS) assert.equal(countOf(claude, e, 'claude-status/hook.mjs'), 1, `claude ${e} run ${run}`);
    for (const e of CODEX_EVENTS) assert.equal(countOf(codex, e, 'codex-status/hook.mjs'), 1, `codex ${e} run ${run}`);
    assert.equal(claude.theme, 'dark');
    assert.equal(countOf(claude, 'Stop', 'other'), 1);
    const toml = read('.codex/config.toml');
    assert.ok(toml.split('\n').includes(NOTIFY), 'the notify line is byte-identical');
    assert.match(toml, /\.codex\/hooks\.json:stop:0:0"\]\ntrusted_hash = "sha256:/, 'Codex trusts the hook');
    assert.equal(toml, trusted ??= toml, 'a second run leaves config.toml as it was');
  }
  assert.equal(read('.codex/config.toml.before-claude-deck'), TOML);
  assert.equal(JSON.parse(read('.claude/settings.json.before-claude-deck')).hooks.Stop.length, 1);
  assert.ok(!fs.existsSync(path.join(home, '.codex/hooks.json.before-claude-deck')), 'a new file has nothing to back up');
});

test('install.sh installs the background service as a copy outside the repo, with what it needs to run', () => {
  const dir = path.join(home, 'Library/Application Support/AgentDeck');
  for (const f of ['service.mjs', 'host/join.mjs', 'remote/phones-host.mjs', 'setup/app.js', 'setup/page.html', 'images/logo.svg', 'node_modules/ws/package.json']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  assert.ok(!fs.existsSync(path.join(dir, 'node_modules/react')) && !fs.existsSync(path.join(dir, 'remote/fake-phone.mjs')));
  const plist = path.join(home, 'Library/LaunchAgents/com.jacc.agentdeck.plist');
  assert.equal(spawnSync('plutil', ['-lint', plist]).status, 0);
  assert.ok(fs.readFileSync(plist, 'utf8').includes(`${dir}/service.mjs`));
  assert.match(fs.readFileSync(path.join(stubs, 'calls'), 'utf8'), /launchctl bootstrap gui\/\d+ .*com\.jacc\.agentdeck\.plist/);
  assert.equal(spawnSync(process.execPath, ['--check', path.join(dir, 'service.mjs')]).status, 0);
});

// A bad existing file must stop the whole install before anything is written: no half-installed tools.
test('add-hooks.mjs refuses a malformed hooks file, exits non-zero, and changes neither file', () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'bad-'));
  fs.mkdirSync(path.join(h, '.claude')); fs.mkdirSync(path.join(h, '.codex'));
  const good = JSON.stringify({ theme: 'dark' }), bad = '{"hooks": {';
  fs.writeFileSync(path.join(h, '.claude/settings.json'), good);
  fs.writeFileSync(path.join(h, '.codex/hooks.json'), bad);
  const r = spawnSync('node', [path.join(path.dirname(INSTALL), 'add-hooks.mjs'), '/a/claude-status/hook.mjs', '/a/codex-status/hook.mjs'],
    { env: { ...process.env, HOME: h }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /hooks\.json/);
  assert.equal(fs.readFileSync(path.join(h, '.claude/settings.json'), 'utf8'), good);
  assert.equal(fs.readFileSync(path.join(h, '.codex/hooks.json'), 'utf8'), bad);
  assert.deepEqual(fs.readdirSync(path.join(h, '.claude')), ['settings.json']);
});
