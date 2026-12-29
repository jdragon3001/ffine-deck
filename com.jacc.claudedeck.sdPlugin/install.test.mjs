// Runs the real install.sh and get.sh against scratch HOMEs, on a Mac without Node.js or npm, and reads back what they wrote.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DECK_DIR } from './sessions/store.mjs';

const INSTALL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'install.sh');
const NOTIFY = 'notify = [ "/Users/x/Computer Use.app/Contents/MacOS/Client", "turn-ended" ]';
const TOML = `${NOTIFY}\nmodel = "m"\n\n[desktop]\na = true\n`;
const CLAUDE_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop', 'SessionEnd'];
const CODEX_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PostToolUse', 'Stop', 'SessionEnd', 'Interrupt'];

const REPO = path.dirname(INSTALL);
// The fifine app: only its own Node.js matters here. Its path keeps pgrep and pkill away from the person's real one.
const APP = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'app-')), 'fifine Control Deck.app');
fs.mkdirSync(path.join(APP, 'Contents/Helpers'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(APP, 'Contents/Helpers/node20'));
const STREAMDOCK = 'Library/Application Support/HotSpot/StreamDock';
// A HOME where the app has been opened; `serials` are the layouts it made ('' is its placeholder, before any deck).
function mac(serials = ['', 'C25A']) {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'install-'));
  fs.mkdirSync(path.join(h, STREAMDOCK, 'plugins'), { recursive: true });
  for (const s of serials) {
    fs.mkdirSync(path.join(h, STREAMDOCK, 'profiles', `p${s}.sdProfile`), { recursive: true });
    fs.writeFileSync(path.join(h, STREAMDOCK, 'profiles', `p${s}.sdProfile`, 'manifest.json'), JSON.stringify({ Name: 'Scenes 1', DeviceUUID: s ? 'D6-Pro' : 'D6', DeviceSerialNumber: s, Actions: {} }));
  }
  return h;
}
const layout = (h, serial) => JSON.parse(fs.readFileSync(path.join(h, STREAMDOCK, 'profiles', `p${serial}.sdProfile`, 'manifest.json'), 'utf8')).Actions;
const home = mac();
fs.mkdirSync(path.join(home, '.codex'));
fs.writeFileSync(path.join(home, '.codex/config.toml'), TOML);
fs.mkdirSync(path.join(home, '.claude'));
fs.writeFileSync(path.join(home, '.claude/settings.json'), JSON.stringify({ theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'other' }] }] } }));
const stubs = fs.mkdtempSync(path.join(os.tmpdir(), 'stubs-'));
// The real ones would quit and reopen the person's own fifine app, and start a real background service. `launchctl print` fails: no old service is left.
for (const tool of ['osascript', 'open', 'launchctl', 'ioreg']) fs.writeFileSync(path.join(stubs, tool), `#!/bin/sh\necho "${tool} $@" >> "${stubs}/calls"\n[ "$1" != print ]\n`, { mode: 0o755 });
// The setup page of the deck that has come up; every other address is the real curl's.
fs.writeFileSync(path.join(stubs, 'curl'), `#!/bin/sh\ncase "$NPM $*" in *127.0.0.1:47821*) echo "{\\"real\\":\${REAL:-true}}";; down*registry*) exit 22;; damaged*registry*) echo junk > "$6";; *) exec /usr/bin/curl "$@";; esac\n`, { mode: 0o755 });
const env = (h, extra) => ({ HOME: h, TMPDIR: os.tmpdir(), FIFINE_APP: APP, CODE: '/none', DECK_WAIT: '1', PATH: `${stubs}:/usr/bin:/bin:/usr/sbin:/sbin`, ...extra });
const install = (h = home, extra = {}) => spawnSync('/bin/bash', [INSTALL], { env: env(h, extra), encoding: 'utf8' });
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

test('the keys of the deck itself are laid out, 14 sessions and a New key', () => {
  const on = Object.values(layout(home, 'C25A')).map(a => a.UUID);
  assert.equal(on.filter(u => u === 'com.jacc.claudedeck.session').length, 14);
  assert.equal(layout(home, 'C25A')['4,0'].UUID, 'com.jacc.claudedeck.new');
});

const untouched = h => assert.ok(!fs.existsSync(path.join(h, '.claude')) && !fs.existsSync(path.join(h, '.codex')) && !fs.existsSync(path.join(h, 'Library/LaunchAgents')), 'nothing was changed');

test('with no deck plugged in yet it says so and changes nothing, though the app has a placeholder layout', () => {
  const h = mac(['']), r = install(h);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /has not seen your deck/);
  assert.deepEqual(layout(h, ''), {});
  untouched(h);
});

