// Pure: provider cloud statuses -> board states, and provider items -> session records.
// Statuses were taken from real responses (fixtures/): Claude's `status`, `status_bucket`,
// `worker_status` and `post_turn_summary.status_category`; Codex's `status`.

const CLOUD_DEVICE = 'cloud'; // neither provider names the device that started a session: see sources.mjs

// Red means stuck on you mid-turn (a permission or a question tool), as for a local session. A finished
// turn waiting for your next message is done, even when the API files it as blocked / need_input:
// that only says the reply ended by asking something, which a local session would show as done too.
export function claudeState(s) {
  const asked = s.external_metadata?.post_turn_summary?.status_category;
  if (s.status === 'archived') return 'done';
  if (s.status === 'failed' || s.status_bucket === 'failed') return 'blocked';
  if (s.worker_status === 'requires_action') return 'blocked';
  if (s.worker_status === 'running') return 'working';
  if (['completed', 'review_ready', 'blocked'].includes(s.status_bucket) || asked === 'need_input') return 'done';
  if (s.worker_status === undefined || s.worker_status === 'WORKER_STATUS_UNSPECIFIED') return 'working';
  return 'idle';
}

// Seen: ready. pending, applied and error are the CLI's other documented task states.
const CODEX = { pending: 'working', ready: 'done', applied: 'done', error: 'blocked' };
export const codexState = status => CODEX[status] ?? 'idle';

// A bridge session is a local session mirrored to claude.ai (remote control), so the local hook already owns it.
export function claudeRecord(s) {
  if (s.environment_kind === 'bridge') return null;
  const repo = s.config?.outcomes?.find(o => o.type === 'git_repository')?.git_info?.repo;
  return {
    id: s.id, tool: 'claude', where: 'cloud', device: CLOUD_DEVICE, project: repo || 'Claude cloud',
    title: s.title ?? '', state: claudeState(s),
    startedAt: Date.parse(s.created_at), updatedAt: Date.parse(s.last_event_at),
    jump: { url: `https://claude.ai/code/${s.id}` },
  };
}

export function codexRecord(t) {
  const at = Date.parse(t.updated_at);
  return {
    id: t.id, tool: 'codex', where: 'cloud', device: CLOUD_DEVICE, project: t.environment_label || 'Codex cloud',
    title: t.title ?? '', state: codexState(t.status), startedAt: at, updatedAt: at, jump: { url: t.url },
  };
}

// Regular chats. Claude (claude.ai chat_conversations): a reply is being written while the chat has
// changed since it last settled; it is done while its latest reply is newer than when the person last
// read it (opening it anywhere clears that); otherwise idle, and an idle chat has no key.
// Read from the field names and one live listing; to be checked against a reply in progress.
const ms = v => (v == null ? NaN : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v));
export function claudeChatState(c) {
  const updated = ms(c.updated_at), settled = ms(c.last_settled_at), reply = ms(c.latest_assistant_output_at), read = ms(c.last_read_at);
  if (updated > settled + 2000) return 'working';
  if (reply > (Number.isNaN(read) ? 0 : read)) return 'done';
  return 'idle';
}
export function claudeChatRecord(c) {
  return {
    id: `cc-${c.uuid}`, tool: 'claude', where: 'chat', device: CLOUD_DEVICE, project: c.project?.name || 'Claude',
    title: c.name || 'New chat', state: claudeChatState(c), startedAt: ms(c.created_at), updatedAt: ms(c.updated_at),
    jump: { url: `https://claude.ai/chat/${c.uuid}` },
  };
}

// ChatGPT (chatgpt.com backend-api/conversations) says nothing about reads: a chat is working while
// async_status is set (a long reply running in the background), else done until its key is pressed.
export const chatgptState = c => (c.async_status ? 'working' : 'done');
export function chatgptRecord(c) {
  return {
    id: `cg-${c.id}`, tool: 'chatgpt', where: 'chat', device: CLOUD_DEVICE, project: 'ChatGPT',
    title: c.title || 'New chat', state: chatgptState(c), startedAt: ms(c.create_time), updatedAt: ms(c.update_time),
    jump: { url: `https://chatgpt.com/c/${c.id}` },
  };
}
