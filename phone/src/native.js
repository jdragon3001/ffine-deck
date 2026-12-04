// What the phone itself does: the Keychain (or Android Keystore), staying awake, haptics, widgets, alerts. In a plain
// browser (tests) it falls back to local storage and silence.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { PushNotifications } from '@capacitor/push-notifications';

export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform();
const Deck = registerPlugin('DeckNative');
const quiet = p => { Promise.resolve(p).catch(() => {}); };

export const secret = {
  async get() { try { return JSON.parse((isNative ? (await Deck.getSecret()).value : localStorage.getItem('pairing')) || 'null'); } catch { return null; } },
  async set(v) { const value = JSON.stringify(v); if (isNative) await Deck.setSecret({ value }); else localStorage.setItem('pairing', value); },
  async clear() { if (isNative) await Deck.removeSecret(); else localStorage.removeItem('pairing'); },
};
export const pref = {
  get(name, fallback) { try { const v = localStorage.getItem(`pref.${name}`); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(name, v) { try { localStorage.setItem(`pref.${name}`, JSON.stringify(v)); } catch {} },
};

export const tap = () => isNative && quiet(Haptics.impact({ style: ImpactStyle.Light }));
export const thud = () => isNative && quiet(Haptics.impact({ style: ImpactStyle.Heavy }));
export const buzz = () => isNative && quiet(Haptics.notification({ type: NotificationType.Warning }));
export const keepAwake = on => isNative && quiet(Deck.keepAwake({ on }));
// The widget's and Live Activity's numbers: counts and repo names only.
export const summary = s => isNative && quiet(Deck.setSummary({ json: JSON.stringify(s) }));
export const deviceName = async () => { try { return isNative ? (await Deck.info()).name : 'Browser'; } catch { return 'Phone'; } };

export async function onLink(fn) {
  if (!isNative) { window.addEventListener('hashchange', () => fn(decodeURIComponent(location.hash.slice(1)))); return; }
  await App.addListener('appUrlOpen', e => fn(e.url));
  const first = await App.getLaunchUrl();
  if (first?.url) fn(first.url);
}
export function onActive(fn) {
  if (isNative) { const h = App.addListener('appStateChange', s => fn(s.isActive)); return () => h.then(l => l.remove()); }
  const on = () => fn(!document.hidden);
  document.addEventListener('visibilitychange', on);
  return () => document.removeEventListener('visibilitychange', on);
}

export const canPush = platform === 'ios';
// Asks for permission and gives the push token to `fn` ({ token, env }), each time it changes.
let pushing = false;
export async function push(fn) {
  const { receive } = await PushNotifications.requestPermissions();
  if (receive !== 'granted') return false;
  if (!pushing) {
    pushing = true;
    const { env } = await Deck.info();
    await PushNotifications.addListener('registration', t => fn({ token: t.value, env }));
  }
  await PushNotifications.register();
  return true;
}
let liveListening = false;
export async function live(on, fn) {
  if (!liveListening) { liveListening = true; const { env } = await Deck.info(); await Deck.addListener('liveToken', e => fn({ token: e.token, env })); }
  return (await Deck.live({ on })).on;
}
