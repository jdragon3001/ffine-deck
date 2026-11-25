// Runs in every VS Code window. When the deck writes ~/.claude/deck/focus.json, the window that
// owns that Claude session raises itself and shows its terminal or Claude tab.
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
    if (!vscode.window.state.focused) return;
    const t = vscode.window.createTerminal({ name: 'Claude' });
    t.show();
    t.sendText('claude');
    return;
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
  const watcher = fs.watch(DECK_DIR, (_, name) => {
    if (name !== 'focus.json') return;
    try {
      const request = JSON.parse(fs.readFileSync(REQUEST, 'utf8'));
      if (request.at <= last || Date.now() - request.at > 3000) return; // once, and only fresh
      last = request.at;
      handle(request);
    } catch {}
  });
  context.subscriptions.push({ dispose: () => watcher.close() });
}

module.exports = { activate, deactivate() {} };
