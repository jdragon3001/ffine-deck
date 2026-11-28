// Pure: when a cloud poller runs next.

export const INTERVAL = 30e3;      // between runs, at least 15 s so a provider is never hammered
// Chats are read when their app writes to its storage (see sources.mjs); besides that, every 3 s while
// a reply is being written, else once a minute for chats from other devices.
export const CHAT_BUSY_INTERVAL = 3e3;
export const CHAT_INTERVAL = 60e3;
export const MAX_BACKOFF = 10 * 60e3;
export const WAKE_GAP = 60e3;      // a tick this late means the Mac slept (the timer ticks every 5 s)

export const isWake = (last, now) => now - last > WAKE_GAP;

// The poller's state after a run: wait INTERVAL, doubling per failure in a row, capped.
export function after(p, now, ok, interval = INTERVAL) {
  if (ok) return { fails: 0, nextAt: now + interval };
  const fails = p.fails + 1;
  return { fails, nextAt: now + Math.min(MAX_BACKOFF, interval * 2 ** fails) };
}
