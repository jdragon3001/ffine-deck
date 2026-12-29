// A fake StreamDock app for tests: a ws server that launches index.mjs with a throwaway HOME,
// presses keys, and keeps the last image each key was given.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { pngDescription, pngText } from '../sessions/png.mjs';

const INDEX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.mjs');
const SESSION = 'com.jacc.claudedeck.session';
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// `sessions` are record objects, `config` goes to config.json, `autoKeys` is how many keys
// without a folder to put on the deck; `keys` entries may name another `action`;
// `env` adds to the plugin's environment; `home` reuses another deck's HOME; `seen` is the saved presses (seen.json); `defaultPort` leaves the setup port unset, so the plugin takes its own fixed one. Returns the deck, with `home` (the plugin's HOME).
export async function startDeck({ sessions = [], config, seen, autoKeys = 5, keys, defaultPort = false, env = {}, home = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-deck-')) } = {}) {
  const deckDir = path.join(home, '.claude', 'deck');
  fs.mkdirSync(path.join(deckDir, 'sessions'), { recursive: true });
  const put = s => fs.writeFileSync(path.join(deckDir, 'sessions', `${s.id}.json`), JSON.stringify(s));
  sessions.forEach(put);
  if (config) fs.writeFileSync(path.join(deckDir, 'config.json'), JSON.stringify(config));
  if (seen) fs.writeFileSync(path.join(deckDir, 'seen.json'), JSON.stringify(seen));
  const clockFile = path.join(home, 'clock');
  fs.writeFileSync(clockFile, String(Date.now()));
  const opened = path.join(home, 'opened.txt');
  const opener = path.join(home, 'opener.sh');
  fs.writeFileSync(opener, `#!/bin/sh\necho "$@" >> "${opened}"\n`, { mode: 0o755 });

  const images = new Map();
  const titles = new Map();
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  const layout = keys ?? Array.from({ length: autoKeys }, (_, i) => ({ context: `k${i}`, row: 0, column: i, settings: {} }));
  wss.on('connection', ws => {
    ws.on('message', raw => {
      const m = JSON.parse(raw.toString());
      if (m.event === 'registerPlugin') {
        for (const k of layout) {
          ws.send(JSON.stringify({ event: 'willAppear', action: k.action ?? SESSION, context: k.context,
            payload: { coordinates: { row: 2 - k.row, column: k.column }, settings: k.settings ?? {} } })); // the app counts rows from the bottom
        }
      }
      if (m.event === 'setImage') images.set(m.context, m.payload.image);
      if (m.event === 'setTitle') titles.set(m.context, m.payload.title);
    });
  });
  await new Promise(r => wss.on('listening', r));
  const setupPort = await freePort(), phonePort = await freePort();
  const actionOf = new Map(layout.map(k => [k.context, k.action ?? SESSION]));
  const child = spawn(process.execPath, [INDEX, '-port', String(wss.address().port), '-pluginUUID', 'u',
    '-registerEvent', 'registerPlugin', '-info', '{}'],
  { env: { ...process.env, HOME: home, DECK_TEST: '1', DECK_OPENER: opener, DECK_CODE: opener, DECK_OSASCRIPT: opener, DECK_CHATGPT_APP: home, DECK_CHROME: '/nonexistent/Chrome.app', DECK_CLOCK: clockFile, DECK_PHONE_PORT: String(phonePort), DECK_TAILSCALE: '/nonexistent/tailscale', ...(defaultPort ? {} : { DECK_SETUP_PORT: String(setupPort) }), ...env }, stdio: 'inherit' });

  const send = (event, context) => [...wss.clients].forEach(ws =>
    ws.send(JSON.stringify({ event, action: actionOf.get(context) ?? SESSION, context, payload: {} })));
  const deck = {
    home, deckDir, put, images, titles, pid: child.pid, phonePort, setupPort,
    setupUrl: `http://127.0.0.1:${setupPort}/`,
    // a request to the setup page's server; the body, when given, is sent as JSON
    async api(path, { body, headers = {} } = {}) {
      const res = await fetch(`http://127.0.0.1:${setupPort}${path}`, body === undefined ? { headers } : {
        method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
      return { status: res.status, text: await res.text() };
    },
    // moves the plugin's clock (ms since 1970)
    setClock: ms => fs.writeFileSync(clockFile, String(ms)),
    clock: () => Number(fs.readFileSync(clockFile, 'utf8')),
    png: context => Buffer.from((images.get(context) ?? ',').split(',')[1], 'base64'),
    // the key's title (what the app draws under the image), then the session title hidden in its PNG
    // A key's name is drawn into its image and kept there as text (Title); the session's own title is Description.
    texts: context => [titles.get(context) ?? '', ...(images.get(context) ? [pngText(deck.png(context), 'Title'), pngDescription(deck.png(context))] : [])]
      .flatMap(t => t.split(/ ×\d+$/).filter(Boolean)),
    async press(context, ms = 100) { send('keyDown', context); await sleep(ms); send('keyUp', context); },
    async until(check, what = 'condition') {
      for (let i = 0; i < 100; i++) { if (await check()) return; await sleep(30); }
      throw new Error(`timed out waiting for ${what}`);
    },
    opened: () => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8').trim().split('\n') : []),
    config: () => JSON.parse(fs.readFileSync(path.join(deckDir, 'config.json'), 'utf8')),
    stop() { child.kill(); wss.close(); fs.rmSync(home, { recursive: true, force: true }); },
  };
  const painted = layout.filter(k => actionOf.get(k.context) === SESSION).length;
  try { await deck.until(() => images.size >= painted, 'the first paint'); } catch (e) { deck.stop(); throw e; } // a plugin left running keeps the test run from ending
  return deck;
}

// A valid record, overridden per test.
export const record = (id, extra = {}) => ({
  id, tool: 'claude', where: 'local', device: 'mac', project: `/code/${id}`, title: `task ${id}`,
  state: 'idle', startedAt: Date.now() - 1000, updatedAt: Date.now(), jump: {}, ...extra,
});
