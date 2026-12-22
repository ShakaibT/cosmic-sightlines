import { APP, copyText } from '../appMode';
import { isHole } from '../sky/blackholes';
import { closeBirthday, openBirthday, useBirthday } from '../sky/birthdaySky';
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
import { UI2, useUi2 } from '../ui2';
import { Icon } from './Icon';
import { allTours, isPictureTour, startTour } from '../tours';
import { setSuggestions, today, useDiscover } from '../discover';
import { copyShareUrl } from '../state/share';
import { startWelcome } from '../welcome';
import { useTick } from './hooks';
import { chooseQuality, forgetQuality, isPhone, saveQuality, thisDevice, type Quality } from '../quality';
import { allowed, DETAIL, MEMORY_LEVELS, PARALLEL_CHOICES, PRESETS, presetOf, saveDetail, savedDetail, type Detail, type MemoryLevel, type PresetId } from '../detail';
import { MEMORY } from '../memory';
import { Search } from './Search';
import { recordTourStep, recordVideo, savePicture, setCaptureOptions, stopRecording, TOUR_STEP_SECONDS, useCapture, videoFormat } from '../capture/capture';
import { CAMERA_MOVES, EXPORT_SIZES, lengthLabel, MAX_TITLE, maxVideoSeconds, MIN_CARD_CLIP, safeOf, TIME_LAPSES, VIDEO_LENGTHS, VIDEO_RATES, videoBytes, type CameraMove, type ExportSize, type TimeLapse } from '../capture/credits';
import { clipOfSubject } from '../capture/clips';
import { embedSnippet } from '../capture/credits';
import { shareUrl } from '../state/share';

/** A button with a drop-down that closes when you click elsewhere. */
function Menu({ label, title, children, active = false, cls = '' }: { label: React.ReactNode; title: string; children: (close: () => void) => React.ReactNode; active?: boolean; cls?: string }) {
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
    <div className={`menu ${cls}`} ref={ref} onKeyDown={onKey}>
      <button className={open || active ? 'active' : ''} onClick={() => setOpen(!open)} title={title} aria-expanded={open} aria-haspopup="true">{label}</button>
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
function CopyLink({ icon = false }: { icon?: boolean }) {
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
      <button data-keep onClick={() => void copy()} title="Copy a link that reopens this exact view: time, place, zoom and selected image">{icon ? <><Icon name="link" /><span className="lbl">{state === 'copied' ? 'Link copied' : 'Copy link'}</span></> : state === 'copied' ? 'Link copied' : 'Copy link'}</button>
      {icon && state === 'copied' && <span className="tip" aria-hidden="true">Link copied</span>}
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
  return (
    <Menu label={recording ? 'Recording…' : 'Capture'} title="Save a picture or a video of the view, or embed it in another page">
      {(close) => <CaptureBody close={close} />}
    </Menu>
  );
}

export function CaptureBody({ close }: { close: () => void }) {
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
    try { await copyText(html); copied = true; } catch { /* shown to copy by hand */ }
    setSnippet({ html, copied });
  };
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
            <button className="menu-item" disabled={busy} onClick={() => { void savePicture(); close(); }}><b>{!APP && <kbd>P</kbd>} Save picture</b><small>A PNG with a credit strip.</small></button>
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
                      ? `MP4, ${vw} × ${vh}, about ${Math.round(videoBytes(vw, vh, o.fps, Math.min(o.seconds, longest)) / 1e6)} MB. Drawn one frame at a time, so it plays smoothly at full speed even if making it takes longer than the clip. ${APP ? 'Keep the app open.' : 'Keep this tab in front. Shift+P.'}`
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
}

/**
 * How much to download and keep: presets from a data saver to everything, and the three figures behind
 * them. Memory and downloads are read as the page starts, so a change offers a reload.
 */
