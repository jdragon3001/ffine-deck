// Cloud agent sources: pollers that turn Claude Code cloud sessions and Codex cloud tasks into session records.
//
// Device finding (checked against real responses, 2026-11):
//  - Codex: `codex cloud list --json` returns id, url, title, status, updated_at, environment_id,
//    environment_label, summary, is_review, attempt_total. No field names a device. Not available.
//  - Claude: GET /v1/code/sessions returns config, connection_status, environment_id, environment_kind,
//    external_metadata, tags, participants and more. The nearest field is config.origin, which is the kind of
//    client that started it (ios, desktop_app, claude_code_cli), not a machine; no host name appears anywhere.
//    Not available.
//  So cloud records carry the device "cloud", and device hiding applies to local sessions only.
//
// Claude login: the OAuth access token of the keychain item "Claude Code-credentials", held in memory only.
// The background loop never reads the keychain until `node sources.mjs claude` has done it once (the macOS
// "allow access" dialog needs a person); until then the source shows disconnected (reason not-set-up).
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DECK_DIR, readConfig, readSessions, readSourceStatus, writeSession, writeSourceStatus } from '../store.mjs';
import { validate } from '../record.mjs';
import { QUIET_LIMIT } from '../board.mjs';
import { claudeRecord, codexRecord, claudeChatRecord, chatgptRecord } from './map.mjs';
import { after, isWake, CHAT_INTERVAL, CHAT_BUSY_INTERVAL } from './schedule.mjs';

const run = promisify(execFile);
const CODEX = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';
const MAX_PAGES = 5;

// Only `reason` reaches sources.json, so no response text, header or token can leak into it.
class SourceError extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

let login = null; // { token, expiresAt }: in memory only, never written

async function claudeToken(o, now) {
  if (o.token) return o.token;
  if (login && login.expiresAt - now > 60e3) return login.token;
  if (!o.interactive && !readSourceStatus(o.dir)['claude-cloud']?.granted) throw new SourceError('not-set-up');
  try {
    const read = o.readKeychain ?? (async () => (await run('security',
      ['find-generic-password', '-s', 'Claude Code-credentials', '-w'], { timeout: o.interactive ? 120e3 : 10e3 })).stdout);
    const { accessToken, expiresAt } = JSON.parse(await read()).claudeAiOauth;
    login = { token: accessToken, expiresAt };
  } catch { throw new SourceError('keychain'); }
  writeSourceStatus('claude-cloud', { granted: true }, o.dir);
  return login.token;
}

async function claudePage(cursor, o, now) {
  const token = await claudeToken(o, now);
  const url = new URL('/v1/code/sessions', o.claudeBase ?? 'https://api.anthropic.com');
  if (cursor) url.searchParams.set('cursor', cursor);
  let res;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, 'anthropic-version': '2023-06-01', 'anthropic-client-platform': 'cli' },
      signal: AbortSignal.timeout(15e3),
    });
  } catch { throw new SourceError('unreachable'); }
  if (res.status === 401 || res.status === 403) { login = null; throw new SourceError('unauthorized'); }
  if (!res.ok) throw new SourceError(`http-${res.status}`);
  const body = await res.json().catch(() => null);
  if (!Array.isArray(body?.data)) throw new SourceError('bad-response');
  return { records: body.data.map(claudeRecord).filter(Boolean), next: body.next_cursor };
}

async function codexPage(cursor, o) {
  let out;
  try {
    out = (await run(o.codexBin ?? CODEX, ['cloud', 'list', '--json', '--limit', '20', ...(cursor ? ['--cursor', cursor] : [])],
      // codex writes error.log (with the account id) into its working folder, so keep it out of the plugin
      { timeout: 30e3, cwd: os.tmpdir() })).stdout;
  } catch { throw new SourceError('cli'); }
  let body;
  try { body = JSON.parse(out); } catch { throw new SourceError('bad-response'); }
  if (!Array.isArray(body?.tasks)) throw new SourceError('bad-response');
  return { records: body.tasks.map(codexRecord), next: body.cursor };
}

const PAGES = { 'codex-cloud': codexPage, 'claude-cloud': claudePage, 'claude-chat': claudeChatPage, 'chatgpt-chat': chatgptPage };

// Both lists are newest first, so stop paging once a page reaches past the 24 hours the deck keeps.
// Regular chats, polled only while their switch is on in the setup page (turning it on is the consent).
//  - Claude: the Claude app's own claude.ai sign-in. Its cookies are encrypted with a key kept in the keychain
//    item "Claude Safe Storage" (macOS asks once); the key stays in memory, and the cookies are read fresh each
//    poll, so the deck stays signed in as long as the app does. Nothing is written anywhere.
//  - ChatGPT: the ChatGPT sign-in Codex keeps in ~/.codex/auth.json, read each poll.
const CHAT_SOURCE = { 'claude-chat': 'claude:chat', 'chatgpt-chat': 'chatgpt:chat' };
const CLAUDE_COOKIES = path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'Cookies');
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const busy = {};       // source -> whether its last read found a reply being written
let cookieKey = null;   // AES key for the Claude app's cookies: in memory only
let keyRefusedAt = -1;  // the switch's onAt when the keychain was refused: no new dialog until it is turned on again

