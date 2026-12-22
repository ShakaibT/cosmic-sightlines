/**
 * The line between the web view and the native app round it. The app calls `cosmic.do(name, args)`; this side
 * posts what the app needs to show: a catalog once, and the state several times a second when it has changed.
 */
import { appShift, post } from './appMode';
import { levelForDistance, ZOOM_LEVELS, formatDistance } from './core/scale';
import { dateToTt, formatInstant, RATES, ttToDate } from './core/time';
import { DEG } from './core/vec';
import { engine, exitLook, exitNightSky, focusOn, goToLevel, nightLook, resetView, setTime, zoomBy } from './engine';
import { BODY_BY_ID } from './ephem/system';
import { selectImage, startCompare, viewFromTelescope, zoomFromHere } from './images/actions';
import { afterTour, ideaById, setSuggestions, showing, suggest, today, useDiscover, type Idea } from './discover';
import { markTried } from './tried';
import { imageById, telescopeInfo, TELESCOPES, useImages, type Telescope } from './images/catalog';
import { altAz, compassPoint, findCities, parseCoordinates } from './sky/horizon';
import { holeInFocus, restoreClock } from './sky/holeVisit';
import { useSky } from './sky/data';
import { useGalaxies } from './sky/galaxies';
import { useHosts } from './sky/hosts';
import { tonightAt } from './sky/tonight';
import { leaveSystem, openSystem } from './sky/visit';
import { nearestRateIndex, tourLayers, useApp, type LayerKey } from './state/store';
import { allTours, endTour, lightYears, startTour, tourStep } from './tours';
import { goToEclipse } from './ui/Eclipses';
import { buildIndex, findHits, type Hit } from './ui/find';
import { standAt } from './ui/NightSky';
import { setScale, useAppSheet } from './ui/appSheet';
import { useUi2 } from './ui2';
import { useCapture } from './capture/capture';
import { leaveGame, startGame, useGame } from './game/game';
import { useGaia } from './gaia/data';
import { useWobble } from './gaia/systems';
import { runKiosk } from './kiosk';
import { closeBirthday, openBirthday, useBirthday } from './sky/birthdaySky';
import { setMeasure, useMeasure } from './sky/identify';
import { closeLineup, openLineup, useLineup } from './sky/lineup';
import { LADDER } from './sky/sizes';
import { shareUrl } from './state/share';
import { revealedAt, startWelcome } from './welcome';

const app = () => useApp.getState();
/** Switches the app offers, in its own words. */
const SWITCHES: [LayerKey, string][] = [['labels', 'Names'], ['trails', 'Spacecraft paths'], ['orbits', 'Planet orbits'], ['images', 'Telescope pictures'], ['footprints', 'Picture outlines'], ['constellations', 'Constellation lines'], ['constellationNames', 'Constellation names'], ['starNames', 'Star names'], ['clouds', 'Clouds on Earth'], ['lightTime', 'Light-travel times']];

let nightLayers: Record<LayerKey, boolean> | null = null;
function leaveSky(): void {
  if (!engine.night.on) return;
  app().setClearView(false);
  exitNightSky();
  if (nightLayers) app().set({ layers: nightLayers });
  nightLayers = null;
}
let stopLoop: (() => void) | null = null;
function endLoop(): void { stopLoop?.(); stopLoop = null; }