test('without the fifine app it says to install it, opens its download page, and changes nothing', () => {
  const h = mac([]), r = install(h, { FIFINE_APP: '/none.app' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /fifine Control Deck app is not installed/);
  assert.match(fs.readFileSync(path.join(stubs, 'calls'), 'utf8'), /open https:\/\/fifinemicrophone\.com/);
  untouched(h);
});

test('when the VS Code step fails, the rest is still installed', () => {
  const h = mac(), r = install(h, { CODE: '/usr/bin/false' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /That did not work, so a key may not find/);
  assert.match(r.stdout, /Done\. Your deck is working/);
  assert.ok(fs.existsSync(path.join(h, 'Library/LaunchAgents/com.jacc.agentdeck.plist')));
});

test('a hook left by an older copy is pointed at this one, and the first backup is kept', () => {
  const h = mac(), file = path.join(h, '.claude/settings.json');
  const old = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "/gone/claude-status/hook.mjs"' }] }] } });
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, old);
  fs.writeFileSync(`${file}.before-claude-deck`, 'the first backup');
  assert.equal(install(h).status, 0);
  const { command } = JSON.parse(fs.readFileSync(file, 'utf8')).hooks.Stop[0].hooks[0];
  assert.equal(spawnSync('/bin/sh', ['-c', command], { env: env(h), input: '{}' }).status, 0, command);
  assert.ok(command.includes(`${REPO}/`) && !command.includes('/gone/'));
  assert.equal(fs.readFileSync(`${file}.before-claude-deck`, 'utf8'), 'the first backup');
});

// get.sh as people paste it: read from a pipe. The download is this folder, packed the way GitHub packs it.
const archive = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'archive-')), 'project.tgz');
spawnSync('tar', ['-czf', archive, '-s', ',^\\.,ffine-deck-main,', '--exclude', './.git', '--exclude', 'node_modules', '--exclude', './phone/ios', '--exclude', './phone/android', '.'], { cwd: REPO });
const get = (h, source = archive, extra = {}) => spawnSync('/bin/bash', { input: fs.readFileSync(path.join(REPO, 'get.sh')), env: env(h, { AGENT_DECK_SOURCE: `file://${source}`, ...extra }), encoding: 'utf8' });

test('the pasted line downloads the project to ~/.agent-deck and installs from there; again, it updates and keeps the settings and logos', () => {
  const h = mac(), own = { 'config.json': '{"pet":"seal","nicknames":{"a":"B"}}', 'logos/a-1.png': 'a logo', 'seen.json': '{}' };
  assert.ok(DECK_DIR.endsWith('/.claude/deck'), 'where the deck keeps them');
  fs.mkdirSync(path.join(h, '.claude/deck/logos'), { recursive: true });
  for (const [f, text] of Object.entries(own)) fs.writeFileSync(path.join(h, '.claude/deck', f), text);
  for (let run = 1; run <= 2; run++) {
    const r = get(h);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Done\. Your deck is working/);
    assert.ok(!fs.existsSync(path.join(h, '.agent-deck/leftover')), 'the older copy is gone');
    fs.writeFileSync(path.join(h, '.agent-deck/leftover'), '');
    for (const [f, text] of Object.entries(own)) assert.equal(fs.readFileSync(path.join(h, '.claude/deck', f), 'utf8'), text, f);
  }
  assert.equal(fs.realpathSync(path.join(h, STREAMDOCK, 'plugins/com.jacc.claudedeck.sdPlugin')), fs.realpathSync(path.join(h, '.agent-deck/com.jacc.claudedeck.sdPlugin')));
  assert.ok(!fs.existsSync(path.join(h, '.agent-deck/phone')));
  assert.deepEqual(fs.readdirSync(h).filter(f => f.startsWith('.agent-deck')), ['.agent-deck']);
});

test('a failed download leaves the working copy, and a folder of the person\'s own is never replaced', () => {
  const h = mac(), mine = path.join(h, '.agent-deck');
  fs.mkdirSync(mine);
  fs.writeFileSync(path.join(mine, 'notes'), 'mine');
  assert.match(get(h).stderr, /did not put there/);
  fs.writeFileSync(path.join(mine, '.downloaded'), '');
  assert.match(get(h, '/none.tgz').stderr, /download did not work/);
  assert.equal(fs.readFileSync(path.join(mine, 'notes'), 'utf8'), 'mine');
  assert.deepEqual(fs.readdirSync(h).filter(f => f.startsWith('.agent-deck')), ['.agent-deck']);
});

test('an update keeps the keys the person moved, changed or emptied', () => {
  const h = mac(), file = path.join(h, STREAMDOCK, 'profiles/pC25A.sdProfile/manifest.json');
  assert.equal(install(h).status, 0);
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  m.Actions['2,1'] = m.Actions['4,0'];
  m.Actions['4,0'] = { UUID: 'com.jacc.claudedeck.setup' };
  delete m.Actions['0,0'];
  fs.writeFileSync(file, JSON.stringify(m));
  assert.equal(install(h).status, 0);
  assert.deepEqual(layout(h, 'C25A'), m.Actions);
});

