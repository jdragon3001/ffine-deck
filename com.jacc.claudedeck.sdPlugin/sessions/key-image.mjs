// Pure: draws one key face as an SVG data URL. The face is a logo, a state colour and the
// repo's nickname; the session's title rides along only as an invisible <desc>.

const LOOK = {
  empty:   { bg: '#0e0e11', fg: '#3a3a40', dot: null,      logo: 0 },
  idle:    { bg: '#17171b', fg: '#9a9aa3', dot: null,      logo: 0.45 },
  working: { bg: '#17171b', fg: '#ffffff', dot: '#2fd36b', logo: 1 },
  blocked: { bg: '#3a0b10', fg: '#ffffff', dot: '#ff3b47', logo: 1 },
  done:    { bg: '#1f9d4f', fg: '#ffffff', dot: null,      logo: 1 },
  more:    { bg: '#17171b', fg: '#ffffff', dot: null,      logo: 0 },
};
const FONT = 'font-family="-apple-system, Helvetica, Arial, sans-serif"';

const escape = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const text = (y, size, fg, body, extra = '') =>
  `<text x="72" y="${y}" text-anchor="middle" ${FONT} font-size="${size}" fill="${fg}" ${extra}>${escape(body)}</text>`;

// `logo` is an image data URL (the tool's or the repo's own), `label` the repo nickname,
// `cloud` adds a small cloud mark, `count` > 1 a badge, `blink` dims the working dot.
// `title` is never drawn; the 'more' key draws it as its only text.
export function keyImage({ state = 'empty', logo = '', label = '', title = '', cloud = false, count = 0, blink = false } = {}) {
  const look = LOOK[state] ?? LOOK.empty;
  const parts = [`<rect width="144" height="144" rx="20" fill="${look.bg}"/>`];
  if (state === 'more') {
    parts.push(text(82, 26, look.fg, title, 'font-weight="700"'));
  } else {
    if (logo && look.logo) {
      parts.push(`<clipPath id="lc"><rect x="36" y="22" width="72" height="72" rx="16"/></clipPath>`,
        `<image href="${escape(logo)}" x="36" y="22" width="72" height="72" clip-path="url(#lc)" opacity="${look.logo}" preserveAspectRatio="xMidYMid slice"/>`);
    }
    if (state === 'blocked') parts.push(`<rect x="3" y="3" width="138" height="138" rx="18" fill="none" stroke="#ff3b47" stroke-width="6"/>`);
    if (look.dot) parts.push(`<circle cx="124" cy="20" r="9" fill="${look.dot}" opacity="${blink ? 0.3 : 1}"/>`);
    if (cloud) {
      parts.push(`<g id="cloud" fill="${look.fg}" opacity="0.7"><circle cx="17" cy="21" r="5"/><circle cx="25" cy="17" r="7"/>`
        + `<circle cx="33" cy="21" r="5"/><rect x="17" y="21" width="16" height="5"/></g>`);
    }
    if (count > 1) parts.push(`<text x="20" y="${cloud ? 46 : 26}" ${FONT} font-size="14" font-weight="700" fill="${look.fg}" opacity="0.8">×${count}</text>`);
    if (label) parts.push(text(124, 17, look.fg, cut(label, 13), 'font-weight="600" opacity="0.9"'));
  }
  const desc = title && state !== 'more' ? `<desc>${escape(title)}</desc>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">${desc}${parts.join('')}</svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}
