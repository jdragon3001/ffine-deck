// The setup page: a live picture of the deck (click a key to pin it or edit what it shows), then
// repos, sources, devices and sessions. Every change is saved at once; the deck repaints within a second.
// Built into ../app.js with `npm run build`.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

const COLUMNS = 5, ROWS = 3;
const DEFAULT_KEY = '#17171b';
// [tool:where, name, what it covers, its status entry in sources.json, off until turned on]
const SOURCES = [
  ['claude:local', 'Claude Code, this Mac', 'Terminals, VS Code and the Claude app', null],
  ['claude:cloud', 'Claude Code, cloud', 'Cloud sessions, from any device', 'claude-cloud'],
  ['codex:local', 'Codex, this Mac', 'The Codex app and terminals', null],
  ['codex:cloud', 'Codex, cloud', 'Codex cloud tasks', 'codex-cloud'],
  ['claude:chat', 'Claude chats', 'Regular chats, signed in as the Claude app. macOS asks once to use its sign-in.', 'claude-chat', true],
  ['chatgpt:chat', 'ChatGPT chats', 'Regular chats, signed in as Codex on this Mac', 'chatgpt-chat', true],
];
// Never while working or waiting on you; the clock starts at a press once it is done.
const LEAVES = [['press', 'When I press it'], ['press-15', '15 min after I press it'],
  ['press-1h', '1 hour after I press it'], ['clear', 'Only when I clear it']];
const leaveRule = (src, leave = {}) => (LEAVES.some(([v]) => v === leave[src]) ? leave[src] : src.endsWith(':chat') ? 'press' : 'press-1h');
const REASONS = { 'not-set-up': 'Not set up yet', keychain: 'Waiting for Keychain access (turn off and on to ask again)',
  'signed-out': 'Sign in to the Claude app', 'bot-check': 'claude.ai blocked the request', unauthorized: 'Sign-in expired; open the app',
  'not-signed-in': 'Sign in to Codex', unreachable: 'Offline', cli: 'Codex not found', 'no-claude-app': 'Claude app not found' };
function sourceStatus(entry, on) {
  if (!on || !entry) return null;
  if (!entry.state) return 'Connecting…';
  return entry.state === 'connected' ? 'Connected' : REASONS[entry.reason] ?? `Not connected (${entry.reason})`;
}
const STATE_LABEL = { working: 'Working', blocked: 'Needs you', done: 'Done', idle: 'Idle' };

// Same rule as projectName in sessions/board.mjs: a harness worktree (repo/.claude/worktrees/<step>) is its repo.
const repoName = project => project.replace(/\/\.claude\/worktrees\/[^/]+.*$/, '').split('/').filter(Boolean).pop() || project;
const withKey = (map, key, value) => {
  const next = { ...map };
  if (value) next[key] = value; else delete next[key];
  return next;
};
const toggled = (list, x, on) => (on ? [...list.filter(v => v !== x), x] : list.filter(v => v !== x));
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

// The deck shows only PNGs, so an SVG is drawn into a 512px square PNG here, in the browser.
async function svgToPng(text) {
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (svg.nodeName !== 'svg') throw new Error('That file is not an SVG.');
  const box = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const size = attr => (/^[\d.]+(px)?$/.test(svg.getAttribute(attr) ?? '') ? parseFloat(svg.getAttribute(attr)) : 0);
  let w = size('width') || box[2] || 512, h = size('height') || box[3] || 512;
  const scale = 512 / Math.max(w, h);
  w *= scale; h *= scale;
  svg.setAttribute('width', w); svg.setAttribute('height', h);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('This SVG could not be drawn.')); img.src = url; });
    const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
    canvas.getContext('2d').drawImage(img, (512 - w) / 2, (512 - h) / 2, w, h);
    return canvas.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}
