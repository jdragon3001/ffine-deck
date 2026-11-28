// Runs in every VS Code window. When the deck writes ~/.claude/deck/focus.json, the window that
// owns that Claude session raises itself and shows its terminal or Claude tab; or, for a new session,
// the window for the chosen folder (or a new empty window) starts claude or codex in a new terminal.
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const DECK_DIR = path.join(os.homedir(), '.claude', 'deck');
const REQUEST = path.join(DECK_DIR, 'focus.json');

// macOS: re-opening this window's folder or workspace brings this exact window to the front.
function raiseWindow() {
  const target = vscode.workspace.workspaceFile?.fsPath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const app = path.resolve(vscode.env.appRoot, '..', '..', '..'); // .../Visual Studio Code.app
  if (target) execFile('/usr/bin/open', ['-a', app, target], () => {});
}

async function ownTerminal(ancestors) {
  for (const t of vscode.window.terminals) {
    if (ancestors.includes(await t.processId)) return t;
  }
  return null;
}

async function handle(request) {
  if (request.kind === 'new-terminal') {
    const folders = (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath.replace(/\/+$/, ''));
    // The window for that folder; with no folder, an empty window; an old request without one, the focused window.
    const mine = request.folder ? folders.includes(request.folder.replace(/\/+$/, ''))
      : 'folder' in request ? folders.length === 0 : vscode.window.state.focused;
    if (!mine) return false;
    const command = typeof request.command === 'string' ? request.command : 'claude';
    const t = vscode.window.createTerminal({ name: /codex/.test(command) ? 'Codex' : 'Claude', cwd: request.folder || undefined });
    t.show();
    t.sendText(command);
    return true;
  }
  if (request.kind !== 'focus') return;
  const ancestors = request.ancestors ?? [];
  // An extension-tab session is a child of this window's extension host, which is this process.
  if (request.tab && ancestors.includes(process.pid)) {
    raiseWindow();
    const uri = `${vscode.env.uriScheme}://anthropic.claude-code/open?session=${encodeURIComponent(request.id)}`;
    setTimeout(() => vscode.env.openExternal(vscode.Uri.parse(uri)), 300);
    return;
  }
  const terminal = await ownTerminal(ancestors);
  if (terminal) {
    raiseWindow();
    terminal.show(false);
  }
}

function activate(context) {
  fs.mkdirSync(DECK_DIR, { recursive: true });
  let last = 0;
  // A new session's window may still be opening when the request is written, so those stay fresh longer.
  const fresh = request => Date.now() - request.at <= (request.kind === 'new-terminal' ? 20000 : 3000);
  const check = () => {
    try {
      const request = JSON.parse(fs.readFileSync(REQUEST, 'utf8'));
      if (request.at <= last || !fresh(request) || request.done) return; // once, and only fresh
      last = request.at;
      Promise.resolve(handle(request)).then(took => {
        // Mark a new session as started, so a window that opens a moment later does not start it again.
        if (took) fs.writeFileSync(REQUEST, JSON.stringify({ ...request, done: true }));
      });
    } catch {}
  };
  check(); // this window may be the one just opened for the request
  const watcher = fs.watch(DECK_DIR, (_, name) => { if (name === 'focus.json') check(); });
  context.subscriptions.push({ dispose: () => watcher.close() });
}

module.exports = { activate, deactivate() {} };
