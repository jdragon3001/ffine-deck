#!/usr/bin/env node
// Claude Code and Codex hook: records each session's state in ~/.claude/deck/sessions/<session_id>.json
// for the deck plugin to read (codex-status/hook.mjs runs this with DECK_TOOL=codex).
// Never fails or slows the session: any error exits 0 quietly.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { nextState } from './state.mjs';
import { SESSIONS_DIR, writeSession, removeSession } from '../sessions/store.mjs';

const TOOL = process.env.DECK_TOOL === 'codex' ? 'codex' : 'claude';
const APP = { claude: 'com.anthropic.claudefordesktop', codex: 'com.openai.codex' };
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish']);

// The repo a folder belongs to; a git worktree counts as its main repo. Reads .git directly
// (a worktree's .git is a file: "gitdir: <repo>/.git/worktrees/<name>"), so no git process starts.
function mainRepo(dir) {
  for (let d = dir; d !== path.dirname(d); d = path.dirname(d)) {
    const dotGit = path.join(d, '.git');
    let stat;
    try { stat = fs.statSync(dotGit); } catch { continue; }
    if (stat.isDirectory()) return d;
    const m = fs.readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+?)\/\.git\/worktrees\//m);
    return m ? path.resolve(d, m[1]) : d;
  }
  return dir;
}

// The process chain above this hook: the shell that ran it, then Claude, then whatever hosts
// Claude (a VS Code terminal shell, the extension host, the desktop app).
function ancestors() {
  const table = new Map();
  for (const line of execFileSync('ps', ['-A', '-o', 'pid=,ppid=,comm='], { encoding: 'utf8' }).split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
    if (m) table.set(+m[1], { ppid: +m[2], comm: path.basename(m[3]).replace(/^-/, '') });
  }
  const chain = [];
  for (let pid = process.ppid; pid > 1 && table.has(pid) && chain.length < 30; pid = table.get(pid).ppid) {
    chain.push({ pid, comm: table.get(pid).comm });
  }
  return chain;
}

function main() {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const id = input.session_id;
  if (!/^[\w-]{1,100}$/.test(id ?? '')) return;
  const state = nextState(input);
  if (!state) return;

  if (state === 'gone') return removeSession(id);

  let old = {};
  try { old = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, `${id}.json`), 'utf8')); } catch {}
  const now = Date.now();
  let { pid, jump } = old;
  if (!jump) {
    const chain = ancestors();
    pid = chain.find(p => !SHELLS.has(p.comm))?.pid;
    const { __CFBundleIdentifier: host, CLAUDE_CODE_ENTRYPOINT: entrypoint, TERM_PROGRAM: term } = process.env;
    // The desktop apps name themselves in the entrypoint (Claude) or leave no terminal behind (Codex).
    const inApp = entrypoint?.startsWith('claude-desktop') || (TOOL === 'codex' && !term && !host);
    jump = {
      bundle: inApp ? APP[TOOL] : host ?? null,
      entrypoint: entrypoint ?? null,
      term: term ?? null,
      ancestors: chain.map(p => p.pid),
    };
  }
  let title = old.title ?? '';
  if (!title && input.hook_event_name === 'UserPromptSubmit' && input.prompt) {
    title = input.prompt.replace(/\s+/g, ' ').trim().slice(0, 40);
  }
  writeSession({
    id, tool: TOOL, where: 'local', device: os.hostname(),
    project: old.project ?? mainRepo(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd()),
    title, state, startedAt: old.startedAt ?? now, updatedAt: now, jump, ...(pid ? { pid } : {}),
  });
}

try { main(); } catch {}
