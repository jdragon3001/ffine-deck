// The paired phones and how one is paired. A phone proves itself with a random token it was given when it paired;
// phones.json keeps only the token's hash. A pairing code works once, for two minutes.
import crypto from 'node:crypto';
import { readPhones, writePhones } from '../sessions/store.mjs';

const CODE_MS = 2 * 60e3;
const MAX_TRIES = 5;
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // no 0/O, 1/I/L or U
const hash = token => crypto.createHash('sha256').update(token).digest();

export function createPairing(now = Date.now) {
  let open = null; // { code, until, tries }
  return {
    // A new code; any earlier one stops working.
    start() {
      const code = Array.from({ length: 10 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
      open = { code, until: now() + CODE_MS, tries: 0 };
      return { code, until: open.until };
    },
    // Whether `code` is the open one. The right code is used up; five wrong ones close it.
    redeem(code) {
      if (!open || now() > open.until) { open = null; return false; }
      const given = hash(String(code).toUpperCase().replace(/[^A-Z0-9]/g, ''));
      if (crypto.timingSafeEqual(given, hash(open.code))) { open = null; return true; }
      if (++open.tries >= MAX_TRIES) open = null;
      return false;
    },
  };
}

// Adds a phone and returns its id and token. `login` is the Tailscale login it paired from, if any.
export function addPhone({ name, login = null }, now = Date.now()) {
  const token = crypto.randomBytes(32).toString('base64url');
  const phone = { id: crypto.randomUUID(), name: cleanName(name), login, hash: hash(token).toString('hex'), pairedAt: now, lastSeen: now };
  writePhones([...readPhones(), phone]);
  return { id: phone.id, token };
}
const cleanName = name => (typeof name === 'string' ? name.replace(/[^\p{L}\p{N} .,'’()_-]/gu, '').trim().slice(0, 40) : '') || 'Phone';

// The phone this token belongs to, or null. A phone paired over Tailscale must come back with the same login.
export function findPhone(token, login = null) {
  if (typeof token !== 'string' || token.length > 200) return null;
  const given = hash(token);
  const phone = readPhones().find(p => /^[0-9a-f]{64}$/.test(p.hash ?? '') && crypto.timingSafeEqual(Buffer.from(p.hash, 'hex'), given));
  return phone && (!phone.login || phone.login === login) ? phone : null;
}

export const updatePhone = (id, patch) => writePhones(readPhones().map(p => (p.id === id ? { ...p, ...patch } : p)));
export const removePhone = id => writePhones(readPhones().filter(p => p.id !== id));