/** Panels that only say or set something: they close without changing the view. */
function closeSheets(): void {
  app().set({ leftOpen: false, rightOpen: false, skyMapOpen: false, aboutOpen: false });
  useAppSheet.setState({ open: null, facts: false });
  useGaia.setState({ selected: null });
  useWobble.setState({ open: null, list: false });
}
/** Ways of looking that take the view over for themselves. */
function closeModes(): void {
  if (useGame.getState().on) leaveGame();
  if (useLineup.getState().open) closeLineup();
  if (useBirthday.getState().open) closeBirthday();
  if (useMeasure.getState().on) setMeasure(false);
}
const PANELS: Record<string, () => void> = {
  explore: () => { useUi2.setState({ left: 'explore' }); app().set({ leftOpen: true }); },
  layers: () => { useUi2.setState({ left: 'layers' }); app().set({ leftOpen: true }); },
  details: () => { if (openSystem() || holeInFocus()) useAppSheet.setState({ facts: true }); else app().set({ rightOpen: true }); },
  capture: () => useAppSheet.setState({ open: 'capture' }),
  settings: () => useAppSheet.setState({ open: 'settings' }),
  about: () => app().set({ aboutOpen: true }),
  skymap: () => app().set({ skyMapOpen: true }),
  measure: () => { closeModes(); setMeasure(true); },
  birthday: () => { clearStage(); openBirthday(); },
  lineup: () => { clearStage(); selectImage(null); void openLineup(LADDER, 0); },
  game: () => { clearStage(); startGame(); },
  welcome: () => { clearStage(); startWelcome(); },
};
/** The panel on show, topmost first, and whether it needs the whole screen. */
function panelNow(): { panel: string; full: boolean } | null {
  const s = app(), sheet = useAppSheet.getState(), w = useWobble.getState();
  if (s.welcome !== null) return { panel: s.welcome ? 'welcome' : 'title', full: true };
  if (s.aboutOpen) return { panel: 'about', full: true };
  if (s.skyMapOpen) return { panel: 'skymap', full: true };
  if (s.layers.gaiaStars && (w.open || w.list)) return { panel: 'wobble', full: true };
  const side = sheet.open ?? (sheet.facts && (openSystem() || holeInFocus()) ? 'facts' : s.rightOpen ? 'details' : s.leftOpen ? useUi2.getState().left
    : s.layers.gaiaStars && useGaia.getState().selected !== null ? 'star' : useGame.getState().on ? 'game' : useLineup.getState().open ? 'lineup'
    : useBirthday.getState().open ? 'birthday' : useMeasure.getState().on ? 'measure' : null);
  return side ? { panel: side, full: false } : null;
}

/** Back to the plain view before something else takes the stage. */
function clearStage(): void {
  endLoop();
  closeModes();
  leaveSky();
  if (app().tour) endTour();
  if (app().viewMode === 'look') exitLook();
  leaveSystem();
  restoreClock();
  app().set({ viewer: null, pin: null });
}

let index: Hit[] = [], builtFrom: unknown[] = [], found: Hit[] = [];
/** The index is rebuilt only when one of the lists behind it has arrived or changed. */
function find(text: string): Hit[] {
  const sky = useSky.getState(), from = [useImages.getState().images, sky.namedStars, sky.constellations, useGalaxies.getState().local, useHosts.getState().hosts] as const;
  if (from.some((x, i) => x !== builtFrom[i])) { index = buildIndex(...from); builtFrom = [...from]; }
  return findHits(text, index, 30);
}

