// The connection to the Mac: proves who this phone is, keeps the deck's keys current, comes back by itself.
const PING_MS = 10e3, PONG_MS = 6e3, ANSWER_MS = 8e3, MAX_WAIT = 10e3;

// 'wss://name[:port]' (or this device itself, for tests); null for anything else.
export function cleanAddress(text) {
  let url;
  const t = String(text ?? '').trim();
  try { url = new URL(/^\w+:\/\//.test(t) ? t : `wss://${t}`); } catch { return null; }
  if (!url.hostname || url.username || url.password) return null;
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'wss:' && !(local && url.protocol === 'ws:')) return null;
  if (!url.port && url.hostname.endsWith('.ts.net')) url.port = '47822';
  return `${url.protocol}//${url.host}`;
}

// { host, code } from a scanned agentdeck://pair link, or null.
export function parsePairLink(link) {
  const m = /^agentdeck:\/\/pair\/?\?(.*)$/.exec(String(link ?? ''));
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  const host = cleanAddress(q.get('host')), code = cleanCode(q.get('code'));
  return host && code ? { host, code } : null;
}
export const cleanCode = text => { const c = String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return c.length === 10 ? c : null; };

// `on` gets: status('connecting' | 'on' | 'offline' | 'denied', why), ready(msg), deck(msg), key(key), counts, notice.
export function createLink({ host, token, on, Socket = WebSocket }) {
  let ws = null, up = false, stopped = false, tries = 0, timer = null, beat = null, pong = null, n = 0;
  const asks = new Map();

  function drop() {
    up = false;
    clearInterval(beat); clearTimeout(pong);
    for (const a of asks.values()) a.fail();
    asks.clear();
  }
  function open() {
    clearTimeout(timer);
    if (stopped || ws) return;
    on.status('connecting');
    const mine = new Socket(`${host}/deck`);
    ws = mine;
    const slow = setTimeout(() => mine.close(), 8000); // a network that swallows packets never says no
    mine.onopen = () => mine.send(JSON.stringify({ t: 'hello', token }));
    mine.onmessage = e => {
      if (ws !== mine) return;
      clearTimeout(pong); pong = null;
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'ready') {
        clearTimeout(slow);
        up = true; tries = 0;
        beat = setInterval(check, PING_MS);
        on.status('on');
      }
      if (m.n != null && asks.has(m.n)) { asks.get(m.n).done(m); asks.delete(m.n); return; }
      on[m.t]?.(m);
    };
    mine.onclose = e => {
      clearTimeout(slow);
      if (ws !== mine) return;
      ws = null;
      drop();
      if (stopped) return;
      if (e.code === 4001) { stopped = true; return on.status('denied', e.reason); }
      on.status('offline');
      timer = setTimeout(open, Math.min(MAX_WAIT, 400 * 2 ** tries++));
    };
  }
  function check() {
    if (!up || pong) return;
    ws.send(JSON.stringify({ t: 'ping' }));
    pong = setTimeout(lost, PONG_MS);
  }
  function lost() {
    const dead = ws;
    ws = null;
    drop();
    try { dead?.close(); } catch {}
    if (stopped) return;
    on.status('offline');
    open();
  }
  open();
  return {
    // Sends now or not at all: a press is never kept for later. Resolves to the Mac's answer, or null without one.
    ask: msg => new Promise(resolve => {
      if (!up) return resolve(null);
      const id = ++n, end = setTimeout(() => { asks.delete(id); resolve(null); }, ANSWER_MS);
      asks.set(id, { done: m => { clearTimeout(end); resolve(m); }, fail: () => { clearTimeout(end); resolve(null); } });
      ws.send(JSON.stringify({ ...msg, n: id }));
    }),
    tell: msg => { if (up) ws.send(JSON.stringify(msg)); },
    // The app came to the front: a connection that died while it was away is noticed now, not in ten seconds.
    wake() { tries = 0; if (!ws) open(); else if (up) { clearTimeout(pong); ws.send(JSON.stringify({ t: 'ping' })); pong = setTimeout(lost, 2000); } },
    // The app went away: say so, so the Mac sends alerts instead.
    rest() { const old = ws; ws = null; drop(); clearTimeout(timer); try { old?.close(); } catch {} },
    stop() { stopped = true; clearTimeout(timer); drop(); try { ws?.close(); } catch {} ws = null; },
  };
}

// Trades a pairing code for this phone's token.
export function pair({ host, code, name, Socket = WebSocket }) {
  return new Promise((resolve, reject) => {
    const ws = new Socket(`${host}/deck`);
    const end = setTimeout(() => { ws.close(); reject(new Error('Your Mac did not answer. Is Tailscale on, on both?')); }, 12e3);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'pair', code, name }));
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.t !== 'paired') return;
      clearTimeout(end);
      ws.onclose = null;
      ws.close();
      resolve(m.token);
    };
    ws.onclose = e => {
      clearTimeout(end);
      reject(new Error(e.reason === 'another account' ? 'This phone is signed in to Tailscale as someone else.'
        : e.code === 4001 ? 'That code is wrong or has run out. Get a new one on the Mac.' : 'Could not reach your Mac. Is Tailscale on, on both?'));
    };
  });
}
