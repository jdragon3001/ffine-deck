import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readSessions } from '../store.mjs';
// Each test here spawns a stand-in codex process or opens a local socket, so it runs over the 5 ms integration line.
import { startState, step, pollOnce, startSources } from './sources.mjs';

const fixture = name => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-25T12:00:00Z');
const TOKEN = 'sk-ant-oat01-SECRET-TOKEN-VALUE';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-'));
// A stand-in codex binary: prints the given tasks as `codex cloud list --json` does.
function fakeCodex(dir, tasks) {
  const bin = path.join(dir, 'codex');
  fs.writeFileSync(bin, `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify({ tasks, cursor: null })}\nEOF\n`, { mode: 0o755 });
  return bin;
}
const codexTask = (id, status, ageMs) => ({
  id, url: `https://chatgpt.com/codex/tasks/${id}`, title: id, status,
  updated_at: new Date(NOW - ageMs).toISOString(), environment_label: 'acme/app',
});
const claudeItem = (id, status_bucket, ageMs, extra = {}) => ({
  id, title: id, status: 'active', status_bucket, worker_status: 'idle', environment_kind: 'anthropic_cloud',
  config: { origin: 'ios', outcomes: [{ type: 'git_repository', git_info: { repo: 'acme/web' } }] },
  created_at: new Date(NOW - ageMs - 1000).toISOString(), last_event_at: new Date(NOW - ageMs).toISOString(), ...extra,
});
function fakeClaude(items, seen = []) {
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: items(), next_cursor: null }));
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({ server, base: `http://127.0.0.1:${server.address().port}` })));
}
const files = dir => Object.fromEntries(readSessions(dir.sessions).map(r => [r.id, r]));
function setup() {
  const root = tmp();
  return { root, deck: root, sessions: path.join(root, 'sessions') };
}

test('Codex poller: each task from the last 24 hours becomes a cloud codex record with its task link', async () => {
  const d = setup();
  const codexBin = fakeCodex(d.root, [codexTask('task_a', 'ready', 3600e3), codexTask('task_old', 'ready', 30 * 24 * 3600e3)]);
  await pollOnce('codex-cloud', { dir: d.deck, now: NOW, codexBin });
  const got = files(d);
  assert.deepEqual(Object.keys(got), ['task_a']);
  assert.equal(got.task_a.tool, 'codex'); assert.equal(got.task_a.where, 'cloud');
  assert.equal(got.task_a.jump.url, 'https://chatgpt.com/codex/tasks/task_a');
  assert.equal(got.task_a.state, 'done');
  assert.equal(JSON.parse(fs.readFileSync(path.join(d.deck, 'sources.json'), 'utf8'))['codex-cloud'].state, 'connected');
});

test('Claude poller: each cloud session from the last 24 hours becomes a cloud claude record; bridge sessions are skipped; the token goes nowhere on disk', async () => {
  const d = setup(); const seen = [];
  const { server, base } = await fakeClaude(() => [
    claudeItem('cse_a', 'review_ready', 60e3), claudeItem('cse_b', 'completed', 90 * 24 * 3600e3),
    claudeItem('cse_bridge', 'completed', 60e3, { environment_kind: 'bridge' }),
  ], seen);
  try {
    await pollOnce('claude-cloud', { dir: d.deck, now: NOW, claudeBase: base, token: TOKEN });
  } finally { server.close(); }
  const got = files(d);
  assert.deepEqual(Object.keys(got), ['cse_a']);
  assert.equal(got.cse_a.tool, 'claude'); assert.equal(got.cse_a.where, 'cloud');
  assert.equal(got.cse_a.jump.url, 'https://claude.ai/code/cse_a');
  assert.equal(seen[0].auth, `Bearer ${TOKEN}`);
  for (const f of fs.readdirSync(d.deck, { recursive: true }))
    if (fs.statSync(path.join(d.deck, f)).isFile()) assert.ok(!fs.readFileSync(path.join(d.deck, f), 'utf8').includes('SECRET-TOKEN'), f);
});

test('Claude down: that source is disconnected, Codex still updates, nothing throws', async () => {
  const d = setup();
  const codexBin = fakeCodex(d.root, [codexTask('task_a', 'pending', 60e3)]);
  const st = startState(NOW);
  await step(st, NOW + 5e3, { dir: d.deck, codexBin, claudeBase: 'http://127.0.0.1:1', token: TOKEN });
  const status = JSON.parse(fs.readFileSync(path.join(d.deck, 'sources.json'), 'utf8'));
  assert.equal(status['claude-cloud'].state, 'disconnected');
  assert.equal(status['codex-cloud'].state, 'connected');
  assert.equal(files(d).task_a.state, 'working');
  assert.ok(!JSON.stringify(status).includes('SECRET'));
});

test('Claude without keychain access: disconnected quietly, no keychain read from the background loop', async () => {
  const d = setup();
  await pollOnce('claude-cloud', { dir: d.deck, now: NOW, readKeychain: () => { throw new Error('must not be called'); } });
  const status = JSON.parse(fs.readFileSync(path.join(d.deck, 'sources.json'), 'utf8'));
  assert.deepEqual([status['claude-cloud'].state, status['claude-cloud'].reason], ['disconnected', 'not-set-up']);
});

