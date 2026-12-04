// One process hosts the deck: whichever holds the setup port. That is the background service (service.mjs) when
// it is installed, else the plugin itself. The plugin reaches another process's host over a socket only this user
// can open, and takes over hosting if that process goes away.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { DECK_DIR } from '../sessions/store.mjs';
import { DEFAULT_PORT } from '../setup/server.mjs';
import { startHost } from './host.mjs';

const SOCKET = path.join(DECK_DIR, 'host.sock');
const setupPort = Number(process.env.DECK_SETUP_PORT ?? DEFAULT_PORT);
const MAX_LINE = 8 * 1024 * 1024; // a line is one message; a 144px face is a few KB
const wait = ms => new Promise(r => setTimeout(r, ms));

const listen = () => new Promise(resolve => {
  const server = http.createServer();
  server.once('error', () => resolve(null));
  server.listen(setupPort, '127.0.0.1', () => { server.removeAllListeners('error'); server.on('error', e => console.error(`setup page: ${e.message}`)); resolve(server); });
});

function lines(socket, onMessage) {
  let text = '';
  socket.setEncoding('utf8');
  socket.on('data', chunk => {
    text += chunk;
    if (text.length > MAX_LINE) return socket.destroy();
    const parts = text.split('\n');
    text = parts.pop();
    for (const p of parts) { try { onMessage(JSON.parse(p)); } catch (e) { console.error(e); } }
  });
}
const sender = socket => msg => { if (!socket.destroyed) socket.write(JSON.stringify(msg) + '\n'); };

// Holding the setup port means any socket file left behind is stale.
function serveBridge(host) {
  fs.mkdirSync(DECK_DIR, { recursive: true });
  fs.rmSync(SOCKET, { force: true });
  const server = net.createServer(socket => {
    let link = null;
    socket.on('error', () => {});
    socket.on('close', () => link?.leave());
    lines(socket, msg => {
      if (msg.hello) link ??= host.attach(sender(socket), msg.hello);
      else if (msg.event) link?.event(msg.event);
    });
  });
  server.on('error', e => console.error(`bridge: ${e.message}`));
  const old = process.umask(0o177); // only this user may connect; the socket file is made during listen()
  server.listen(SOCKET);
  process.umask(old);
}

const connect = () => new Promise(resolve => {
  const socket = net.connect(SOCKET);
  socket.once('connect', () => resolve(socket));
  socket.once('error', () => resolve(null));
});

// `app`, for the plugin: { send(message), present() } of the fifine app. Without one (the service), this process only
// waits its turn to host. Returns where the app's events go.
export function join(app = null) {
  let link = null;
  (async () => {
    for (let misses = 0; ; ) {
      const server = await listen();
      if (server || (app && misses >= 20)) { // 20 misses: the port is held by something that is not a deck; run without the setup page
        const host = startHost({ server, setupPort });
        if (server) serveBridge(host);
        if (app) link = host.attach(app.send, app.present());
        return;
      }
      const socket = await connect();
      if (!socket) { misses++; await wait(150); continue; }
      misses = 0;
      socket.on('error', () => {});
      if (app) {
        const send = sender(socket);
        lines(socket, app.send);
        send({ hello: app.present() });
        link = { event: msg => send({ event: msg }) };
      }
      await new Promise(r => socket.once('close', r));
      link = null;
    }
  })();
  return { event: msg => link?.event(msg) };
}
