// Apple push, sent straight from this Mac: "needs you" alerts and Live Activity updates. Off until
// ~/.claude/deck/apns.json names the Apple key: { keyId, teamId, keyFile, bundleId }.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
import path from 'node:path';
import { DECK_DIR } from '../sessions/store.mjs';

const BASE = { production: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com' };
const JWT_MS = 40 * 60e3; // Apple wants a token reused for 20 to 60 minutes

export function apnsConfig(dir = DECK_DIR) {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'apns.json'), 'utf8'));
    return [c.keyId, c.teamId, c.keyFile, c.bundleId].every(v => typeof v === 'string' && v) ? c : null;
  } catch { return null; }
}

let jwt = null; // { text, at, keyId }
function bearer(c, now) {
  if (jwt && jwt.keyId === c.keyId && now - jwt.at < JWT_MS) return jwt.text;
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${b64({ alg: 'ES256', kid: c.keyId })}.${b64({ iss: c.teamId, iat: Math.floor(now / 1000) })}`;
  const sig = crypto.sign('sha256', Buffer.from(body), { key: fs.readFileSync(c.keyFile), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  jwt = { text: `${body}.${sig}`, at: now, keyId: c.keyId };
  return jwt.text;
}

// Resolves to { ok, gone }: `gone` means Apple says the token is no longer valid. Never throws.
export function sendPush(c, { token, env, type = 'alert', payload }, base = process.env.DECK_APNS_BASE) {
  return new Promise(resolve => {
    let client;
    const done = r => { client?.close(); resolve(r); };
    try {
      client = http2.connect(base ?? BASE[env] ?? BASE.production);
      client.on('error', () => done({ ok: false, gone: false }));
      const req = client.request({ ':method': 'POST', ':path': `/3/device/${token}`, authorization: `bearer ${bearer(c, Date.now())}`,
        'apns-topic': type === 'liveactivity' ? `${c.bundleId}.push-type.liveactivity` : c.bundleId, 'apns-push-type': type, 'apns-priority': '10' });
      let status = 0, text = '';
      req.setTimeout(10e3, () => { req.close(); done({ ok: false, gone: false }); });
      req.on('response', h => { status = h[':status']; });
      req.on('data', d => { text += d; });
      req.on('error', () => done({ ok: false, gone: false }));
      req.on('end', () => done({ ok: status === 200, gone: status === 410 || /BadDeviceToken|Unregistered/.test(text) }));
      req.end(JSON.stringify(payload));
    } catch { done({ ok: false, gone: false }); }
  });
}
