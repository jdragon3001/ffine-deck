// Pure rules for Claude session status. No file, process or network access here.
import os from 'node:os';
import path from 'node:path';

// Where hooks and the plugin exchange state: sessions/<id>.json, and focus.json for the editor.
export const DECK_DIR = path.join(os.homedir(), '.claude', 'deck');

export const STATES = ['idle', 'working', 'blocked', 'done'];

// Tools that stop and wait for a person's decision.
const DECISION_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);

// The state a hook event moves a session to; null leaves it unchanged, 'gone' removes it.
export function nextState(input) {
  switch (input.hook_event_name) {
    case 'SessionStart': return 'idle';
    case 'UserPromptSubmit': return 'working';
    case 'PreToolUse': return DECISION_TOOLS.has(input.tool_name) ? 'blocked' : 'working';
    case 'PostToolUse': return 'working';
    // idle_prompt fires after a finished session sits unanswered; the key already shows done.
    case 'Notification': return input.notification_type === 'idle_prompt' ? null : 'blocked';
    case 'Stop': return 'done';
    case 'SessionEnd': return 'gone';
    default: return null;
  }
}

// A finished session counts as done until someone presses its key after it finished.
export function shownState(session, seenAt = 0) {
  if (session.state === 'done' && seenAt >= session.updatedAt) return 'idle';
  return session.state;
}

const URGENCY = { blocked: 3, done: 2, working: 1, idle: 0 };

export function mostUrgent(sessions, seen = {}) {
  let best = null;
  for (const s of sessions) {
    const rank = URGENCY[shownState(s, seen[s.id])];
    if (!best || rank > best.rank || (rank === best.rank && s.updatedAt > best.s.updatedAt)) best = { s, rank };
  }
  return best?.s ?? null;
}

export function inFolder(session, folder) {
  const f = folder.replace(/\/+$/, '');
  return session.cwd === f || session.cwd.startsWith(f + '/');
}

// Pinned keys own the sessions inside their folders; auto keys take the rest, oldest first,
// in key order (row by row) among the keys on the page showing. Returns Map(keyContext -> session[]).
export function assignKeys(keys, sessions) {
  const out = new Map(keys.map(k => [k.context, []]));
  const pinned = keys.filter(k => k.folder);
  const loose = [];
  for (const s of [...sessions].sort((a, b) => a.startedAt - b.startedAt)) {
    const owner = pinned.find(k => inFolder(s, k.folder));
    if (owner) out.get(owner.context).push(s);
    else loose.push(s);
  }
  const auto = keys.filter(k => !k.folder)
    .sort((a, b) => a.row - b.row || a.column - b.column);
  auto.forEach((k, i) => { if (loose[i]) out.get(k.context).push(loose[i]); });
  return out;
}

export function projectName(cwd) {
  return cwd.split('/').filter(Boolean).pop() || cwd;
}