const readAsDataUrl = file => new Promise((ok, bad) => {
  const r = new FileReader();
  r.onload = () => ok(r.result); r.onerror = () => bad(new Error('Could not read that file.'));
  r.readAsDataURL(file);
});
async function uploadLogo(repo, file, refresh) {
  try {
    const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
    if (!isSvg && !/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Use a PNG, JPEG, WebP or SVG image.');
    const data = isSvg ? await svgToPng(await file.text()) : await readAsDataUrl(file);
    const res = await post('/api/logo', { repo, data });
    if (!res.ok) throw new Error((await res.json()).error ?? 'Upload failed');
  } catch (e) { alert(e.message); }
  refresh();
}

// A text box that keeps what you type while the page refreshes, and saves on Enter or when you leave it.
function TextField({ value, onSave, ...props }) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(value); }, [value]);
  const commit = () => { if (draft.trim() !== value) onSave(draft.trim()); };
  return <input type="text" value={draft} {...props}
    onChange={e => setDraft(e.target.value)}
    onFocus={() => { focused.current = true; }}
    onBlur={() => { focused.current = false; commit(); }}
    onKeyDown={e => { if (e.key === 'Enter') { commit(); e.currentTarget.blur(); } }} />;
}

// A round colour swatch; saves a moment after you stop dragging in the picker.
// With a colour of its own set, a Reset button beside it goes back to the default.
function Swatch({ value, fallback, onSave, label }) {
  const [draft, setDraft] = useState(value ?? fallback ?? DEFAULT_KEY);
  const timer = useRef();
  useEffect(() => { setDraft(value ?? fallback ?? DEFAULT_KEY); }, [value, fallback]);
  return <span className="swatch-wrap">
    <input type="color" className="swatch" aria-label={label} title={label} value={draft}
      onChange={e => { const v = e.target.value; setDraft(v); clearTimeout(timer.current); timer.current = setTimeout(() => onSave(v), 250); }} />
    {value ? <button className="ghost small" aria-label={`Reset ${label.toLowerCase()}`} onClick={() => { clearTimeout(timer.current); onSave(null); }}>Reset</button> : null}
  </span>;
}

// Flips at once on click; the saved value takes over again once the save comes back.
function Toggle({ title, note, checked, onChange, bare }) {
  const [on, setOn] = useState(checked);
  useEffect(() => { setOn(checked); }, [checked]);
  return <label className={bare ? 'toggle bare' : 'row toggle'}>
    <span className="grow"><span className="name">{title}</span>{note && <small>{note}</small>}</span>
    <input type="checkbox" checked={on} onChange={e => { setOn(e.target.checked); onChange(e.target.checked); }} />
  </label>;
}

// A small menu behind a "⋯" button.
function Menu({ items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return;
    const close = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const shown = items.filter(Boolean);
  if (!shown.length) return <span className="menu-spacer" />;
  return <span className="menu" ref={ref}>
    <button className="icon" aria-label="More" onClick={() => setOpen(!open)}>⋯</button>
    {open && <div className="menu-pop" role="menu">
      {shown.map(([label, act]) => <button key={label} role="menuitem" onClick={() => { setOpen(false); act(); }}>{label}</button>)}
    </div>}
  </span>;
}

// The repo's logo on its key colour, like a tiny key. Click to choose a file, or drop one on it.
function LogoTile({ repo, src, color, custom, refresh, big }) {
  const file = useRef();
  const [over, setOver] = useState(false);
  return <>
    <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
      onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) uploadLogo(repo, f, refresh); }} />
    <button className={`tile${over ? ' over' : ''}${big ? ' big' : ''}`} style={{ background: color }}
      aria-label={custom ? 'Change logo' : 'Upload logo'} title="Click or drop an image (PNG, JPEG, WebP or SVG)"
      onClick={() => file.current.click()}
      onDragOver={e => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) uploadLogo(repo, f, refresh); }}>
      <img src={src} alt="" />
      <span className="tile-hint">{custom ? 'Change' : 'Upload'}</span>
    </button>
  </>;
}

// Where a repo's logo thumbnail comes from: its own upload, else its tool's default.
function logoFinder(config, sessions) {
  return (repo, stamp) => {
    const own = config.logos?.[repo];
    if (own) return `/logos/${own}?v=${stamp}`;
    const tools = sessions.filter(s => repoName(s.project) === repo).map(s => s.tool);
    return `/logos/default-${tools.includes('claude') || !tools.length ? 'claude' : 'codex'}.png`;
  };
}

