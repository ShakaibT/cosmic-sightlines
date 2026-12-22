import { lazy, Suspense, useEffect, useState } from 'react';
import { ZOOM_LEVELS } from './core/scale';
import { dateToTt } from './core/time';
import { engine, resetView, focusOn, goToLevel, goToTier, initCamera, nudgeView, setFocus, setTime, zoomBy } from './engine';
import { loadHorizonsTrack } from './ephem/horizons';
import { TABLED_KEYS } from './ephem/system';
import type { SmallBodyFile } from './ephem/kepler';
import { loadTles } from './ephem/tle';
import { LabelLayer } from './scene/labels';
import { Scene } from './scene/Scene';
import { loadImages } from './images/catalog';
import { loadSkyData } from './sky/data';
import { loadGalaxies } from './sky/galaxies';
import { loadHosts } from './sky/hosts';
import { DEFAULT_SURVEY, nextSurvey } from './sky/surveys';
import { useApp, CLEAR_PARTS } from './state/store';
import { useMeasure } from './sky/identify';
import { applyView, captureView, openLinkInAddress } from './state/share';
import { Gallery } from './ui/Gallery';
import { Layers } from './ui/Layers';
import { SkyMap } from './ui/SkyMap';
import { exitLook } from './engine';
import { endCompare, godView, selectImage, viewFromTelescope } from './images/actions';
import { imageById, useImages } from './images/catalog';
import { endTour, startTour, tourStep } from './tours';
import { About } from './ui/About';
import { Compare } from './ui/Compare';
import { CaptureStatus, EmbedCredit } from './ui/Capture';
import * as capture from './capture/capture';
import { recordVideo, savePicture, stopRecording, useCapture } from './capture/capture';
import { EMBED } from './embed';
import { APP } from './appMode';
import { quietGuides, startBridge } from './appBridge';
import { AppPanels } from './ui/AppPanels';
import { KIOSK, runKiosk } from './kiosk';
import { initMusic } from './music';
import { watchTried } from './discover';
import { TourPanel } from './ui/Tour';
import { NightSkyPanel } from './ui/NightSky';
import { MeasurePanel } from './ui/Measure';
import { GamePanel } from './ui/Game';
import { isGameSearch, startGame, useGame } from './game/game';
import { SystemPanel } from './ui/SystemPanel';
import { BlackHolePanel } from './ui/BlackHole';
import { GaiaCard } from './ui/GaiaCard';
import { Candidates } from './ui/Candidates';
import { GaiaSystemLabels, Wobble } from './ui/Wobble';
import { LineupPanel } from './ui/Lineup';
import { BirthdayPanel } from './ui/Birthday';
import { useBirthday } from './sky/birthdaySky';
import { useLineup } from './sky/lineup';
import { Readout } from './ui/Readout';
import { EarthCredit, ScaleHud, TiltControl } from './ui/ScaleHud';
import { Timeline } from './ui/Timeline';
import { TopBar, ViewControls } from './ui/TopBar';
import { UI2, useUi2 } from './ui2';
import { Chapter, ScaleRail, useOpeningDrift } from './ui/Journey';
import { Welcome } from './ui/Welcome';
import { FrameStats } from './ui/FrameStats';
import { endWelcome, revealedAt, shouldWelcome, startWelcome, UI_PARTS, welcomeStep } from './welcome';

// The full-screen image viewer brings a large library with it, so it is fetched the first time it is opened.
const ImageViewer = lazy(() => import('./ui/ImageViewer').then((m) => ({ default: m.ImageViewer })));

const HORIZONS_CRAFT = ['roman', 'jwst', 'euclid', 'tess', 'chandra', 'gaia'];

initCamera();
if (APP) quietGuides();
// A first visit opens on Earth alone and walks the visitor in; a shared link opens its view instead.
if (shouldWelcome()) startWelcome(true);
// A link to the daily game opens straight into it.
const GAME_LINK = typeof window !== 'undefined' && isGameSearch(window.location.search) && !EMBED && !KIOSK.on;
// Development handle for inspecting the engine from the browser console.
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).romanSky = { engine, useApp, setTime, setFocus, goToTier, goToLevel, focusOn, captureView, applyView, capture };

