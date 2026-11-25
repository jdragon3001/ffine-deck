// The setup page's server: node:http on 127.0.0.1 only. The page reads /api/state and changes
// the deck by writing config.json (the plugin watches it) or deleting a session file.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig, setConfig, readSessions, removeSession } from '../sessions/store.mjs';

export const DEFAULT_PORT = 47821; // fixed, so the inspector and a bookmark can link to it
const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'page.html');
const MAX_BODY = 64 * 1024;

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let text = '';
    req.on('data', chunk => {
      text += chunk;
      if (text.length > MAX_BODY) { reject(new Error('too large')); req.destroy(); }
    });
    req.on('end', () => { try { resolve(JSON.parse(text)); } catch (e) { reject(e); } });
  });
}

// `keys()` lists the deck's session keys: [{ context, row, column, folder }].
export function serveSetup({ port = DEFAULT_PORT, keys, preview = () => ({ real: false, keys: [] }) }) {
  const server = http.createServer(async (req, res) => {
    // A web page on another origin, or a DNS name pointed at this Mac (rebinding), is refused.
    const selves = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`]; // both name this Mac
    const { host, origin } = req.headers;
    if (!selves.includes(host) || (origin && !selves.map(h => `http://${h}`).includes(origin))) {
      return json(res, 403, { error: 'forbidden' });
    }
    const { method, url } = req;
    if (method === 'GET' && url === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(PAGE));
    }
    if (method === 'GET' && url === '/api/state') {
      return json(res, 200, { config: readConfig(), sessions: readSessions(), keys: keys() });
    }
    if (method === 'GET' && url === '/api/preview') return json(res, 200, preview());
    if (method !== 'POST' || !['/api/config', '/api/remove'].includes(url)) return json(res, 404, { error: 'not found' });
    if (!req.headers['content-type']?.startsWith('application/json')) return json(res, 415, { error: 'send JSON' });
    try {
      const body = await readBody(req);
      if (url === '/api/config') setConfig(body);
      else if (typeof body?.id === 'string' && /^[\w-]{1,100}$/.test(body.id)) removeSession(body.id);
      else throw new Error('invalid session id');
      json(res, 200, { ok: true });
    } catch (e) {
      json(res, 400, { error: e.message });
    }
  });
  server.on('error', e => console.error(`setup page not served: ${e.message}`)); // e.g. the port is taken
  server.listen(port, '127.0.0.1');
  return server;
}
