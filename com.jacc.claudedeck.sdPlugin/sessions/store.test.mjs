import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeSession, readSessions } from './store.mjs';

const rec = () => ({
  id: 's1', tool: 'codex', where: 'cloud', device: 'mac', project: 'acme/cosmos', title: 't',
  state: 'done', startedAt: 1, updatedAt: 2, jump: { url: 'https://chatgpt.com/codex/tasks/1' },
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'store-'));

test('a valid record is written and read back', () => {
  const dir = tmp();
  writeSession(rec(), dir);
  assert.deepEqual(readSessions(dir), [rec()]);
});

test('a record missing a required field is rejected and nothing is written', () => {
  const dir = tmp();
  const r = rec(); delete r.device;
  assert.throws(() => writeSession(r, dir), /device/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a rejected update leaves the earlier record untouched', () => {
  const dir = tmp();
  writeSession(rec(), dir);
  assert.throws(() => writeSession({ ...rec(), state: 'bogus' }, dir));
  assert.equal(readSessions(dir)[0].state, 'done');
});

test('a file that is not a valid record is ignored when reading', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'old.json'), JSON.stringify({ id: 'old', cwd: '/x' }));
  assert.deepEqual(readSessions(dir), []);
});
