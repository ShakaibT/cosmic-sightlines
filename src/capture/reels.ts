/**
 * Reels: recordings that direct themselves. Each is a short list of scenes; a scene sets something up
 * with the same functions the buttons use, may move the camera or the clock while it lasts, and puts a
 * line of words on the picture. The recorder (capture.ts) calls in once per frame. Nothing here is
 * drawn specially for the camera: every frame is the site doing what a visitor could make it do.
 */
import { JULIAN_YEAR_DAYS, R_EARTH_EQ_KM, SECONDS_PER_DAY } from '../core/constants';
import { BODY_BY_ID } from '../ephem/system';
import { MAX_CAMERA_DISTANCE_KM } from '../core/scale';
import { cross, DEG, normalize, type Vec3 } from '../core/vec';
import { engine, exitLook, exitNightSky, focusOn, goToTier, lookFromHere, lookToward, resetView, setFocus, setTime, stepEngine, viewFrom } from '../engine';
import { confirmGuess, gameClick, leaveGame, startDemo, todaysPicture, useGame } from '../game/game';
import { endCompare, selectImage, startCompare, zoomFromHere } from '../images/actions';
import { telescopeInfo, useImages, type SkyImage } from '../images/catalog';
import { overlapping } from '../images/compare';
import { findEclipse } from '../sky/eclipses';
import { ephemerisIsReal, sunMoonAt } from '../ephem/bodies';
import { setMeasure, useMeasure } from '../sky/identify';
import { SURVEYS, type SurveyId } from '../sky/surveys';
import { FEATURED_SYSTEMS } from '../sky/systems';
import { leaveSystem, setCompare, visitSystem } from '../sky/visit';
import { tourLayers, useApp, type LayerKey } from '../state/store';
import { endTour } from '../tours';
import { recordVideo, useCapture, type CaptureOptions, type ReelRun } from './capture';
import { ease } from './credits';

export interface Scene {
  seconds: number;
  /** Words on the picture while the scene lasts. */
  caption?: string;
  /** Run once as the scene begins. */
  enter?: () => void;
  /** Run every frame of the scene, with how far through it is (0 to 1). */
  during?: (u: number) => void;
  /** Real milliseconds to wait at the start for pictures to arrive (frame-by-frame recording only). */
  hold?: number;
  /** The address of a small picture shown in the corner (the daily game's picture to find). */
  inset?: string;
}
export interface Reel {
  id: string;
  title: string;
  /** One line for the menu. */
  blurb: string;
  /** The scenes, worked out when the recording starts (which pictures exist, where the eclipse is); null when it cannot be made now, with the reason. */
  build: () => Scene[] | string | Promise<Scene[] | string>;
}

/** Every reel runs at least this long: over a minute, with room for the end card. */
export const MIN_REEL_SECONDS = 66;
/** A caption stays up no longer than this, however long its scene; the rest of the scene is the picture alone. */
export const CAPTION_SECONDS = 9;
/** Lengthen every scene in proportion until the reel is at least `min` seconds long. Never shortens. */
export function stretched(scenes: Scene[], min = MIN_REEL_SECONDS): Scene[] {
  const total = scenes.reduce((a, s) => a + s.seconds, 0);
  if (!total || total >= min) return scenes;
  const k = min / total;
  return scenes.map((s) => ({ ...s, seconds: Math.round(s.seconds * k * 100) / 100 }));
}
/** Seconds over which a caption fades in and out. */
export const CAPTION_FADE = 0.35;
export const reelSeconds = (scenes: Scene[]): number => scenes.reduce((a, s) => a + s.seconds, 0);
/** Which scene is playing `t` seconds in, and how far through it; the last scene holds at its end. */
export function sceneAt(scenes: Scene[], t: number): { index: number; u: number; into: number } {
  let start = 0;
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i];
    if (t < start + s.seconds || i === scenes.length - 1) return { index: i, u: Math.max(0, Math.min(1, (t - start) / s.seconds)), into: t - start };
    start += s.seconds;
  }
  return { index: 0, u: 0, into: 0 };
}
/** How strongly a scene's caption shows `into` seconds after the scene began: in, held, out. */
export function captionAlpha(into: number, seconds: number): number {
  const shown = Math.min(seconds, CAPTION_SECONDS);
  return Math.max(0, Math.min(1, into / CAPTION_FADE, (shown - into) / CAPTION_FADE));
}
/** A value between `a` and `b` on a logarithmic scale, as distances and fields of view are zoomed. */
export const logBetween = (a: number, b: number, u: number): number => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * u);

