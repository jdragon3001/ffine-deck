// Pure: what the deck shows from the session records: who stays, who comes first, who gets a key.

const HOUR = 3600e3;
export const QUIET_LIMIT = 24 * HOUR;   // any session leaves after this long with no activity
export const PRESSED_LIMIT = HOUR;      // a pressed session leaves this long after the press or its last activity, whichever is later
// Chats are polled, and a chat last seen mid-reply is not polled again once it is a day old, so a reply
// that never showed as finished would keep its key working (and on the deck) for ever. No reply runs this long.
export const CHAT_REPLY_LIMIT = HOUR;

// A finished session counts as done until someone presses its key after it finished.
export function shownState(session, seenAt = 0) {
  if (session.state === 'done' && seenAt >= session.updatedAt) return 'idle';
  return session.state;
}

export const URGENCY = { blocked: 3, done: 2, working: 1, idle: 0 };

// Sort order: needs-you, then done, working, idle; the most recently active first within each.
const byUrgency = seen => (a, b) =>
  URGENCY[shownState(b, seen[b.id])] - URGENCY[shownState(a, seen[a.id])] || b.updatedAt - a.updatedAt;

export const mostUrgent = (sessions, seen = {}) => [...sessions].sort(byUrgency(seen))[0] ?? null;

// When a key leaves, per source ("tool:where"). A key never leaves while it is working or waiting on the
// person, and its clock starts only at a press made once it is done (new activity after a press waits for
// a new press): 'press' leaves on that press, 'press-15' and 'press-1h' that long after, 'clear' only
// when the person clears it (a long press, or Hide on the setup page). Under the press rules a done key
// never pressed still leaves after QUIET_LIMIT with no activity, so old sessions do not pile up.
export const OPT_IN = ['claude:chat', 'chatgpt:chat']; // off until turned on in the setup page
const RULE_MS = { press: 0, 'press-15': 15 * 60e3, 'press-1h': PRESSED_LIMIT };
export const leaveRule = (src, leave = {}) => (leave[src] in RULE_MS || leave[src] === 'clear' ? leave[src]
  : src.endsWith(':chat') ? 'press' : 'press-1h');
function stays(s, rule, now, pressed) {
  // A woken turn shows on a key that is there, but does not bring one back: they come and go all day.
  if (rule === 'clear' || (s.state === 'working' && !s.woken) || s.state === 'blocked') return true;
  // Not pressed since its last activity: it waits for a press (a safety net of QUIET_LIMIT aside).
  if (!pressed || pressed < s.updatedAt) return now - s.updatedAt <= QUIET_LIMIT;
  return now - pressed < RULE_MS[rule];
}

// The sessions that stay on the deck: not hidden, not on a hidden device, not from a source turned off
// (off holds "tool:where", e.g. "codex:cloud"; chats need theirs in `on`, and count only from when it was
// turned on), not headless unless `headless` is on, and not past their source's leave rule. A hidden session comes back once the person sends it a new prompt.
// `seen` maps session id -> time its key was last pressed.
export function visible(sessions, { now, seen = {}, hidden = [], hiddenAt = {}, hiddenDevices = [], off = [], on = [], onAt = {}, leave = {}, headless = false }) {
  const settled = s => (s.where === 'chat' && s.state === 'working' && now - s.updatedAt > CHAT_REPLY_LIMIT ? { ...s, state: 'idle' } : s);
  return sessions.map(settled).filter(s => {
    const src = `${s.tool}:${s.where}`;
    if (OPT_IN.includes(src) && (!on.includes(src) || s.updatedAt < (onAt[src] ?? 0))) return false;
    return (headless || !isHeadless(s)) && !(hidden.includes(s.id) && !((s.promptedAt ?? 0) > (hiddenAt[s.id] ?? Infinity)))
      && !hiddenDevices.includes(s.device) && !off.includes(src) && stays(s, leaveRule(src, leave), now, seen[s.id]);
  });
}

// Started with `claude -p` or through the Agent SDK (a script or harness runs it, with no window to jump to):
// Claude Code sets its entrypoint to sdk-cli, sdk-ts or sdk-py. Terminals say cli; the apps name themselves.
export const isHeadless = s => /^sdk-/.test(s.jump?.entrypoint ?? '');

// A session whose own turn has ended still shows as working while work it started is running: its
// subagents (listed on its record by the hook) or headless claude -p runs started from its own process
// (found by process ancestry). Only the session that started them: another session in the same repo
// is untouched. The same goes for a turn that background work woke, until WOKEN_LIMIT after its last sign of
// life (an interrupted turn never reports its end).
const WOKEN_LIMIT = 10 * 60e3; // as long as one command may run
export function withBackground(sessions, now = Date.now()) {
  const busy = sessions.filter(s => isHeadless(s) && (s.state === 'working' || s.state === 'blocked'));
  return sessions.map(s => {
    if (isHeadless(s) || s.state === 'working' || s.state === 'blocked') return s;
    const kids = s.where === 'local' && s.pid ? busy.filter(k => k.pid !== s.pid && k.jump?.ancestors?.includes(s.pid)) : [];
    if (kids.length || s.agents?.length) return { ...s, state: 'working', background: true };
    return s.turn === 'auto' && now - (s.wokenAt ?? 0) < WOKEN_LIMIT ? { ...s, state: 'working', background: true, woken: true } : s;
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

// Pinned keys (with a folder) own the sessions inside it. Every other session fills the auto keys
// row by row from the top-left, with no gaps: sessions keep the order they had (`slots`: session id ->
// the key it held), a new session goes last, and when one leaves, the keys after it move back one.
// With `group`, a repo's sessions sit side by side: a new session goes right after its repo's last
// key and the keys after it shift along. When sessions outnumber the auto keys, the last one becomes
// a "+N more" key. Returns { assigned: Map(context -> session[]), more: {context, count} | null, slots }.
export function layout(keys, sessions, { slots = {}, group = false } = {}) {
  const assigned = new Map(keys.map(k => [k.context, []]));
  const pinned = keys.filter(k => k.folder);
  const auto = keys.filter(k => !k.folder).sort((a, b) => a.row - b.row || a.column - b.column);
  const at = new Map(auto.map((k, i) => [k.context, i]));
  const rest = [];
  for (const s of sessions) {
    const owner = pinned.find(k => inFolder(s, k.folder));
    if (owner) assigned.get(owner.context).push(s); else rest.push(s);
  }
  // Each session's place last time; new ones after everything, oldest first.
  const place = s => at.get(slots[s.id]) ?? auto.length + s.startedAt / 1e15;
  // Grouped, a repo sits where its first key was.
  const repoPlace = new Map();
  if (group) for (const s of rest) { const r = projectName(s.project); repoPlace.set(r, Math.min(repoPlace.get(r) ?? Infinity, place(s))); }
  const groupOf = s => group ? repoPlace.get(projectName(s.project)) : 0;
  const order = rest.sort((a, b) => groupOf(a) - groupOf(b)
    || (group ? projectName(a.project).localeCompare(projectName(b.project)) : 0) || place(a) - place(b));
  const overflow = order.length > auto.length;
  const room = overflow ? auto.slice(0, -1) : auto;
  const next = {};
  room.forEach((k, i) => { if (order[i]) { assigned.get(k.context).push(order[i]); next[order[i].id] = k.context; } });
  const more = overflow && auto.length ? { context: auto[auto.length - 1].context, count: order.length - room.length } : null;
  return { assigned, more, slots: next };
}
