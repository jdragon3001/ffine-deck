// Phones as decks: a WebSocket server on 127.0.0.1 that paired phones reach through Tailscale Serve. It offers only
// what the deck's own keys do (see `on` below); the setup server is never reachable this way.
//
// Phone -> Mac: { t: 'pair', code, name } or { t: 'hello', token } first; then press, hide, pressSession, hideSession,
//   list, repos, launch, push, live, forget, ping.
// Mac -> phone: paired, ready, counts, deck (every key), key (one key), notice, result, list, repos, pong.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { readConfig, readPhones } from '../sessions/store.mjs';
import { LOGO_DIR, logoFor } from '../sessions/logos.mjs';
import { label } from '../sessions/board.mjs';
import { knownRepos, checkLaunch } from '../setup/server.mjs';
import { createPairing, addPhone, findPhone, updatePhone, removePhone } from './phones.mjs';
import { tailscaleState, setServe } from './tailscale.mjs';
import { apnsConfig, sendPush } from './apns.mjs';

export const PHONE_PORT = Number(process.env.DECK_PHONE_PORT ?? 47822);
const ORIGINS = ['capacitor://localhost', 'https://localhost', ...(process.env.DECK_PHONE_ORIGINS ?? '').split(',').filter(Boolean)];
const HELLO_MS = 5000, BEAT_MS = 20e3, MAX_CLIENTS = 8, MAX_PER_SECOND = 30;
const CLOSE = { denied: 4001, flood: 4002, busy: 4003 };

// Who a connection may be, from its upgrade request: null refuses it. Serve adds x-forwarded-for, and the
// login of the person whose device it is; a shared server in the tailnet has no login and is refused.
export function admit(headers) {
  if (headers['tailscale-funnel-request'] != null) return null;
  if (headers.origin && !ORIGINS.includes(headers.origin)) return null;
  const login = headers['tailscale-user-login'] ?? null;
  if (headers['x-forwarded-for'] != null && !login) return null;
  return { login };
}

