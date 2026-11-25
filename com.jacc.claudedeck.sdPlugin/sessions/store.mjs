// The session files and the deck config on disk. writeSession is the only way a source writes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validate } from './record.mjs';

// Where sources and the plugin exchange state: sessions/<id>.json, config.json, focus.json.
export const DECK_DIR = path.join(os.homedir(), '.claude', 'deck');
export const SESSIONS_DIR = path.join(DECK_DIR, 'sessions');
const CONFIG_FILE = path.join(DECK_DIR, 'config.json');

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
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

// config.json: { hidden: [session ids], nicknames: { repoName: "Nickname" } }
export function readConfig() {
  const c = readJson(CONFIG_FILE) ?? {};
  return { ...c, hidden: c.hidden ?? [], nicknames: c.nicknames ?? {} };
}

export function hideSession(id) {
  const c = readConfig();
  if (!c.hidden.includes(id)) writeJson(CONFIG_FILE, { ...c, hidden: [...c.hidden, id] });
}

// sources.json: { "<source>": { state: "connected" | "disconnected", reason, at, granted } }, one entry per cloud source.
export const readSourceStatus = (dir = DECK_DIR) => readJson(path.join(dir, 'sources.json')) ?? {};

export function writeSourceStatus(name, entry, dir = DECK_DIR) {
  const all = readSourceStatus(dir);
  writeJson(path.join(dir, 'sources.json'), { ...all, [name]: { ...all[name], ...entry } });
}
