// A fake StreamDock app for tests: a ws server that launches index.mjs with a throwaway HOME,
// presses keys, and keeps the last image each key was given.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const INDEX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.mjs');
const SESSION = 'com.jacc.claudedeck.session';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// `sessions` are record objects, `config` goes to config.json, `autoKeys` is how many keys
// without a folder to put on the deck. Returns the deck, with `home` (the plugin's HOME).
export async function startDeck({ sessions = [], config, autoKeys = 5, keys } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-deck-'));
  const deckDir = path.join(home, '.claude', 'deck');
  fs.mkdirSync(path.join(deckDir, 'sessions'), { recursive: true });
  const put = s => fs.writeFileSync(path.join(deckDir, 'sessions', `${s.id}.json`), JSON.stringify(s));
  sessions.forEach(put);
  if (config) fs.writeFileSync(path.join(deckDir, 'config.json'), JSON.stringify(config));
  const clockFile = path.join(home, 'clock');
  fs.writeFileSync(clockFile, String(Date.now()));
  const opened = path.join(home, 'opened.txt');
  const opener = path.join(home, 'opener.sh');
  fs.writeFileSync(opener, `#!/bin/sh\necho "$@" >> "${opened}"\n`, { mode: 0o755 });

  const images = new Map();
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  const layout = keys ?? Array.from({ length: autoKeys }, (_, i) => ({ context: `k${i}`, row: 0, column: i, settings: {} }));
  wss.on('connection', ws => {
    ws.on('message', raw => {
      const m = JSON.parse(raw.toString());
      if (m.event === 'registerPlugin') {
        for (const k of layout) {
          ws.send(JSON.stringify({ event: 'willAppear', action: SESSION, context: k.context,
            payload: { coordinates: { row: k.row, column: k.column }, settings: k.settings ?? {} } }));
        }
      }
      if (m.event === 'setImage') images.set(m.context, m.payload.image);
    });
  });
  await new Promise(r => wss.on('listening', r));
  const child = spawn(process.execPath, [INDEX, '-port', String(wss.address().port), '-pluginUUID', 'u',
    '-registerEvent', 'registerPlugin', '-info', '{}'],
  { env: { ...process.env, HOME: home, DECK_OPENER: opener, DECK_CLOCK: clockFile }, stdio: 'inherit' });

  const send = (event, context) => [...wss.clients].forEach(ws =>
    ws.send(JSON.stringify({ event, action: SESSION, context, payload: {} })));
  const deck = {
    home, deckDir, put, images,
    // moves the plugin's clock (ms since 1970)
    setClock: ms => fs.writeFileSync(clockFile, String(ms)),
    clock: () => Number(fs.readFileSync(clockFile, 'utf8')),
    svg: context => Buffer.from((images.get(context) ?? ',').split(',')[1], 'base64').toString(),
    // every text the key's image draws, in order
    texts: context => [...deck.svg(context).matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]),
    async press(context, ms = 100) { send('keyDown', context); await sleep(ms); send('keyUp', context); },
    async until(check, what = 'condition') {
      for (let i = 0; i < 100; i++) { if (await check()) return; await sleep(30); }
      throw new Error(`timed out waiting for ${what}`);
    },
    opened: () => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8').trim().split('\n') : []),
    config: () => JSON.parse(fs.readFileSync(path.join(deckDir, 'config.json'), 'utf8')),
    stop() { child.kill(); wss.close(); fs.rmSync(home, { recursive: true, force: true }); },
  };
  await deck.until(() => images.size >= layout.length, 'the first paint');
  return deck;
}

// A valid record, overridden per test.
export const record = (id, extra = {}) => ({
  id, tool: 'claude', where: 'local', device: 'mac', project: `/code/${id}`, title: `task ${id}`,
  state: 'idle', startedAt: Date.now() - 1000, updatedAt: Date.now(), jump: {}, ...extra,
});