test('a failing poller backs off and is not retried before its time', async () => {
  const d = setup(); let calls = 0;
  const { server, base } = await fakeClaude(() => { calls++; return []; });
  server.close();
  const st = startState(NOW);
  const o = { dir: d.deck, codexBin: fakeCodex(d.root, []), claudeBase: base, token: TOKEN };
  await step(st, NOW + 1e3, o);
  const first = st.p['claude-cloud'].nextAt;
  await step(st, NOW + 6e3, o);
  assert.equal(st.p['claude-cloud'].nextAt, first, 'not run again inside its wait');
});

test('after a 30 minute sleep both pollers run at once, and sessions that finished meanwhile show done', async () => {
  const d = setup();
  let claudeBucket = 'working', codexStatus = 'pending';
  const codexBin = path.join(d.root, 'codex');
  const writeCodex = () => fs.writeFileSync(codexBin, `#!/bin/sh\necho '${JSON.stringify({ tasks: [codexTask('task_a', codexStatus, 0)], cursor: null })}'\n`, { mode: 0o755 });
  writeCodex();
  const mk = () => [claudeItem('cse_a', claudeBucket, 0, claudeBucket === 'working' ? { worker_status: 'running' } : {})];
  const { server, base } = await fakeClaude(mk);
  const o = { dir: d.deck, codexBin, claudeBase: base, token: TOKEN };
  try {
    const st = startState(NOW);
    await step(st, NOW + 1e3, o);
    assert.deepEqual([files(d).cse_a.state, files(d).task_a.state], ['working', 'working']);
    // The Mac sleeps; both finish; the clock jumps 30 minutes, and the very next tick catches up.
    claudeBucket = 'completed'; codexStatus = 'ready'; writeCodex();
    await step(st, NOW + 1e3 + 30 * 60e3 + 4e3, { ...o, now: NOW + 1e3 + 30 * 60e3 + 4e3 });
    assert.deepEqual([files(d).cse_a.state, files(d).task_a.state], ['done', 'done']);
  } finally { server.close(); }
});

test('a wake overrides a long backoff: a poller waiting minutes still runs on the first tick after sleep', async () => {
  const d = setup();
  const { server, base } = await fakeClaude(() => [claudeItem('cse_a', 'completed', 0)]);
  try {
    const st = startState(NOW);
    st.p['claude-cloud'] = { fails: 5, nextAt: NOW + 10 * 60e3 };
    await step(st, NOW + 5e3, { dir: d.deck, codexBin: fakeCodex(d.root, []), claudeBase: base, token: TOKEN });
    assert.deepEqual(Object.keys(files(d)), [], 'an ordinary tick still waits out the backoff');
    await step(st, NOW + 5e3 + 90e3, { dir: d.deck, codexBin: fakeCodex(d.root, []), claudeBase: base, token: TOKEN });
    assert.deepEqual(Object.keys(files(d)), ['cse_a']);
  } finally { server.close(); }
});

test('a wider window keeps older sessions too', async () => {
  const d = setup();
  const codexBin = fakeCodex(d.root, [codexTask('task_old', 'ready', 30 * 24 * 3600e3)]);
  await pollOnce('codex-cloud', { dir: d.deck, now: NOW, codexBin, window: 60 * 24 * 3600e3 });
  assert.deepEqual(Object.keys(files(d)), ['task_old']);
});

test('the status file records how many sessions were listed and how many were kept', async () => {
  const d = setup();
  const codexBin = fakeCodex(d.root, [codexTask('task_a', 'ready', 60e3), codexTask('task_old', 'ready', 30 * 24 * 3600e3)]);
  await pollOnce('codex-cloud', { dir: d.deck, now: NOW, codexBin });
  const e = JSON.parse(fs.readFileSync(path.join(d.deck, 'sources.json'), 'utf8'))['codex-cloud'];
  assert.deepEqual([e.seen, e.kept], [2, 1]);
});

// A stand-in for one chat list endpoint: answers every request with `reply()`, remembering each request's headers.
function fakeChats(reply, seen = []) {
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers });
    const { status = 200, body } = reply();
    res.statusCode = status;
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({ server, base: `http://127.0.0.1:${server.address().port}` })));
}
const iso = ago => new Date(NOW - ago).toISOString();

