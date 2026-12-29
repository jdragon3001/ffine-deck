// The setup page's server: node:http on 127.0.0.1 only. The page reads /api/state and changes
// the deck by writing config.json (the plugin watches it) or deleting a session file.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import crypto from 'node:crypto';
import { readConfig, setConfig, readSessions, removeSession, readSourceStatus } from '../sessions/store.mjs';
import { LOGO_DIR, toPng, logoFor, ownLogo, projectLogos } from '../sessions/logos.mjs';
import { repoRoot } from '../sessions/board.mjs';
import { LAUNCH_KINDS } from '../sessions/jump.mjs';

export const DEFAULT_PORT = 47821; // fixed, so the inspector and a bookmark can link to it
const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'page.html');
const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), 'app.js');
const LOGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'images', 'logo.svg');
const MAX_BODY = 64 * 1024;
const MAX_LOGO_BODY = 4 * 1024 * 1024; // an uploaded logo arrives as a data URL

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let text = '';
    req.on('data', chunk => {
      text += chunk;
      if (text.length > max) { reject(new Error('too large')); req.destroy(); }
    });
    req.on('end', () => { try { resolve(JSON.parse(text)); } catch (e) { reject(e); } });
  });
}

// { repo, data: 'data:image/png|jpeg|webp;base64,...' } sets a repo's logo; data null resets it to the tool's.
// Only raster images are taken, and each is re-encoded to a 128px PNG, so nothing active reaches a key.
function setLogo({ repo, data } = {}) {
  if (typeof repo !== 'string' || !repo || repo.length > 200) throw new Error('invalid repo');
  const logos = { ...readConfig().logos };
  if (data === null) {
    delete logos[repo];
    return setConfig({ logos });
  }
  const m = typeof data === 'string' && data.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('send a PNG, JPEG or WebP image');
  const tmp = path.join(os.tmpdir(), `deck-logo-${crypto.randomUUID()}.${m[1]}`);
  fs.writeFileSync(tmp, Buffer.from(m[2], 'base64'));
  const name = `repo-${crypto.createHash('sha1').update(repo).digest('hex').slice(0, 12)}-${Date.now()}.png`;
  try { toPng(tmp, path.join(LOGO_DIR, name)); } finally { fs.rmSync(tmp, { force: true }); }
  if (logos[repo]) fs.rmSync(path.join(LOGO_DIR, logos[repo]), { force: true });
  setConfig({ logos: { ...logos, [repo]: name } });
}

// `keys()` lists the deck's session keys: [{ context, row, column, folder }].
// The local repos a new session can start in: every folder a session on this Mac ran in (worktrees count as
// their repo) and every pinned folder, newest activity first. The picker offers these and nothing else.
export function knownRepos() {
  const latest = new Map();
  for (const s of readSessions()) {
    const repo = repoRoot(s.project);
    if (s.where === 'local' && path.isAbsolute(repo)) latest.set(repo, Math.max(latest.get(repo) ?? 0, s.updatedAt));
  }
  for (const f of Object.values(readConfig().pins)) {
    const repo = f.replace(/^~(?=\/|$)/, os.homedir()).replace(/\/+$/, '');
    if (path.isAbsolute(repo) && !latest.has(repo)) latest.set(repo, 0);
  }
  return [...latest].filter(([repo]) => fs.existsSync(repo)).sort((a, b) => b[1] - a[1]).map(([repo]) => repo);
}

// Throws unless `body` ({ kind, repo, open }) is something that may be started.
export function checkLaunch(body) {
  if (!LAUNCH_KINDS.includes(body?.kind)) throw new Error('unknown kind');
  if (body.repo != null && !knownRepos().includes(body.repo)) throw new Error('unknown repo');
  if (body.open != null && !['terminal', 'tab', 'app'].includes(body.open)) throw new Error('unknown place to open');
}

// `launch(kind, repo)` starts something new (see sessions/launcher.mjs). `server`, when given, is already
// listening. `phone` answers the page's phone section: { state(), post: { '/api/phone/...': body => result } }.
export function serveSetup({ port = DEFAULT_PORT, server: own = null, keys, preview = () => ({ real: false, keys: [] }), launch = () => {}, phone = null }) {
  const server = own ?? http.createServer();
  server.on('request', async (req, res) => {
    // A web page on another origin, or a DNS name pointed at this Mac (rebinding), is refused.
    const selves = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`]; // both name this Mac
    const { host, origin } = req.headers;
    if (!selves.includes(host) || (origin && !selves.map(h => `http://${h}`).includes(origin))) {
      return json(res, 403, { error: 'forbidden' });
    }
    const { method, url } = req;
    const page = url.split('?')[0];
    if (method === 'GET' && (page === '/' || page === '/new')) { // /new is the New key's picker (?kind=, ?open= preset it)
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(PAGE));
    }
    if (method === 'GET' && url === '/app.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(APP));
    }
    // Logo thumbnails for the page: the defaults and uploaded repo logos, by file name only.
    const logo = method === 'GET' && /^\/logos\/([\w.-]+\.png)(\?v=\d+)?$/.exec(url); // ?v= busts the cache after an upload
    if (logo) {
      const file = path.join(LOGO_DIR, logo[1]);
      const tool = /^default-(claude|codex|chatgpt)\.png$/.exec(logo[1])?.[1];
      if (tool && !fs.existsSync(file)) logoFor(tool); // made from the installed app the first time it is asked for
      if (!fs.existsSync(file)) return json(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-cache' });
      return res.end(fs.readFileSync(file));
    }
    if (method === 'GET' && url === '/logo.svg') {
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=3600' });
      return res.end(fs.readFileSync(LOGO));
    }
    if (method === 'GET' && url === '/api/state') {
      const config = readConfig();
      const logos = Object.fromEntries(Object.keys({ ...projectLogos(), ...config.logos }).map(repo => [repo, ownLogo(repo, config.logos)]));
      return json(res, 200, { config, logos, sessions: readSessions(), keys: keys(), sources: readSourceStatus() });
    }
    if (method === 'GET' && url === '/api/preview') return json(res, 200, preview());
    if (method === 'GET' && url === '/api/repos') return json(res, 200, { repos: knownRepos() });
    if (method === 'GET' && url === '/api/phone' && phone) return json(res, 200, await phone.state());
    const phonePost = phone && Object.hasOwn(phone.post, url) ? phone.post[url] : null;
    if (method !== 'POST' || !(phonePost || ['/api/config', '/api/remove', '/api/logo', '/api/launch'].includes(url))) return json(res, 404, { error: 'not found' });
    if (!req.headers['content-type']?.startsWith('application/json')) return json(res, 415, { error: 'send JSON' });
    try {
      const body = await readBody(req, url === '/api/logo' ? MAX_LOGO_BODY : MAX_BODY);
      if (phonePost) return json(res, 200, await phonePost(body) ?? { ok: true });
      if (url === '/api/launch') {
        checkLaunch(body);
        launch(body.kind, body.repo ?? null, body.open ?? null);
      } else if (url === '/api/logo') setLogo(body);
      else if (url === '/api/config') setConfig(body);
      else if (typeof body?.id === 'string' && /^[\w-]{1,100}$/.test(body.id)) removeSession(body.id);
      else throw new Error('invalid session id');
      json(res, 200, { ok: true });
    } catch (e) {
      json(res, 400, { error: e.message });
    }
  });
  server.on('error', e => console.error(`setup page not served: ${e.message}`)); // e.g. the port is taken
  if (!own) server.listen(port, '127.0.0.1');
  return server;
}
