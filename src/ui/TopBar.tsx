import { MOODS, setMusicMood, setMusicOn, setMusicVolume, useMusic, type MoodId } from '../music';
import { useEffect, useRef, useState } from 'react';
import { ZOOM_LEVELS } from '../core/scale';
import { canPlaceCamera, engine, goToLevel, resetView, viewFrom, zoomBy, exitNightSky } from '../engine';
import { APP_NAME } from './credits';
import { useImages } from '../images/catalog';
import { setMeasure, useMeasure } from '../sky/identify';
import { leaveGame, startGame, useGame } from '../game/game';
import { closeLineup, openLineup, useLineup } from '../sky/lineup';
import { LADDER } from '../sky/sizes';
import { ReelPicker } from './Reels';
import { useApp } from '../state/store';
import { allTours, startTour } from '../tours';
import { copyShareUrl } from '../state/share';
import { startWelcome } from '../welcome';
import { useTick } from './hooks';
import { isPhone, saveQuality, type Quality } from '../quality';
import { Search } from './Search';
import { recordTourStep, recordVideo, savePicture, setCaptureOptions, stopRecording, TOUR_STEP_SECONDS, useCapture, videoFormat } from '../capture/capture';
import { CAMERA_MOVES, EXPORT_SIZES, lengthLabel, MAX_TITLE, maxVideoSeconds, MIN_CARD_CLIP, safeOf, TIME_LAPSES, VIDEO_LENGTHS, VIDEO_RATES, videoBytes, type CameraMove, type ExportSize, type TimeLapse } from '../capture/credits';
import { clipOfSubject } from '../capture/clips';
import { embedSnippet } from '../capture/credits';
import { shareUrl } from '../state/share';