function DetailSettings() {
  const quality = useApp((s) => s.quality);
  const chosen = useApp((s) => s.qualityChosen);
  const [detail, setDetail] = useState<Detail | null>(() => savedDetail());
  const preset = presetOf(detail, quality);
  const auto = detail === null && !chosen;
  const pick = (id: PresetId | 'auto') => {
    if (id === 'auto') {
      saveDetail(null); forgetQuality(); setDetail(null);
      useApp.getState().set({ quality: chooseQuality(thisDevice()), qualityChosen: false });
      return;
    }
    const { quality: q, memory, parallel, ahead, saver } = PRESETS[id];
    const d = { memory, parallel, ahead, saver };
    saveDetail(d); setDetail(d); saveQuality(q);
    useApp.getState().set({ quality: q, qualityChosen: true });
  };
  /** The figures shown: the visitor's, or what the device was given. */
  const now: Detail = detail ?? { memory: MEMORY.constrained ? 'medium' : 'large', parallel: 8, ahead: false, saver: false };
  const tune = (part: Partial<Detail>) => { const d = { ...now, ...part }; saveDetail(d); setDetail(d); };
  const pending = JSON.stringify(detail) !== JSON.stringify(DETAIL);
  const held = detail !== null && allowed(detail.memory, MEMORY.constrained) !== detail.memory;
  return (
    <>
      <h4>Detail and data</h4>
      <small>How much the site downloads and keeps in memory. More means sharper planets and pictures; less means quicker loading and a cooler computer.</small>
      <div className="presets" role="radiogroup" aria-label="Detail and data preset">
        <button role="radio" aria-checked={auto} className={auto ? 'on' : ''} data-keep onClick={() => pick('auto')}><b>Automatic</b><small>Chosen for this device, and lowered by itself if drawing stays slow.</small></button>
        {(Object.keys(PRESETS) as PresetId[]).map((k) => (
          <button key={k} role="radio" aria-checked={preset === k} className={preset === k ? 'on' : ''} data-keep onClick={() => pick(k)}><b>{PRESETS[k].label}</b><small>{PRESETS[k].note}</small></button>
        ))}
      </div>
      <details className="finetune">
        <summary>Fine tune{!auto && !preset ? ' (your own mix)' : ''}</summary>
        <label className="pick"><b>Memory for pictures</b>
          <select value={now.memory} onChange={(e) => tune({ memory: e.target.value as MemoryLevel })}>
            {(Object.keys(MEMORY_LEVELS) as MemoryLevel[]).map((m) => <option key={m} value={m}>{MEMORY_LEVELS[m]}</option>)}
          </select>
          <small>How many maps and picture tiles stay on the graphics card before the oldest are let go.{held ? ' This device is held to Medium: a phone or tablet browser closes a page that takes more.' : ''}</small>
        </label>
        <label className="pick"><b>Downloads at once</b>
          <select value={now.parallel} onChange={(e) => tune({ parallel: Number(e.target.value) })}>
            {PARALLEL_CHOICES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <small>Fewer leaves more of a slow or shared connection for everything else; more fills the view in sooner.</small>
        </label>
        <label><input type="checkbox" checked={now.ahead} onChange={(e) => tune({ ahead: e.target.checked })} /> <b>Fetch full-size maps ahead</b>
          <small>Downloads every planet’s and moon’s largest map in the background, so close-ups are sharp at once.</small>
        </label>
        <label><input type="checkbox" checked={now.saver} onChange={(e) => tune({ saver: e.target.checked })} /> <b>Skip the extras</b>
          <small>Leaves out the faintest stars and starts Earth on its smaller map.</small>
        </label>
      </details>
      {pending && <button className="primary reload" data-keep onClick={() => window.location.reload()}>Reload to apply<small>Memory and download choices take effect when the page starts. Picture quality has already changed.</small></button>}
    </>
  );
}

function SuggestSwitch() {
  const on = useDiscover((s) => s.on);
  return <label><input type="checkbox" checked={on} onChange={(e) => setSuggestions(e.target.checked)} /> <b>Suggest things to try</b><small>One line beside the view, and three ideas in an empty search box, chosen to suit what you are looking at.</small></label>;
}

/** Music and picture quality. */
export function SettingsBody() {
  const music = useMusic();
  const quality = useApp((s) => s.quality);
  const pickQuality = (k: Quality) => { saveQuality(k); useApp.getState().set({ quality: k, qualityChosen: true }); };
  return (
    <div className="settings all">
              <h4>Suggestions</h4>
              <SuggestSwitch />
              <hr />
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
              <DetailSettings />
              <hr />
              <h4>Picture quality</h4>
              {(['low', 'medium', 'high'] as const).map((k) => (
                <label key={k}><input type="radio" name="quality" checked={quality === k} onChange={() => pickQuality(k)} /> <b>{k}</b>
                  <small>{{ low: 'one screen pixel per point, no glow, no smoothing; fewer image tiles', medium: 'up to 1.5× pixel density, glow, light smoothing', high: 'full pixel density, glow, 4× smoothing' }[k]}</small>
                </label>
              ))}
              <Fps />
            </div>
  );
}

function TopBarClassic() {
  const level = useApp((s) => s.level);
  const focus = useApp((s) => s.focus);
  const here = isHole(focus) ? `Black hole: ${engine.system.labelOf(focus)}` : focus === 'lineup' ? 'Size line-up' : focus === 'observer' ? 'Night sky' : level === 1 && focus !== 'earth' && focus !== 'eye' ? `Close-up: ${engine.system.labelOf(focus)}` : ZOOM_LEVELS[level - 1].name;
  const { skyMapOpen, aboutOpen, leftOpen, rightOpen, set } = useApp();
  const measuring = useMeasure((s) => s.on);
  const gaming = useGame((s) => s.on);
  const sizing = useLineup((s) => s.open);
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
            <SettingsBody />
          )}
        </Menu>
        <button className={aboutOpen ? 'active' : ''} onClick={() => set({ aboutOpen: !aboutOpen })} title="About, shortcuts, accuracy and credits (?)">About</button>
      </div>
    </header>
  );
}

