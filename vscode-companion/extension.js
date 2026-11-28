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
const LOOKING = path.join(DECK_DIR, 'looking.json');

// While this window has focus, tell the deck what is in front of you: the active terminal's shell
// (its process id) and, if a Claude chat panel is the active tab, this window's extension host. A session
// that finished while you were looking at it, or that you look at later, then counts as seen on the deck,
// as if you had pressed its key.
async function reportLooking() {
  if (!vscode.window.state.focused) return;
  try {
    const terminal = vscode.window.activeTerminal ? await vscode.window.activeTerminal.processId : null;
    const tab = vscode.window.tabGroups?.activeTabGroup?.activeTab;
    const viewType = String(tab?.input?.viewType ?? '');
    const claudeTab = /claude/i.test(viewType) || /claude/i.test(tab?.label ?? '');
    fs.writeFileSync(`${LOOKING}.tmp`, JSON.stringify({ terminal: terminal ?? null, host: claudeTab ? process.pid : null, at: Date.now() }));
    fs.renameSync(`${LOOKING}.tmp`, LOOKING);
  } catch {}
}

// Brings this one window to the front. Activating VS Code as a whole (e.g. re-opening the folder) also
// brings forward whichever VS Code window was active last, so instead this window is raised within VS
// Code first (System Events AXRaise, by its title, which ends in " — <workspace name>"), then VS Code is
// activated without its other windows. That needs Accessibility permission for VS Code; without it,
// re-opening the folder still brings this window forward, along with the last active one.
const RAISE = `ObjC.import('AppKit');
function run(argv) {
  const name = argv[0];
  const code = Application('System Events').processes.whose({ bundleIdentifier: 'com.microsoft.VSCode' })[0];
  const win = code.windows().find(w => { const t = w.name(); return t === name || t.endsWith(' \u2014 ' + name) || t.includes(' \u2014 ' + name + ' \u2014'); });
  if (!win) return 'none';
  win.attributes.byName('AXMain').value = true; // the window VS Code brings forward when activated
  win.actions.byName('AXRaise').perform();
  $.NSRunningApplication.runningApplicationsWithBundleIdentifier('com.microsoft.VSCode').firstObject
    .activateWithOptions($.NSApplicationActivateIgnoringOtherApps);
  return 'raised';
}`;
function reopenFolder() {
  const target = vscode.workspace.workspaceFile?.fsPath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const app = path.resolve(vscode.env.appRoot, '..', '..', '..'); // .../Visual Studio Code.app
  if (target) execFile('/usr/bin/open', ['-a', app, target], () => {});
}
function raiseWindow() {
  const name = vscode.workspace.name;
  if (!name) return reopenFolder();
  execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', RAISE, name], { timeout: 5000 }, (err, out) => {
    if (err || !String(out).startsWith('raised')) reopenFolder();
  });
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
  const look = () => { reportLooking(); };
  context.subscriptions.push(vscode.window.onDidChangeWindowState(look), vscode.window.onDidChangeActiveTerminal(look),
    ...(vscode.window.tabGroups ? [vscode.window.tabGroups.onDidChangeTabs(look)] : []));
  const every = setInterval(look, 3000); // a session that finishes while you watch it is seen within 3 s
  context.subscriptions.push({ dispose: () => clearInterval(every) });
  const watcher = fs.watch(DECK_DIR, (_, name) => { if (name === 'focus.json') check(); });
  context.subscriptions.push({ dispose: () => watcher.close() });
}

module.exports = { activate, deactivate() {} };