test('the dependency is only used undamaged, and an update whose download fails still has it', () => {
  const h = mac(), ws = path.join(h, '.agent-deck/com.jacc.claudedeck.sdPlugin/node_modules/ws/package.json');
  for (const NPM of ['down', 'damaged']) {
    const r = get(h, archive, { NPM });
    assert.equal(r.status, 1);
    assert.match(r.stderr, NPM === 'down' ? /download did not work/ : /arrived damaged/);
    assert.ok(!fs.existsSync(ws));
    untouched(h);
  }
  assert.equal(get(h).status, 0); // the real download, checked against the lock file
  assert.equal(get(h, archive, { NPM: 'down' }).status, 0);
  assert.ok(fs.existsSync(ws));
});

test('a deck that reports no serial number is found on USB, wherever it stands in the list', () => {
  const h = mac(['']), bin = fs.mkdtempSync(path.join(os.tmpdir(), 'usb-'));
  fs.writeFileSync(path.join(bin, 'ioreg'), '#!/bin/sh\necho \'"idVendor" = 12610\'\nyes padding | head -200000\n', { mode: 0o755 });
  const r = install(h, { PATH: `${bin}:${env(h).PATH}` });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(Object.keys(layout(h, '')).length, 15);
});

test('a settings file only its owner may read stays that way', () => {
  const h = mac(), file = path.join(h, '.claude/settings.json');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, '{}', { mode: 0o600 });
  assert.equal(install(h).status, 0);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('trouble with Codex or the background service does not stop the keys, and it says what is left to do', () => {
  const h = mac(), bin = fs.mkdtempSync(path.join(os.tmpdir(), 'trouble-'));
  fs.writeFileSync(path.join(bin, 'codex'), '#!/bin/sh\necho not json\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'launchctl'), '#!/bin/sh\nexit 5\n', { mode: 0o755 });
  const r = install(h, { CODEX_BIN: path.join(bin, 'codex'), PATH: `${bin}:${env(h).PATH}` });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /It did not start/);
  assert.match(r.stdout, /open \/hooks in it once/);
  assert.equal(Object.keys(layout(h, 'C25A')).length, 15);
});

test('when the keys cannot be laid out the fifine app is opened again, and when they do not come up it does not say Done', () => {
  const h = mac(), dir = path.join(h, STREAMDOCK, 'profiles/pC25A.sdProfile'), calls = path.join(stubs, 'calls');
  fs.chmodSync(dir, 0o500);
  fs.writeFileSync(calls, '');
  const r = install(h);
  fs.chmodSync(dir, 0o700);
  assert.match(r.stderr, /could not be laid out/);
  const log = fs.readFileSync(calls, 'utf8');
  assert.ok(log.indexOf('open -a') > log.indexOf('quit app'), log);
  const again = install(h, { REAL: 'false', DECK_CHECK: '1' });
  assert.match(again.stdout, /has not come up yet/);
  assert.doesNotMatch(again.stdout, /Done\./);
});

test('a plugin folder copied in by hand is set aside for the link', () => {
  const h = mac(), at = path.join(h, STREAMDOCK, 'plugins/com.jacc.claudedeck.sdPlugin');
  fs.mkdirSync(at);
  assert.equal(install(h).status, 0);
  assert.equal(fs.readlinkSync(at), path.join(REPO, 'com.jacc.claudedeck.sdPlugin'));
});

// A bad existing file must stop the whole install before anything is written: no half-installed tools.
test('add-hooks.mjs refuses a malformed hooks file, exits non-zero, and changes neither file', () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'bad-'));
  fs.mkdirSync(path.join(h, '.claude')); fs.mkdirSync(path.join(h, '.codex'));
  const good = JSON.stringify({ theme: 'dark' }), bad = '{"hooks": {';
  fs.writeFileSync(path.join(h, '.claude/settings.json'), good);
  fs.writeFileSync(path.join(h, '.codex/hooks.json'), bad);
  const r = spawnSync(process.execPath, [path.join(path.dirname(INSTALL), 'add-hooks.mjs'), '/a/claude-status/hook.mjs', '/a/codex-status/hook.mjs'],
    { env: { ...process.env, HOME: h }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /hooks\.json/);
  assert.equal(fs.readFileSync(path.join(h, '.claude/settings.json'), 'utf8'), good);
  assert.equal(fs.readFileSync(path.join(h, '.codex/hooks.json'), 'utf8'), bad);
  assert.deepEqual(fs.readdirSync(path.join(h, '.claude')), ['settings.json']);
});