export function startPhones({ view, press, list, pressSession, launch }) {
  const pairing = createPairing();
  const clients = new Set(); // { ws, login, phone, sent: Map(context -> JSON), frame: JSON of the deck's shape }
  let listenError = null;
  const say = (c, msg) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg)); };
  const online = id => [...clients].some(c => c.phone?.id === id);

  // Sends a phone what changed since it was last told; everything when the keys themselves changed.
  function counts() {
    const n = { blocked: 0, done: 0, working: 0 };
    for (const s of list()) if (s.state in n) n[s.state]++;
    return n;
  }
  function show(c, v) {
    const n = JSON.stringify(counts());
    if (n !== c.counts) { c.counts = n; say(c, { t: 'counts', ...JSON.parse(n) }); }
    const frame = JSON.stringify([v.pet, v.aquarium, v.live, v.keys.map(k => [k.context, k.row, k.column])]);
    if (frame !== c.frame) {
      c.frame = frame;
      c.sent = new Map(v.keys.map(k => [k.context, JSON.stringify(k)]));
      return say(c, { t: 'deck', ...v });
    }
    for (const key of v.keys) {
      const text = JSON.stringify(key);
      if (c.sent.get(key.context) === text) continue;
      c.sent.set(key.context, text);
      say(c, { t: 'key', key });
    }
  }
  let timer = null;
  function changed() {
    timer ??= setTimeout(() => {
      timer = null;
      const ready = [...clients].filter(c => c.phone);
      if (!ready.length) return;
      const v = view();
      for (const c of ready) show(c, v);
    }, 30);
    updateLive();
  }

  const logo = tool => { logoFor(tool); try { return `data:image/png;base64,${fs.readFileSync(path.join(LOGO_DIR, `default-${tool}.png`)).toString('base64')}`; } catch { return null; } };
  function repos() {
    const c = readConfig();
    return { repos: knownRepos(), logos: Object.fromEntries(['claude', 'codex', 'chatgpt'].map(t => [t, logo(t)])),
      config: { claudeOpen: c.claudeOpen ?? c.newMode ?? 'terminal', codexOpen: c.codexOpen ?? 'app' } };
  }

  const isId = v => typeof v === 'string' && v.length > 0 && v.length <= 200;
  const isToken = v => typeof v === 'string' && /^[0-9a-f]{32,400}$/i.test(v);
  const pushTo = m => (isToken(m.token) ? { token: m.token, env: m.env === 'sandbox' ? 'sandbox' : 'production' } : null);
  const on = {
    press: (c, m) => isId(m.context) && say(c, { t: 'result', n: m.n, context: m.context, ...press(m.context, m.id ?? null, false) }),
    hide: (c, m) => isId(m.context) && say(c, { t: 'result', n: m.n, context: m.context, ...press(m.context, m.id ?? null, true) }),
    pressSession: (c, m) => isId(m.id) && say(c, { t: 'result', n: m.n, result: pressSession(m.id, false) }),
    hideSession: (c, m) => isId(m.id) && say(c, { t: 'result', n: m.n, result: pressSession(m.id, true) }),
    list: (c, m) => say(c, { t: 'list', n: m.n, sessions: list() }),
    repos: (c, m) => say(c, { t: 'repos', n: m.n, ...repos() }),
    launch: (c, m) => {
      try { checkLaunch(m); launch(m.kind, m.repo ?? null, m.open ?? null); say(c, { t: 'result', n: m.n, result: 'ok' }); }
      catch (e) { say(c, { t: 'result', n: m.n, result: 'error', error: e.message }); }
    },
    push: (c, m) => updatePhone(c.phone.id, { push: pushTo(m) }), // a token that is not one turns it off
    live: (c, m) => updatePhone(c.phone.id, { live: pushTo(m) }),
    forget: c => { const { id } = c.phone; removePhone(id); for (const o of clients) if (o.phone?.id === id) o.ws.close(CLOSE.denied, 'removed'); },
    ping: c => say(c, { t: 'pong' }),
  };

  function welcome(c, phone) {
    c.phone = phone;
    clearTimeout(c.hello);
    updatePhone(phone.id, { lastSeen: Date.now() });
    say(c, { t: 'ready', mac: os.hostname().replace(/\.local$/, '') });
    show(c, view());
  }
  async function first(c, m) {
    if (m.t === 'hello') {
      const phone = findPhone(m.token, c.login);
      return phone ? welcome(c, phone) : c.ws.close(CLOSE.denied, 'not paired');
    }
    if (m.t !== 'pair' || !pairing.redeem(m.code)) return c.ws.close(CLOSE.denied, 'wrong code');
    // Over Tailscale only the person who owns this Mac may pair.
    if (c.login && c.login !== (await tailscaleState(PHONE_PORT)).login) return c.ws.close(CLOSE.denied, 'another account');
    const { id, token } = addPhone({ name: m.name, login: c.login });
    say(c, { t: 'paired', token });
    welcome(c, readPhones().find(p => p.id === id));
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false });
  const server = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  server.on('upgrade', (req, socket, head) => {
    const who = admit(req.headers);
    if (!who || req.url !== '/deck') { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    wss.handleUpgrade(req, socket, head, ws => {
      if (clients.size >= MAX_CLIENTS) return ws.close(CLOSE.busy, 'too many phones');
      const c = { ws, login: who.login, phone: null, alive: true, count: 0, countAt: 0, hello: setTimeout(() => ws.close(CLOSE.denied, 'no hello'), HELLO_MS) };
      clients.add(c);
      ws.on('error', () => {});
      ws.on('pong', () => { c.alive = true; });
      ws.on('close', () => { clearTimeout(c.hello); clients.delete(c); });
      ws.on('message', raw => {
        const now = Date.now();
        if (now - c.countAt > 1000) { c.countAt = now; c.count = 0; }
        if (++c.count > MAX_PER_SECOND) return ws.close(CLOSE.flood, 'too fast');
        c.alive = true;
        let m;
        try { m = JSON.parse(raw.toString()); } catch { return; }
        if (!m || typeof m !== 'object') return;
        if (!c.phone) { if (!c.trying) { c.trying = true; first(c, m).catch(() => ws.close(CLOSE.denied, 'failed')); } return; }
        try { if (Object.hasOwn(on, m.t)) on[m.t](c, m); } catch (e) { console.error(`phone: ${e.message}`); }
      });
    });
  });
  const listen = () => server.listen(PHONE_PORT, '127.0.0.1');
  server.on('listening', () => { listenError = null; });
  server.on('error', e => {
    if (!listenError) console.error(`phones not served: ${e.message}`);
    listenError = e.code ?? e.message;
    setTimeout(listen, 2000).unref(); // the port may be freed, e.g. by a host that is just leaving
  });
  listen();
  setInterval(() => {
    for (const c of clients) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      c.ws.ping();
    }
  }, BEAT_MS).unref();

  // Apple push, for phones whose app is not open. It names the repo and what happened, never a prompt or a title.
  async function push(phone, field, type, payload) {
    const c = apnsConfig(), to = phone[field];
    if (!c || !to) return;
    const r = await sendPush(c, { ...to, type, payload });
    if (r.gone) updatePhone(phone.id, { [field]: null });
  }
  function state(s) {
    const name = s.where === 'chat' ? { claude: 'A Claude chat', chatgpt: 'A ChatGPT chat' }[s.tool] ?? 'A chat' : label(s.project, readConfig().nicknames);
    const body = s.state === 'blocked' ? 'Needs you' : 'Done';
    for (const p of readPhones()) {
      if (online(p.id)) continue;
      push(p, 'push', 'alert', { aps: { alert: { title: name, body }, sound: 'default', 'thread-id': s.id, 'interruption-level': s.state === 'blocked' ? 'time-sensitive' : 'active' } });
    }
  }
  let liveTimer = null, liveSent = '';
  function updateLive() {
    liveTimer ??= setTimeout(() => {
      liveTimer = null;
      if (!apnsConfig()) return;
      const n = counts();
      const text = JSON.stringify(n);
      if (text === liveSent) return;
      liveSent = text;
      for (const p of readPhones()) push(p, 'live', 'liveactivity', { aps: { timestamp: Math.floor(Date.now() / 1000), event: 'update', 'content-state': n } });
    }, 2000);
    liveTimer.unref?.();
  }

  // The setup page's phone section.
  const address = ts => (ts.host ? `wss://${ts.host}:${PHONE_PORT}` : null);
  const setup = {
    async state() {
      const ts = await tailscaleState(PHONE_PORT);
      return { tailscale: ts.state, online: ts.online ?? false, address: address(ts), error: listenError, push: Boolean(apnsConfig()),
        phones: readPhones().map(({ id, name, pairedAt, lastSeen }) => ({ id, name, pairedAt, lastSeen, online: online(id) })) };
    },
    post: {
      '/api/phone/pair': async () => {
        const ts = await tailscaleState(PHONE_PORT);
        if (ts.state !== 'on') throw new Error('Turn on phone access first');
        const { code, until } = pairing.start();
        return { code, until, address: address(ts), link: `agentdeck://pair?${new URLSearchParams({ host: address(ts), code })}` };
      },
      '/api/phone/serve': async body => { await setServe(PHONE_PORT, body?.on === true); },
      '/api/phone/remove': body => {
        if (!isId(body?.id)) throw new Error('invalid phone');
        removePhone(body.id);
        for (const c of clients) if (c.phone?.id === body.id) c.ws.close(CLOSE.denied, 'removed');
      },
    },
  };
  return { changed, notice: (context, kind) => { for (const c of clients) if (c.phone) say(c, { t: 'notice', context, kind }); }, state, setup };
}
