// The phone as the deck: the Mac's own key faces, pressed and held as on the deck.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PickerForm } from '../../com.jacc.claudedeck.sdPlugin/setup/app/picker.jsx';
import { createLink, pair, parsePairLink, cleanAddress, cleanCode } from './link.js';
import { arrange, fit } from './grid.js';
import { createWater } from './water.js';
import * as native from './native.js';

const HOLD_MS = 800, BLINK_MS = 800;
const STATE = { working: 'Working', blocked: 'Needs you', done: 'Done', idle: 'Idle' };

function useSize() {
  const read = () => ({ width: window.innerWidth, height: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const on = () => setSize(read());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return size;
}

// One key. A tap presses; holding wipes it away from the bottom up and then hides its session, as on the deck;
// letting go sooner is a press; sliding off does nothing.
function Key({ k, size, held, onPress, onHold, canvas, off }) {
  const [down, setDown] = useState(false);
  const timer = useRef(null);
  const wipes = k.kind === 'session';
  const holds = wipes || k.kind === 'new';
  const end = () => { clearTimeout(timer.current); timer.current = null; setDown(false); };
  const start = e => {
    if (off || !e.isPrimary) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    native.tap();
    setDown(true);
    const what = { ...k }; // what was on the key when the finger landed
    timer.current = setTimeout(() => { if (holds) { end(); native.thud(); onHold(what); } }, HOLD_MS);
    held.current = what;
  };
  const move = e => {
    if (!timer.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX < r.left - 12 || e.clientX > r.right + 12 || e.clientY < r.top - 12 || e.clientY > r.bottom + 12) end();
  };
  const up = () => { if (timer.current) { end(); onPress(held.current); } };
  // Going offline, or a different session landing on the key mid-hold, calls the hold off.
  useEffect(() => { if (timer.current && (off || held.current?.id !== k.id)) end(); }, [k.id, off]);
  useEffect(() => end, []);
  return <button className={`key${down ? ' down' : ''}`} data-context={k.context} data-kind={k.kind} data-state={k.state ?? ''} style={{ gridRow: k.row + 1, gridColumn: k.column + 1, width: size, height: size }}
    aria-label={k.kind === 'session' ? `${k.title}, ${STATE[k.state]}` : k.title || 'Empty key'}
    onPointerDown={start} onPointerMove={move} onPointerUp={up} onPointerCancel={end} onContextMenu={e => e.preventDefault()}>
    {k.kind === 'empty' ? <canvas width="144" height="144" ref={el => canvas(k.context, el)} /> : <img src={k.image} alt="" draggable="false" />}
    {k.dim && <img className="dim" src={k.dim} alt="" draggable="false" />}
    {down && wipes && <span className="wipe" />}
  </button>;
}

function Sheet({ title, onClose, children }) {
  return <div className="sheet-back" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="sheet" role="dialog" aria-label={title}>
      <div className="sheet-head"><h2>{title}</h2><button className="icon" aria-label="Close" onClick={onClose}>×</button></div>
      <div className="sheet-body">{children}</div>
    </div>
  </div>;
}

function Connect({ why, offer, onPaired, onCancel }) {
  const [host, setHost] = useState(''), [code, setCode] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const go = async (h, c) => {
    setError(''); setBusy(true);
    try { onPaired({ host: h, token: await pair({ host: h, code: c, name: await native.deviceName() }) }); }
    catch (e) { setError(e.message); setBusy(false); }
  };
  const submit = e => {
    e.preventDefault();
    const h = cleanAddress(host), c = cleanCode(code);
    if (!h) return setError('Enter the address shown on the Mac.');
    if (!c) return setError('The code has 10 letters and digits.');
    go(h, c);
  };
  return <div className="connect">
    <img src="logo.svg" alt="" className="connect-logo" />
    {offer ? <>
      <h1>Pair with this Mac?</h1>
      <p className="muted">{new URL(offer.host).hostname}</p>
      <p className="muted">This phone will be able to open and start sessions on it.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary big" disabled={busy} onClick={() => go(offer.host, offer.code)}>{busy ? 'Pairing…' : 'Pair'}</button>
      <button className="ghost" disabled={busy} onClick={onCancel}>Cancel</button>
    </> : <form onSubmit={submit}>
      <h1>Agent Deck</h1>
      {why && <p className="error" role="alert">{why}</p>}
      <p className="muted">On your Mac, open the deck's setup page, choose Pair a phone, and scan the code with this phone's camera.</p>
      <p className="muted">Or enter it here:</p>
      <input type="text" aria-label="Address" placeholder="Address" autoCapitalize="none" autoCorrect="off" spellCheck="false" inputMode="url" value={host} onChange={e => setHost(e.target.value)} />
      <input type="text" aria-label="Code" placeholder="Code" autoCapitalize="characters" autoCorrect="off" spellCheck="false" value={code} onChange={e => setCode(e.target.value)} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary big" disabled={busy}>{busy ? 'Pairing…' : 'Pair'}</button>
    </form>}
  </div>;
}

function Settings({ mac, host, status, link, onClose, onForget }) {
  const [awake, setAwake] = useState(native.pref.get('awake', true));
  const [alerts, setAlerts] = useState(native.pref.get('alerts', false));
  const [live, setLive] = useState(native.pref.get('live', false));
  const [note, setNote] = useState(''), [sure, setSure] = useState(false);
  const flip = (name, set, act) => async on => {
    set(on); setNote('');
    let ok = true;
    try { ok = await act(on) !== false; } catch { ok = false; }
    if (on && !ok) { set(false); setNote(name === 'alerts' ? 'Allow notifications for Agent Deck in Settings first.' : 'Turn on Live Activities for Agent Deck in Settings first.'); on = false; }
    native.pref.set(name, on);
  };
  const row = (label, small, checked, onChange) => <label className="row toggle"><span className="grow"><span className="name">{label}</span><small>{small}</small></span>
    <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} /></label>;
  return <Sheet title="Settings" onClose={onClose}>
    <div className="card">
      <div className="row"><span className={`dot ${status === 'on' ? 'working' : 'blocked'}`} /><span className="grow"><span className="name">{mac || 'Your Mac'}</span><small>{status === 'on' ? 'Connected' : 'Not connected'} · {new URL(host).hostname}</small></span></div>
      {row('Keep the screen on', 'While the deck is showing', awake, flip('awake', setAwake, on => { native.keepAwake(on); }))}
      {native.canPush && row('Alerts', 'When a session needs you or finishes and the app is closed', alerts, flip('alerts', setAlerts, on => (on ? native.push(t => link.tell({ t: 'push', ...t })) : link.tell({ t: 'push', token: null }))))}
      {native.canPush && row('Live Activity', 'Counts on the Lock Screen', live, flip('live', setLive, on => native.live(on, t => link.tell({ t: 'live', ...t })).then(ok => { if (!on) link.tell({ t: 'live', token: null }); return ok; })))}
    </div>
    {note && <p className="error" role="alert">{note}</p>}
    <button className="ghost danger" onClick={() => (sure ? onForget() : setSure(true))}>{sure ? 'Tap again to unpair' : 'Unpair this phone'}</button>
  </Sheet>;
}

function Sessions({ link, onClose, say }) {
  const [list, setList] = useState(null);
  const load = useCallback(() => link.ask({ t: 'list' }).then(m => setList(m?.sessions ?? [])), [link]);
  useEffect(() => { load(); }, [load]);
  const act = async (t, id) => { const r = await link.ask({ t, id }); if (!r) return say('Not connected'); if (t === 'pressSession') onClose(); else load(); };
  return <Sheet title="Sessions" onClose={onClose}>
    <div className="card">
      {list === null ? <div className="empty">Loading…</div> : !list.length ? <div className="empty">No sessions.</div> : list.map(s => <div className="row" key={s.id}>
        <span className={`dot ${s.state}`} /><button className="plain grow" onClick={() => act('pressSession', s.id)}><span className="name">{s.name || s.title}</span><small>{STATE[s.state]}{s.title ? ` · ${s.title}` : ''}</small></button>
        <button className="ghost" onClick={() => act('hideSession', s.id)}>Hide</button></div>)}
    </div>
  </Sheet>;
}

function Start({ link, preset, open, onClose, say }) {
  const [data, setData] = useState(null);
  useEffect(() => { link.ask({ t: 'repos' }).then(m => setData(m ?? { repos: [], logos: {}, config: {} })); }, [link]);
  const start = async what => {
    onClose();
    const r = await link.ask({ t: 'launch', ...what });
    say(!r ? 'Not connected' : r.result === 'ok' ? 'Starting on your Mac' : r.error);
  };
  return <Sheet title="New" onClose={onClose}>
    <PickerForm preset={preset} open={open} repos={data?.repos ?? null} config={data?.config ?? {}} logo={t => data?.logos?.[t]} start={start} close={onClose} hint="" />
  </Sheet>;
}

function Deck({ pairing, onForget, onDenied }) {
  const [status, setStatus] = useState('connecting');
  const [mac, setMac] = useState('');
  const [deck, setDeck] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [toast, setToast] = useState('');
  const [link, setLink] = useState(null);
  const canvases = useRef(new Map());
  const water = useMemo(() => createWater(canvases.current), []);
  const held = useRef(null);
  const counts = useRef({ blocked: 0, done: 0, working: 0 });
  const size = useSize();
  const say = useCallback(text => { setToast(text); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2200); return () => clearTimeout(t); }, [toast]);

  useEffect(() => {
    const l = createLink({ ...pairing, on: {
      status: (s, why) => { if (s === 'denied') onDenied(why); else setStatus(s); },
      ready: m => {
        setMac(m.mac);
        if (native.canPush && native.pref.get('alerts', false)) native.push(t => l.tell({ t: 'push', ...t })).catch(() => {});
        if (native.canPush && native.pref.get('live', false)) native.live(true, t => l.tell({ t: 'live', ...t })).catch(() => {});
      },
      deck: m => setDeck(m),
      key: m => setDeck(d => d && { ...d, keys: d.keys.map(k => (k.context === m.key.context ? m.key : k)) }),
      counts: m => { counts.current = { blocked: m.blocked, done: m.done, working: m.working }; },
      notice: m => water.notice(m.context, m.kind),
    } });
    setLink(l);
    native.keepAwake(native.pref.get('awake', true));
    const unlisten = native.onActive(active => {
      water.run(active);
      if (active) l.wake(); else { setStatus('connecting'); l.rest(); }
    });
    return () => { unlisten(); l.stop(); native.keepAwake(false); };
  }, [pairing]);

  // Working dots blink together, as on the deck.
  useEffect(() => {
    const t = setInterval(() => document.body.classList.toggle('blink'), BLINK_MS);
    water.run(true);
    return () => { clearInterval(t); water.run(false); };
  }, []);

  const portrait = size.height > size.width;
  const grid = useMemo(() => deck && arrange(deck.keys, { ...deck, portrait }), [deck, portrait]);
  useEffect(() => { if (grid) water.set(deck.pet, grid.keys, deck.aquarium !== false); }, [grid]);
  useEffect(() => {
    if (!deck) return;
    const names = deck.keys.filter(k => k.kind === 'session' && !k.chat && k.state !== 'idle').map(k => ({ name: k.title, state: k.state }));
    native.summary({ ...counts.current, names, mac, at: Date.now() });
  }, [deck, mac]);
  const canvas = useCallback((context, el) => { if (el) { if (canvases.current.get(context) !== el) { canvases.current.set(context, el); water.redraw(); } } else canvases.current.delete(context); }, []);

  const off = status !== 'on';
  const answer = (r, k) => {
    if (!r) { native.buzz(); return say('Your Mac did not answer'); }
    if (r.result === 'moved') { native.buzz(); return say('That key just changed'); }
    if (r.result === 'more') setSheet({ is: 'sessions' });
    if (r.result === 'picker') setSheet({ is: 'start', preset: r.kind, open: r.open });
    if (r.result === 'setup') setSheet({ is: 'settings' });
    if (r.result === 'ok' && k) water.notice(k.context, 'look');
  };
  const onPress = async k => {
    if (k.kind === 'empty') return water.press(k.context);
    answer(await link.ask({ t: 'press', context: k.context, id: k.id }), k);
  };
  const onHold = async k => answer(await link.ask({ t: 'hide', context: k.context, id: k.id }));

  const bar = portrait ? { width: 0, height: 84 } : { width: 84, height: 0 };
  const safe = portrait ? { width: 24, height: 110 } : { width: 96, height: 40 };
  const { size: side, gap } = grid ? fit(grid, size.width - bar.width - safe.width, size.height - bar.height - safe.height) : { size: 0, gap: 0 };
  return <div className={`stage ${portrait ? 'portrait' : 'landscape'}${off ? ' off' : ''}`}>
    <div className="bar">
      <span className={`dot ${off ? 'blocked' : 'working'}`} /><span className="bar-name" role="status">{off ? (status === 'connecting' ? 'Connecting…' : 'Offline') : mac}</span>
      <button className="icon gear" aria-label="Settings" onClick={() => setSheet({ is: 'settings' })}>⋯</button>
    </div>
    {grid ? <div className="pad" style={{ gridTemplateColumns: `repeat(${grid.columns}, ${side}px)`, gridTemplateRows: `repeat(${grid.rows}, ${side}px)`, gap }}>
      {grid.keys.map(k => <Key key={k.context} k={k} size={side} held={held} off={off} onPress={onPress} onHold={onHold} canvas={canvas} />)}
    </div> : <p className="muted waiting">{off ? 'Looking for your Mac…' : 'Loading…'}</p>}
    {toast && <div className="toast" role="alert">{toast}</div>}
    {sheet?.is === 'settings' && link && <Settings mac={mac} host={pairing.host} status={status} link={link} onClose={() => setSheet(null)} onForget={() => { link.tell({ t: 'forget' }); setTimeout(onForget, 150); }} />}
    {sheet?.is === 'sessions' && link && <Sessions link={link} say={say} onClose={() => setSheet(null)} />}
    {sheet?.is === 'start' && link && <Start link={link} preset={sheet.preset} open={sheet.open} say={say} onClose={() => setSheet(null)} />}
  </div>;
}

function Root() {
  const [pairing, setPairing] = useState(undefined); // undefined: still reading it; null: none
  const [offer, setOffer] = useState(null);
  const [why, setWhy] = useState('');
  useEffect(() => {
    native.secret.get().then(p => setPairing(p?.host && p?.token ? p : null));
    native.onLink(url => { const o = parsePairLink(url); if (o) setOffer(o); });
  }, []);
  const forget = useCallback(() => { native.secret.clear(); native.summary({ blocked: 0, done: 0, working: 0, names: [], mac: '', at: 0 }); setPairing(null); }, []);
  if (pairing === undefined) return null;
  if (offer || !pairing) return <Connect key={offer?.code ?? 'manual'} why={why} offer={offer} onCancel={() => setOffer(null)}
    onPaired={async p => { await native.secret.set(p); setOffer(null); setWhy(''); setPairing(p); }} />;
  return <Deck key={pairing.token} pairing={pairing} onForget={forget}
    onDenied={() => { setWhy('This phone is no longer paired with your Mac.'); setPairing(null); }} />;
}

createRoot(document.getElementById('root')).render(<Root />);
