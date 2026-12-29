// The session files and the deck config on disk. writeSession is the only way a source writes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validate } from './record.mjs';

// Where sources and the plugin exchange state: sessions/<id>.json, config.json, focus.json.
export const DECK_DIR = path.join(os.homedir(), '.claude', 'deck');
export const SESSIONS_DIR = path.join(DECK_DIR, 'sessions');
const CONFIG_FILE = path.join(DECK_DIR, 'config.json');

function writeJson(file, value, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value), { mode });
  fs.renameSync(tmp, file); // atomic, so a reader never sees half a file
}

// Throws, and writes nothing, when the record breaks the schema.
export function writeSession(record, dir = SESSIONS_DIR) {
  const problems = validate(record);
  if (problems.length) throw new Error(`invalid session record: ${problems.join('; ')}`);
  writeJson(path.join(dir, `${record.id}.json`), record);
}

const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

// Every valid record in `dir`; a file that fails the schema is skipped.
export function readSessions(dir = SESSIONS_DIR) {
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => n.endsWith('.json')); } catch {}
  return names.map(n => readJson(path.join(dir, n))).filter(r => r && !validate(r).length);
}

export function removeSession(id, dir = SESSIONS_DIR) {
  fs.rmSync(path.join(dir, `${id}.json`), { force: true });
}

// config.json: what the person set on the setup page or by long-press. Every field is optional.
//   hidden: [session ids]            hiddenDevices: [device names]    off: ["tool:where"] sources turned off
//   nicknames: { repoName: "Nickname" }   pins: { key context: folder } a pin beats the key's own folder
//   pet: cat | dog | gecko | robot | seal | none   the little animal that wanders the empty keys (cat by default)
//   aquarium: false lets the seal swim over the plain empty keys, without its water (true by default)
//   launchers: { key context: kind } a key that starts something new: ask (the picker) | claude-code | codex | claude-chat | chatgpt-chat
//   launchPick: { key context: true } a Claude Code or Codex New key that asks which repo each time
//   launchOpen: { key context: terminal | tab | app } where that key opens it, beating claudeOpen / codexOpen
//   claudeOpen: terminal | tab | app   codexOpen: app | terminal   where Claude Code and Codex start
//   on: ["claude:chat", "chatgpt:chat"] sources that are off until turned on   leave: { "tool:where": rule }
//   names: { session id: "Key name" } beats the repo nickname   emptyColor: "#rrggbb" every empty key
//   emptyColors: { key context: "#rrggbb" } one empty key's own colour
//   headless: true also shows sessions started with `claude -p` or the Agent SDK (hidden by default)
//   keyColor: "#rrggbb" every key's background   colors: { repoName: "#rrggbb" } a repo's own, beating keyColor
//   light: { mode: "color" | "off", color: "#rrggbb", brightness: 10-100, status: true } the light under the deck; null leaves it
//     alone. status: red while a session needs the person, green while one is done, over either mode
const isList = v => Array.isArray(v) && v.every(x => typeof x === 'string');
const isMap = (v, any = false) => v !== null && typeof v === 'object' && !Array.isArray(v) && (any || Object.values(v).every(x => typeof x === 'string'));
const isColor = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
export const LEAVE_RULES = ['press', 'press-15', 'press-1h', 'clear'];
export const NEW_KINDS = ['ask', 'claude-code', 'codex', 'claude-chat', 'chatgpt-chat'];
const LIGHT_FIELDS = { mode: v => ['color', 'off'].includes(v), color: isColor, brightness: v => Number.isInteger(v) && v >= 10 && v <= 100, status: v => typeof v === 'boolean' };
const isLight = v => isMap(v, true) && LIGHT_FIELDS.mode(v.mode) && Object.entries(v).every(([k, x]) => LIGHT_FIELDS[k]?.(x));
const CONFIG_FIELDS = { light: v => v === null || isLight(v), aquarium: v => typeof v === 'boolean', pet: v => ['cat', 'dog', 'gecko', 'robot', 'seal', 'none'].includes(v), launchPick: v => isMap(v, true) && Object.values(v).every(x => x === true),
  launchOpen: v => isMap(v) && Object.values(v).every(x => ['terminal', 'tab', 'app'].includes(x)), launchers: v => isMap(v) && Object.values(v).every(k => NEW_KINDS.includes(k)),
  claudeOpen: v => ['terminal', 'tab', 'app'].includes(v), codexOpen: v => ['app', 'terminal'].includes(v), on: isList, onAt: v => isMap(v, true) && Object.values(v).every(Number.isFinite), leave: v => isMap(v) && Object.values(v).every(r => LEAVE_RULES.includes(r)), names: isMap, emptyColor: v => v === null || isColor(v), emptyColors: v => isMap(v) && Object.values(v).every(isColor), headless: v => typeof v === 'boolean', keyColor: v => v === null || isColor(v), colors: v => isMap(v) && Object.values(v).every(isColor), hidden: isList, hiddenAt: v => isMap(v, true) && Object.values(v).every(Number.isFinite), hiddenDevices: isList, off: isList, nicknames: isMap, pins: isMap, logos: isMap, newMode: v => ['app', 'terminal', 'tab'].includes(v), order: v => ['fixed', 'grouped'].includes(v) };

