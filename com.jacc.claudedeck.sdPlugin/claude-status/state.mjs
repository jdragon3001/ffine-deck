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
