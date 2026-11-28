// Brings a person to a session, or opens a new one, in whatever app hosts it.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { DECK_DIR } from './store.mjs';

const VSCODE = 'com.microsoft.VSCode';
const OPENER = process.env.DECK_OPENER ?? '/usr/bin/open'; // tests swap in a stub
const open = (...args) => execFile(OPENER, args, () => {});

// Every VS Code window runs the companion extension, which watches this file; the window that
// owns the session raises itself and shows the right terminal or Claude tab.
function askEditor(request) {
  fs.mkdirSync(DECK_DIR, { recursive: true });
  const file = path.join(DECK_DIR, 'focus.json');
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ ...request, at: Date.now() }));
  fs.renameSync(`${file}.tmp`, file);
}

// The Claude app opens claude.ai pages itself when given claude://claude.ai/<path>, so a cloud
// session opens in the app (not the browser) whenever the app is installed.
const CLAUDE_APP = process.env.DECK_CLAUDE_APP ?? '/Applications/Claude.app';
export const cloudLink = (url, hasApp = fs.existsSync(CLAUDE_APP)) =>
  hasApp && /^https:\/\/claude\.ai\//.test(url) ? url.replace(/^https:\/\//, 'claude://') : url;

// The Codex app opens one conversation from codex://threads/<id>; a local Codex session's id is that thread id.
const CODEX_APP = 'com.openai.codex'; // the ChatGPT app, which also hosts Codex
const CHATGPT_APP = process.env.DECK_CHATGPT_APP ?? '/Applications/ChatGPT.app';
export const codexThreadLink = session =>
  session.tool === 'codex' && session.jump?.bundle === CODEX_APP && /^[0-9a-f-]{36}$/i.test(session.id)
    ? `codex://threads/${session.id}` : null;

const inVSCodeFamily = host => host.entrypoint === 'claude-vscode' || host.term === 'vscode';

export function jumpTo(session) {
  const host = session.jump;
  if (session.tool === 'chatgpt') {
    // In the ChatGPT app a chat is the thread chatgpt:<conversation id>; without the app, the web page.
    const id = /\/c\/([\w-]+)$/.exec(host.url)?.[1];
    if (id && fs.existsSync(CHATGPT_APP)) open('-b', CODEX_APP, `codex://threads/chatgpt:${id}`); else open(host.url);
  } else if (session.where !== 'local') {
    open(cloudLink(host.url));
  } else if (inVSCodeFamily(host)) {
    askEditor({ kind: 'focus', id: session.id, ancestors: host.ancestors ?? [],
      tab: host.entrypoint === 'claude-vscode' });
  } else if (host.entrypoint?.startsWith('claude-desktop')) {
    open('-b', 'com.anthropic.claudefordesktop'); // the app has no link that selects one session
  } else if (codexThreadLink(session)) {
    open('-b', CODEX_APP, codexThreadLink(session));
  } else if (host.bundle && /^[\w.-]+$/.test(host.bundle)) {
    open('-b', host.bundle); // the desktop app or a plain terminal: bring the app forward
  }
}

export const openUrl = url => open(url);

export function openFolder(folder) {
  open('-b', VSCODE, folder);
}

// `mode` is 'terminal' (run `claude` in a new VS Code terminal) or 'tab' (the extension's tab).
// `mode`: 'app' (a new Claude Code session in the Claude app), 'tab' (the VS Code extension's tab),
// or 'terminal' (run `claude` in a new VS Code terminal).
export function newSession(mode = 'app') {
  if (mode === 'app') return open('claude://code/new');
  if (mode === 'tab') return open('vscode://anthropic.claude-code/open');
  open('-b', VSCODE);
  setTimeout(() => askEditor({ kind: 'new-terminal' }), 400); // let VS Code take focus first
}
