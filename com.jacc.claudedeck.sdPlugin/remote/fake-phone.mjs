// A phone for tests: speaks the phone protocol to a deck started by fake-deck.mjs.
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// A stand-in `tailscale` command reporting a Mac owned by me@x.test, with Serve on once turned on.
export function fakeTailscale(dir) {
  const file = path.join(dir, 'tailscale.sh'), on = path.join(dir, 'served'), log = path.join(dir, 'tailscale.log');
  fs.writeFileSync(file, `#!/bin/sh
echo "$@" >> "${log}"
case "$*" in
  "status --json") echo '{"BackendState":"Running","Self":{"DNSName":"mac.tail.ts.net.","UserID":7,"Online":true},"User":{"7":{"LoginName":"me@x.test"}}}';;
  "serve status --json") if [ -f "${on}" ]; then p=$(cat "${on}"); echo "{\\"Web\\":{\\"mac.tail.ts.net:$p\\":{\\"Handlers\\":{\\"/\\":{\\"Proxy\\":\\"http://127.0.0.1:$p\\"}}}}}"; else echo '{}'; fi;;
  "serve --bg --https="*) echo "$3" | sed 's/--https=//' > "${on}";;
  "serve --https="*" off") rm -f "${on}";;
esac
`, { mode: 0o755 });
  return { file, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []) };
}

export async function connectPhone(port, { headers = {}, first } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/deck`, { headers });
  const got = [], keys = new Map();
  const phone = { ws, got, keys, closed: null, refused: null,
    send: msg => ws.send(JSON.stringify(msg)),
    last: t => got.findLast(m => m.t === t),
    key: title => [...keys.values()].find(k => k.title === title),
    async until(check, what) { for (let i = 0; i < 150; i++) { const r = check(); if (r) return r; await sleep(30); } throw new Error(`phone timed out waiting for ${what}; got ${got.map(m => m.t)}`); },
    async ask(msg) { const n = Math.random(); phone.send({ ...msg, n }); return phone.until(() => got.find(m => m.n === n), `an answer to ${msg.t}`); },
    close: () => ws.close(),
  };
  ws.on('message', raw => {
    const m = JSON.parse(raw.toString());
    got.push(m);
    if (m.t === 'deck') { keys.clear(); for (const k of m.keys) keys.set(k.context, k); }
    if (m.t === 'key') keys.set(m.key.context, m.key);
  });
  ws.on('close', (code, reason) => { phone.closed = { code, reason: reason.toString() }; });
  await new Promise(r => { ws.on('open', r); ws.on('error', () => r()); ws.on('unexpected-response', (_, res) => { phone.refused = res.statusCode; r(); }); });
  if (first && !phone.refused) phone.send(first);
  return phone;
}