function RepoRow({ repo, config, save, logoSrc, refresh }) {
  const color = config.colors?.[repo];
  return <div className="row repo" onDragOver={e => e.preventDefault()}>
    <LogoTile repo={repo} src={logoSrc} color={color ?? config.keyColor ?? DEFAULT_KEY} custom={Boolean(config.logos?.[repo])} refresh={refresh} />
    <span className="repo-name">{repo}</span>
    <TextField value={config.nicknames[repo] ?? ''} placeholder="Nickname" aria-label={`Nickname for ${repo}`}
      onSave={v => save({ nicknames: withKey(config.nicknames, repo, v) })} />
    <Swatch value={color} fallback={config.keyColor} label={`Key colour for ${repo}`}
      onSave={v => save({ colors: withKey(config.colors ?? {}, repo, v) })} />
    <Menu items={[
      config.logos?.[repo] && ['Reset logo', async () => { await post('/api/logo', { repo, data: null }); refresh(); }],
    ]} />
  </div>;
}

const NEW_KINDS = [['ask', 'New: ask me each time'], ['claude-code', 'New Claude Code session'], ['codex', 'New Codex session'],
  ['claude-chat', 'New Claude chat'], ['chatgpt-chat', 'New ChatGPT chat']];
const NEW_HELP = {
  ask: 'A press opens a small window to choose what to start and in which repo.',
  'claude-code': 'A press starts Claude Code where "Claude Code opens in" says.',
  codex: 'A press starts Codex where "Codex opens in" says.',
  'claude-chat': 'A press opens a new chat in the Claude app.',
  'chatgpt-chat': 'A press opens a new chat in the ChatGPT app.',
};

