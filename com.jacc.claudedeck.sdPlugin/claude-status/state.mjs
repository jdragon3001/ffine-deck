// Pure: how Claude Code hook events move a session's state.

// Tools that stop and wait for a person's decision.
const DECISION_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);

// The state a hook event moves a session to; null leaves it unchanged, 'gone' removes it.
export function nextState(input) {
  switch (input.hook_event_name) {
    case 'SessionStart': return 'idle';
    case 'UserPromptSubmit': return 'working';
    case 'PreToolUse': return DECISION_TOOLS.has(input.tool_name) ? 'blocked' : 'working';
    case 'PostToolUse': return 'working';
    // Codex: an approval request waits on a person; an interrupt hands the turn back to them.
    case 'PermissionRequest': return 'blocked';
    case 'Interrupt': return 'idle';
    // idle_prompt fires after a finished session sits unanswered; the key already shows done.
    case 'Notification': return input.notification_type === 'idle_prompt' ? null : 'blocked';
    case 'Stop': return 'done';
    case 'SessionEnd': return 'gone';
    default: return null;
  }
}

// Background work (a monitor or a finished shell) can wake a session for a turn the person did not
// start: it arrives as a <task-notification>, with or without a UserPromptSubmit. Only turns the person
// starts move the key to working and done; a woken turn leaves the key as it was, unless it stops to
// ask them something (red), and an answer given there ends the turn as done.
const woken = input => input.hook_event_name === 'UserPromptSubmit' && /^\s*<task-notification>/.test(input.prompt ?? '');

// From the session's last record and one hook event: { state, turn, touch } (touch: count it as
// activity, which also relights a pressed done key), 'gone', or null when nothing changes.
export function step(old, input) {
  const next = nextState(input);
  if (next === null || next === 'gone') return next;
  const event = input.hook_event_name;
  if (event === 'SessionStart') return { state: next, turn: null, touch: true };
  if (event === 'UserPromptSubmit') {
    return woken(input) ? { state: old.state ?? 'idle', turn: 'auto', touch: false } : { state: next, turn: 'user', touch: true };
  }
  const turn = old.turn ?? 'auto'; // an event with no turn open: something woke the session
  if (turn === 'user') return { state: next, turn: event === 'Stop' ? null : 'user', touch: true };
  if (next === 'blocked') return { state: 'blocked', turn, touch: true };
  if (event === 'Stop') return old.state === 'blocked' ? { state: 'done', turn: null, touch: true } : { state: old.state ?? 'idle', turn: null, touch: false };
  return { state: old.state ?? 'idle', turn, touch: false };
}