/** A button with a drop-down that closes when you click elsewhere. */
function Menu({ label, title, children }: { label: React.ReactNode; title: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    // Safari does not focus a button when it is clicked, so Esc is heard on the window, not only inside the menu.
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', off);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', off); window.removeEventListener('keydown', esc); };
  }, [open]);
  // In the phone's folded tool list a menu opens in place, often below the fold: bring it into view.
  useEffect(() => { if (open) ref.current?.querySelector('.menu-body')?.scrollIntoView({ block: 'nearest' }); }, [open]);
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
  const o = useCapture((s) => s.options);
  const busy = useCapture((s) => s.busy);
  const musicOn = useMusic((s) => s.on);
  // Redrawn when the focus or view mode changes, so the camera buttons enable and disable.
  useApp((s) => s.focus + s.viewMode);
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
        const frameByFrame = typeof VideoEncoder !== 'undefined';
        const place = canPlaceCamera();
        // The frame the video will have: the chosen size, or the window with its strip (roughly, for the estimate).
        const vw = o.size === 'window' ? Math.min(3840, Math.round(window.innerWidth * window.devicePixelRatio)) : EXPORT_SIZES[o.size].w;
        const vh = o.size === 'window' ? Math.round(window.innerHeight * window.devicePixelRatio) : EXPORT_SIZES[o.size].h;
        const longest = maxVideoSeconds(vw, vh, o.fps);
        return (
          <div className="capture-menu">
            {!recording && <button className="menu-item" disabled={busy} onClick={rec(() => void clipOfSubject())}><b>Make a clip of this view</b><small>Twelve seconds, tall (9:16) for Reels, Shorts and TikTok, with a title, the credits{musicOn ? ', the music' : ''} and a camera move chosen to suit. The choices below are for doing it your own way.</small></button>}
            {!recording && <ReelPicker disabled={busy} run={rec} />}
            <hr />
            <label className="cap-row"><span>Size</span>
              <select value={o.size} onChange={(e) => setCaptureOptions({ size: e.target.value as ExportSize })}>
                {(Object.keys(EXPORT_SIZES) as ExportSize[]).map((k) => <option key={k} value={k}>{EXPORT_SIZES[k].label}</option>)}
              </select>
            </label>
            <small className="dim">{o.size === 'window' ? 'The view as it is on screen, with a credit strip added underneath.' : safeOf(o.size) ? 'The view fills the frame. The subject, the title and the credits are kept out of the top 14%, the bottom 35% and the outer 6% of each side, where those apps put their own buttons and captions (Meta’s published guidance, the strictest of the three).' : 'The whole frame, credit strip included, is exactly this size. The view is re-drawn in that shape, so its edges can differ from the window.'}</small>
            <div className="cap-row"><span>Camera</span>
              <div className="cap-buttons">
                <button disabled={!place} onClick={() => viewFrom('sunlit')} title="Move the camera to the sunlit side of what is in view">Sunlit side</button>
                <button disabled={!place} onClick={() => viewFrom('night')} title="Move the camera to the night side">Night side</button>
                <button disabled={!place} onClick={() => viewFrom('above')} title="Look straight down on the plane of the planets">Above</button>
                <button disabled={!place} onClick={() => viewFrom('below')} title="Look straight up from under the plane of the planets">Below</button>
                <button onClick={() => zoomBy(0.7)} title="Move the camera closer (or narrow the field of view)">Closer</button>
                <button onClick={() => zoomBy(1 / 0.7)} title="Move the camera back (or widen the field of view)">Farther</button>
              </div>
            </div>
            <small className="dim">{place ? 'These move the live view, so what you see is what is saved. Dragging works too.' : 'Looking out from one spot: drag to aim, Closer and Farther change the field of view.'}</small>
            <button className="menu-item" disabled={busy} onClick={() => { void savePicture(); close(); }}><b><kbd>P</kbd> Save picture</b><small>A PNG with a credit strip.</small></button>
            <hr />
            {recording
              ? <button className="menu-item" onClick={() => { stopRecording(); close(); }}><b>Stop and save the video</b></button>
              : (
                <>
                  <label className="cap-row"><span>Length</span>
                    <select value={o.seconds} onChange={(e) => setCaptureOptions({ seconds: Number(e.target.value) })}>
                      {VIDEO_LENGTHS.map((n) => <option key={n} value={n} disabled={n > longest}>{lengthLabel(n)}{n > longest ? ' (too large at this size)' : ''}</option>)}
                    </select>
                  </label>
                  <label className="cap-row"><span>Frames</span>
                    <select value={o.fps} onChange={(e) => setCaptureOptions({ fps: Number(e.target.value) as 30 | 60 })}>
                      {VIDEO_RATES.map((n) => <option key={n} value={n}>{n} a second</option>)}
                    </select>
                  </label>
                  <label className="cap-row"><span>Motion</span>
                    <select value={o.move} onChange={(e) => setCaptureOptions({ move: e.target.value as CameraMove })}>
                      {(Object.keys(CAMERA_MOVES) as CameraMove[]).map((k) => <option key={k} value={k} disabled={!place && CAMERA_MOVES[k].turns > 0}>{CAMERA_MOVES[k].label}</option>)}
                    </select>
                  </label>
                  <label className="cap-row"><span>Clock</span>
                    <select value={o.lapse} onChange={(e) => setCaptureOptions({ lapse: e.target.value as TimeLapse })}>
                      {(Object.keys(TIME_LAPSES) as TimeLapse[]).map((k) => <option key={k} value={k}>{TIME_LAPSES[k].label}</option>)}
                    </select>
                  </label>
                  {o.lapse !== 'clock' && <small className="dim">The clip runs through that much time from the moment shown, whatever its length, and says how fast on screen.</small>}
                  <label className="cap-check"><input type="checkbox" checked={o.cards} onChange={(e) => setCaptureOptions({ cards: e.target.checked })} /> Title at the start, site address at the end{o.cards && o.seconds < MIN_CARD_CLIP ? ` (clips of ${MIN_CARD_CLIP} seconds or more)` : ''}</label>
                  {o.cards && <input className="cap-title" type="text" maxLength={MAX_TITLE} value={o.title} placeholder="Your own line under the title (optional)" aria-label="Your own line under the title" onChange={(e) => setCaptureOptions({ title: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />}
                  <label className="cap-check"><input type="checkbox" checked={o.sound ?? musicOn} onChange={(e) => setCaptureOptions({ sound: e.target.checked })} /> The site’s music in the clip</label>
                  <button className="menu-item" disabled={busy} onClick={rec(() => void recordVideo())}><b>Record {lengthLabel(Math.min(o.seconds, longest))}</b>
                    <small>{frameByFrame
                      ? `MP4, ${vw} × ${vh}, about ${Math.round(videoBytes(vw, vh, o.fps, Math.min(o.seconds, longest)) / 1e6)} MB. Drawn one frame at a time, so it plays smoothly at full speed even if making it takes longer than the clip. Keep this tab in front. Shift+P.`
                      : format ? `This browser can only record the window in real time (${format.ext.toUpperCase()}), as fast as this computer draws it. Shift+P.` : 'This browser cannot record video of the view.'}</small>
                  </button>
                  {tour && format && <button className="menu-item" onClick={rec(recordTourStep)}><b>Record this tour step</b><small>Plays the step again from its start and records {TOUR_STEP_SECONDS} seconds of the window in real time.</small></button>}
                </>
              )}
            <hr />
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
  const here = focus === 'lineup' ? 'Size line-up' : focus === 'observer' ? 'Night sky' : level === 1 && focus !== 'earth' && focus !== 'eye' ? `Close-up: ${engine.system.labelOf(focus)}` : ZOOM_LEVELS[level - 1].name;
  const { skyMapOpen, aboutOpen, leftOpen, rightOpen, quality, set } = useApp();
  const measuring = useMeasure((s) => s.on);
  const gaming = useGame((s) => s.on);
  const sizing = useLineup((s) => s.open);
  const music = useMusic();
  const night = useApp((s) => s.night);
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
          )),
            <a key="kiosk" className="menu-item" href="?kiosk=1" target="_blank" rel="noopener" onClick={close}>
              <b>Run all tours unattended</b><small>Kiosk mode for a classroom or museum screen: opens in a new tab, hides the controls, loops every tour, and resets after a minute without a touch.</small>
            </a>]}
        </Menu>
        <button className={skyMapOpen ? 'active' : ''} onClick={() => set({ skyMapOpen: !skyMapOpen })} title="All-sky map (M)">Sky map</button>
        <button className={night ? 'active' : ''} onClick={() => (night ? exitNightSky() : set({ nightOpen: !useApp.getState().nightOpen }))} title="Stand on Earth where you are and see where these images are in your sky">Night sky</button>
        <button className={gaming ? 'active' : ''} aria-pressed={gaming} onClick={() => (gaming ? leaveGame() : startGame())} title="Where in the sky? One telescope picture a day: find where it sits on the sky in five guesses">Game</button>
        <button className={sizing ? 'active' : ''} aria-pressed={sizing} onClick={() => (sizing ? closeLineup() : void openLineup(LADDER, 0))} title="Size line-up: bodies side by side at one true scale, from a spacecraft to the largest stars">Sizes</button>
        <button className={measuring ? 'active' : ''} aria-pressed={measuring} onClick={() => setMeasure(!measuring)} title="Name what is under a click, read sky coordinates, and measure angles and sizes">Measure</button>
        <button onClick={resetView} title="Back to the opening view of Earth (0)">Reset view</button>
        <CopyLink />
        <CaptureMenu />
        <button onClick={() => useApp.getState().setClearView(true)} title="Hide the panels and guide lines and show only the simulation (C). Choose what it keeps under Clear view in the left menu.">Clear view</button>
        <button className={leftOpen ? 'active' : ''} onClick={() => panel('leftOpen')} title="Show or hide the telescopes, motions and layers panel">Layers</button>
        <button className={rightOpen ? 'active' : ''} onClick={() => panel('rightOpen')} title="Show or hide the details panel">Details</button>
        <Menu label="Settings" title="Music and picture quality">
          {() => (
            <div className="settings all">
              <h4>Music</h4>
              <label><input type="checkbox" checked={music.on} onChange={(e) => setMusicOn(e.target.checked)} /> <b>Play music</b>
                <small>{music.on && !music.sounding ? 'Starts with your next click or key press: browsers do not let a page make sound before that.' : 'Generated here as it plays; nothing is downloaded. Your choice is remembered.'}</small>
              </label>
              <label className="volume"><b>Volume</b> <input type="range" min={0} max={100} step={1} value={Math.round(music.volume * 100)} onChange={(e) => setMusicVolume(Number(e.target.value) / 100)} aria-label="Music volume" /> <span>{Math.round(music.volume * 100)}%</span></label>
              {(Object.keys(MOODS) as MoodId[]).map((k) => (
                <label key={k}><input type="radio" name="mood" checked={music.mood === k} onChange={() => setMusicMood(k)} /> <b>{MOODS[k].label}</b>
                  <small>{MOODS[k].note}</small>
                </label>
              ))}
              <hr />
              <h4>Picture quality</h4>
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