// What a key does: show sessions, or start something new. The fifine "New" key can only start things.
function KeyRole({ context, config, save, newAction }) {
  if (!context) return null;
  const value = config.launchers?.[context] ?? (newAction ? 'ask' : 'sessions');
  const code = value === 'claude-code' || value === 'codex';
  const pick = Boolean(config.launchPick?.[context]);
  const places = value === 'codex' ? [['app', 'Codex app'], ['terminal', 'VS Code terminal']]
    : [['terminal', 'VS Code terminal'], ['tab', 'VS Code Claude chat panel'], ['app', 'Claude app']];
  const fallback = value === 'codex' ? (config.codexOpen ?? 'app') : (config.claudeOpen ?? config.newMode ?? 'terminal');
  return <>
    <label className="field"><span>This key</span>
      <select name="role" value={value} onChange={e => save({ launchers: withKey(config.launchers ?? {}, context, e.target.value === 'sessions' ? null : e.target.value) })}>
        {!newAction && <option value="sessions">Shows a session</option>}
        {NEW_KINDS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select></label>
    {code && <div className="field"><span>Each press</span>
      <div className="segmented" role="radiogroup" aria-label="Each press">
        {[[false, 'Start fresh'], [true, 'Choose a repo']].map(([v, label]) =>
          <button key={label} role="radio" aria-checked={pick === v} className={pick === v ? 'on' : ''}
            onClick={() => save({ launchPick: { ...(config.launchPick ?? {}), [context]: v || undefined } })}>{label}</button>)}
      </div>
      <small>{pick ? 'Opens the picker on your repos.' : 'Starts a new session with no repo.'}</small></div>}
    {code && <label className="field"><span>Opens in</span>
      <select name="open" value={config.launchOpen?.[context] ?? ''} onChange={e => save({ launchOpen: withKey(config.launchOpen ?? {}, context, e.target.value || null) })}>
        <option value="">Same as the setting ({places.find(([v]) => v === fallback)?.[1] ?? fallback})</option>
        {places.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select></label>}
  </>;
}

// The key picked in the deck picture: what it shows, its pin, and the repo behind it.
function Inspector({ selected, state, save, logoSrc, refresh }) {
  const { config, sessions, keys } = state;
  if (!selected) {
    return <aside className="inspector empty-state" id="key-panel">
      <div className="empty-icon" aria-hidden="true">⌘</div>
      <p><b>Select a key</b> to see what it shows, pin it to a repo, or change its logo and colour.</p>
    </aside>;
  }
  const where = `Row ${selected.row + 1} · Column ${selected.column + 1}`;
  const isNewAction = keys.some(k => k.context === selected.context && k.action === 'new') || selected.context === 'new-preview';
  const role = <KeyRole context={selected.context} config={config} save={save} newAction={isNewAction} />;
  if (selected.launcher) {
    return <aside className="inspector" id="key-panel">
      <div className="insp-head"><span className="eyebrow">{where}</span><h3>{selected.title}</h3></div>
      {role}
      <p className="muted">{NEW_HELP[selected.launcher]} Hold the key to open this page.</p>
    </aside>;
  }
  const key = keys.find(k => k.row === selected.row && k.column === selected.column);
  const onKey = sessions.filter(s => selected.ids?.includes(s.id));
  const repo = onKey[0] ? repoName(onKey[0].project) : (key?.folder ? repoName(key.folder) : null);
  const folders = [...new Set(sessions.map(s => s.project.replace(/\/\.claude\/worktrees\/.*$/, '')))].filter(p => p.startsWith('/'));
  return <aside className="inspector" id="key-panel">
    <div className="insp-head"><span className="eyebrow">{where}</span>
      <h3>{selected.title || 'Empty key'}</h3></div>
    {onKey.length > 0 && <div className="insp-sessions">
      {onKey.map(s => <div key={s.id} className="mini-session">
        <span className={`dot ${s.state}`} title={STATE_LABEL[s.state]} />
        <span className="grow"><span className="name">{s.title || s.id}</span>
          <small>{STATE_LABEL[s.state]} · {s.tool} {s.where}</small></span>
        <button className="ghost" onClick={() => save({ hidden: toggled(config.hidden, s.id, true) })}>Hide</button>
      </div>)}
    </div>}
    {selected.context && !selected.context.startsWith('preview-') && role}
    {onKey[0] && <label className="field"><span>Key name</span>
      <TextField name="keyname" value={config.names?.[onKey[0].id] ?? ''} placeholder={config.nicknames[repo] ?? repo}
        onSave={v => save({ names: withKey(config.names ?? {}, onKey[0].id, v) })} />
      <small>Just this session's key. Leave it empty to use the repo's name.</small></label>}
    {key && !onKey.length && !key.folder && <div className="field"><span>Colour of this key</span>
      <div className="inline">
        <Swatch value={config.emptyColors?.[key.context]} fallback={config.emptyColor} label="Colour of this empty key"
          onSave={v => save({ emptyColors: withKey(config.emptyColors ?? {}, key.context, v) })} />
        <small>{config.emptyColors?.[key.context] ? 'Its own colour while it is empty' : 'Uses the empty key colour'}</small>
      </div></div>}
    {key && <label className="field"><span>Pin to a folder</span>
      <TextField name="pin" value={config.pins[key.context] ?? ''} placeholder="Takes the next session" list="folders"
        onSave={v => save({ pins: withKey(config.pins, key.context, v) })} />
      <datalist id="folders">{folders.map(f => <option key={f} value={f} />)}</datalist>
      <small>A pinned key shows only sessions in that folder.</small></label>}
    {repo && <div className="field"><span>{repo}</span>
      <div className="insp-repo">
        <LogoTile big repo={repo} src={logoSrc(repo)} color={config.colors?.[repo] ?? config.keyColor ?? DEFAULT_KEY}
          custom={Boolean(config.logos?.[repo])} refresh={refresh} />
        <div className="grow stack">
          <TextField value={config.nicknames[repo] ?? ''} placeholder="Nickname" aria-label={`Nickname for ${repo}`}
            onSave={v => save({ nicknames: withKey(config.nicknames, repo, v) })} />
          <div className="inline"><Swatch value={config.colors?.[repo]} fallback={config.keyColor} label={`Key colour for ${repo}`}
            onSave={v => save({ colors: withKey(config.colors ?? {}, repo, v) })} /><small>Key colour</small></div>
        </div>
      </div></div>}
  </aside>;
}

function Deck({ preview, state, selected, onSelect }) {
  const cells = Array.from({ length: COLUMNS * ROWS }, (_, i) => {
    const row = Math.floor(i / COLUMNS), column = i % COLUMNS;
    const k = preview?.keys.find(k => k.row === row && k.column === column);
    const key = state.keys.find(k => k.row === row && k.column === column);
    return { row, column, context: k?.context, image: k?.image, title: k?.title, ids: k?.ids, launcher: k?.launcher ?? null, pinned: Boolean(key?.folder) };
  });
  return <div className="deck" id="deck" aria-label="What the deck's keys show now">
    {cells.map(c => {
      const on = selected && selected.row === c.row && selected.column === c.column;
      return <button key={`${c.row},${c.column}`} className={`key${on ? ' selected' : ''}`} data-row={c.row} data-col={c.column}
        aria-label={`Key row ${c.row + 1}, column ${c.column + 1}${c.title ? `: ${c.title}` : ''}`}
        onClick={() => onSelect(on ? null : c)}>
        {c.image && <img src={c.image} alt="" />}
        {c.pinned && <span className="pin-badge" title="Pinned">●</span>}
      </button>;
    })}
  </div>;
}

// System (follow the Mac), Light or Dark; remembered in this browser.
function ThemeSwitch() {
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('theme') || 'system'; } catch { return 'system'; } });
  const choose = t => {
    setTheme(t);
    try { t === 'system' ? localStorage.removeItem('theme') : localStorage.setItem('theme', t); } catch {}
    if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  };
  return <div className="segmented" role="radiogroup" aria-label="Appearance">
    {[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([v, label]) =>
      <button key={v} role="radio" aria-checked={theme === v} className={theme === v ? 'on' : ''} onClick={() => choose(v)}>{label}</button>)}
  </div>;
}

