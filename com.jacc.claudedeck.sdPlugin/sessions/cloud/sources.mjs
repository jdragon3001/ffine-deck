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
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DECK_DIR, readSessions, readSourceStatus, writeSession, writeSourceStatus } from '../store.mjs';
import { validate } from '../record.mjs';
import { QUIET_LIMIT } from '../board.mjs';
import { claudeRecord, codexRecord } from './map.mjs';
import { after, isWake } from './schedule.mjs';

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

const PAGES = { 'codex-cloud': codexPage, 'claude-cloud': claudePage };

// Both lists are newest first, so stop paging once a page reaches past the 24 hours the deck keeps.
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
  p: { 'codex-cloud': { fails: 0, nextAt: 0 }, 'claude-cloud': { fails: 0, nextAt: 0 } },
});

// One tick of the clock: run each poller that is due, all of them at once after a sleep.
export async function step(st, now, o = {}) {
  const woke = isWake(st.last, now);
  st.last = now;
  await Promise.all(Object.entries(st.p).filter(([, p]) => woke || now >= p.nextAt).map(async ([name, p]) => {
    st.p[name] = after(p, now, await pollOnce(name, { ...o, now }));
  }));
}

export function startSources(o = {}) {
  const st = startState(Date.now());
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try { await step(st, Date.now(), o); } catch {} finally { busy = false; }
  };
  tick();
  return setInterval(tick, 5e3);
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