async function claudeCookies(o) {
  if (!cookieKey) {
    const onAt = readConfig().onAt?.['claude:chat'] ?? 0;
    if (keyRefusedAt === onAt) throw new SourceError('keychain');
    try {
      const pass = (await run('security', ['find-generic-password', '-w', '-s', 'Claude Safe Storage', '-a', 'Claude'], { timeout: 120e3 })).stdout.trim();
      cookieKey = crypto.pbkdf2Sync(pass, 'saltysalt', 1003, 16, 'sha1');
    } catch { keyRefusedAt = onAt; throw new SourceError('keychain'); }
  }
  let rows;
  try {
    rows = (await run('sqlite3', ['-separator', '\t', `file:${o.claudeCookies ?? CLAUDE_COOKIES}?immutable=1`,
      "select name, hex(encrypted_value) from cookies where host_key in ('claude.ai','.claude.ai')"], { timeout: 10e3 })).stdout.trim().split('\n');
  } catch { throw new SourceError('no-claude-app'); }
  const jar = {};
  for (const row of rows) {
    const [name, hex] = row.split('\t');
    const buf = Buffer.from(hex ?? '', 'hex');
    if (buf.subarray(0, 3).toString() !== 'v10') continue;
    try {
      const d = crypto.createDecipheriv('aes-128-cbc', cookieKey, Buffer.alloc(16, ' '));
      jar[name] = Buffer.concat([d.update(buf.subarray(3)), d.final()]).subarray(32).toString('utf8'); // v24+: host hash first
    } catch {}
  }
  return jar;
}

// A test deck (DECK_TEST) never reaches the real keychain or sign-ins: only what a test hands it.
const testing = () => process.env.DECK_TEST === '1';

async function claudeChatPage(cursor, o) {
  if (!o.readClaudeCookies && testing()) throw new SourceError('keychain');
  const jar = await (o.readClaudeCookies ?? claudeCookies)(o);
  if (!jar.sessionKey || !/^[\w-]+$/.test(jar.lastActiveOrg ?? '')) throw new SourceError('signed-out');
  const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  let res;
  try {
    res = await fetch(`${o.claudeAiBase ?? 'https://claude.ai'}/api/organizations/${jar.lastActiveOrg}/chat_conversations?limit=30`,
      { headers: { cookie, 'user-agent': BROWSER_UA, accept: 'application/json' }, signal: AbortSignal.timeout(15e3) });
  } catch { throw new SourceError('unreachable'); }
  if (res.status === 401 || res.status === 403) throw new SourceError((await res.text()).includes('Just a moment') ? 'bot-check' : 'unauthorized');
  if (!res.ok) throw new SourceError(`http-${res.status}`);
  const body = await res.json().catch(() => null);
  if (!Array.isArray(body)) throw new SourceError('bad-response');
  return { records: body.map(claudeChatRecord), next: null };
}

async function chatgptPage(cursor, o) {
  if (!o.codexAuth && testing()) throw new SourceError('not-signed-in');
  let tokens;
  try { tokens = JSON.parse(fs.readFileSync(o.codexAuth ?? path.join(os.homedir(), '.codex', 'auth.json'), 'utf8')).tokens; } catch {}
  if (!tokens?.access_token) throw new SourceError('not-signed-in');
  let res;
  try {
    res = await fetch(`${o.chatgptBase ?? 'https://chatgpt.com'}/backend-api/conversations?offset=0&limit=28&order=updated`, {
      headers: { Authorization: `Bearer ${tokens.access_token}`, 'chatgpt-account-id': tokens.account_id ?? '', originator: 'codex_cli_rs', 'user-agent': 'codex_cli_rs' },
      signal: AbortSignal.timeout(15e3),
    });
  } catch { throw new SourceError('unreachable'); }
  if (res.status === 401 || res.status === 403) throw new SourceError('unauthorized');
  if (!res.ok) throw new SourceError(`http-${res.status}`);
  const body = await res.json().catch(() => null);
  if (!Array.isArray(body?.items)) throw new SourceError('bad-response');
  return { records: body.items.map(chatgptRecord), next: null };
}

async function recent(page, o, now) {
  const window = o.window ?? QUIET_LIMIT;
  const kept = [];
  let seen = 0, cursor = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    const { records, next } = await page(cursor, o, now);
    const fresh = records.filter(r => now - r.updatedAt <= window && !validate(r).length);
    kept.push(...fresh);
    seen += records.length;
    if (!next || fresh.length < records.length) break;
    cursor = next;
  }
  return { kept, seen };
}

