// Pure: draws one key face as an SVG data URL.

const LOOK = {
  empty:   { bg: '#111114', fg: '#3a3a40', dot: null },
  idle:    { bg: '#1c1c21', fg: '#c9c9d1', dot: '#7a7a85' },
  working: { bg: '#1c1c21', fg: '#ffffff', dot: '#2fd36b' },
  blocked: { bg: '#5a0f14', fg: '#ffffff', dot: '#ff3b47' },
  done:    { bg: '#1f9d4f', fg: '#ffffff', dot: '#ffffff' },
  more:    { bg: '#26324a', fg: '#ffffff', dot: null },
};
const TOOLS = { claude: 'Claude', codex: 'Codex' };
const FONT = 'font-family="Helvetica, Arial, sans-serif"';

const escape = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const text = (y, size, fg, body, extra = '') =>
  `<text x="72" y="${y}" text-anchor="middle" ${FONT} font-size="${size}" fill="${fg}" ${extra}>${escape(body)}</text>`;

// `title` is what the session is about (two lines), `label` the repo nickname along the bottom,
// `tool` and `cloud` draw the small markers, `blink` dims the working dot on alternate frames.
export function keyImage({ state = 'empty', title = '', label = '', tool, cloud = false, count = 0, blink = false } = {}) {
  const look = LOOK[state] ?? LOOK.empty;
  const dot = look.dot ? `<circle cx="122" cy="22" r="11" fill="${look.dot}" opacity="${blink ? 0.35 : 1}"/>` : '';
  const toolMark = TOOLS[tool]
    ? `<text x="12" y="28" ${FONT} font-size="15" font-weight="700" fill="${look.fg}" opacity="0.8">${TOOLS[tool]}</text>` : '';
  const cloudMark = cloud
    ? `<g id="cloud" fill="${look.fg}" opacity="0.8"><circle cx="82" cy="23" r="6"/><circle cx="91" cy="19" r="8"/>`
      + `<circle cx="100" cy="23" r="5"/><rect x="82" y="23" width="18" height="5"/></g>` : '';
  const big = state === 'more';
  const lines = big ? [title] : [cut(title.slice(0, 12), 12), title.length > 12 ? cut(title.slice(12).trim(), 12) : ''];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">`
    + `<rect width="144" height="144" rx="18" fill="${look.bg}"/>`
    + (state === 'blocked' ? `<rect x="3" y="3" width="138" height="138" rx="16" fill="none" stroke="#ff3b47" stroke-width="6"/>` : '')
    + dot + toolMark + cloudMark
    + (big ? text(84, 28, look.fg, lines[0], 'font-weight="700"')
      : text(68, 19, look.fg, lines[0], 'font-weight="700"') + (lines[1] ? text(94, 19, look.fg, lines[1], 'font-weight="700"') : ''))
    + (label ? text(128, 17, look.fg, cut(label + (count > 1 ? ` ×${count}` : ''), 14), 'opacity="0.75"') : '')
    + `</svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}
