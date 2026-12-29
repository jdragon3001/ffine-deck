// Pure: the session record, the one shape every source writes and the deck reads.
// A record is one JSON file, ~/.claude/deck/sessions/<id>.json, written only by store.writeSession.

export const STATES = ['idle', 'working', 'blocked', 'done'];

const isTime = v => Number.isFinite(v) && v > 0;
const isText = v => typeof v === 'string';
const isWord = v => isText(v) && v.trim() !== '';
const oneOf = list => v => list.includes(v);

// field -> [what it holds, whether a value is acceptable]
export const FIELDS = {
  id: ['unique per session, letters, digits, _ and - only (it names the file)', v => /^[\w-]{1,100}$/.test(v ?? '')],
  tool: ['which agent runs it: claude | codex | chatgpt', oneOf(['claude', 'codex', 'chatgpt'])],
  where: ['local (this machine) | cloud (hosted by the tool) | chat (a regular Claude or ChatGPT chat)', oneOf(['local', 'cloud', 'chat'])],
  device: ['the machine it runs on, or syncs from', isWord],
  project: ['the repo: a folder path (local) or owner/name (cloud); the last part is the repo name', isWord],
  title: ['what the session is about; may be empty until known', isText],
  state: ['idle | working | blocked (needs a person) | done', oneOf(STATES)],
  startedAt: ['when it began, in ms since 1970', isTime],
  updatedAt: ['its last activity, in ms since 1970', isTime],
  jump: ['where a key press goes: cloud needs { url } (https); local holds { bundle, entrypoint, term, ancestors }',
    v => v !== null && typeof v === 'object' && !Array.isArray(v)],
};
// Also allowed, not required: pid (the local process, so the deck can drop a session whose process died),
// turn (local: "user" while a turn the person started runs, "auto" while background work woke it), wokenAt (local: the last sign of life of such a woken turn),
// promptedAt (local: when the person last sent it a prompt).

function isHttps(url) {
  try { return new URL(url).protocol === 'https:'; } catch { return false; }
}

// The problems with `record`, as a list of messages; empty means it is valid.
export function validate(record) {
  const r = record ?? {};
  const problems = Object.entries(FIELDS)
    .filter(([name, [, ok]]) => !ok(r[name]))
    .map(([name, [what]]) => `${name}: ${r[name] === undefined ? 'missing' : 'invalid'} (${what})`);
  if (r.where !== 'local' && !isHttps(r.jump?.url)) problems.push(`jump.url: a ${r.where} session needs an https link`);
  if (r.pid !== undefined && !Number.isInteger(r.pid)) problems.push('pid: must be an integer');
  return problems;
}
