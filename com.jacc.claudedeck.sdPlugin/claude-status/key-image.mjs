// Pure: draws one key face as an SVG data URL.

const LOOK = {
  empty:   { bg: '#111114', fg: '#3a3a40', dot: null,      label: '' },
  idle:    { bg: '#1c1c21', fg: '#c9c9d1', dot: '#7a7a85', label: 'idle' },
  working: { bg: '#1c1c21', fg: '#ffffff', dot: '#2fd36b', label: 'working' },
  blocked: { bg: '#5a0f14', fg: '#ffffff', dot: '#ff3b47', label: 'needs you' },
  done:    { bg: '#1f9d4f', fg: '#ffffff', dot: '#ffffff', label: 'done' },
};

const escape = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// `blink` dims the working dot on alternate frames so a busy key looks alive.
export function keyImage({ state = 'empty', name = '', detail = '', count = 0, blink = false } = {}) {
  const look = LOOK[state] ?? LOOK.empty;
  const dot = look.dot
    ? `<circle cx="122" cy="22" r="11" fill="${look.dot}" opacity="${blink ? 0.35 : 1}"/>`
    : '';
  const badge = count > 1
    ? `<text x="14" y="30" font-size="20" font-weight="700" fill="${look.fg}" opacity="0.8">×${count}</text>`
    : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">`
    + `<rect width="144" height="144" rx="18" fill="${look.bg}"/>`
    + (state === 'blocked' ? `<rect x="3" y="3" width="138" height="138" rx="16" fill="none" stroke="#ff3b47" stroke-width="6"/>` : '')
    + dot + badge
    + `<text x="72" y="82" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="22" font-weight="700" fill="${look.fg}">${escape(cut(name, 11))}</text>`
    + `<text x="72" y="108" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="15" fill="${look.fg}" opacity="0.75">${escape(cut(detail || look.label, 16))}</text>`
    + `</svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}
