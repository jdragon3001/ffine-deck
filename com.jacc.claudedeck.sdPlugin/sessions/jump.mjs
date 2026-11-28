// Brings a person to a session, or opens a new one, in whatever app hosts it.
import fs from 'node:fs';
import os from 'node:os';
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

// The Claude app keeps its own id for each Claude Code session it hosts (local_<uuid>), with Claude
// Code's session id beside it (cliSessionId), in claude-code-sessions/<account>/<org>/local_<uuid>.json.
// That id opens the session: claude://code/continue?session=local_<uuid>. Falls back to the newest
// session in the same folder when the file does not name Claude Code's id.
const APP_SESSIONS = process.env.DECK_CLAUDE_SESSIONS ?? path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code-sessions');
export function claudeAppSession(cliId, folder, dir = APP_SESSIONS) {
  let files = [];
  try { files = fs.readdirSync(dir, { recursive: true }).filter(f => /(^|\/)local_[\w-]+\.json$/.test(f)); } catch { return null; }
  const all = files.map(f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } })
    .filter(s => s && !s.isArchived && /^local_[A-Za-z0-9-]{1,64}$/.test(s.sessionId ?? ''));
  const exact = all.find(s => s.cliSessionId === cliId);
  if (exact) return exact.sessionId;
  const here = all.filter(s => [s.cwd, s.originCwd].some(c => c && folder && (c === folder || c.startsWith(folder + '/'))));
  return here.sort((a, b) => (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0))[0]?.sessionId ?? null;
}

// The ChatGPT app has no link to one chat (outside links cannot reach its /c/<id> page), so a chat is
// opened the way a person would: the app's chat search (Cmd+K), its title, Return. Needs macOS
// Accessibility permission for the deck once; with two chats of the same title, the top match opens.
const OSASCRIPT = process.env.DECK_OSASCRIPT ?? '/usr/bin/osascript'; // tests swap in a stub
const SEARCH_CHAT = `on run argv
  tell application id "com.openai.codex" to activate
  delay 0.6
  tell application "System Events" to tell process "ChatGPT"
    keystroke "k" using command down
    delay 0.5
    keystroke (item 1 of argv)
    delay 0.9
    key code 36
  end tell
end run`;
function openChatgptChat(title) {
  open('-b', CODEX_APP);
  if (title) execFile(OSASCRIPT, ['-e', SEARCH_CHAT, title.slice(0, 80)], () => {}); // the title is an argument, never script text
}

const inVSCodeFamily = host => host.entrypoint === 'claude-vscode' || host.term === 'vscode';

export function jumpTo(session) {
  const host = session.jump;
  if (session.tool === 'chatgpt') {
    if (fs.existsSync(CHATGPT_APP)) openChatgptChat(session.title); else open(host.url);
  } else if (session.where !== 'local') {
    open(cloudLink(host.url));
  } else if (inVSCodeFamily(host)) {
    askEditor({ kind: 'focus', id: session.id, ancestors: host.ancestors ?? [],
      tab: host.entrypoint === 'claude-vscode' });
  } else if (host.entrypoint?.startsWith('claude-desktop')) {
    const own = claudeAppSession(session.id, session.project);
    if (own) open(`claude://code/continue?session=${own}&source=desktop_action`);
    else open('-b', 'com.anthropic.claudefordesktop');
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
const CODEX_CLI = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';
export const LAUNCH_KINDS = ['claude-code', 'codex', 'claude-chat', 'chatgpt-chat'];
export const CLAUDE_OPEN = ['terminal', 'tab', 'app']; // where Claude Code starts: VS Code terminal, VS Code Claude tab, Claude app
export const CODEX_OPEN = ['app', 'terminal'];        // where Codex starts: the Codex app, or a VS Code terminal

// VS Code on `repo` (its window, opened if needed) or a new empty window, then the companion in that
// window starts `command` in a new terminal. A window that is still opening picks the request up as it loads.
const CODE_CLI = process.env.DECK_CODE ?? '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code'; // tests swap in a stub
function inVSCode(repo, command, tab = false) {
  execFile(CODE_CLI, repo ? [repo] : ['-n'], () => {}); // the repo's own window (opened if needed), or a new empty one
  if (tab) return setTimeout(() => open('vscode://anthropic.claude-code/open'), 1500);
  setTimeout(() => askEditor({ kind: 'new-terminal', folder: repo ?? null, command }), 400);
}

// Starts something new: `kind` is one of LAUNCH_KINDS; `repo` a local folder or null (no repo / new);
// `claudeOpen` and `codexOpen` are the person's settings. A chat is always a new chat.
export function launch(kind, { repo = null, claudeOpen = 'terminal', codexOpen = 'app' } = {}) {
  if (repo && !path.isAbsolute(repo)) repo = null;
  if (kind === 'claude-chat') return open('claude://claude.ai/new');
  if (kind === 'chatgpt-chat') return fs.existsSync(CHATGPT_APP) ? open('-b', CODEX_APP, 'codex://threads/new?mode=chat') : open('https://chatgpt.com/');
  if (kind === 'codex') {
    if (codexOpen === 'terminal') return inVSCode(repo, fs.existsSync(CODEX_CLI) ? `'${CODEX_CLI}'` : 'codex');
    // mode=codex makes it a Codex thread (without it, a chat); the app adds the folder as a project if needed.
    return open('-b', CODEX_APP, `codex://threads/new?mode=codex${repo ? `&path=${encodeURIComponent(repo)}` : ''}`);
  }
  // The app asks once whether to trust the folder.
  if (claudeOpen === 'app') return open(`claude://code/new?${repo ? `folder=${encodeURIComponent(repo)}&` : ''}source=desktop_action`);
  return inVSCode(repo, 'claude', claudeOpen === 'tab');
}

// The old single New key setting, kept for configs that still have it.
export const newSession = (mode = 'app') => launch('claude-code', { claudeOpen: mode });