function App() {
  const [state, setState] = useState(null);
  const [preview, setPreview] = useState(null);
  const [offline, setOffline] = useState(false);
  const [selected, setSelected] = useState(null);
  const [stamp, setStamp] = useState(Date.now());

  const load = async () => {
    try { setState(await (await fetch('/api/state')).json()); setOffline(false); } catch { setOffline(true); }
  };
  const refresh = () => { setStamp(Date.now()); load(); };
  const save = async patch => { await post('/api/config', patch); await load(); };

  useEffect(() => {
    load();
    const drawDeck = async () => {
      try { setPreview(await (await fetch('/api/preview')).json()); setOffline(false); } catch { setOffline(true); }
    };
    drawDeck();
    const a = setInterval(drawDeck, 1000);
    const b = setInterval(() => { if (document.activeElement?.tagName !== 'INPUT') load(); }, 3000);
    return () => { clearInterval(a); clearInterval(b); };
  }, []);

  // Keep the selected key's title and sessions current as the deck changes.
  const current = useMemo(() => {
    if (!selected || !preview) return selected;
    const k = preview.keys.find(k => k.row === selected.row && k.column === selected.column);
    return { ...selected, title: k?.title, ids: k?.ids, launcher: k?.launcher ?? null, context: k?.context };
  }, [selected, preview]);

  if (!state) return <div className="loading">Loading…</div>;
  const { config, sessions } = state;
  const logoSrc = logoFinder(config, sessions);
  const lastActive = {};
  for (const s of sessions) lastActive[repoName(s.project)] = Math.max(lastActive[repoName(s.project)] ?? 0, s.updatedAt ?? 0);
  const repos = [...new Set([...sessions.map(s => repoName(s.project)), ...Object.keys(config.nicknames)])]
    .sort((a, b) => (lastActive[b] ?? 0) - (lastActive[a] ?? 0) || a.localeCompare(b));
  const devices = [...new Set([...sessions.map(s => s.device), ...config.hiddenDevices])].sort();
  const ids = [...new Set([...[...sessions].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)).map(s => s.id), ...config.hidden])];
  const status = offline ? ['Offline', ''] : preview?.real ? ['Live', 'live'] : ['Preview', ''];

  return <div className="shell">
    <nav aria-label="Sections">
      <div className="brand"><img src="/logo.svg" alt="" />Agent Deck</div>
      <a href="#sec-deck">Deck</a>
      <a href="#sec-repos">Repos <span className="count">{repos.length || ''}</span></a>
      <a href="#sec-sources">Sources</a>
      <a href="#sec-devices">Devices</a>
      <a href="#sec-sessions">Sessions <span className="count">{sessions.length || ''}</span></a>
      <div className="foot">Changes save as you make them and reach the deck within a second.</div>
    </nav>
    <main>
      <header>
        <div><h1>Deck setup</h1><p className="sub">Every agent session, one key each.</p></div>
        <div className="inline"><ThemeSwitch /><span id="status" className={`pill ${status[1]}`}>{status[0]}</span></div>
      </header>

      <section className="block" id="sec-deck">
        <div className="deck-area">
          <div className="deck-wrap">
            <Deck preview={preview} state={state} selected={current} onSelect={setSelected} />
            <p id="deck-note">{preview?.real ? 'Click a key to pin it or edit what it shows.'
              : 'The deck has no Agent session keys yet. Run ./install.sh to lay it out; this is what it would show.'}</p>
          </div>
          <Inspector selected={current} state={state} save={save} logoSrc={r => logoSrc(r, stamp)} refresh={refresh} />
        </div>
        <div className="card settings">
          <div className="row"><span className="grow"><span className="name">Key order</span>
            <small>Fixed keeps every session in place. Grouped puts a repo's sessions side by side.</small></span>
            <div className="segmented" role="radiogroup" aria-label="Key order">
              {[['fixed', 'Fixed'], ['grouped', 'Grouped by repo']].map(([v, label]) =>
                <button key={v} role="radio" aria-checked={(config.order ?? 'fixed') === v}
                  className={(config.order ?? 'fixed') === v ? 'on' : ''} onClick={() => save({ order: v })}>{label}</button>)}
            </div></div>
          <div className="row"><span className="grow"><span className="name">Claude Code opens in</span>
            <small>Where a new Claude Code session starts, from a New key or the picker.</small></span>
            <select id="claude-open" value={config.claudeOpen ?? config.newMode ?? 'terminal'} onChange={e => save({ claudeOpen: e.target.value })}>
              <option value="terminal">VS Code terminal</option>
              <option value="tab">VS Code Claude chat panel</option>
              <option value="app">Claude app</option>
            </select></div>
          <div className="row"><span className="grow"><span className="name">Codex opens in</span>
            <small>Where a new Codex session starts, in the repo you choose.</small></span>
            <select id="codex-open" value={config.codexOpen ?? 'app'} onChange={e => save({ codexOpen: e.target.value })}>
              <option value="app">Codex app</option>
              <option value="terminal">VS Code terminal</option>
            </select></div>
          <div className="row"><span className="grow"><span className="name">Deck pet</span>
            <small>A little animal that wanders the empty keys. Press its key to say hi; press another empty key to call it over.</small></span>
            <select id="pet" value={config.pet ?? 'cat'} onChange={e => save({ pet: e.target.value })}>
              <option value="cat">Cat</option>
              <option value="dog">Dog</option>
              <option value="gecko">Gecko</option>
              <option value="robot">Robot</option>
              <option value="seal">Seal (aquarium)</option>
              <option value="none">None</option>
            </select></div>
          <div className="row"><span className="grow"><span className="name">Empty key colour</span>
            <small>Keys with no session. Click an empty key above to colour just that one.</small></span>
            <span className="inline" id="empty-color">
              <Swatch value={config.emptyColor} fallback="#0e0e11" label="Colour of every empty key" onSave={v => save({ emptyColor: v })} />
            </span></div>
          <div className="row"><span className="grow"><span className="name">Key colour</span>
            <small>Every key's background; a repo's own colour beats it. Needs-you and done keep red and green.</small></span>
            <span className="inline" id="key-color">
              <Swatch value={config.keyColor} label="Key colour for every key" onSave={v => save({ keyColor: v })} />
            </span></div>
        </div>
      </section>

      <section className="block" id="sec-repos">
        <div className="block-head"><h2>Repos</h2><span className="count">{repos.length}</span><p>Drop an image on a logo to change it</p></div>
        <div className="card" id="nicknames">
          {repos.length ? repos.map(r => <RepoRow key={r} repo={r} config={config} save={save} logoSrc={logoSrc(r, stamp)} refresh={refresh} />)
            : <div className="empty">No repos yet. They appear when a session starts.</div>}
        </div>
      </section>

      <section className="block" id="sec-sources">
        <div className="block-head"><h2>Sources</h2><p>When a key leaves: never while it works; the clock starts when you press it once it's done</p></div>
        <div className="card" id="sources">
          {SOURCES.map(([src, name, note, statusKey, optIn]) => {
            const on = optIn ? (config.on ?? []).includes(src) : !config.off.includes(src);
            const status = sourceStatus(statusKey && state.sources?.[statusKey], on);
            return <div key={src} className="row source">
              <Toggle bare title={name} note={status ? `${note} · ${status}` : note} checked={on}
                onChange={v => save(optIn ? { on: toggled(config.on ?? [], src, v) } : { off: toggled(config.off, src, !v) })} />
              <select aria-label={`When ${name} keys leave`} value={leaveRule(src, config.leave)} disabled={!on}
                onChange={e => save({ leave: { ...(config.leave ?? {}), [src]: e.target.value } })}>
                {LEAVES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select>
            </div>;
          })}
          <Toggle title="Headless Claude sessions" note="Started by a script or harness with claude -p, with no window"
            checked={Boolean(config.headless)} onChange={on => save({ headless: on })} />
        </div>
      </section>

      <section className="block" id="sec-devices">
        <div className="block-head"><h2>Devices</h2></div>
        <div className="card" id="devices">
          {devices.length ? devices.map(d => <Toggle key={d} title={d} note="Show its sessions" checked={!config.hiddenDevices.includes(d)}
            onChange={on => save({ hiddenDevices: toggled(config.hiddenDevices, d, !on) })} />)
            : <div className="empty">No devices yet.</div>}
        </div>
      </section>

      <section className="block" id="sec-sessions">
        <div className="block-head"><h2>Sessions</h2><span className="count">{sessions.length}</span><p>Newest first</p></div>
        <div className="card" id="sessions">
          {ids.length ? ids.map(id => {
            const s = sessions.find(x => x.id === id);
            const hidden = config.hidden.includes(id);
            return <div key={id} className="row">
              <span className={`dot ${s ? s.state : 'gone'}`} title={s ? STATE_LABEL[s.state] : 'Gone'} />
              <span className="grow"><span className="name">{s ? (s.title || s.id) : id}{hidden && <span className="tag">hidden</span>}</span>
                <small>{s ? `${repoName(s.project)} · ${s.tool} ${s.where} · ${s.device}` : 'No longer running'}</small></span>
              <span className="actions">
                <button className="ghost" onClick={() => save({ hidden: toggled(config.hidden, id, !hidden) })}>{hidden ? 'Unhide' : 'Hide'}</button>
                {s && <button className="ghost danger" onClick={async () => { await post('/api/remove', { id }); load(); }}>Remove</button>}
              </span>
            </div>;
          }) : <div className="empty">No sessions.</div>}
        </div>
      </section>
    </main>
  </div>;
}

