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
import { isPhone, saveQuality, type Quality } from '../quality';
import { Search } from './Search';
import { recordTourStep, savePicture, startRecording, stopRecording, TOUR_STEP_SECONDS, useCapture, videoFormat } from '../capture/capture';
import { embedSnippet } from '../capture/credits';
import { shareUrl } from '../state/share';

/** A button with a drop-down that closes when you click elsewhere. */
function Menu({ label, title, children }: { label: React.ReactNode; title: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);
  // Esc closes the menu and hands the keyboard back to its button.
  const onKey = (e: React.KeyboardEvent) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); ref.current?.querySelector('button')?.focus(); } };
  return (
    <div className="menu" ref={ref} onKeyDown={onKey}>
      <button className={open ? 'active' : ''} onClick={() => setOpen(!open)} title={title} aria-expanded={open} aria-haspopup="true">{label}</button>
      {open && <div className="panel menu-body">{children(() => setOpen(false))}</div>}
    </div>
  );
}

function Fps() {
  useTick(1);
  const chosen = useApp((s) => s.qualityChosen);
  return (
    <>
      <span className="dim">{engine.fps ? `Frame rate now: ${engine.fps.toFixed(0)} per second` : 'Measuring frame rate…'}</span>
      {!chosen && <small>Chosen for this device. It steps down by itself if drawing stays slow; pick one to fix it.</small>}
    </>
  );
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
      <button data-keep onClick={() => void copy()} title="Copy a link that reopens this exact view: time, place, zoom and selected image">{state === 'copied' ? 'Link copied' : 'Copy link'}</button>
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

/** Take the view away: a picture or a short video with credits, or HTML that shows it on another page. */
function CaptureMenu() {
  const recording = useCapture((s) => s.recording !== null);
  const tour = useApp((s) => s.tour !== null);
  const [snippet, setSnippet] = useState<{ html: string; copied: boolean } | null>(null);
  const embed = async () => {
    const html = embedSnippet(shareUrl(), `${APP_NAME}: interactive view`);
    let copied = false;
    try { await navigator.clipboard.writeText(html); copied = true; } catch { /* shown to copy by hand */ }
    setSnippet({ html, copied });
  };
  return (
    <Menu label={recording ? 'Recording…' : 'Capture'} title="Save a picture or a video of the view, or embed it in another page">
      {(close) => {
        const format = videoFormat();
        const rec = (start: () => void) => () => { start(); close(); };
        return (
          <div className="capture-menu">
            <button className="menu-item" onClick={() => { void savePicture(); close(); }}><b><kbd>P</kbd> Save picture</b><small>A PNG of the view at screen resolution, with a credit strip underneath.</small></button>
            {recording
              ? <button className="menu-item" onClick={() => { stopRecording(); close(); }}><b>Stop and save the video</b></button>
              : format ? (
                <>
                  <button className="menu-item" onClick={rec(() => startRecording(10))}><b>Record 10 seconds</b><small>Video of the view as you move it ({format.ext.toUpperCase()} in this browser), credits underneath. Shift+P.</small></button>
                  <button className="menu-item" onClick={rec(() => startRecording(30))}><b>Record 30 seconds</b></button>
                  {tour && <button className="menu-item" onClick={rec(recordTourStep)}><b>Record this tour step</b><small>Plays the step again from its start and records {TOUR_STEP_SECONDS} seconds.</small></button>}
                </>
              ) : <small className="dim">This browser cannot record video of the view.</small>}
            <button className="menu-item" data-keep onClick={() => void embed()}><b>Embed this view</b><small>HTML to paste into another page: the simulation alone, with a credit that links back.</small></button>
            {snippet && (
              <div className="share-manual">
                <small>{snippet.copied ? 'Copied. ' : 'Select and copy: '}</small>
                <textarea readOnly rows={4} value={snippet.html} aria-label="HTML to embed this view" onFocus={(e) => e.currentTarget.select()} />
              </div>
            )}
          </div>
        );
      }}
    </Menu>
  );
}

export function TopBar() {
  const level = useApp((s) => s.level);
  const focus = useApp((s) => s.focus);
  const here = level === 1 && focus !== 'earth' && focus !== 'eye' ? `Close-up: ${engine.system.labelOf(focus)}` : ZOOM_LEVELS[level - 1].name;
  const { skyMapOpen, aboutOpen, leftOpen, rightOpen, quality, set } = useApp();
  useImages((s) => s.images);
  /** Phone layout: the tools fold into one menu. */
  const [toolsOpen, setToolsOpen] = useState(false);
  const tools = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!toolsOpen) return;
    const off = (e: PointerEvent) => { const t = e.target as HTMLElement; if (!tools.current?.contains(t) && !t.closest('.tools-toggle')) setToolsOpen(false); };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [toolsOpen]);
  // A plain tool button does its job and the folded menu closes; buttons that open something inside it do not.
  const afterTool = (e: React.MouseEvent) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b && !b.hasAttribute('aria-expanded') && !b.hasAttribute('data-keep')) setToolsOpen(false);
  };
  // On a phone the two panels are sheets over the same space, so opening one closes the other.
  const panel = (side: 'leftOpen' | 'rightOpen') => {
    const open = !useApp.getState()[side];
    set(isPhone() && open ? { leftOpen: side === 'leftOpen', rightOpen: side === 'rightOpen' } : { [side]: open });
  };
  const pickQuality = (k: Quality) => { saveQuality(k); set({ quality: k, qualityChosen: true }); };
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
      <button className={`tools-toggle${toolsOpen ? ' active' : ''}`} onClick={() => setToolsOpen(!toolsOpen)} aria-expanded={toolsOpen} aria-controls="tools">Menu</button>
      <div id="tools" className={`tools${toolsOpen ? ' open' : ''}`} ref={tools} onClick={afterTool} onKeyDown={(e) => { if (e.key === 'Escape') setToolsOpen(false); }}>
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
        <CaptureMenu />
        <button onClick={() => useApp.getState().setClearView(true)} title="Hide the panels and guide lines and show only the simulation (C). Choose what it keeps under Clear view in the left menu.">Clear view</button>
        <button className={leftOpen ? 'active' : ''} onClick={() => panel('leftOpen')} title="Show or hide the telescopes, motions and layers panel">Layers</button>
        <button className={rightOpen ? 'active' : ''} onClick={() => panel('rightOpen')} title="Show or hide the details panel">Details</button>
        <Menu label="Quality" title="Rendering quality and frame rate">
          {() => (
            <div className="settings">
              {(['low', 'medium', 'high'] as const).map((k) => (
                <label key={k}><input type="radio" name="quality" checked={quality === k} onChange={() => pickQuality(k)} /> <b>{k}</b>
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
