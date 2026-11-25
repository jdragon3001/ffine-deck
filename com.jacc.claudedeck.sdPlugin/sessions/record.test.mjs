import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, FIELDS } from './record.mjs';

const good = () => ({
  id: 'abc-1', tool: 'claude', where: 'local', device: 'mac', project: '/code/app',
  title: 'fix it', state: 'working', startedAt: 1, updatedAt: 2, jump: { bundle: 'com.microsoft.VSCode' },
});

test('a complete record is accepted', () => assert.deepEqual(validate(good()), []));

test('the schema names every required field', () => {
  for (const f of ['tool', 'where', 'device', 'project', 'title', 'state', 'startedAt', 'updatedAt', 'jump']) {
    assert.ok(f in FIELDS, f);
  }
});

test('each missing required field is rejected, naming the field', () => {
  for (const f of ['id', 'tool', 'where', 'device', 'project', 'title', 'state', 'startedAt', 'updatedAt', 'jump']) {
    const r = good(); delete r[f];
    assert.match(validate(r).join(), new RegExp(f), f);
  }
});

test('values outside the allowed words are rejected', () => {
  assert.ok(validate({ ...good(), tool: 'gemini' }).length);
  assert.ok(validate({ ...good(), where: 'moon' }).length);
  assert.ok(validate({ ...good(), state: 'asleep' }).length);
  assert.ok(validate({ ...good(), updatedAt: 'now' }).length);
  assert.ok(validate({ ...good(), id: '../x' }).length);
});

test('a cloud session needs an https link', () => {
  const cloud = { ...good(), where: 'cloud' };
  assert.ok(validate({ ...cloud, jump: {} }).length);
  assert.ok(validate({ ...cloud, jump: { url: 'http://x.io/a' } }).length);
  assert.deepEqual(validate({ ...cloud, jump: { url: 'https://chatgpt.com/codex/tasks/1' } }), []);
});
