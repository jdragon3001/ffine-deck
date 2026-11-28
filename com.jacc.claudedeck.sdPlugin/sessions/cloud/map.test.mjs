import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STATES, validate } from '../record.mjs';
import { claudeState, codexState, claudeRecord, codexRecord } from './map.mjs';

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
