// Pure: when a cloud poller runs next.

export const INTERVAL = 30e3;      // between runs, at least 15 s so a provider is never hammered
export const CHAT_INTERVAL = 5e3;  // chats: one small list read every 5 s, so a short reply still shows
export const MAX_BACKOFF = 10 * 60e3;
export const WAKE_GAP = 60e3;      // a tick this late means the Mac slept (the timer ticks every 5 s)

export const isWake = (last, now) => now - last > WAKE_GAP;

// The poller's state after a run: wait INTERVAL, doubling per failure in a row, capped.
export function after(p, now, ok, interval = INTERVAL) {
  if (ok) return { fails: 0, nextAt: now + interval };
  const fails = p.fails + 1;
  return { fails, nextAt: now + Math.min(MAX_BACKOFF, interval * 2 ** fails) };
}