/** What the app may ask for. The values come from our own Swift code, so they are taken as they are. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = Record<string, any>;
const ACTIONS: Record<string, (a: Args) => unknown> = {
  level: ({ index }) => { clearStage(); selectImage(null); goToLevel(index); },
  reset: () => { clearStage(); selectImage(null); resetView(); },
  /** The opening view of Earth, with every panel put away; from a date in the far past or future, at the present time. */
  home: () => {
    clearStage(); closeSheets(); selectImage(null); resetView();
    const now = dateToTt(new Date());
    if (Math.abs(engine.tt - now) > 365_250) { setTime(now); app().set({ direction: 1, playing: true }); }
  },
  zoom: ({ factor }) => zoomBy(factor),
  clear: ({ on }) => { if (on) closeSheets(); app().setClearView(on); },
  panel: ({ name }) => { closeSheets(); PANELS[name]?.(); },
  closePanel: () => { closeSheets(); closeModes(); },
  scale: ({ on }) => setScale(on),
  direction: ({ back }) => app().set({ direction: back ? -1 : 1 }),
  autoRate: ({ on }) => app().set({ autoRate: on }),
  link: () => shareUrl(),
  allTours: () => { clearStage(); closeSheets(); stopLoop = runKiosk({ on: true, idleSeconds: 60 }, 0); },
  focus: ({ id }) => { clearStage(); focusOn(id); },
  play: ({ on }) => app().set({ playing: on }),
  rate: ({ index }) => app().setRateIndex(index, true),
  now: () => setTime(dateToTt(new Date())),
  time: ({ ms }) => setTime(dateToTt(new Date(ms))),
  layer: ({ key, on }) => { if (app().layers[key as LayerKey] !== on) app().toggleLayer(key as LayerKey); },
  shift: ({ right, up, bottom, left, edges }) => {
    appShift.right = right; appShift.up = up;
    // The picture credit stays in sight, just clear of the app's panels.
    document.documentElement.style.setProperty('--app-bottom', `${bottom}px`);
    document.documentElement.style.setProperty('--app-left', `${left}px`);
    // The parts of the screen a camera, rounded corners or the window's own buttons take.
    (edges as number[]).forEach((v, i) => document.documentElement.style.setProperty(`--edge-${'trbl'[i]}`, `${v}px`));
  },
  picture: ({ id }) => { if (app().tour) endTour(); leaveSky(); app().set({ viewer: null }); zoomFromHere(id); },
  fromTelescope: ({ id }) => { if (app().viewMode === 'look') exitLook(); return viewFromTelescope(id); },
  viewer: ({ id }) => app().set({ viewer: id }),
  closePicture: () => { app().set({ viewer: null }); if (app().viewMode === 'look' && !engine.night.on) exitLook(); selectImage(null); },
  tour: ({ id }) => { clearStage(); selectImage(null); app().set({ playing: true }); startTour(id); },
  tourStep: ({ by }) => { endLoop(); tourStep(by); },
  endTour: () => { endLoop(); endTour(); if (app().viewMode === 'look') exitLook(); selectImage(null); resetView(); setTime(dateToTt(new Date())); app().set({ playing: true }); },
  places: ({ text }) => { const c = parseCoordinates(text); return c ? [{ name: `${c.lat.toFixed(2)}, ${c.lon.toFixed(2)}`, country: '', ...c }] : findCities(text, 12); },
  tonight: ({ lat, lon }) => tonightAt(lat, lon, Date.now()),
  lookUp: ({ name, lat, lon, ms }) => {
    if (!engine.night.on) {
      clearStage();
      selectImage(null);
      nightLayers = app().layers;
      app().set({ layers: { ...tourLayers(nightLayers, ['constellations', 'constellationNames', 'starNames', 'footprints']), images: true } });
    }
    setTime(dateToTt(new Date(ms)));
    app().set({ playing: true, direction: 1 });
    app().setRateIndex(nearestRateIndex(1), true);
    // The app remembers the place itself, so the web view keeps no copy.
    const first = !engine.night.on;
    standAt({ name, lat, lon }, false);
    // High enough that the ground takes little of an upright screen.
    if (first) nightLook(35 * DEG, engine.night.az);
  },
  leaveSky,
  find: ({ text }) => { found = find(text); return found.map(({ label, kind, image, idea }) => ({ label, kind, image: image ?? null, idea: idea ?? null })); },
  findGo: ({ label, kind }) => { const h = found.find((x) => x.label === label && x.kind === kind); if (!h) return; if (h.idea) { ACTIONS.idea({ id: h.idea }); return; } clearStage(); selectImage(null); h.go(); },
  /** One of the things to try (see discover.ts). The app opens tonight's sky itself, on its own tab. */
  idea: ({ id }) => {
    const [kind, a, b] = String(id).split(':');
    markTried(id);
    // Two pictures side by side, from the card of one of them: the picture stays chosen.
    if (kind === 'compare' && a && b) { closeSheets(); if (app().tour) endTour(); startCompare(a, b); return; }
    const idea = ideaById(id);
    if (!idea) return;
    if (kind === 'tour') { ACTIONS.tour({ id: String(id).slice(5) }); return; }
    closeSheets();
    if (idea.panel && PANELS[idea.panel]) { PANELS[idea.panel](); return; }
    clearStage(); selectImage(null); idea.go();
  },
  anotherIdea: () => useDiscover.setState((s) => ({ turn: s.turn + 1 })),
  suggestions: ({ on }) => setSuggestions(on),
  face: ({ alt, az }) => nightLook(alt * DEG, az * DEG),
  /** Where the back of the phone points, degrees. Sensors jitter, so move part of the way each reading, the short way round the compass. */
  point: ({ alt, az }) => {
    const n = engine.night, turn = ((az * DEG - n.az + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    nightLook(n.alt + (alt * DEG - n.alt) * 0.3, n.az + turn * 0.3);
  },
  eclipse: ({ type, ms }) => { clearStage(); selectImage(null); setTime(dateToTt(new Date(ms - 86_400_000))); return goToEclipse(type, 1); },
  quality: ({ level }) => app().set({ quality: level, qualityChosen: true }),
};

const niceDate = (tt: number): string | null => {
  const d = ttToDate(tt);
  return d ? d.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : null;
};

/** "10 min/s" as a person would say it: "10 minutes a second". */
export const rateWords = (label: string): string => label.replace(/\/s$/, ' a second').replace(/(\S+) min /, (_, n: string) => `${n} minute${n === '1' ? '' : 's'} `);

function catalog(): unknown {
  const images = useImages.getState().images;
  return {
    levels: ZOOM_LEVELS.map(({ index, name, blurb }) => ({ index, name, blurb })),
    rates: RATES.map((r) => rateWords(r.label)),
    switches: SWITCHES.map(([key, name]) => ({ key, name })),
    telescopes: TELESCOPES.map((t) => ({ key: t.key, label: t.label })).filter((t) => images.some((i) => i.telescope === t.key)),
    pictures: images.filter((i) => i.m.preview).map((i) => {
      const wide = i.distanceKm && i.wcs ? lightYears(i.distanceKm * i.wcs.fieldSize[0]) : null;
      return {
        id: i.id, title: i.title, telescope: i.telescope, telescopeName: telescopeInfo(i.telescope).label,
        thumb: i.m.preview!.thumb ?? i.m.preview!.file, large: i.m.preview!.file,
        summary: i.m.curated.summary ?? '', credit: i.m.release.credit ?? 'NASA',
        distance: i.distanceKm ? lightYears(i.distanceKm) : null, width: wide,
        taken: i.obs ? niceDate(i.obs.mid) : null,
        pixels: i.m.tiles ? `${i.m.tiles.width.toLocaleString('en-US')} × ${i.m.tiles.height.toLocaleString('en-US')}` : null,
        fromTelescope: !!telescopeInfo(i.telescope as Telescope).craft,
      };
    }),
    tours: allTours().map((t) => {
      const image = t.id.startsWith('image:') ? imageById(t.id.slice(6)) : null;
      return { id: t.id, title: t.title, blurb: t.blurb, steps: t.steps.map((s) => s.title), thumb: t.thumb ?? image?.m.preview?.thumb ?? image?.m.preview?.file ?? null };
    }),
  };
}

/** An idea as the app shows it: the words, a symbol and a small picture. */
const brief = (i: Idea) => ({ id: i.id, title: i.title, note: i.note, kind: i.kind, icon: i.icon, thumb: i.thumb ?? null });

function state(): unknown {
  const s = app(), tour = s.tour && allTours().find((t) => t.id === s.tour!.id), step = tour?.steps[s.tour!.step];
  const lvl = levelForDistance(engine.cam.dist), n = engine.night;
  const body = BODY_BY_ID.get(s.focus);
  // The game must not give its picture away, and the welcome shows one of its own accord.
  const hush = useGame.getState().on || s.welcome !== null, flight = engine.system.roman;
  const over = panelNow();
  return {
    level: lvl.index, distance: formatDistance(engine.cam.dist), focus: s.focus, focusName: body?.label ?? null,
    found: s.night ? null : s.pin?.label ?? openSystem()?.name ?? holeInFocus()?.label ?? null,
    clock: ttToDate(engine.tt) ? formatInstant(engine.tt).slice(0, 16).trim() : formatInstant(engine.tt), ms: ttToDate(engine.tt)?.getTime() ?? null,
    playing: s.playing, rate: s.rateIndex, looking: s.viewMode === 'look',
    tour: tour && step ? { id: tour.id, title: tour.title, step: s.tour!.step, count: tour.steps.length, name: step.title, text: step.text(), next: s.tour!.step === tour.steps.length - 1 && s.kiosk === null ? afterTour(tour.id).map(brief) : [] } : null,
    night: s.night ? { place: s.nightPlace?.name ?? '', alt: n.alt / DEG, az: n.az / DEG, point: compassPoint(n.az) } : null,
    picture: hush ? null : useImages.getState().selected, viewer: s.viewer,
    panel: over?.panel ?? null, panelFull: over?.full ?? false, clear: s.clearView, keepClock: !!s.clearKeep.timeline, scale: useAppSheet.getState().scale,
    back: s.direction === -1, autoRate: s.autoRate, loop: s.kiosk !== null, busy: useCapture.getState().busy || useCapture.getState().recording !== null, filming: useCapture.getState().recording !== null,
    flight: flight ? [ttToDate(flight.start)?.getTime() ?? 0, ttToDate(flight.end)?.getTime() ?? 0] : null,
    pictureAlt: s.night && n.frame && imageById(useImages.getState().selected) ? altAz(imageById(useImages.getState().selected)!.dir, n.frame).alt / DEG : null,
    // What the welcome has brought in so far, so the app can show its own clock when the walk-through speaks of it.
    welcomeShows: s.welcome !== null ? [...revealedAt(s.welcome)] : [],
    // Nothing is suggested while something else has the stage, or when suggestions are switched off.
    suggest: useDiscover.getState().on && !hush && !tour && !s.night ? suggest(showing(), today() + useDiscover.getState().turn).slice(0, 3).map(brief) : [],
    layers: SWITCHES.filter(([k]) => s.layers[k]).map(([k]) => k),
    quality: s.quality, fps: Math.round(engine.fps), error: s.loadError,
  };
}

/** A small screen has no room for the guide circles and their names; they start switched off. */
export function quietGuides(): void { app().set({ layers: { ...app().layers, equator: false, ecliptic: false, galactic: false } }); }

/** On a phone the keyboard covers the foot of the page, where the panels are: lift them over it. */
function watchKeyboard(): void {
  const v = window.visualViewport;
  if (!v) return;
  const set = () => document.documentElement.style.setProperty('--kb', `${Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop))}px`);
  v.addEventListener('resize', set); v.addEventListener('scroll', set);
}

export function startBridge(): void {
  (window as unknown as Record<string, unknown>).cosmic = {
    do: (name: string, args: Args = {}): unknown => JSON.stringify(ACTIONS[name]?.(args) ?? null),
  };
  watchKeyboard();
  // A line-up or the game started from a panel puts that panel away.
  useLineup.subscribe((s, was) => { if (s.open && !was.open) closeSheets(); });
  useGame.subscribe((s, was) => { if (s.on && !was.on) closeSheets(); });
  window.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); post('search', true); return; }
    const over = e.key === 'Escape' ? panelNow() : null;
    if (!over || over.panel === 'welcome' || over.panel === 'title') return;
    e.stopImmediatePropagation();
    if (['game', 'lineup', 'birthday', 'measure'].includes(over.panel)) closeModes(); else closeSheets();
  }, true);
  // A first catalog at once, so the app's lists do not wait for the pictures; another when they have loaded.
  post('catalog', catalog());
  useImages.subscribe((s, was) => { if (s.images !== was.images) post('catalog', catalog()); });
  let last = '';
  window.setInterval(() => {
    const now = state(), text = JSON.stringify(now);
    if (text !== last) { last = text; post('state', now); }
  }, 200);
  // The loading note is taken away when the first picture has been drawn: that is when the app can lift its own cover.
  const boot = document.getElementById('boot');
  if (!boot || boot.classList.contains('done')) post('ready', true);
  else new MutationObserver((_, o) => { if (boot.classList.contains('done')) { o.disconnect(); post('ready', true); } }).observe(boot, { attributes: true });
}