// One poll of one source. Never throws: a failure marks that source disconnected and leaves the rest alone.
export async function pollOnce(name, o = {}) {
  const dir = o.dir ?? DECK_DIR;
  const now = o.now ?? Date.now();
  try {
    const { kept, seen } = await recent(PAGES[name], { ...o, dir }, now);
    busy[name] = kept.some(r => r.state === 'working');
    for (const r of kept) writeSession(r, path.join(dir, 'sessions'));
    writeSourceStatus(name, { state: 'connected', reason: undefined, at: now, seen, kept: kept.length }, dir);
    return true;
  } catch (e) {
    try { writeSourceStatus(name, { state: 'disconnected', reason: e.reason ?? 'error', at: now }, dir); } catch {}
    return false;
  }
}

export const startState = now => ({
  last: now,
  p: { 'codex-cloud': { fails: 0, nextAt: 0 }, 'claude-cloud': { fails: 0, nextAt: 0 },
    'claude-chat': { fails: 0, nextAt: 0 }, 'chatgpt-chat': { fails: 0, nextAt: 0 } },
});

// One tick of the clock: run each poller that is due, all of them at once after a sleep.
export async function step(st, now, o = {}) {
  const woke = isWake(st.last, now);
  st.last = now;
  // A run against another folder (tests) leaves chats off unless it says which are on.
  const on = o.readOn ? o.readOn() : o.dir ? [] : readConfig().on ?? [];
  await Promise.all(Object.entries(st.p).filter(([name, p]) => (!CHAT_SOURCE[name] || on.includes(CHAT_SOURCE[name]))
    && (woke || now >= p.nextAt)).map(async ([name, p]) => {
    const ok = await pollOnce(name, { ...o, now });
    st.p[name] = after(p, now, ok, CHAT_SOURCE[name] ? (busy[name] ? CHAT_BUSY_INTERVAL : CHAT_INTERVAL) : undefined);
  }));
}

// Where each chat app writes as you use it: a write there makes that source due at once, so a chat
// on this Mac shows within about a second without reading the list on a timer.
const APP_STORAGE = {
  'claude-chat': ['Local Storage', 'Session Storage', 'IndexedDB'].map(d => path.join(os.homedir(), 'Library', 'Application Support', 'Claude', d)),
  'chatgpt-chat': [path.join(os.homedir(), 'Library', 'Application Support', 'Codex')],
};

export function startSources(o = {}) {
  const st = startState(Date.now());
  let running = false, again = false;
  const tick = async () => {
    if (running) { again = true; return; }
    running = true;
    try { await step(st, Date.now(), o); } catch {} finally { running = false; }
    if (again) { again = false; tick(); }
  };
  let soon = null;
  const poke = name => { st.p[name].nextAt = 0; clearTimeout(soon); soon = setTimeout(tick, 800); };
  for (const [name, dirs] of Object.entries(o.watch ?? APP_STORAGE)) {
    for (const dir of dirs) {
      try { fs.watch(dir, { recursive: true }, () => poke(name)).unref(); } catch {} // an app not installed: nothing to watch
    }
  }
  tick();
  return setInterval(tick, 1e3); // each source waits its own interval; this only notices when one is due
}

// One-time setup and checks: `node sources.mjs claude` (asks for keychain access) or `node sources.mjs codex`.
// `--days N` keeps sessions from the last N days instead of the last 24 hours, to look at older sessions.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const name = { claude: 'claude-cloud', codex: 'codex-cloud' }[process.argv[2]];
  if (!name) { console.error('usage: node sources.mjs claude|codex'); process.exit(2); }
  const days = Number(process.argv[process.argv.indexOf('--days') + 1]);
  const ok = await pollOnce(name, { interactive: true, ...(days > 0 && { window: days * 24 * 3600e3 }) });
  const { state, reason, seen, kept } = readSourceStatus()[name];
  console.log(`${name}: ${state}${reason ? ` (${reason})` : ''}`);
  if (ok) {
    // The check against the store: every session kept in the window has its file, or it is printed as MISSING.
    const tool = name.split('-')[0], now = Date.now(), window = days > 0 ? days * 24 * 3600e3 : QUIET_LIMIT;
    const stored = readSessions().filter(r => r.tool === tool && r.where === 'cloud' && now - r.updatedAt <= window);
    for (const r of stored) console.log(`  ${r.id} ${r.state} ${r.project} ${r.jump.url}`);
    console.log(`  read ${seen} cloud sessions (newest first, stopping past the window); in the last ${days > 0 ? days + ' days' : '24 hours'}: ${kept}; with a session file: ${stored.length}${stored.length === kept ? '' : '; MISSING ' + (kept - stored.length)}`);
  }
  process.exit(ok ? 0 : 1);
}