createRoot(document.getElementById('root')).render(location.pathname === '/new' ? <Picker /> : <App />);

// The New key's picker (/new), shown in a small window: what to start, and for Claude Code or Codex in a
// VS Code terminal or tab, which repo. Arrow keys and Enter work; Escape closes it.
const KINDS = [['claude-code', 'Claude Code', 'claude'], ['codex', 'Codex', 'codex'], ['claude-chat', 'Claude chat', 'claude'], ['chatgpt-chat', 'ChatGPT chat', 'chatgpt']];
const OPENS = { terminal: 'a VS Code terminal', tab: 'the VS Code Claude chat panel', app: 'the app' };
function Picker() {
  const [repos, setRepos] = useState(null);
  const [config, setConfig] = useState({});
  const params = new URLSearchParams(location.search);
  const preset = KINDS.some(([v]) => v === params.get('kind')) ? params.get('kind') : null; // a key set to one kind
  const openParam = ['terminal', 'tab', 'app'].includes(params.get('open')) ? params.get('open') : null;
  const [kind, setKind] = useState(preset ?? 'claude-code');
  const [pick, setPick] = useState(0); // index into the repo choices; 0 is "No repo"
  const [filter, setFilter] = useState('');
  const [done, setDone] = useState(false);
  // The window is only as big as the picker: a small dialog in the middle of the screen.
  const box = useRef();
  useEffect(() => {
    if (!box.current) return;
    const w = 440, chromeH = window.outerHeight - window.innerHeight;
    const h = Math.min(box.current.scrollHeight + chromeH, screen.availHeight - 80);
    try {
      window.resizeTo(w, h);
      window.moveTo(Math.round(screen.availLeft + (screen.availWidth - w) / 2), Math.round(screen.availTop + (screen.availHeight - h) / 3));
    } catch {}
  });
  useEffect(() => {
    fetch('/api/repos').then(r => r.json()).then(j => { setRepos(j.repos); if (j.repos.length) setPick(1); });
    fetch('/api/state').then(r => r.json()).then(j => setConfig(j.config));
  }, []);
  const opensIn = kind === 'claude-code' ? (openParam ?? config.claudeOpen ?? config.newMode ?? 'terminal')
    : kind === 'codex' ? (openParam && openParam !== 'tab' ? openParam : config.codexOpen ?? 'app') : null;
  // Claude Code and Codex take the repo wherever they open (the Claude app asks once to trust it).
  const wantsRepo = kind === 'claude-code' || kind === 'codex';
  const shown = (repos ?? []).filter(r => r.toLowerCase().includes(filter.toLowerCase()));
  const choices = [null, ...shown];
  const start = async (repo = choices[pick] ?? null) => {
    setDone(true);
    await post('/api/launch', { kind, repo: wantsRepo ? repo : null, open: openParam });
    window.close();
  };
  useEffect(() => {
    const onKey = e => {
      if (e.key === 'Escape') window.close();
      else if (e.key === 'Enter') { e.preventDefault(); start(); }
      else if (wantsRepo && e.key === 'ArrowDown') { e.preventDefault(); setPick(p => Math.min(p + 1, choices.length - 1)); }
      else if (wantsRepo && e.key === 'ArrowUp') { e.preventDefault(); setPick(p => Math.max(p - 1, 0)); }
      else if (!preset && /^[1-4]$/.test(e.key) && document.activeElement?.tagName !== 'INPUT') setKind(KINDS[Number(e.key) - 1][0]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const repoName = r => r.split('/').filter(Boolean).pop();
  if (done) return <div className="picker"><p className="muted picker-done">Starting…</p></div>;
  return <div className="picker" ref={box}>
    <header className="picker-head"><img src="/logo.svg" alt="" /><h1>{preset ? `New ${KINDS.find(([v]) => v === preset)[1]} session` : 'Start something new'}</h1></header>
    {!preset && <div className="kinds" role="radiogroup" aria-label="What to start">
      {KINDS.map(([v, label, tool], i) => <button key={v} role="radio" aria-checked={kind === v} className={`kind${kind === v ? ' on' : ''}`} onClick={() => setKind(v)}>
        <img src={`/logos/default-${tool}.png`} alt="" onError={e => { if (!e.currentTarget.dataset.fell) { e.currentTarget.dataset.fell = '1'; e.currentTarget.src = '/logo.svg'; } }} />
        <span>{label}</span><kbd>{i + 1}</kbd></button>)}
    </div>}
    {wantsRepo ? <>
      <div className="picker-label">Repo</div>
      {(repos?.length ?? 0) > 6 && <input type="text" className="picker-filter" placeholder="Filter repos" value={filter}
        onChange={e => { setFilter(e.target.value); setPick(e.target.value ? 1 : 1); }} />}
      <div className="repos" role="listbox" aria-label="Repo">
        {choices.map((r, i) => <button key={r ?? 'none'} role="option" aria-selected={pick === i} className={`repo-choice${pick === i ? ' on' : ''}`}
          onClick={() => setPick(i)} onDoubleClick={() => start(r)}>
          <span className="name">{r ? repoName(r) : 'No repo'}</span><small>{r ?? 'A new, empty VS Code window'}</small></button>)}
        {repos === null && <div className="empty">Loading…</div>}
      </div>
    </> : <p className="muted picker-note">{kind.endsWith('chat') ? 'Opens a brand-new chat.' : `Opens in ${OPENS.app}, where you pick the folder.`}</p>}
    <footer className="picker-foot">
      <small>{opensIn ? <>Opens in {OPENS[opensIn]} · <a href="/" target="_blank">change</a></> : 'Esc to close'}</small>
      <button className="primary" onClick={() => start()}>Start <kbd>⏎</kbd></button>
    </footer>
  </div>;
}
