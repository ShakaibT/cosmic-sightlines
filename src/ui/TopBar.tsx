import { useEffect, useRef, useState } from 'react';
import { ZOOM_LEVELS } from '../core/scale';
import { engine, goToLevel, resetView } from '../engine';
import { APP_NAME } from './credits';
import { useImages } from '../images/catalog';
import { useApp } from '../state/store';
import { allTours, startTour } from '../tours';
import { copyShareUrl } from '../state/share';
import { startWelcome } from '../welcome';
import { useTick } from './hooks';
import { Search } from './Search';

/** A button with a drop-down that closes when you click elsewhere. */
function Menu({ label, title, children }: { label: React.ReactNode; title: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', off);
    return () => window.removeEventListener('mousedown', off);
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button className={open ? 'active' : ''} onClick={() => setOpen(!open)} title={title} aria-expanded={open}>{label}</button>
      {open && <div className="panel menu-body">{children(() => setOpen(false))}</div>}
    </div>
  );
}

function Fps() {
  useTick(1);
  return <span className="dim">{engine.fps ? `Frame rate now: ${engine.fps.toFixed(0)} per second` : 'Measuring frame rate…'}</span>;
}

/** Copies the address of the current view; opening it puts the simulation back in that view. */
function CopyLink() {
  const [state, setState] = useState<'idle' | 'copied'>('idle');
  /** Set when the browser refuses clipboard access: the link is shown to copy by hand. */
  const [manual, setManual] = useState<string | null>(null);
  const copy = async () => {
    const { ok, url } = await copyShareUrl();
    if (ok) { setManual(null); setState('copied'); window.setTimeout(() => setState('idle'), 2000); }
    else setManual(url);
  };
  return (
    <div className="menu">
      <button onClick={() => void copy()} title="Copy a link that reopens this exact view: time, place, zoom and selected image">{state === 'copied' ? 'Link copied' : 'Copy link'}</button>
      <span className="sr-only" role="status">{state === 'copied' ? 'Link copied to the clipboard' : ''}</span>
      {manual && (
        <div className="panel menu-body share-manual">
          <small>Your browser did not allow copying. Select the link and copy it:</small>
          <input readOnly value={manual} aria-label="Link to this view" autoFocus onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { if (e.key === 'Escape') setManual(null); }} />
          <button onClick={() => setManual(null)}>Close</button>
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const level = useApp((s) => s.level);
  const focus = useApp((s) => s.focus);
  const here = level === 1 && focus !== 'earth' && focus !== 'eye' ? `Close-up: ${engine.system.labelOf(focus)}` : ZOOM_LEVELS[level - 1].name;
  const { skyMapOpen, aboutOpen, leftOpen, rightOpen, quality, set } = useApp();
  useImages((s) => s.images);
  return (
    <header className="topbar">
      <div className="brand">{APP_NAME}</div>
      <nav className="tiers" aria-label="Zoom level">
        <Menu label={<><span className="dim">Zoom level</span> {here} <span className="dim">▾</span></>} title="Jump to a zoom level (keys 1 to 8)">
          {(close) => ZOOM_LEVELS.map((l) => (
            <button key={l.index} className={`menu-item${l.index === level ? ' current' : ''}`} onClick={() => { goToLevel(l.index); close(); }}>
              <b><kbd>{l.index}</kbd> {l.name}</b><small>{l.blurb}</small>
            </button>
          ))}
        </Menu>
      </nav>
      <Search />
      <div className="tools">
        <Menu label="Tours" title="Guided tours (T)">
          {(close) => [
            <button key="welcome" className="menu-item" onClick={() => { startWelcome(); close(); }}>
              <b>Welcome</b><small>The one-minute introduction shown on a first visit.</small>
            </button>,
            ...allTours().map((t) => (
            <button key={t.id} className="menu-item" onClick={() => { startTour(t.id); close(); }}>
              <b>{t.title}</b><small>{t.blurb}</small>
            </button>
          ))]}
        </Menu>
        <button className={skyMapOpen ? 'active' : ''} onClick={() => set({ skyMapOpen: !skyMapOpen })} title="All-sky map (M)">Sky map</button>
        <button onClick={resetView} title="Back to the opening view of Earth (0)">Reset view</button>
        <CopyLink />
        <button onClick={() => useApp.getState().setClearView(true)} title="Hide the panels and guide lines and show only the simulation (C)">Clear view</button>
        <button className={leftOpen ? 'active' : ''} onClick={() => set({ leftOpen: !leftOpen })} title="Show or hide the telescopes, motions and layers panel">Layers</button>
        <button className={rightOpen ? 'active' : ''} onClick={() => set({ rightOpen: !rightOpen })} title="Show or hide the details panel">Details</button>
        <Menu label="Quality" title="Rendering quality and frame rate">
          {() => (
            <div className="settings">
              {(['low', 'medium', 'high'] as const).map((k) => (
                <label key={k}><input type="radio" name="quality" checked={quality === k} onChange={() => set({ quality: k })} /> <b>{k}</b>
                  <small>{{ low: 'one screen pixel per point, no glow, no smoothing; fewer image tiles', medium: 'up to 1.5× pixel density, glow, light smoothing', high: 'full pixel density, glow, 4× smoothing' }[k]}</small>
                </label>
              ))}
              <Fps />
            </div>
          )}
        </Menu>
        <button className={aboutOpen ? 'active' : ''} onClick={() => set({ aboutOpen: !aboutOpen })} title="About, shortcuts, accuracy and credits (?)">About</button>
      </div>
    </header>
  );
}
