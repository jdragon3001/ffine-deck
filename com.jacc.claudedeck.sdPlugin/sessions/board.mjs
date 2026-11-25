// Pure: what the deck shows from the session records: who stays, who comes first, who gets a key.

const HOUR = 3600e3;
export const QUIET_LIMIT = 24 * HOUR;   // any session leaves after this long with no activity
export const PRESSED_LIMIT = HOUR;      // a pressed session leaves after this long with no activity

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
    return !hidden.includes(s.id) && !hiddenDevices.includes(s.device) && !off.includes(`${s.tool}:${s.where}`) && quiet <= QUIET_LIMIT && !(seen[s.id] && quiet > PRESSED_LIMIT);
  });
}

export const projectName = project => project.split('/').filter(Boolean).pop() || project;

// The bottom label of a key: the repo's nickname, else the repo name.
export const label = (project, nicknames = {}) => nicknames[projectName(project)] ?? projectName(project);

function inFolder(session, folder) {
  const f = folder.replace(/\/+$/, '');
  return session.project === f || session.project.startsWith(f + '/');
}

// Pinned keys (with a folder) own the sessions inside it. Auto keys take the rest in urgency
// order, row by row. When they don't all fit, the last auto key becomes a "more" key and the
// others show `page` of the rest. Returns { assigned: Map(context -> session[]), more: {context, count} | null }.
export function layout(keys, sessions, { seen = {}, page = 0 } = {}) {
  const assigned = new Map(keys.map(k => [k.context, []]));
  const pinned = keys.filter(k => k.folder);
  const loose = [];
  for (const s of sessions) {
    const owner = pinned.find(k => inFolder(s, k.folder));
    if (owner) assigned.get(owner.context).push(s);
    else loose.push(s);
  }
  loose.sort(byUrgency(seen));
  const auto = keys.filter(k => !k.folder).sort((a, b) => a.row - b.row || a.column - b.column);
  const paged = auto.length > 1 && loose.length > auto.length;
  const perPage = paged ? auto.length - 1 : auto.length;
  const start = (page % Math.ceil(loose.length / perPage || 1)) * perPage;
  auto.slice(0, perPage).forEach((k, i) => { if (loose[start + i]) assigned.get(k.context).push(loose[start + i]); });
  const more = paged ? { context: auto[auto.length - 1].context, count: loose.length - perPage } : null;
  return { assigned, more };
}
