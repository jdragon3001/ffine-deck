// Starts the real plugin with the Claude source unreachable; each run takes a few hundred ms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startDeck, record } from './fake-deck.mjs';

const shows = (deck, text) => [...deck.images.keys()].some(c => deck.texts(c).includes(text));

test('with Claude cloud unreachable the plugin keeps running and drawing keys, Codex cloud shows, and Claude cloud reads disconnected', async () => {
  const tools = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-'));
  const task = { id: 'task_x', url: 'https://chatgpt.com/codex/tasks/task_x', title: 'CODEXTASK', status: 'pending',
    updated_at: new Date().toISOString(), environment_label: 'acme/app' };
  const codexBin = path.join(tools, 'codex');
  fs.writeFileSync(codexBin, `#!/bin/sh\necho '${JSON.stringify({ tasks: [task], cursor: null })}'\n`, { mode: 0o755 });
  process.env.DECK_SOURCES = JSON.stringify({ codexBin, claudeBase: 'http://unreachable.invalid', token: 'not-a-real-token' });
  const deck = await startDeck({ autoKeys: 3, sessions: [record('a', { title: 'LOCAL1' })] });
  try {
    await deck.until(() => shows(deck, 'CODEXTASK'), 'the Codex cloud task on a key');
    const status = () => JSON.parse(fs.readFileSync(path.join(deck.deckDir, 'sources.json'), 'utf8'));
    await deck.until(() => status()['claude-cloud']?.state === 'disconnected', 'Claude cloud to read disconnected');
    assert.equal(status()['claude-cloud'].reason, 'unreachable');
    assert.equal(status()['codex-cloud'].state, 'connected');
    await deck.until(() => shows(deck, 'LOCAL1'), 'the local session to stay on a key');
    deck.put(record('b', { title: 'LOCAL2', state: 'blocked' })); // the plugin still reacts after the failure
    await deck.until(() => shows(deck, 'LOCAL2'), 'a new local session to be drawn');
  } finally { delete process.env.DECK_SOURCES; deck.stop(); }
});