// ---- Things scenes do ----

const cam = () => engine.cam;
/** Arrive at once: no glide from wherever the camera was. Used for the first scene and for cuts. */
function cut(): void {
  const c = cam();
  c.dist = c.targetDist; c.fov = c.targetFov; c.blend = [0, 0, 0];
  if (c.lookTarget) { const t = c.lookTarget; c.el = -Math.asin(Math.max(-1, Math.min(1, t[2]))); c.az = Math.atan2(-t[1], -t[0]); c.lookTarget = null; }
}
/** Move the camera's distance from `from` to `to` over the scene, eased, turning by `turn` radians on the way. */
function fly(from: number, to: number, turn = 0): (u: number) => void {
  let az0: number | null = null;
  return (u) => {
    const c = cam();
    if (c.mode !== 'orbit') return;
    az0 ??= c.az;
    c.dist = c.targetDist = logBetween(from, to, ease(u));
    if (turn) { c.lookTarget = null; c.az = az0 + turn * ease(u); }
  };
}
/** Run the clock through `seconds` of simulated time over the scene, starting from where it stood. */
function lapse(seconds: number): (u: number) => void {
  let t0: number | null = null;
  return (u) => { t0 ??= engine.tt; setTime(t0 + (seconds / SECONDS_PER_DAY) * u); };
}
/** Turn the camera through `rad` over the scene, eased, however many frames the scene has. */
function turn(rad: number): (u: number) => void {
  let az0: number | null = null;
  return (u) => { const c = cam(); az0 ??= c.az; c.lookTarget = null; c.az = az0 + rad * ease(u); };
}
/** Widen (or narrow) the field of view by `factor` over the scene, looking out from a point. */
function widen(factor: number): (u: number) => void {
  let f0: number | null = null;
  return (u) => { const c = cam(); if (c.mode !== 'look') return; f0 ??= c.targetFov; c.fov = c.targetFov = Math.min(60, logBetween(f0, f0 * factor, ease(u))); };
}
const both = (...fs: ((u: number) => void)[]) => (u: number) => fs.forEach((f) => f(u));
const layers = (...show: LayerKey[]): void => { const app = useApp.getState(); app.set({ layers: tourLayers(saved?.layers ?? app.layers, show) }); };
const scope = (im: SkyImage): string => telescopeInfo(im.telescope).label;
/** A direction `deg` away from `dir`, toward celestial north where that is possible. */
function offFrom(dir: Vec3, deg: number, turn = 0): Vec3 {
  const east = normalize(cross(Math.abs(dir[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1], dir)), north = cross(dir, east);
  const a = deg * DEG, side: Vec3 = [north[0] * Math.cos(turn) + east[0] * Math.sin(turn), north[1] * Math.cos(turn) + east[1] * Math.sin(turn), north[2] * Math.cos(turn) + east[2] * Math.sin(turn)];
  return normalize([dir[0] * Math.cos(a) + side[0] * Math.sin(a), dir[1] * Math.cos(a) + side[1] * Math.sin(a), dir[2] * Math.cos(a) + side[2] * Math.sin(a)]);
}
/** Earth from the outside, sunlit side, at `km` from its centre, arrived at once. */
function earthFrom(km: number): void {
  exitLook();
  goToTier(1);
  setFocus('earth');
  viewFrom('sunlit');
  cam().targetDist = km;
  cut();
}

// ---- Choosing what to show ----

const mapped = (): SkyImage[] => useImages.getState().images.filter((im) => im.wcs && im.m.tiles && im.m.kind === 'image');
/**
 * The picture best suited to a comparison: one that other telescopes have also photographed, with as
 * many different telescopes as possible, and the partners to show it against (one per telescope).
 */
export function comparisonSet(images: SkyImage[]): { main: SkyImage; others: SkyImage[] } | null {
  let best: { main: SkyImage; others: SkyImage[] } | null = null;
  for (const im of images) {
    const seen = new Set<string>([im.telescope]), others: SkyImage[] = [];
    for (const o of overlapping(im, images)) if (!seen.has(o.telescope)) { seen.add(o.telescope); others.push(o); }
    if (others.length && (!best || others.length > best.others.length)) best = { main: im, others };
  }
  return best;
}

// ---- The reels ----

const KM_CLOSE = R_EARTH_EQ_KM + 2600, KM_HOME = 42_000, KM_MOON = 1_300_000;

/** The one the owner asked for by name: Earth close, Earth far, across to a picture, into it, and the telescopes side by side. */
function telescopesCompared(): Scene[] | string {
  const set = comparisonSet(mapped());
  if (!set) return 'No two telescopes’ pictures of the same sky are loaded yet.';
  const { main, others } = set, pair = others.slice(0, 2);
  const split = (from: number, to: number) => (u: number) => { const c = useImages.getState().compare; if (c) useImages.setState({ compare: { ...c, show: 'split', split: from + (to - from) * ease(u) } }); };
  const scenes: Scene[] = [
    { seconds: 5, caption: 'Earth, lit by the Sun as it is at this moment', enter: () => { layers(); earthFrom(KM_HOME); }, during: fly(KM_HOME, KM_CLOSE, 0.5), hold: 1500 },
    { seconds: 5, caption: 'Pull back: the Moon’s orbit, and the telescopes round Earth', enter: () => layers('orbits'), during: fly(KM_CLOSE, KM_MOON, 0.4) },
    { seconds: 4, caption: `Every telescope picture sits where it was taken on the sky. This is ${main.title}.`, enter: () => { layers('footprints'); cam().targetDist = KM_HOME * 2; selectImage(main.id); } },
    { seconds: 5, caption: `${main.title}, as ${scope(main)} saw it`, enter: () => { layers(); zoomFromHere(main.id); }, hold: 2500 },
  ];
  pair.forEach((o, i) => {
    scenes.push({ seconds: 6, caption: `Left: ${scope(main)}. Right: ${scope(o)}. The same patch of sky.`, enter: () => { startCompare(main.id, o.id); }, during: i % 2 ? split(0.75, 0.25) : split(0.25, 0.75), hold: 2500 });
  });
  scenes.push({ seconds: 4, caption: 'Any two pictures that overlap can be compared like this', enter: () => { endCompare(); zoomFromHere(main.id); }, during: widen(2.2) });
  return scenes;
}

/** Straight out: from just above Earth to the largest scale the model holds. */
function earthToTheEdge(): Scene[] {
  const stops: [number, string, LayerKey[]][] = [
    [KM_MOON * 4, 'Past the Moon to L2, 1.5 million km out, where Webb and Roman keep station', ['orbits']],
    [9e9, 'The planets, each where it is today', ['orbits']],
    [4e14, 'The Sun becomes one star among its neighbours', []],
    [3e18, 'The Milky Way, a hundred thousand light-years across', []],
    [MAX_CAMERA_DISTANCE_KM * 0.5, 'Galaxies by the thousand, out toward the edge of what can be seen', []],
  ];
  const scenes: Scene[] = [{ seconds: 4, caption: 'Start just above Earth', enter: () => { layers(); earthFrom(KM_CLOSE * 1.6); }, during: fly(KM_CLOSE * 1.6, KM_HOME, 0.3), hold: 1500 }];
  let from = KM_HOME;
  for (const [to, caption, show] of stops) {
    const a = from;
    scenes.push({ seconds: 5, caption, enter: () => { layers(...show); }, during: (u) => { const c = cam(); c.dist = c.targetDist = Math.min(MAX_CAMERA_DISTANCE_KM, logBetween(a, to, ease(u))); }, hold: 600 });
    from = to;
  }
  return scenes;
}

/** The telescopes themselves, where they really are. */
async function whereTheyAre(): Promise<Scene[] | string> {
  const ok = (id: string) => engine.system.graph.has(id) && engine.system.status.available[id] !== false;
  // Hubble's orbit arrives a few seconds after the page opens: give it time before going on without it.
  for (let i = 0; i < 40 && !ok('hubble'); i++) await new Promise((r) => setTimeout(r, 250));
  const craft = (['jwst', 'roman'] as const).filter(ok);
  if (!ok('hubble') && !craft.length) return 'The telescopes’ positions are not available at the time shown.';
  const scenes: Scene[] = !ok('hubble') ? [] : [
    { seconds: 6, caption: 'Hubble, 500 km up, circling Earth every 95 minutes', enter: () => { layers('orbits'); focusOn('hubble'); cut(); useApp.getState().set({ playing: false }); }, during: both(lapse(1500), turn(0.8)), hold: 1500 },
    { seconds: 5, caption: 'Its whole orbit fits close round the planet', enter: () => { setFocus('earth'); cam().targetDist = KM_HOME; }, during: lapse(2400) },
  ];
  for (const id of craft) {
    const name = id === 'jwst' ? 'Webb' : 'Roman', first = !scenes.length;
    scenes.push({ seconds: 6, caption: `${name} is four times farther than the Moon, on the far side from the Sun`, enter: () => { layers('orbits', 'trails'); if (first) useApp.getState().set({ playing: false }); focusOn(id); if (first) cut(); }, during: (() => { const t = turn(0.5); return (u: number) => { if (u > 0.35) t((u - 0.35) / 0.65); }; })(), hold: 1000 });
  }
  scenes.push({ seconds: 6, caption: 'Earth, the Moon and L2 together: the positions are the real ones for the date shown', enter: () => { layers('orbits', 'trails'); exitLook(); goToTier(2); }, during: turn(0.6) });
  return scenes;
}

/** The daily game, played through with a picture that is not today's. */
function theGame(): Scene[] | string {
  const today = todaysPicture();
  const pool = useImages.getState().images.filter((im) => im.wcs && im.m.preview && im.m.kind === 'image' && im.id !== today && im.sizeRad > 0.2 * DEG);
  const im = pool.find((x) => x.id === 'hubble-whirlpool') ?? pool[0];
  if (!im) return 'The pictures have not loaded yet.';
  const g1 = offFrom(im.dir, 64, 0.9), g2 = offFrom(im.dir, 17, -2.2);
  const mark = (dir: Vec3) => () => { gameClick(dir); };
  const inset = im.m.preview!.file;
  return [
    { seconds: 5, caption: 'Where in the sky? One telescope picture a day, its name hidden.', enter: () => { startDemo(im.id); cam().targetFov = 80; lookToward(offFrom(im.dir, 95, 0.4)); cut(); }, inset, hold: 1500 },
    { seconds: 4, caption: 'Turn the sky and mark where you think it is', enter: () => lookToward(g1), inset },
    { seconds: 3, caption: 'A miss tells you how far off, and which way to go', enter: () => { mark(g1)(); confirmGuess(); }, inset },
    { seconds: 4, caption: 'Five guesses. Each one can bring you closer.', enter: () => { lookToward(g2); cam().targetFov = 55; }, inset },
    { seconds: 3, caption: 'Closer…', enter: () => { mark(g2)(); confirmGuess(); lookToward(im.dir); cam().targetFov = 30; }, inset },
    { seconds: 6, caption: `Found: ${im.title}, shown where it belongs`, enter: () => { mark(im.dir)(); confirmGuess(); }, hold: 2500 },
    { seconds: 3, caption: 'A new picture every day, the same for everyone' },
  ];
}

/** The next solar eclipse after the time shown: the Moon's shadow crossing Earth. */
function nextEclipse(): Scene[] | string {
  if (!ephemerisIsReal(engine.tt)) return 'The Sun’s and Moon’s positions are not known precisely at the time shown.';
  const found = findEclipse(sunMoonAt, engine.tt, 'solar', 1);
  if (!found || !found.solar || !ephemerisIsReal(found.tt)) return 'No solar eclipse was found in the next two years of the clock.';
  const when = new Date(Date.UTC(2000, 0, 1, 12) + found.tt * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const kind = found.solar.kind === 'total' ? 'total' : found.solar.kind === 'annular' ? 'annular' : 'partial';
  const HOURS = 3 * 3600;
  return [
    { seconds: 4, caption: `The next solar eclipse after the date shown: ${when}`, enter: () => { layers(); useApp.getState().set({ playing: false, frozen: {} }); setTime(found.tt - HOURS / 2 / SECONDS_PER_DAY); engine.system.update(engine.tt); earthFrom(KM_HOME * 1.3); }, hold: 1500 },
    { seconds: 10, caption: `The Moon’s shadow crosses Earth (${kind} eclipse). Three hours pass here.`, during: both(lapse(HOURS), fly(KM_HOME * 1.3, KM_HOME * 0.75)) },
    { seconds: 6, caption: 'Step back: the Moon is in line between Earth and the Sun', enter: () => layers('orbits'), during: fly(KM_HOME * 0.75, KM_MOON * 0.9, 0.5) },
  ];
}

/** The same sky in one kind of light after another. */
function otherLight(): Scene[] {
  const order: SurveyId[] = (['haslam', 'planck', 'wise', 'dss', 'halpha', 'fermi'] as string[]).filter((id): id is SurveyId => id in SURVEYS);
  const pick = order.length >= 3 ? order.slice(0, 6) : (Object.keys(SURVEYS) as SurveyId[]).slice(0, 6);
  // Toward the centre of the Milky Way, where every wavelength has something to show.
  const centre: Vec3 = normalize([-0.0549, -0.8734, -0.4838]);
  const scenes: Scene[] = [];
  pick.forEach((id, i) => {
    const s = SURVEYS[id];
    scenes.push({
      seconds: i === 0 ? 6 : 4.5, hold: 5000,
      caption: `${s.band}: ${s.label} (${s.range})`,
      enter: () => {
        // Stand on the side of Earth that faces the Galaxy's centre, so the planet is behind the camera.
        if (i === 0) { layers(); exitLook(); goToTier(1); setFocus('earth'); lookToward([-centre[0], -centre[1], -centre[2]]); cut(); stepEngine(0); lookFromHere(offFrom(centre, 12, 1.57), 75); cut(); }
        useApp.getState().setSurvey(id);
        lookToward(offFrom(centre, 12 - i * 4.5, 1.57));
      },
    });
  });
  return scenes;
}

/** One turn of the planet: daylight, the terminator and the lights of the night side. */
function dayOnEarth(): Scene[] {
  const DAY = 86_400;
  return [
    { seconds: 8, caption: 'Earth turning through a day, seen from a fixed point in space', enter: () => { layers(); useApp.getState().set({ playing: false, frozen: {} }); earthFrom(KM_HOME * 0.85); }, during: lapse(DAY * 0.6), hold: 1500 },
    { seconds: 6, caption: 'Round to the night side: city lights, where the Sun has set', during: both(lapse(DAY * 0.4), turn(3.6)) },
    { seconds: 5, caption: 'Sunlight and shadow are worked out for the date and time shown', during: both(lapse(DAY * 0.25), fly(KM_HOME * 0.85, KM_HOME * 1.6)) },
  ];
}

/** Close passes of the Moon and three planets, each lit from where the Sun really is. */
function worlds(): Scene[] | string {
  const stops: [string, string, number][] = [
    ['moon', 'The Moon, with the phase it has on the date shown', 0],
    ['mars', 'Mars', 6 * 3600],
    ['jupiter', 'Jupiter turns once in under ten hours. Five hours pass here.', 5 * 3600],
    ['saturn', 'Saturn', 4 * 3600],
  ];
  const there = stops.filter(([id]) => engine.system.graph.has(id) && engine.system.status.available[id] !== false && BODY_BY_ID.get(id)?.radiusKm);
  if (there.length < 2) return 'The planets’ positions are not available at the time shown.';
  return there.map(([id, caption, span], i): Scene => {
    const r = BODY_BY_ID.get(id)!.radiusKm!;
    return {
      seconds: i === 0 ? 6.5 : 5.5, caption, hold: 1500,
      enter: () => { layers(); useApp.getState().set({ playing: false, frozen: {} }); focusOn(id); viewFrom('sunlit'); cam().targetDist = r * 7; cut(); },
      during: both(fly(r * 7, r * 4.2, 0.45), span ? lapse(span) : () => undefined),
    };
  });
}

/** The stars are not fixed: a familiar figure pulled out of shape over a hundred thousand years. */
function starsOnTheMove(): Scene[] {
  // The middle of the Plough (Big Dipper): right ascension 12.4 h, declination +56 degrees.
  const ra = 12.4 * 15 * DEG, dec = 56 * DEG;
  const plough: Vec3 = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
  const YEARS = 100_000, span = YEARS * JULIAN_YEAR_DAYS * SECONDS_PER_DAY;
  return [
    { seconds: 5, caption: 'The Plough (Big Dipper) as it looks today', enter: () => { layers('constellations', 'starNames'); useApp.getState().set({ playing: false }); exitLook(); goToTier(1); setFocus('earth'); cut(); lookFromHere(plough, 34); cut(); }, hold: 1500 },
    { seconds: 9, caption: 'Every star is moving. Run the clock forward 100,000 years…', during: lapse(span) },
    { seconds: 4, caption: '…and the figure has changed shape. Motions measured by Gaia and Hipparcos.' },
    { seconds: 5, caption: 'And back to today', during: lapse(-span) },
  ];
}

/** Another star's planets, going round at their measured periods. */
async function anotherSun(): Promise<Scene[] | string> {
  const host = FEATURED_SYSTEMS[0];
  if (!(await visitSystem(host.host))) return 'The list of planetary systems could not be loaded.';
  const name = host.label ?? host.host;
  return [
    { seconds: 8, caption: `${name}: ${host.why}`, enter: () => { cut(); }, during: turn(0.7), hold: 2000 },
    { seconds: 7, caption: 'Each planet goes round in the time astronomers have measured for it', during: turn(0.6) },
    { seconds: 7, caption: 'With our own planets’ orbits drawn at the same scale', enter: () => setCompare(true) },
  ];
}

/** Into one picture, as far as its detail goes. */
function intoAPicture(): Scene[] | string {
  // The widest picture with deep detail: more to fall into.
  const im = mapped().filter((x) => (x.m.tiles?.width ?? 0) > 8000).sort((a, b) => b.sizeRad - a.sizeRad)[0] ?? mapped()[0];
  if (!im) return 'The pictures have not loaded yet.';
  const wide = Math.min(40, (im.sizeRad / DEG) * 2.4), mid = (im.sizeRad / DEG) * 0.5, deep = Math.max(0.02, (im.sizeRad / DEG) * 0.06);
  const zoomTo = (from: number, to: number) => (u: number) => { const c = cam(); if (c.mode === 'look') c.fov = c.targetFov = logBetween(from, to, ease(u)); };
  return [
    { seconds: 5, caption: `${im.title}, in its place on the sky`, enter: () => { layers(); earthFrom(KM_HOME); zoomFromHere(im.id); cam().targetFov = wide; cut(); }, hold: 3000 },
    { seconds: 7, caption: `Taken by ${scope(im)}. The whole picture is here, not a thumbnail.`, during: zoomTo(wide, mid), hold: 3000 },
    { seconds: 8, caption: 'Keep going: finer pieces of the picture are fetched as you zoom', during: zoomTo(mid, deep), hold: 3000 },
    { seconds: 4, caption: `${Math.round(wide / deep)} times closer than where this began`, hold: 4000 },
  ];
}

export const REELS: Reel[] = [
  { id: 'compared', title: 'One sky, many telescopes', blurb: 'In to Earth, out again, across to a picture, and the telescopes side by side', build: telescopesCompared },
  { id: 'edge', title: 'From Earth to the edge', blurb: 'Straight out, from just above Earth to the largest scale', build: earthToTheEdge },
  { id: 'where', title: 'Where the telescopes are', blurb: 'Hubble in low orbit, Webb and Roman out at L2', build: whereTheyAre },
  { id: 'game', title: 'Where in the sky?', blurb: 'The daily game, played through (never with today’s picture)', build: theGame },
  { id: 'eclipse', title: 'The Moon’s shadow', blurb: 'The next solar eclipse: three hours of the Moon’s shadow crossing Earth', build: nextEclipse },
  { id: 'light', title: 'The sky in other light', blurb: 'The Milky Way’s centre from radio to gamma rays', build: otherLight },
  { id: 'deep', title: 'Into a picture', blurb: 'One telescope picture, from its place on the sky down to its finest detail', build: intoAPicture },
  { id: 'day', title: 'A day on Earth', blurb: 'Twenty-four hours of daylight, dusk and city lights', build: dayOnEarth },
  { id: 'worlds', title: 'Worlds next door', blurb: 'The Moon, Mars, Jupiter and Saturn, lit as they are on the date shown', build: worlds },
  { id: 'stars', title: 'Stars on the move', blurb: 'The Plough pulled out of shape over 100,000 years', build: starsOnTheMove },
  { id: 'system', title: 'Another sun’s planets', blurb: 'A planetary system round another star, beside our own', build: anotherSun },
];

// ---- Running one ----

let saved: { layers: Record<LayerKey, boolean>; survey: SurveyId; playing: boolean; tt: number; frozen: ReturnType<typeof useApp.getState>['frozen']; leftOpen: boolean; rightOpen: boolean } | null = null;

/** Clear away whatever mode the visitor was in, remembering what to put back. */
function clearStage(): void {
  const app = useApp.getState();
  if (app.tour) endTour();
  if (engine.night.on) exitNightSky();
  if (useMeasure.getState().on) setMeasure(false);
  if (useGame.getState().on) leaveGame();
  if (app.focus === 'exo') leaveSystem();
  const now = useApp.getState();
  saved = { layers: now.savedLayers ?? now.layers, survey: now.survey, playing: now.playing, tt: engine.tt, frozen: now.frozen, leftOpen: now.leftOpen, rightOpen: now.rightOpen };
  now.setClearView(false);
  exitLook();
  endCompare();
  selectImage(null);
  useImages.setState({ only: null });
}
/** Put the site back as it was, at the opening view. */
function restore(): void {
  if (!saved) return;
  const s = saved;
  if (useGame.getState().on) leaveGame();
  leaveSystem();
  endCompare();
  useImages.setState({ selected: null });
  exitLook();
  useApp.getState().set({ layers: s.layers, survey: s.survey, playing: s.playing, frozen: s.frozen, leftOpen: s.leftOpen, rightOpen: s.rightOpen });
  setTime(s.tt);
  saved = null;
  resetView();
}

/** The recorder's view of a reel: scenes entered in order as the clip's time passes them. */
export function runOf(reel: Reel, scenes: Scene[], inset: { image: CanvasImageSource; aspect: number } | null, now: () => number = () => performance.now()): ReelRun {
  let entered = -1, holdUntil = 0, ended = false;
  return {
    title: reel.title,
    tick: (t) => {
      const at = sceneAt(scenes, t);
      // A slow frame may step past a short scene: every scene still gets its turn to set things up.
      while (entered < at.index) { entered++; scenes[entered].enter?.(); holdUntil = now() + (scenes[entered].hold ?? 0); }
      scenes[at.index].during?.(at.u);
    },
    holding: () => now() < holdUntil,
    caption: (t) => { const at = sceneAt(scenes, t), s = scenes[at.index]; return s.caption ? { text: s.caption, alpha: captionAlpha(at.into, s.seconds) } : null; },
    inset: (t) => { const at = sceneAt(scenes, t), s = scenes[at.index]; return inset && s.inset ? { ...inset, alpha: 1 } : null; },
    end: () => { if (!ended) { ended = true; restore(); } },
  };
}

function loadPicture(url: string): Promise<{ image: CanvasImageSource; aspect: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ image: img, aspect: img.naturalWidth / Math.max(1, img.naturalHeight) });
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Record a reel with the size, frame rate and music chosen in the Capture menu. Returns a reason when it cannot start. */
export async function recordReel(id: string, quality: Partial<Pick<CaptureOptions, 'size' | 'fps' | 'best'>> = {}): Promise<string | null> {
  const reel = REELS.find((r) => r.id === id), c = useCapture.getState();
  if (!reel || c.recording || c.busy) return null;
  clearStage();
  const built = await reel.build();
  const scenes = typeof built === 'string' ? built : stretched(built);
  if (typeof scenes === 'string') { restore(); useCapture.setState({ note: scenes }); return scenes; }
  // The game's picture to find is drawn in the corner; it is the one picture a reel loads for itself.
  const url = scenes.find((x) => x.inset)?.inset;
  const inset = url ? await loadPicture(url) : null;
  const run = runOf(reel, scenes, inset);
  // Set the first scene before the recorder measures the frame, so the opening frame is already the reel's.
  run.tick(0);
  await recordVideo({ ...quality, seconds: Math.ceil(reelSeconds(scenes)), move: 'still', lapse: 'clock', cards: true, title: '', reel: run });
  // If the recorder refused to start, nothing will call the reel's end.
  const after = useCapture.getState();
  if (!after.recording && !after.busy) run.end();
  return null;
}