/**
 * The redesign's top bar: where you are, search, and five named menus in place of fifteen buttons.
 * Ways of looking (sky map, night sky, sizes, measure, the game) share one menu; the rarely used
 * controls are icons at the end.
 */
function TopBar2() {
  const level = useApp((s) => s.level);
  const focus = useApp((s) => s.focus);
  const here = isHole(focus) ? `Black hole: ${engine.system.labelOf(focus)}` : focus === 'lineup' ? 'Size line-up' : focus === 'observer' ? 'Night sky' : level === 1 && focus !== 'earth' && focus !== 'eye' ? engine.system.labelOf(focus) : ZOOM_LEVELS[level - 1].name;
  const { skyMapOpen, aboutOpen, leftOpen, rightOpen, set } = useApp();
  const measuring = useMeasure((s) => s.on);
  const gaming = useGame((s) => s.on);
  const sizing = useLineup((s) => s.open);
  const birthday = useBirthday((s) => s.open);
  const night = useApp((s) => s.night);
  const nightOpen = useApp((s) => s.nightOpen);
  const pictures = useUi2((s) => s.pictures);
  const left = useUi2((s) => s.left);
  const count = useImages((s) => s.images.length);
  const [toolsOpen, setToolsOpen] = useState(false);
  const tools = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!toolsOpen) return;
    const off = (e: PointerEvent) => { const t = e.target as HTMLElement; if (!tools.current?.contains(t) && !t.closest('.tools-toggle')) setToolsOpen(false); };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [toolsOpen]);
  const afterTool = (e: React.MouseEvent) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b && !b.hasAttribute('aria-expanded') && !b.hasAttribute('data-keep')) setToolsOpen(false);
  };
  const panel = (side: 'leftOpen' | 'rightOpen') => {
    const open = !useApp.getState()[side];
    set(isPhone() && open ? { leftOpen: side === 'leftOpen', rightOpen: side === 'rightOpen' } : { [side]: open });
  };
  const leftPanel = (which: 'explore' | 'layers') => {
    const st = useApp.getState();
    if (st.leftOpen && useUi2.getState().left === which) { set({ leftOpen: false }); return; }
    useUi2.setState({ left: which });
    set(isPhone() ? { leftOpen: true, rightOpen: false } : { leftOpen: true });
  };
  const ways: { name: string; note: string; on: boolean; go: () => void }[] = [
    { name: 'Sky map', note: 'The whole sky flattened into one map, with every telescope picture marked. Click a mark to fly to it.', on: skyMapOpen, go: () => set({ skyMapOpen: !skyMapOpen }) },
    { name: 'Night sky', note: 'Stand where you live and see what is overhead tonight, and where the famous pictures sit in your own sky.', on: night || nightOpen, go: () => (night ? exitNightSky() : set({ nightOpen: !useApp.getState().nightOpen })) },
    { name: 'Size line-up', note: 'How big is the Sun next to Earth? Stand planets, moons, spacecraft and giant stars side by side at one true scale.', on: sizing, go: () => (sizing ? closeLineup() : void openLineup(LADDER, 0)) },
    { name: 'Measure', note: 'Click anything to learn its name. Click twice to measure the gap between two things.', on: measuring, go: () => setMeasure(!measuring) },
    { name: 'Your birthday sky', note: 'Type a date and see what Hubble, Webb and Roman were looking at that day, and meet the star whose light left when you were born.', on: birthday, go: () => (birthday ? closeBirthday() : openBirthday()) },
    { name: 'Daily game', note: 'A new telescope picture every day. Can you find where it sits in the sky in five guesses?', on: gaming, go: () => (gaming ? leaveGame() : startGame()) },
  ];
  const inWay = ways.find((w) => w.on);
  return (
    <header className="topbar">
      <div className="brand">{APP_NAME}</div>
      <nav className="tiers" aria-label="Zoom level">
        <Menu label={<><span className="sr-only">Zoom level</span>{here} <span className="dim">▾</span></>} title="Where you are. Jump to a zoom level (keys 1 to 8)">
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
        <button className={leftOpen && left === 'explore' ? 'active' : ''} aria-pressed={leftOpen && left === 'explore'} onClick={() => leftPanel('explore')} title="Places to go: planets, moons, comets, spacecraft, other suns">Explore</button>
        <button className={pictures ? 'active' : ''} aria-pressed={pictures} onClick={() => useUi2.setState({ pictures: !pictures })} title="Telescope pictures, each in its place on the sky">Pictures{count > 0 && <small> {count}</small>}</button>
        <Menu cls="sheet" label="Tours" title="Guided tours: the camera moves for you (T)">
          {(close) => {
            const tours = allTours(), main = tours.filter((t) => !isPictureTour(t)), every = tours.filter(isPictureTour);
            // Every picture has a tour; eight are offered here, a different eight each day, and the rest from their pictures.
            const from = every.length ? (today() * 8) % every.length : 0, byPicture = [...every.slice(from), ...every.slice(0, from)].slice(0, 8);
            const two = (n: number) => String(n).padStart(2, '0');
            return (
              <>
                <button className="sheet-x" onClick={close}>Close</button>
                <header className="sheet-head"><small>Guided tours</small><h2>Sit back. The camera moves for you.</h2><p>Every stop has a short caption. The arrow keys set the pace, and Esc leaves at any point.</p></header>
                <ol className="chapters">
                  <li><button onClick={() => { startWelcome(); close(); }}><span className="n">00</span><span className="t"><b>Welcome</b><small>What this is and how to move around it. About a minute.</small></span><span className="go">→</span></button></li>
                  {main.map((t, i) => (
                    <li key={t.id}><button onClick={() => { startTour(t.id); close(); }}><span className="n">{two(i + 1)}</span><span className="t"><b>{t.title}</b><small>{t.blurb} {t.steps.length} stops.</small></span><span className="go">→</span></button></li>
                  ))}
                </ol>
                {byPicture.length > 0 && <h3 className="sheet-sub">Follow one picture</h3>}
                {every.length > byPicture.length && <p className="sheet-note">All {every.length} pictures have a tour of their own. Here are today’s eight; for any other, open the picture and choose Take the guided tour.</p>}
                <div className="plates">
                  {byPicture.map((t) => {
                    const im = useImages.getState().images.find((x) => `image:${x.id}` === t.id);
                    return (
                      <button key={t.id} className="plate" onClick={() => { startTour(t.id); close(); }}>
                        {im?.m.preview?.thumb && <img src={im.m.preview.thumb} alt="" loading="lazy" />}
                        <b>{t.title}</b><small>{t.blurb} {t.steps.length} stops.</small>
                      </button>
                    );
                  })}
                </div>
                <a className="sheet-quiet" href="?kiosk=1" target="_blank" rel="noopener" onClick={close}>Play every tour on a loop, for a classroom or museum screen ↗</a>
              </>
            );
          }}
        </Menu>
        <Menu cls="sheet" label={inWay ? inWay.name : 'Views'} active={!!inWay} title="Other ways to look: the sky map, your night sky, sizes, measuring and the daily game">
          {(close) => (
            <>
              <button className="sheet-x" onClick={close}>Close</button>
              <header className="sheet-head"><small>Views</small><h2>Six other ways to look.</h2><p>Each opens beside the view. Close it, or choose it here again, to come back.</p></header>
              <ol className="chapters">
                {ways.map((w, i) => (
                  <li key={w.name}><button className={w.on ? 'current' : ''} aria-pressed={w.on} onClick={() => { w.go(); close(); }}><span className="n">{`0${i + 1}`}</span><span className="t"><b>{w.name}{w.on && <i className="on-tag">open now</i>}</b><small>{w.note}</small></span><span className="go">{w.on ? '×' : '→'}</span></button></li>
                ))}
              </ol>
            </>
          )}
        </Menu>
        <CaptureMenu />
        <span className="tb-sep" aria-hidden="true" />
        <button className={`ico${leftOpen && left === 'layers' ? ' active' : ''}`} aria-pressed={leftOpen && left === 'layers'} onClick={() => leftPanel('layers')} title="Layers: what is drawn, the motions, and the clear view"><Icon name="layers" /><span className="lbl">Layers</span></button>
        <CopyLink icon />
        <button className={`ico${rightOpen ? ' active' : ''}`} aria-pressed={rightOpen} onClick={() => panel('rightOpen')} title="Details of what is in view"><Icon name="info" /><span className="lbl">Details</span></button>
        <Menu cls="ico" label={<><Icon name="sliders" /><span className="lbl">Settings</span></>} title="Settings: music and picture quality">
          {() => <SettingsBody />}
        </Menu>
        <button className={`ico${aboutOpen ? ' active' : ''}`} onClick={() => set({ aboutOpen: !aboutOpen })} title="About, shortcuts, accuracy and credits (?)"><Icon name="help" /><span className="lbl">About</span></button>
      </div>
    </header>
  );
}

export const TopBar = UI2 ? TopBar2 : TopBarClassic;

/** The redesign's view controls: closer, farther, home and the clear view, in one corner. */
export function ViewControls() {
  return (
    <div className="viewctl" role="group" aria-label="View">
      <button onClick={() => zoomBy(1 / 0.7)} title="Farther (−)" aria-label="Farther"><Icon name="minus" /></button>
      <button onClick={() => zoomBy(0.7)} title="Closer (+)" aria-label="Closer"><Icon name="plus" /></button>
      <span className="tb-sep" aria-hidden="true" />
      <button onClick={resetView} title="Back to the opening view of Earth (0)" aria-label="Reset view"><Icon name="home" /></button>
      <button onClick={() => useApp.getState().setClearView(true)} title="Clear view: hide everything but the simulation (C)" aria-label="Clear view"><Icon name="expand" /></button>
    </div>
  );
}
