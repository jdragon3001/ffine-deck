// What to start, and for Claude Code or Codex in which repo: the New key's picker, shown in the setup page's small
// window and in the phone app. Arrow keys and Enter work; Escape closes it.
import { useEffect, useState } from 'react';

const KINDS = [['claude-code', 'Claude Code', 'claude'], ['codex', 'Codex', 'codex'], ['claude-chat', 'Claude chat', 'claude'], ['chatgpt-chat', 'ChatGPT chat', 'chatgpt']];
const OPENS = { terminal: 'a VS Code terminal', tab: 'the VS Code Claude chat panel', app: 'the app' };
const LOGO = '/logo.svg';

// `preset` is the kind of a key set to one kind, `open` where that key opens it; `repos` is null while loading;
// `logo(tool)` is an image URL; `start({ kind, repo, open })` starts it; `change` follows where it opens.
export function PickerForm({ box, preset: wanted, open, repos, config, logo, start: onStart, close, change = null, hint = 'Esc to close' }) {
  const preset = KINDS.some(([v]) => v === wanted) ? wanted : null;
  const openParam = ['terminal', 'tab', 'app'].includes(open) ? open : null;
  const [kind, setKind] = useState(preset ?? 'claude-code');
  const [pick, setPick] = useState(0); // index into the repo choices; 0 is "No repo"
  const [filter, setFilter] = useState('');
  useEffect(() => { if (repos?.length) setPick(1); }, [repos?.length > 0]);
  const opensIn = kind === 'claude-code' ? (openParam ?? config.claudeOpen ?? config.newMode ?? 'terminal')
    : kind === 'codex' ? (openParam && openParam !== 'tab' ? openParam : config.codexOpen ?? 'app') : null;
  // Claude Code and Codex take the repo wherever they open (the Claude app asks once to trust it).
  const wantsRepo = kind === 'claude-code' || kind === 'codex';
  const shown = (repos ?? []).filter(r => r.toLowerCase().includes(filter.toLowerCase()));
  const choices = [null, ...shown];
  const start = (repo = choices[pick] ?? null) => onStart({ kind, repo: wantsRepo ? repo : null, open: openParam });
  useEffect(() => {
    const onKey = e => {
      if (e.key === 'Escape') close();
      else if (e.key === 'Enter') { e.preventDefault(); start(); }
      else if (wantsRepo && e.key === 'ArrowDown') { e.preventDefault(); setPick(p => Math.min(p + 1, choices.length - 1)); }
      else if (wantsRepo && e.key === 'ArrowUp') { e.preventDefault(); setPick(p => Math.max(p - 1, 0)); }
      else if (!preset && /^[1-4]$/.test(e.key) && document.activeElement?.tagName !== 'INPUT') setKind(KINDS[Number(e.key) - 1][0]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const repoName = r => r.split('/').filter(Boolean).pop();
  return <div className="picker" ref={box}>
    <header className="picker-head"><img src={LOGO} alt="" /><h1>{preset ? `New ${KINDS.find(([v]) => v === preset)[1]} session` : 'Start something new'}</h1></header>
    {!preset && <div className="kinds" role="radiogroup" aria-label="What to start">
      {KINDS.map(([v, label, tool], i) => <button key={v} role="radio" aria-checked={kind === v} className={`kind${kind === v ? ' on' : ''}`} onClick={() => setKind(v)}>
        <img src={logo(tool) ?? LOGO} alt="" onError={e => { if (!e.currentTarget.dataset.fell) { e.currentTarget.dataset.fell = '1'; e.currentTarget.src = LOGO; } }} />
        <span>{label}</span><kbd>{i + 1}</kbd></button>)}
    </div>}
    {wantsRepo ? <>
      <div className="picker-label">Repo</div>
      {(repos?.length ?? 0) > 6 && <input type="text" className="picker-filter" placeholder="Filter repos" value={filter}
        onChange={e => { setFilter(e.target.value); setPick(1); }} />}
      <div className="repos" role="listbox" aria-label="Repo">
        {choices.map((r, i) => <button key={r ?? 'none'} role="option" aria-selected={pick === i} className={`repo-choice${pick === i ? ' on' : ''}`}
          onClick={() => setPick(i)} onDoubleClick={() => start(r)}>
          <span className="name">{r ? repoName(r) : 'No repo'}</span><small>{r ?? 'A new, empty VS Code window'}</small></button>)}
        {repos === null && <div className="empty">Loading…</div>}
      </div>
    </> : <p className="muted picker-note">{kind.endsWith('chat') ? 'Opens a brand-new chat.' : `Opens in ${OPENS.app}, where you pick the folder.`}</p>}
    <footer className="picker-foot">
      <small>{opensIn ? <>Opens in {OPENS[opensIn]}{change}</> : hint}</small>
      <button className="primary" onClick={() => start()}>Start <kbd>⏎</kbd></button>
    </footer>
  </div>;
}
