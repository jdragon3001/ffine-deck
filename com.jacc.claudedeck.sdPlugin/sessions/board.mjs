// Pure: what the deck shows from the session records: who stays, who comes first, who gets a key.

const HOUR = 3600e3;
export const QUIET_LIMIT = 24 * HOUR;   // any session leaves after this long with no activity
export const PRESSED_LIMIT = HOUR;      // a pressed session leaves this long after the press or its last activity, whichever is later

// A finished session counts as done until someone presses its key after it finished.
export function shownState(session, seenAt = 0) {
  if (session.state === 'done' && seenAt >= session.updatedAt) return 'idle';
  return session.state;
}

const URGENCY = { blocked: 3, done: 2, working: 1, idle: 0 };

// Sort order: needs-you, then done, working, idle; the most recently active first within each.
const byUrgency = seen => (a, b) =>
  URGENCY[shownState(b, seen[b.id])] - URGENCY[shownState(a, seen[a.id])] || b.updatedAt - a.updatedAt;

export const mostUrgent = (sessions, seen = {}) => [...sessions].sort(byUrgency(seen))[0] ?? null;

// The sessions that stay on the deck: not hidden, not on a hidden device, not from a source turned off
// (off holds "tool:where", e.g. "codex:cloud"), not too quiet. `seen` maps session id -> time its key was last pressed.
export function visible(sessions, { now, seen = {}, hidden = [], hiddenDevices = [], off = [] }) {
  return sessions.filter(s => {
    const quiet = now - s.updatedAt;
    return !hidden.includes(s.id) && !hiddenDevices.includes(s.device) && !off.includes(`${s.tool}:${s.where}`) && quiet <= QUIET_LIMIT && !(seen[s.id] && now - Math.max(seen[s.id], s.updatedAt) > PRESSED_LIMIT);
  });
}

// A worktree the harness made inside a repo (repo/.claude/worktrees/<step>) counts as that repo.
export const repoRoot = project => project.replace(/\/\.claude\/worktrees\/[^/]+.*$/, '');
export const projectName = project => repoRoot(project).split('/').filter(Boolean).pop() || project;

// The bottom label of a key: the repo's nickname, else the repo name.
export const label = (project, nicknames = {}) => nicknames[projectName(project)] ?? projectName(project);

function inFolder(session, folder) {
  const f = folder.replace(/\/+$/, ''), p = repoRoot(session.project);
  return p === f || p.startsWith(f + '/');
}

// Pinned keys (with a folder) own the sessions inside it. Every other session keeps the auto key it
// had (`slots`: session id -> key context), so a session never moves while it is on the deck; a new
// session takes the first free auto key, row by row from the top-left, oldest first. When sessions
// outnumber the free keys, the last free key becomes a "+N more" key.
// Returns { assigned: Map(context -> session[]), more: {context, count} | null, slots }.
export function layout(keys, sessions, { slots = {} } = {}) {
  const assigned = new Map(keys.map(k => [k.context, []]));
  const pinned = keys.filter(k => k.folder);
  const auto = keys.filter(k => !k.folder).sort((a, b) => a.row - b.row || a.column - b.column);
  const autoSet = new Set(auto.map(k => k.context));
  const next = {}, waiting = [];
  for (const s of [...sessions].sort((a, b) => a.startedAt - b.startedAt)) {
    const owner = pinned.find(k => inFolder(s, k.folder));
    if (owner) { assigned.get(owner.context).push(s); continue; }
    const kept = slots[s.id];
    if (autoSet.has(kept) && !assigned.get(kept).length) { assigned.get(kept).push(s); next[s.id] = kept; }
    else waiting.push(s);
  }
  const free = auto.filter(k => !assigned.get(k.context).length);
  const overflow = waiting.length > free.length;
  const room = overflow ? free.slice(0, -1) : free;
  room.forEach((k, i) => { if (waiting[i]) { assigned.get(k.context).push(waiting[i]); next[waiting[i].id] = k.context; } });
  const more = overflow && free.length ? { context: free[free.length - 1].context, count: waiting.length - room.length } : null;
  return { assigned, more, slots: next };
}