export function readConfig() {
  const c = readJson(CONFIG_FILE) ?? {};
  return { ...c, hidden: c.hidden ?? [], hiddenAt: c.hiddenAt ?? {}, hiddenDevices: c.hiddenDevices ?? [], off: c.off ?? [],
    nicknames: c.nicknames ?? {}, pins: c.pins ?? {}, logos: c.logos ?? {} };
}

// Replaces the named fields. Throws, and writes nothing, on an unknown field or a wrong shape.
export function setConfig(patch) {
  if (!isMap(patch, true)) throw new Error('invalid config: not an object');
  const bad = Object.entries(patch).filter(([k, v]) => !CONFIG_FIELDS[k]?.(v)).map(([k]) => k);
  if (bad.length) throw new Error(`invalid config fields: ${bad.join(', ')}`);
  const old = readConfig();
  const next = { ...old, ...patch };
  // When each session was hidden, so a new prompt sent to it afterwards can bring it back.
  // When each opt-in source was turned on: chats from before then never get a key.
  if (patch.on) next.onAt = Object.fromEntries(patch.on.map(src => [src, old.on?.includes(src) ? old.onAt?.[src] ?? 0 : Date.now()]));
  if (patch.hidden) {
    next.hiddenAt = Object.fromEntries(patch.hidden.map(id => [id, old.hidden.includes(id) ? old.hiddenAt[id] ?? 0 : Date.now()]));
  }
  writeJson(CONFIG_FILE, next);
}

export function hideSession(id) {
  const { hidden } = readConfig();
  if (!hidden.includes(id)) setConfig({ hidden: [...hidden, id] });
}

// sources.json: { "<source>": { state: "connected" | "disconnected", reason, at, granted } }, one entry per cloud source.
// slots.json: { "<session id>": "<key context>" }, which auto key each session holds, kept across restarts.
export const readSlots = () => readJson(path.join(DECK_DIR, 'slots.json')) ?? {};
export const writeSlots = slots => writeJson(path.join(DECK_DIR, 'slots.json'), slots);
// session id -> when its key was last pressed, kept across restarts so a pressed done key stays pressed.
export const readSeen = () => readJson(path.join(DECK_DIR, 'seen.json')) ?? {};
export const writeSeen = seen => writeJson(path.join(DECK_DIR, 'seen.json'), seen);

// layout.json: the keys the deck last had, which phones show while the deck is unplugged or its app is closed.
export const readLayout = () => readJson(path.join(DECK_DIR, 'layout.json')) ?? [];
export const writeLayout = keys => writeJson(path.join(DECK_DIR, 'layout.json'), keys);

// phones.json: the paired phones, readable by this user only (see remote/phones.mjs).
export const readPhones = () => readJson(path.join(DECK_DIR, 'phones.json')) ?? [];
export const writePhones = phones => writeJson(path.join(DECK_DIR, 'phones.json'), phones, 0o600);

export const readSourceStatus = (dir = DECK_DIR) => readJson(path.join(dir, 'sources.json')) ?? {};

export function writeSourceStatus(name, entry, dir = DECK_DIR) {
  const all = readSourceStatus(dir);
  writeJson(path.join(dir, 'sources.json'), { ...all, [name]: { ...all[name], ...entry } });
}
