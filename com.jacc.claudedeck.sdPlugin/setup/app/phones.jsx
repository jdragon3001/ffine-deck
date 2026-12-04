// The setup page's Phones section: turn phone access on, pair a phone with a QR code, remove one.
import { useEffect, useState } from 'react';
import qrcode from 'qrcode-generator';

const NOTE = {
  missing: 'Install Tailscale on this Mac and your phone, signed in to the same account.',
  stopped: 'Open Tailscale on this Mac and connect.',
  off: 'Off. Turning it on lets your own Tailscale devices reach the deck; nothing is open to the internet.',
  on: 'On, for your own Tailscale devices only.',
  public: 'Tailscale Funnel has made this port public. Turn it off with: tailscale funnel reset',
};
const ago = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

function Qr({ text }) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return <div className="qr" role="img" aria-label="Pairing QR code" dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true }) }} />;
}

export function Phones({ post }) {
  const [state, setState] = useState(null);
  const [offer, setOffer] = useState(null); // { code, until, address, link, had }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => { try { setState(await (await fetch('/api/phone')).json()); } catch {} };
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, []);
  useEffect(() => { // the code is done once a new phone is there, or its time is up
    if (offer && (Date.now() > offer.until || state?.phones.some(p => !offer.had.includes(p.id)))) setOffer(null);
  }, [state, offer]);
  const call = async (url, body) => {
    setError(''); setBusy(true);
    try {
      const res = await post(url, body), out = await res.json();
      if (!res.ok) throw new Error(out.error);
      return out;
    } catch (e) { setError(e.message); return null; } finally { setBusy(false); load(); }
  };
  if (!state) return null;
  const on = state.tailscale === 'on';
  return <section className="block" id="sec-phones">
    <div className="block-head"><h2>Phones</h2><span className="count">{state.phones.length || ''}</span><p>Your phone as the deck</p></div>
    <div className="card" id="phones">
      <div className="row"><span className="grow"><span className="name">Phone access</span>
        <small>{NOTE[state.tailscale]}{on && !state.online ? ' Tailscale says this Mac is offline just now.' : ''}{state.error ? ` The phone port is in use (${state.error}).` : ''}</small></span>
        {(on || state.tailscale === 'off') && <button className="ghost" disabled={busy} onClick={() => call('/api/phone/serve', { on: !on })}>{on ? 'Turn off' : 'Turn on'}</button>}
        {on && <button className="primary" disabled={busy} onClick={async () => { const o = await call('/api/phone/pair', {}); if (o) setOffer({ ...o, had: state.phones.map(p => p.id) }); }}>Pair a phone</button>}
      </div>
      {error && <div className="row"><span className="grow error" role="alert">{error}</span></div>}
      {offer && <div className="row pair"><Qr text={offer.link} />
        <span className="grow"><span className="name">Scan with the phone's camera</span>
          <small>Or enter these in the app. The code works once, for two minutes.</small>
          <small>Address <code>{offer.address}</code></small><small>Code <code id="pair-code">{offer.code.slice(0, 5)} {offer.code.slice(5)}</code></small></span></div>}
      {state.phones.map(p => <div className="row" key={p.id}><span className={`dot ${p.online ? 'working' : ''}`} />
        <span className="grow"><span className="name">{p.name}</span><small>{p.online ? 'Connected' : `Last seen ${ago(p.lastSeen)}`}</small></span>
        <button className="ghost danger" onClick={() => call('/api/phone/remove', { id: p.id })}>Remove</button></div>)}
    </div>
  </section>;
}
