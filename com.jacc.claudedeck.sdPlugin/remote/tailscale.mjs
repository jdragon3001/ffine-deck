// Tailscale Serve: how a phone reaches this Mac from anywhere, encrypted, without anything open to the internet.
// Serve (never Funnel) passes the phone port on to this Mac's other Tailscale devices over HTTPS.
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const CLI = process.env.DECK_TAILSCALE ?? ['/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale'].find(f => fs.existsSync(f));
const cli = async (...args) => (await run(CLI, args, { timeout: 20e3 })).stdout;

// { state: 'missing' | 'stopped' | 'off' | 'on' | 'public', host, login, online }. 'public' means Funnel is on for the port.
export async function tailscaleState(port) {
  if (!CLI) return { state: 'missing' };
  let st;
  try { st = JSON.parse(await cli('status', '--json')); } catch { return { state: 'stopped' }; }
  const host = (st.Self?.DNSName ?? '').replace(/\.$/, '');
  if (st.BackendState !== 'Running' || !host) return { state: 'stopped' };
  const login = st.User?.[st.Self.UserID]?.LoginName ?? null;
  let serve = {};
  try { serve = JSON.parse(await cli('serve', 'status', '--json') || '{}'); } catch {}
  const site = `${host}:${port}`;
  const on = serve.Web?.[site]?.Handlers?.['/']?.Proxy === `http://127.0.0.1:${port}`;
  return { state: serve.AllowFunnel?.[site] ? 'public' : on ? 'on' : 'off', host, login, online: st.Self.Online !== false };
}

export async function setServe(port, on) {
  if (!CLI) throw new Error('Tailscale is not installed on this Mac');
  try {
    await (on ? cli('serve', '--bg', `--https=${port}`, `http://127.0.0.1:${port}`) : cli('serve', `--https=${port}`, 'off'));
  } catch (e) {
    const said = `${e.stdout ?? ''}${e.stderr ?? ''}`.trim();
    throw new Error(/https:\/\/login\.tailscale\.com\S+/.test(said) ? `Turn on HTTPS for your tailnet first: ${said.match(/https:\/\/login\.tailscale\.com\S+/)[0]}` : said.split('\n')[0] || 'Tailscale did not answer');
  }
}