test('Claude chats: signed in with the app cookies, an unread reply becomes a done chat key; nothing secret is stored', async () => {
  const dir = tmp(), seen = [];
  const { server, base } = await fakeChats(() => ({ body: [{ uuid: 'c-1', name: 'Trip plan', created_at: iso(9e5),
    updated_at: iso(6e4), last_settled_at: iso(6e4), latest_assistant_output_at: iso(6e4), last_read_at: iso(3e5) }] }), seen);
  try {
    const ok = await pollOnce('claude-chat', { dir, now: NOW, claudeAiBase: base,
      readClaudeCookies: async () => ({ sessionKey: 'sk-ant-sid01-SECRET', lastActiveOrg: 'org-1' }) });
    assert.ok(ok);
    assert.match(seen[0].url, /^\/api\/organizations\/org-1\/chat_conversations/);
    assert.match(seen[0].headers.cookie, /sessionKey=sk-ant-sid01-SECRET/);
    const r = readSessions(path.join(dir, 'sessions')).find(x => x.id === 'cc-c-1');
    assert.equal(r.state, 'done'); assert.equal(r.where, 'chat'); assert.equal(r.jump.url, 'https://claude.ai/chat/c-1');
    for (const f of fs.readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.json'))) {
      assert.ok(!fs.readFileSync(path.join(dir, f), 'utf8').includes('SECRET'), `${f} holds no secret`);
    }
  } finally { server.close(); }
});

test('Claude chats: the bot check page marks the source blocked, and a missing sign-in says so', async () => {
  const dir = tmp();
  const { server, base } = await fakeChats(() => ({ status: 403, body: '<title>Just a moment...</title>' }));
  try {
    await pollOnce('claude-chat', { dir, now: NOW, claudeAiBase: base, readClaudeCookies: async () => ({ sessionKey: 'k', lastActiveOrg: 'o' }) });
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'sources.json'), 'utf8'))['claude-chat'].reason, 'bot-check');
    await pollOnce('claude-chat', { dir, now: NOW, claudeAiBase: base, readClaudeCookies: async () => ({}) });
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'sources.json'), 'utf8'))['claude-chat'].reason, 'signed-out');
  } finally { server.close(); }
});

test('ChatGPT chats: read with the sign-in Codex keeps, each recent chat becomes a chat key', async () => {
  const dir = tmp(), seen = [];
  const auth = path.join(dir, 'auth.json');
  fs.writeFileSync(auth, JSON.stringify({ tokens: { access_token: 'eyJ-SECRET', account_id: 'acct-1' } }));
  const { server, base } = await fakeChats(() => ({ body: { items: [{ id: 'g-1', title: 'Recipes', create_time: iso(9e5), update_time: iso(6e4), async_status: null }] } }), seen);
  try {
    assert.ok(await pollOnce('chatgpt-chat', { dir, now: NOW, chatgptBase: base, codexAuth: auth }));
    assert.equal(seen[0].headers.authorization, 'Bearer eyJ-SECRET');
    assert.equal(seen[0].headers['chatgpt-account-id'], 'acct-1');
    const r = readSessions(path.join(dir, 'sessions')).find(x => x.id === 'cg-g-1');
    assert.equal(r.tool, 'chatgpt'); assert.equal(r.state, 'done');
  } finally { server.close(); }
});

test('chat sources are polled only while their switch is on', async () => {
  const dir = tmp(), seen = [];
  const { server, base } = await fakeChats(() => ({ body: [] }), seen);
  try {
    const o = { dir, claudeAiBase: base, readClaudeCookies: async () => ({ sessionKey: 'k', lastActiveOrg: 'o' }), codexBin: '/usr/bin/false', claudeBase: base };
    const st = startState(NOW);
    await step(st, NOW, o);
    assert.ok(!seen.some(r => r.url.includes('chat_conversations')), 'off: never asked');
    await step(startState(NOW), NOW, { ...o, readOn: () => ['claude:chat'] });
    assert.ok(seen.some(r => r.url.includes('chat_conversations')), 'on: asked');
  } finally { server.close(); }
});

test('a test deck never reaches the real keychain or the real ChatGPT sign-in', async () => {
  const dir = tmp();
  process.env.DECK_TEST = '1';
  try {
    await pollOnce('claude-chat', { dir, now: NOW });
    await pollOnce('chatgpt-chat', { dir, now: NOW });
    const st = JSON.parse(fs.readFileSync(path.join(dir, 'sources.json'), 'utf8'));
    assert.equal(st['claude-chat'].reason, 'keychain');
    assert.equal(st['chatgpt-chat'].reason, 'not-signed-in');
  } finally { delete process.env.DECK_TEST; }
});

test('a write in the chat app\'s storage makes the deck read the chat list at once, not on the next minute', async () => {
  const dir = tmp(), app = tmp(), seen = [];
  const { server, base } = await fakeChats(() => ({ body: [] }), seen);
  const reads = () => seen.filter(r => r.url.includes('chat_conversations')).length;
  const timer = startSources({ dir, readOn: () => ['claude:chat'], claudeAiBase: base, codexBin: '/usr/bin/false',
    readClaudeCookies: async () => ({ sessionKey: 'k', lastActiveOrg: 'o' }), watch: { 'claude-chat': [app] } });
  try {
    const wait = async (n, what) => { for (let i = 0; i < 100 && reads() < n; i++) await new Promise(r => setTimeout(r, 30)); assert.ok(reads() >= n, what); };
    await wait(1, 'the first read at start');
    await new Promise(r => setTimeout(r, 300));
    fs.writeFileSync(path.join(app, '000001.log'), 'chat changed');
    await wait(2, 'a second read right after the app wrote');
  } finally { clearInterval(timer); server.close(); }
});