export function App() {
  useEffect(() => {
    void loadSkyData();
    // The galaxy catalog is not on screen at the start (search and the far zoom levels use it), so it lets the first view load first.
    const later = window.setTimeout(() => { void loadGalaxies(); void loadHosts(); }, 1500);
    const loads: Promise<unknown>[] = [loadImages()];
    for (const key of HORIZONS_CRAFT)
      loads.push(loadHorizonsTrack(key)
        .then((track) => {
          engine.system.tracks[key] = track;
          const app = useApp.getState();
          app.set({ dataVersion: app.dataVersion + 1, ...(key === 'roman' ? { romanMeta: track.meta } : {}) });
        })
        .catch((e: Error) => useApp.getState().set({ loadError: e.message })));
    // Moons, dwarf planets and probes (5.6 MB of tables) are not in the opening view, so they wait, unless a shared link may point at one.
    const loadTabled = () => TABLED_KEYS.map((key) => loadHorizonsTrack(key)
      .then((track) => {
        engine.system.tracks[key] = track;
        const app = useApp.getState();
        app.set({ dataVersion: app.dataVersion + 1 });
      })
      .catch(() => undefined));
    const loadSmallBodies = () => fetch('/data/ephem/smallbodies.json')
      .then((r) => (r.ok ? (r.json() as Promise<SmallBodyFile>) : Promise.reject(new Error('smallbodies.json'))))
      .then((file) => {
        Object.assign(engine.system.orbits, file.bodies);
        const app = useApp.getState();
        app.set({ dataVersion: app.dataVersion + 1, smallBodiesFetchedUtc: file.fetchedUtc });
      })
      .catch(() => undefined);
    let tabledLater = 0;
    if (window.location.hash.length > 1) loads.push(...loadTabled(), loadSmallBodies());
    else tabledLater = window.setTimeout(() => { loadTabled(); void loadSmallBodies(); }, 2500);
    loads.push(loadTles()
      .then(({ tracks, fetchedUtc }) => {
        Object.assign(engine.system.tles, tracks);
        const app = useApp.getState();
        app.set({ dataVersion: app.dataVersion + 1, tleFetchedUtc: fetchedUtc });
      })
      .catch((e: Error) => useApp.getState().set({ loadError: e.message })));
    // A shared link may point at a spacecraft or an image, so it is opened once those have loaded.
    let live = true;
    const onHash = () => { openLinkInAddress(); };
    void Promise.allSettled(loads).then(() => {
      if (!live) return;
      openLinkInAddress();
      window.addEventListener('hashchange', onHash);
    });
    return () => { live = false; window.clearTimeout(later); window.clearTimeout(tabledLater); window.removeEventListener('hashchange', onHash); };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.tagName === 'SUMMARY' || e.metaKey || e.ctrlKey || e.altKey) return;
      const app = useApp.getState();
      if (app.viewer) return;
      if (app.welcome !== null) {
        // During the welcome only its own keys act, so a stray key cannot open something still hidden.
        if (e.key === 'Escape') endWelcome();
        else if (e.key === 'ArrowRight') welcomeStep(1);
        else if (e.key === 'ArrowLeft') welcomeStep(-1);
        return;
      }
      if (e.code === 'Space' && (e.target as HTMLElement | null)?.closest?.('button, a, select, summary, [role="button"]')) return; // Space presses the control that has focus
      if (e.code === 'Space') { e.preventDefault(); app.set({ playing: !app.playing }); }
      else if (e.key === 'r' || e.key === 'R') app.set({ direction: app.direction === 1 ? -1 : 1 });
      else if (e.key === '[') app.setRateIndex(app.rateIndex - 1);
      else if (e.key === ']') app.setRateIndex(app.rateIndex + 1);
      else if (e.key === 'n' || e.key === 'N') setTime(dateToTt(new Date()));
      else if (e.key === 'm' || e.key === 'M') app.set({ skyMapOpen: !app.skyMapOpen });
      else if (e.key === 'Escape') {
        if (app.aboutOpen) app.set({ aboutOpen: false });
        else if (app.tour) endTour();
        else if (app.clearView) app.setClearView(false);
        else if (app.skyMapOpen) app.set({ skyMapOpen: false });
        else if (app.tour) endTour();
        else if (useImages.getState().compare) endCompare();
        else if (app.viewMode === 'look') exitLook();
        else if (app.pin) app.set({ pin: null });
        else selectImage(null);
      }
      else if (e.key === 'v' || e.key === 'V') { const im = imageById(useImages.getState().selected); if (im?.m.tiles && im.wcs) app.set({ viewer: im.id }); }
      else if (e.key === 'c' || e.key === 'C') app.setClearView(!app.clearView);
      // W steps the sky along the spectrum toward shorter wavelengths, Shift+W back.
      else if (e.key === 'w' || e.key === 'W') app.setSurvey(nextSurvey(app.layers.survey ? app.survey : DEFAULT_SURVEY, e.shiftKey ? -1 : 1));
      // P saves a picture; Shift+P starts a ten-second recording, or stops one.
      else if (e.key === 'p' || e.key === 'P') { if (!e.shiftKey) void savePicture(); else if (useCapture.getState().recording) stopRecording(); else void recordVideo(); }
      else if (e.key === '?') app.set({ aboutOpen: !app.aboutOpen });
      else if (e.key === '/') { e.preventDefault(); document.getElementById('search')?.focus(); }
      else if (e.key === 't' || e.key === 'T') { if (app.tour) endTour(); else startTour('powers'); }
      else if (e.key === 'ArrowRight' && app.tour) tourStep(1);
      else if (e.key === 'ArrowLeft' && app.tour) tourStep(-1);
      // Keyboard form of dragging and scrolling: arrows turn the view, plus and minus zoom.
      else if (e.key.startsWith('Arrow') && !app.skyMapOpen && !app.aboutOpen) { e.preventDefault(); nudgeView(e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0); }
      else if (e.key === '+' || e.key === '=') zoomBy(0.8);
      else if (e.key === '-' || e.key === '_') zoomBy(1.25);
      else if (e.key === 'l' || e.key === 'L') app.toggleLayer('labels');
      else if (e.key === 'g' || e.key === 'G') godView();
      else if (e.key === 'f' || e.key === 'F') { const id = useImages.getState().selected; if (id) viewFromTelescope(id); }
      else if (e.key === '0') resetView();
      else if (/^[1-9]$/.test(e.key) && Number(e.key) <= ZOOM_LEVELS.length) goToLevel(Number(e.key));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The panels are painted first; the 3D view (a WebGL context, then its shaders) starts a moment later, so the page is never blank while it warms up.
  const [sceneOn, setSceneOn] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => window.setTimeout(() => setSceneOn(true), 0)); return () => cancelAnimationFrame(id); }, []);
  useEffect(() => (KIOSK.on ? runKiosk(KIOSK) : undefined), []);
  useEffect(() => (EMBED ? undefined : initMusic()), []);
  useEffect(() => { if (APP) startBridge(); }, []);
  useEffect(() => watchTried(), []);

  const leftOpen = useApp((s) => s.leftOpen);
  const rightOpen = useApp((s) => s.rightOpen);
  const clearView = useApp((s) => s.clearView);
  const touring = useApp((s) => s.tour !== null);
  const measuring = useMeasure((s) => s.on);
  const gaming = useGame((s) => s.on);
  const sizing = useLineup((s) => s.open);
  const birthday = useBirthday((s) => s.open);
  const pictures = useUi2((s) => s.pictures);
  useEffect(() => { if (GAME_LINK) startGame(); }, []);
  const keepClasses = useApp((s) => (Object.keys(CLEAR_PARTS) as (keyof typeof CLEAR_PARTS)[]).filter((k) => s.clearKeep[k]).map((k) => `keep-${k}`).join(' '));
  const welcome = useApp((s) => s.welcome);
  const viewerOpen = useApp((s) => s.viewer !== null);
  const night = useApp((s) => s.night);
  useOpeningDrift(UI2 && !EMBED && !KIOSK.on && !APP);
  const journey = UI2 && !EMBED && !KIOSK.on && !touring && !clearView && !gaming && !sizing && !birthday && !night && welcome === null;
  // While the welcome runs, parts of the interface stay hidden until their step, and the newest is marked.
  let stage = '';
  if (welcome !== null) {
    const now = revealedAt(welcome), was = revealedAt(welcome - 1);
    stage = 'welcome ' + UI_PARTS.map((p) => (!now.has(p) ? `hide-${p}` : !was.has(p) ? `new-${p}` : '')).join(' ');
  }
  // The iPhone and Mac apps put their own controls round the view, and open the site's panels from their menus.
  if (APP) return (
    <div className={`app ui2 native no-left no-right ${clearView ? 'clear' : ''} ${gaming ? 'gaming' : ''} ${sizing ? 'sizing' : ''} ${night ? 'night' : ''} ${welcome !== null ? 'welcome' : ''} ${touring ? 'in-tour' : ''}`}>
      {sceneOn && <Scene />}
      <LabelLayer />
      <Compare />
      {viewerOpen && <Suspense fallback={null}><ImageViewer /></Suspense>}
      <EarthCredit />
      <AppPanels />
    </div>
  );
  return (
    <div className={`app ${UI2 ? 'ui2' : ''} ${leftOpen ? '' : 'no-left'} ${rightOpen ? '' : 'no-right'} ${clearView ? `clear ${keepClasses}` : ''} ${EMBED ? 'embed' : ''} ${KIOSK.on ? 'kiosk' : ''} ${touring ? 'touring' : ''} ${measuring ? 'measuring' : ''} ${gaming ? 'gaming' : ''} ${sizing ? 'sizing' : ''} ${stage}`}>
      {sceneOn && <Scene />}
      <LabelLayer />
      <Compare />
      <TopBar />
      {/* During the daily game the picture strip is not on the page at all: it shows every picture beside its name. */}
      {!gaming && !sizing && (!UI2 || pictures) && <Gallery />}
      {UI2 && !EMBED && !KIOSK.on && !touring && !clearView && <ViewControls />}
      {journey && <ScaleRail />}
      {journey && !viewerOpen && <Chapter />}
      <SkyMap />
      {/* The same two buttons in the same corner whether the panels are showing or not. */}
      {!EMBED && !KIOSK.on && !touring && (
        <div className="clear-exit" role="group" aria-label="View">
          <button onClick={resetView} title="Back to the opening view of Earth (0)">Reset view</button>
          {clearView
            ? <button onClick={() => useApp.getState().setClearView(false)} title="Bring the panels and guide lines back (C or Esc)">Exit clear view</button>
            : <button onClick={() => useApp.getState().setClearView(true)} title="Hide the panels and guide lines and show only the simulation (C)">Clear view</button>}
        </div>
      )}
      <About />
      {viewerOpen && <Suspense fallback={null}><ImageViewer /></Suspense>}
      <TourPanel />
      {!EMBED && !KIOSK.on && <NightSkyPanel />}
      {!EMBED && !KIOSK.on && <MeasurePanel />}
      {!EMBED && !KIOSK.on && <GamePanel />}
      {!EMBED && <SystemPanel />}
      {!EMBED && <BlackHolePanel />}
      {!EMBED && <GaiaCard />}
      {!EMBED && <GaiaSystemLabels />}
      {!EMBED && <Wobble />}
      {!EMBED && <Candidates />}
      {!EMBED && <LineupPanel />}
      {!EMBED && <BirthdayPanel />}
      <EarthCredit />
      {!EMBED && !KIOSK.on && <TiltControl />}
      <Welcome />
      {leftOpen && <Layers />}
      {!leftOpen && !clearView && !touring && !EMBED && <button className="menu-tab" onClick={() => useApp.getState().set({ leftOpen: true })} title="Show the menu: places to go, motions, layers and clear-view options">Menu ›</button>}
      {rightOpen && <Readout />}
      <ScaleHud />
      <Timeline />
      <FrameStats />
      <CaptureStatus />
      {EMBED && <EmbedCredit />}
    </div>
  );
}
