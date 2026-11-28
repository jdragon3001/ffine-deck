import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STATES, validate } from '../record.mjs';
import { claudeState, codexState, claudeRecord, codexRecord, claudeChatRecord, chatgptRecord } from './map.mjs';

const real = name => JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const claude = real('claude-sessions.json').data;
const codex = real('codex-tasks.json').tasks;

test('every status seen in the recorded Claude responses maps to exactly one board state', () => {
  assert.ok(claude.length >= 10);
  for (const s of claude) assert.ok(STATES.includes(claudeState(s)), `${s.id} -> ${claudeState(s)}`);
});

test('every status seen in the recorded Codex response maps to one board state', () => {
  assert.ok(codex.length >= 1);
  for (const t of codex) assert.ok(STATES.includes(codexState(t.status)), t.status);
});

test('Claude: archived is done whatever its last turn asked; a failed or waiting live session needs a person', () => {
  const s = (o) => ({ status: 'active', worker_status: 'idle', ...o });
  assert.equal(claudeState(s({ status: 'archived', external_metadata: { post_turn_summary: { status_category: 'need_input' } } })), 'done');
  assert.equal(claudeState(s({ status_bucket: 'failed' })), 'blocked');
  assert.equal(claudeState(s({ worker_status: 'requires_action' })), 'blocked');
  // a finished turn that ends by asking you something is done (green), not stuck (red)
  assert.equal(claudeState(s({ worker_status: 'idle', external_metadata: { post_turn_summary: { status_category: 'need_input' } } })), 'done');
  assert.equal(claudeState(s({ status: 'active', status_bucket: 'blocked', worker_status: 'idle' })), 'done');
  assert.equal(claudeState(s({ worker_status: 'running' })), 'working');
  assert.equal(claudeState(s({ worker_status: 'WORKER_STATUS_UNSPECIFIED' })), 'working');
  assert.equal(claudeState(s({ status_bucket: 'review_ready' })), 'done');
  assert.equal(claudeState(s({ status_bucket: 'completed' })), 'done');
  assert.equal(claudeState(s({})), 'idle');
});

test('Codex: pending works, ready and applied are done, error needs a person, a new value is idle', () => {
  assert.deepEqual(['pending', 'ready', 'applied', 'error', 'whatever'].map(codexState),
    ['working', 'done', 'done', 'blocked', 'idle']);
});

test('a cloud Claude session becomes a valid record with its claude.ai/code link', () => {
  const cloud = claude.find(s => s.environment_kind === 'anthropic_cloud');
  const r = claudeRecord(cloud);
  assert.deepEqual(validate(r), []);
  assert.equal(r.tool, 'claude'); assert.equal(r.where, 'cloud');
  assert.equal(r.jump.url, `https://claude.ai/code/${cloud.id}`);
  assert.equal(r.project, cloud.config.outcomes[0].git_info.repo);
  assert.equal(r.updatedAt, Date.parse(cloud.last_event_at));
});

test('a remote-control (bridge) session is a local session mirrored, so it is not a cloud record', () => {
  const bridge = claude.find(s => s.environment_kind === 'bridge');
  assert.equal(claudeRecord(bridge), null);
});

test('a session with no repo still gets a valid record', () => {
  const r = claudeRecord({ ...claude[0], environment_kind: 'anthropic_cloud', config: {} });
  assert.deepEqual(validate(r), []);
});

test('a Codex task becomes a valid record with its chatgpt.com task link, even with 9-digit fractions in the time', () => {
  const t = codex[0];
  const r = codexRecord(t);
  assert.deepEqual(validate(r), []);
  assert.equal(r.tool, 'codex'); assert.equal(r.where, 'cloud');
  assert.ok(r.jump.url.startsWith('https://chatgpt.com/codex/tasks/'));
  assert.equal(r.project, t.environment_label);
  assert.equal(r.updatedAt, Date.parse('2025-06-14T04:46:00.750Z'));
});

test('a Claude chat: writing while changed since it settled, done while a reply is unread, else idle', () => {
  const base = { uuid: 'a1b2', name: 'Trip plan', created_at: '2026-11-27T10:00:00Z', project: null };
  const at = (updated, settled, reply, read) => claudeChatRecord({ ...base, updated_at: updated, last_settled_at: settled,
    latest_assistant_output_at: reply, last_read_at: read });
  assert.equal(at('2026-11-27T10:05:00Z', '2026-11-27T10:01:00Z', '2026-11-27T10:01:00Z', '2026-11-27T10:01:00Z').state, 'working');
  assert.equal(at('2026-11-27T10:05:00Z', '2026-11-27T10:05:00Z', '2026-11-27T10:05:00Z', '2026-11-27T10:02:00Z').state, 'done');
  assert.equal(at('2026-11-27T10:05:00Z', '2026-11-27T10:05:00Z', '2026-11-27T10:05:00Z', '2026-11-27T10:06:00Z').state, 'idle');
  const r = at('2026-11-27T10:05:00Z', '2026-11-27T10:05:00Z', '2026-11-27T10:05:00Z', null);
  assert.deepEqual(validate(r), []);
  assert.equal(r.jump.url, 'https://claude.ai/chat/a1b2');
  assert.equal(r.where, 'chat');
});

test('a ChatGPT chat: working while a background reply runs, else done; valid with its chatgpt.com link', () => {
  const c = { id: '69a1-b2', title: 'Recipes', create_time: '2026-11-27T10:00:00Z', update_time: '2026-11-27T10:05:00Z', async_status: null };
  const r = chatgptRecord(c);
  assert.equal(r.state, 'done');
  assert.equal(chatgptRecord({ ...c, async_status: 'in_progress' }).state, 'working');
  assert.deepEqual(validate(r), []);
  assert.equal(r.jump.url, 'https://chatgpt.com/c/69a1-b2');
  assert.equal(chatgptRecord({ ...c, update_time: 1795833281.5 }).updatedAt, 1795833281500, 'epoch seconds work too');
});
