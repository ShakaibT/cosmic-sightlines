/**
 * Reels: recordings that direct themselves. Each is a list of scenes; a scene sets something up with the
 * same functions the buttons use, moves the camera or the clock while it lasts, and puts a line of words
 * on the picture. The recorder (capture.ts) calls in once per frame. Nothing here is drawn specially for
 * the camera: every frame is the site doing what a visitor could make it do.
 *
 * A reel is meant to hold the eye for over a minute, so it is made of many short shots (five to ten
 * seconds), and the camera is moving in every one of them: flying in or out, swinging round, panning to
 * the next thing. A reel is never padded by playing its scenes slowly.
 */
import { closeLineup, openLineup, setWalk } from '../sky/lineup';
import { compareWords, LADDER, ordered, sizeLine } from '../sky/sizes';
import { JULIAN_YEAR_DAYS, R_EARTH_EQ_KM, SECONDS_PER_DAY } from '../core/constants';
import { MAX_CAMERA_DISTANCE_KM, TIERS, ZOOM_LEVELS } from '../core/scale';
import { cross, DEG, normalize, type Vec3 } from '../core/vec';
import { engine, exitLook, exitNightSky, focusOn, goToLevel, goToTier, lookFromHere, resetView, setFocus, setTime, stepEngine, viewFrom } from '../engine';
import { ephemerisIsReal, sunMoonAt } from '../ephem/bodies';
import { BODY_BY_ID } from '../ephem/system';
import { confirmGuess, gameClick, leaveGame, startDemo, todaysPicture, useGame } from '../game/game';
import { clearOfFocus, endCompare, selectImage, startCompare, zoomFromHere } from '../images/actions';
import { telescopeInfo, useImages, type SkyImage } from '../images/catalog';
import { overlapping, overlaps } from '../images/compare';
import { findEclipse } from '../sky/eclipses';
import { setMeasure, useMeasure } from '../sky/identify';
import { SURVEYS, type SurveyId } from '../sky/surveys';
import { FEATURED_SYSTEMS } from '../sky/systems';
import { leaveSystem, openSystem, setCompare, visitSystem } from '../sky/visit';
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
  /** The scenes, worked out when the recording starts (which pictures exist, where the eclipse is); a string when it cannot be made now, giving the reason. */
  build: () => Scene[] | string | Promise<Scene[] | string>;
}

/** Every reel runs at least this long: over a minute, with room for the end card. */
export const MIN_REEL_SECONDS = 66;
/** A caption stays up no longer than this, however long its scene; the rest of the scene is the picture alone. */
export const CAPTION_SECONDS = 9;
/**
 * A last resort, not the way a reel gets its length: if something a reel shows is missing today (a
 * telescope with no position, one picture where two were expected) and it comes up short, its scenes are
 * lengthened in proportion to reach `min`. Never shortens.
 */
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
/** The direction a share `t` of the way along the great circle from `a` to `b` (unit vectors). */
export function between(a: Vec3, b: Vec3, t: number): Vec3 {
  const cosA = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])), angle = Math.acos(cosA);
  if (angle < 1e-6) return b;
  // Dead opposite: any great circle will do, so go by way of a direction square to both.
  if (Math.PI - angle < 1e-4) { const mid = normalize(cross(a, Math.abs(a[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])); return t < 0.5 ? between(a, mid, t * 2) : between(mid, b, t * 2 - 1); }
  const s = Math.sin(angle), ka = Math.sin((1 - t) * angle) / s, kb = Math.sin(t * angle) / s;
  return normalize([a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb]);
}

// ---- Camera moves: each returns what to do every frame of a scene ----

type Move = (u: number) => void;
const cam = () => engine.cam;
/** Where the middle of the screen is looking. */
const looking = (): Vec3 => { const c = cam(), ce = Math.cos(c.el); return [-ce * Math.cos(c.az), -ce * Math.sin(c.az), -Math.sin(c.el)]; };
/** Point the middle of the screen along `v`, at once. */
function aim(v: Vec3): void {
  const c = cam();
  c.lookTarget = null;
  c.el = Math.max(-1.553, Math.min(1.553, -Math.asin(Math.max(-1, Math.min(1, v[2])))));
  c.az = Math.atan2(-v[1], -v[0]);
}
/** Arrive at once: no glide from wherever the camera was. Used for cuts between shots. */
function cut(): void {
  const c = cam();
  c.dist = c.targetDist; c.fov = c.targetFov; c.blend = [0, 0, 0];
  if (c.lookTarget) aim(c.lookTarget);
}
const both = (...fs: Move[]): Move => (u) => fs.forEach((f) => f(u));
/** Hold a move back until a share `from` of the scene has passed (while the site's own glide to a new subject finishes). */
const after = (from: number, f: Move): Move => (u) => { if (u >= from) f((u - from) / (1 - from)); };
/** Fly the camera's distance from where it is to `to` km over the scene (circling a body). */
function flyTo(to: number): Move {
  let from: number | null = null;
  return (u) => { const c = cam(); if (c.mode !== 'orbit') return; from ??= c.dist; c.dist = c.targetDist = Math.min(MAX_CAMERA_DISTANCE_KM, logBetween(from, to, ease(u))); };
}
/** Fly from `from` km to `to` km over the scene. */
const fly = (from: number, to: number): Move => (u) => { const c = cam(); if (c.mode === 'orbit') c.dist = c.targetDist = Math.min(MAX_CAMERA_DISTANCE_KM, logBetween(from, to, ease(u))); };
/** Swing the camera through `rad` round what it is circling (or pan by that much when looking out), and up or down by `lift`. */
function turn(rad: number, lift = 0): Move {
  let az0: number | null = null, el0 = 0;
  return (u) => { const c = cam(); if (az0 === null) { az0 = c.az; el0 = c.el; } c.lookTarget = null; c.az = az0 + rad * ease(u); c.el = Math.max(-1.5, Math.min(1.5, el0 + lift * ease(u))); };
}
/** Pan so that the middle of the screen ends on a direction, along the shortest way round. */
function panTo(to: Vec3 | (() => Vec3)): Move {
  let from: Vec3 | null = null, end: Vec3 | null = null;
  return (u) => { from ??= looking(); end ??= normalize(typeof to === 'function' ? to() : to); aim(between(from, end, ease(u))); };
}
/** Narrow or widen the field of view to `to` degrees (looking out from a point). */
function zoomTo(to: number): Move {
  let from: number | null = null;
  return (u) => { const c = cam(); if (c.mode !== 'look') return; from ??= c.fov; c.fov = c.targetFov = logBetween(from, Math.max(0.02, Math.min(100, to)), ease(u)); };
}
/** Fly to `factor` times the present distance over the scene. */
function flyBy(factor: number): Move {
  let from: number | null = null;
  return (u) => { const c = cam(); if (c.mode !== 'orbit') return; from ??= c.dist; c.dist = c.targetDist = Math.min(MAX_CAMERA_DISTANCE_KM, logBetween(from, from * factor, ease(u))); };
}
/** Run the clock through `seconds` of simulated time over the scene, starting from where it stood. */
function lapse(seconds: number): Move {
  let t0: number | null = null;
  return (u) => { t0 ??= engine.tt; setTime(t0 + (seconds / SECONDS_PER_DAY) * u); };
}

// ---- Things scenes set up ----

const app = () => useApp.getState();
const layers = (...show: LayerKey[]): void => { app().set({ layers: tourLayers(saved?.layers ?? app().layers, show) }); };
const stopClock = (): void => app().set({ playing: false, frozen: {} });
const scope = (im: SkyImage): string => telescopeInfo(im.telescope).label;
const sizeDeg = (im: SkyImage): number => im.sizeRad / DEG;
const there = (id: string): boolean => engine.system.graph.has(id) && engine.system.status.available[id] !== false;
/** A direction from right ascension (hours) and declination (degrees). */
const sky = (raHours: number, decDeg: number): Vec3 => { const ra = raHours * 15 * DEG, dec = decDeg * DEG; return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)]; };
/** A direction `deg` away from `dir`; `round` turns the offset about `dir` (0 is toward celestial north). */
function offFrom(dir: Vec3, deg: number, round = 0): Vec3 {
  const east = normalize(cross(Math.abs(dir[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1], dir)), north = cross(dir, east);
  const a = deg * DEG, side: Vec3 = [north[0] * Math.cos(round) + east[0] * Math.sin(round), north[1] * Math.cos(round) + east[1] * Math.sin(round), north[2] * Math.cos(round) + east[2] * Math.sin(round)];
  return normalize([dir[0] * Math.cos(a) + side[0] * Math.sin(a), dir[1] * Math.cos(a) + side[1] * Math.sin(a), dir[2] * Math.cos(a) + side[2] * Math.sin(a)]);
}
/** Cut to Earth from the outside, sunlit side, `km` from its centre. */
function earthFrom(km: number, side: 'sunlit' | 'night' | 'above' = 'sunlit'): void {
  exitLook();
  goToTier(1);
  setFocus('earth');
  viewFrom(side);
  cam().targetDist = km;
  cut();
}
/** Cut to a body with a size, on its sunlit side, `radii` of its own radius away. */
function arrive(id: string, radii: number): void {
  exitLook();
  focusOn(id);
  viewFrom('sunlit');
  cam().targetDist = (BODY_BY_ID.get(id)?.radiusKm ?? 1000) * radii;
  cut();
}
/** Cut to a spacecraft, lit three-quarters on (as the site arrives at one), `lengths` of its own length away. */
function arriveCraft(id: string, lengths: number): void {
  exitLook();
  focusOn(id);
  cam().targetDist = (BODY_BY_ID.get(id)?.sizeKm ?? 0.01) * lengths;
  cut();
}
/** Step out of the view round a body and look out at the sky from where the camera is, facing `dir`. */
function lookOut(dir: Vec3, fovDeg: number): void {
  // From far enough off that Earth is a dot and not a disc drifting through every pan.
  cam().targetDist = 4e6;
  cut();
  stepEngine(0);
  lookFromHere(dir, fovDeg);
  cut();
}

const KM_CLOSE = R_EARTH_EQ_KM + 2600, KM_HOME = 42_000, KM_MOON = 1_300_000;

/** The two shots most reels open on: low over Earth, then away from it. */
function launch(first: string, second: string, out = KM_HOME * 2.2): Scene[] {
  return [
    { seconds: 5, caption: first, enter: () => { layers(); stopClock(); earthFrom(KM_CLOSE * 1.15); }, during: both(fly(KM_CLOSE * 1.15, KM_HOME * 0.8), turn(0.7)), hold: 1500 },
    { seconds: 5, caption: second, enter: () => layers('orbits'), during: both(flyTo(out), turn(0.5, 0.15)) },
  ];
}
/** From circling Earth: swing to a picture with the outlines on, then look out and close in until it fills the view. */
function goToPicture(im: SkyImage, swing: string, close: string): Scene[] {
  return [
    { seconds: 5, caption: swing, enter: () => { layers('footprints'); useImages.setState({ selected: im.id, exposureIndex: 0, only: null }); }, during: both(panTo(() => clearOfFocus(im.dir)), flyTo(KM_HOME * 2)) },
    { seconds: 6, caption: close, enter: () => { layers(); zoomFromHere(im.id); }, during: both(panTo(im.dir), zoomTo(sizeDeg(im) * 1.9)), hold: 2500 },
  ];
}
/** Already looking out: pull wide, sweep across the sky to another picture, and close in on it. */
function acrossTo(im: SkyImage, sweep: string, close: string): Scene[] {
  return [
    { seconds: 6, caption: sweep, enter: () => { endCompare(); layers('footprints'); useImages.setState({ selected: im.id, exposureIndex: 0, only: null }); }, during: both(zoomTo(55), after(0.15, panTo(im.dir))) },
    { seconds: 5, caption: close, enter: () => layers(), during: both(panTo(im.dir), zoomTo(sizeDeg(im) * 1.9)), hold: 2500 },
  ];
}

// ---- Choosing what to show ----

const mapped = (): SkyImage[] => useImages.getState().images.filter((im) => im.wcs && im.m.tiles && im.m.kind === 'image');
/**
 * Pictures suited to a comparison, best first: each is one that other telescopes have also photographed,
 * with the partners to show it against (one per telescope). No two sets share a patch of sky.
 */
export function comparisonSets(images: SkyImage[]): { main: SkyImage; others: SkyImage[] }[] {
  const all: { main: SkyImage; others: SkyImage[] }[] = [];
  for (const im of images) {
    const seen = new Set<string>([im.telescope]), others: SkyImage[] = [];
    for (const o of overlapping(im, images)) if (!seen.has(o.telescope)) { seen.add(o.telescope); others.push(o); }
    if (others.length) all.push({ main: im, others });
  }
  all.sort((a, b) => b.others.length - a.others.length);
  const out: typeof all = [];
  for (const s of all) if (!out.some((t) => t.main.id === s.main.id || overlaps(t.main, s.main) || t.others.some((o) => o.id === s.main.id))) out.push(s);
  return out;
}
export const comparisonSet = (images: SkyImage[]): { main: SkyImage; others: SkyImage[] } | null => comparisonSets(images)[0] ?? null;

// ---- The reels ----

/** Earth close, Earth far, across to a picture, into it, and the telescopes side by side; then the same again somewhere else on the sky. */
function telescopesCompared(): Scene[] | string {
  const sets = comparisonSets(mapped());
  if (!sets.length) return 'No two telescopes’ pictures of the same sky are loaded yet.';
  const split = (from: number, to: number): Move => (u) => { const c = useImages.getState().compare; if (c) useImages.setState({ compare: { ...c, show: 'split', split: from + (to - from) * ease(u) } }); };
  const flip: Move = (u) => { const c = useImages.getState().compare; if (c) useImages.setState({ compare: { ...c, show: Math.floor(u * 6) % 2 ? 'b' : 'a' } }); };
  const versus = (main: SkyImage, others: SkyImage[]): Scene[] => {
    const small = (o: SkyImage) => (main.sizeRad <= o.sizeRad ? main : o);
    const out: Scene[] = [];
    others.slice(0, 2).forEach((o, i) => {
      const s = small(o), d = sizeDeg(s);
      out.push({ seconds: 6, caption: `Left: ${scope(main)}. Right: ${scope(o)}. The same patch of sky.`, enter: () => { startCompare(main.id, o.id); }, during: both(i ? split(0.8, 0.2) : split(0.2, 0.8), panTo(s.dir), zoomTo(d * 1.5)), hold: 2500 });
      out.push({ seconds: 5, caption: i ? 'Closer: what one telescope shows that the other cannot' : 'Each sees a different kind of light', during: both(i ? split(0.2, 0.65) : split(0.8, 0.35), panTo(offFrom(s.dir, d * 0.16, 1 + i * 2)), zoomTo(d * 0.6)) });
    });
    out.push({ seconds: 4, caption: 'Or flip between the two', during: both(flip, zoomTo(sizeDeg(small(others[0])) * 1.2)) });
    return out;
  };
  const [a, b] = sets;
  const scenes: Scene[] = [
    ...launch('Earth, lit by the Sun as it is at this moment', 'Pull back. Every telescope picture has a place on the sky.'),
    ...goToPicture(a.main, `Swing round to the ${a.main.title}`, `${a.main.title}, as ${scope(a.main)} saw it`),
    ...versus(a.main, a.others),
  ];
  if (b) scenes.push(...acrossTo(b.main, `Across the sky to the ${b.main.title}`, `${b.main.title}, from ${scope(b.main)}`), ...versus(b.main, b.others.slice(0, 1)));
  const all = mapped(), n = all.length, scopes = new Set(all.map((x) => x.telescope)).size;
  scenes.push({ seconds: 7, caption: `${n} pictures from ${scopes} telescopes, each where it was taken. Any two that overlap can be compared.`, enter: () => { endCompare(); layers('footprints'); }, during: both(zoomTo(85), turn(0.9, 0.2)) });
  return scenes;
}

/** Straight out, by way of the Moon and two planets, to the largest scale the model holds. */
function earthToTheEdge(): Scene[] {
  const AU = 149_597_870.7;
  const scenes: Scene[] = [
    { seconds: 5, caption: 'Start low over Earth', enter: () => { layers(); stopClock(); earthFrom(KM_CLOSE * 1.1); }, during: both(fly(KM_CLOSE * 1.1, KM_HOME), turn(0.8)), hold: 1500 },
  ];
  if (there('moon')) scenes.push({ seconds: 5, caption: 'Past the Moon, 384,000 km out', enter: () => arrive('moon', 9), during: both(fly(R_MOON * 9, R_MOON * 3.4), turn(1.1)), hold: 1000 });
  scenes.push({ seconds: 6, caption: 'On to L2, 1.5 million km from Earth, where Webb, Roman and Euclid keep station', enter: () => { layers('orbits', 'trails'); earthFrom(KM_MOON); }, during: both(fly(KM_MOON, 5.5e6), turn(0.9, 0.2)) });
  scenes.push({ seconds: 6, caption: 'The Sun and the inner planets', enter: () => { layers('orbits'); exitLook(); setFocus('sun'); cam().targetDist = 0.5 * AU; cut(); }, during: both(fly(0.5 * AU, 3.6 * AU), turn(1.0, 0.35)) });
  for (const [id, caption] of [['jupiter', 'Jupiter, five times farther from the Sun than Earth'], ['saturn', 'Saturn, ten times farther']] as const) {
    const r = BODY_BY_ID.get(id)?.radiusKm;
    if (there(id) && r) scenes.push({ seconds: 5, caption, enter: () => { layers(); arrive(id, 10); }, during: both(fly(r * 10, r * 4), turn(1.0)), hold: 1000 });
  }
  scenes.push({ seconds: 6, caption: 'All the planets, each where it is today', enter: () => { layers('orbits'); exitLook(); setFocus('sun'); cam().targetDist = 12 * AU; cut(); }, during: both(fly(12 * AU, 90 * AU), turn(0.9, 0.3)) });
  scenes.push({ seconds: 7, caption: 'The Sun becomes one star among its neighbours', enter: () => layers(), during: both(flyTo(TIERS[3].homeDistanceKm * 1.4), turn(1.2, -0.2)), hold: 600 });
  scenes.push({ seconds: 8, caption: 'The Milky Way, a hundred thousand light-years across', enter: () => { goToTier(5); cut(); cam().dist = cam().targetDist = TIERS[4].homeDistanceKm * 0.42; }, during: both(flyTo(TIERS[4].homeDistanceKm * 1.15), turn(1.4, 0.2)), hold: 600 });
  const last = ZOOM_LEVELS.length;
  const far: [number, string][] = [[6, 'The Local Group: Andromeda and the galaxies round us'], [7, 'Superclusters: galaxies by the thousand'], [last, 'The edge of what can be seen: the afterglow of the Big Bang']];
  for (const [level, caption] of far) {
    const z = ZOOM_LEVELS[level - 1];
    if (z) scenes.push({ seconds: level === last ? 8 : 6, caption, enter: () => { if (level === last) goToLevel(last); }, during: both(flyTo(Math.min(MAX_CAMERA_DISTANCE_KM, z.distanceKm)), turn(0.8, level === last ? -0.3 : 0.15)), hold: 600 });
  }
  return scenes;
}
const R_MOON = BODY_BY_ID.get('moon')?.radiusKm ?? 1737.4;

/** The telescopes themselves, one after another, where they really are. */
async function whereTheyAre(): Promise<Scene[] | string> {
  // Hubble's orbit arrives a few seconds after the page opens: give it time before going on without it.
  for (let i = 0; i < 40 && !there('hubble'); i++) await new Promise((r) => setTimeout(r, 250));
  const size = (id: string) => BODY_BY_ID.get(id)?.sizeKm ?? 0.01;
  const close = (id: string, seconds: number, caption: string, span = 0, show: LayerKey[] = ['orbits']): Scene => ({
    seconds, caption, hold: 1200,
    enter: () => { layers(...show); stopClock(); arriveCraft(id, 5.5); },
    during: both(fly(size(id) * 5.5, size(id) * 2.6), turn(1.3, 0.2), span ? lapse(span) : () => undefined),
  });
  const scenes: Scene[] = [];
  if (there('hubble')) scenes.push(
    close('hubble', 7, 'Hubble, 500 km up, circling Earth every 95 minutes', 900),
    { seconds: 6, caption: 'Pull away: its whole orbit hugs the planet', enter: () => { setFocus('earth'); cam().blend = [0, 0, 0]; cam().dist = cam().targetDist = R_EARTH_EQ_KM + 900; }, during: both(fly(R_EARTH_EQ_KM + 900, KM_HOME * 0.7), turn(1.0, 0.3), lapse(2700)) },
  );
  if (there('iss')) scenes.push(close('iss', 6, 'The International Space Station shares that neighbourhood, 400 km up', 600));
  if (there('chandra')) scenes.push(
    close('chandra', 6, 'Chandra, the X-ray telescope, swings far out on a long ellipse'),
    { seconds: 6, caption: 'Its orbit reaches a third of the way to the Moon', enter: () => { layers('orbits', 'trails'); setFocus('earth'); cam().blend = [0, 0, 0]; cam().dist = cam().targetDist = KM_HOME; }, during: both(fly(KM_HOME, 420_000), turn(0.9, 0.25), lapse(1.5 * 86_400)) },
  );
  if (there('tess')) scenes.push(close('tess', 5, 'TESS, hunting planets from an orbit in step with the Moon'));
  scenes.push({ seconds: 7, caption: 'Now out past the Moon, four times farther, to L2', enter: () => { layers('orbits', 'trails'); earthFrom(420_000); }, during: both(fly(420_000, 3.2e6), turn(0.8, 0.2)) });
  for (const [id, caption] of [['jwst', 'Webb, behind its sunshield, always facing away from the Sun'], ['roman', 'Roman, the newest: a field of view a hundred times Hubble’s'], ['euclid', 'Euclid, mapping the dark universe from the same region']] as const)
    if (there(id)) scenes.push(close(id, 6, caption, 0, ['orbits', 'trails']));
  scenes.push({ seconds: 8, caption: 'Six months at L2: each telescope loops slowly round a point in empty space', enter: () => { layers('orbits', 'trails', 'haloFrame'); exitLook(); setFocus(there('sel2') ? 'sel2' : 'earth'); cam().targetDist = 2.2e6; cut(); }, during: both(fly(2.2e6, 3.4e6), turn(1.4, 0.3), lapse(182 * 86_400)) });
  scenes.push({ seconds: 6, caption: 'Earth, the Moon and L2 together. Every position is the real one for the date shown.', enter: () => { layers('orbits', 'trails'); earthFrom(3.4e6); }, during: both(fly(3.4e6, 6.5e6), turn(1.0, 0.25)) });
  if (!scenes.length) return 'The telescopes’ positions are not available at the time shown.';
  return scenes;
}

/** The daily game, played through twice with pictures that are not today's. */
function theGame(): Scene[] | string {
  const today = todaysPicture();
  const pool = useImages.getState().images.filter((im) => im.wcs && im.m.preview && im.m.kind === 'image' && im.id !== today && im.sizeRad > 0.2 * DEG);
  const im = pool[0];
  if (!im) return 'The pictures have not loaded yet.';
  const second = pool.find((x) => x.telescope !== im.telescope && Math.acos(Math.max(-1, Math.min(1, x.dir[0] * im.dir[0] + x.dir[1] * im.dir[1] + x.dir[2] * im.dir[2]))) > 40 * DEG);
  const inset = im.m.preview!.file;
  const g1 = offFrom(im.dir, 72, 0.9), g2 = offFrom(im.dir, 31, -2.2), g3 = offFrom(im.dir, 9, 1.4);
  const guess = (dir: Vec3) => () => { gameClick(dir); confirmGuess(); };
  const scenes: Scene[] = [
    { seconds: 6, caption: 'Where in the sky? One telescope picture a day, its name hidden.', enter: () => { startDemo(im.id); cam().targetFov = 85; aim(offFrom(im.dir, 110, 0.4)); cut(); }, during: both(turn(0.9, 0.2), zoomTo(70)), inset, hold: 1500 },
    { seconds: 5, caption: 'Turn the sky and mark where you think it is', during: both(panTo(g1), zoomTo(60)), inset },
    { seconds: 4, caption: 'A miss tells you how far off, and which way to go', enter: guess(g1), during: both(zoomTo(75), turn(0.12)), inset },
    { seconds: 5, caption: 'Follow the direction', during: both(panTo(g2), zoomTo(50)), inset },
    { seconds: 4, caption: 'Closer. Three guesses left.', enter: guess(g2), during: both(zoomTo(62), turn(-0.1)), inset },
    { seconds: 5, caption: 'The constellations are your map', during: both(panTo(g3), zoomTo(32)), inset },
    { seconds: 4, caption: 'Nearly there', enter: guess(g3), during: both(zoomTo(24), panTo(offFrom(im.dir, 4, 1.4))), inset },
    { seconds: 6, caption: `Found: the ${im.title}, shown where it belongs`, enter: guess(im.dir), during: after(0.35, both(panTo(im.dir), zoomTo(sizeDeg(im) * 1.6))), hold: 2500 },
    { seconds: 5, caption: `It is ${scope(im)}’s picture, and you can go straight into it`, during: both(panTo(offFrom(im.dir, sizeDeg(im) * 0.18, 2)), zoomTo(sizeDeg(im) * 0.55)), hold: 1500 },
  ];
  if (second) {
    const inset2 = second.m.preview!.file, h1 = offFrom(second.dir, 24, 2.6);
    scenes.push(
      { seconds: 6, caption: 'Tomorrow, another picture, somewhere else on the sky', enter: () => { startDemo(second.id); cam().targetFov = 80; }, during: both(panTo(offFrom(second.dir, 70, -1)), zoomTo(72)), inset: inset2, hold: 1500 },
      { seconds: 5, caption: 'Everyone in the world gets the same one', during: both(panTo(h1), zoomTo(48)), inset: inset2 },
      { seconds: 4, caption: 'One guess…', enter: guess(h1), during: both(panTo(offFrom(second.dir, 6, 2.6)), zoomTo(26)), inset: inset2 },
      { seconds: 6, caption: `…and the second finds it: the ${second.title}`, enter: guess(second.dir), during: after(0.35, both(panTo(second.dir), zoomTo(sizeDeg(second) * 1.5))), hold: 2500 },
    );
  }
  scenes.push({ seconds: 5, caption: 'A new picture every day. How few guesses will you need?', during: both(zoomTo(60), turn(0.5, 0.1)) });
  return scenes;
}

/** The next solar eclipse and the next lunar eclipse after the time shown, each seen from more than one place. */
function eclipses(): Scene[] | string {
  if (!ephemerisIsReal(engine.tt)) return 'The Sun’s and Moon’s positions are not known precisely at the time shown.';
  const solar = findEclipse(sunMoonAt, engine.tt, 'solar', 1), lunar = findEclipse(sunMoonAt, engine.tt, 'lunar', 1);
  if (!solar?.solar || !ephemerisIsReal(solar.tt)) return 'No solar eclipse was found in the next two years of the clock.';
  const date = (tt: number) => new Date(Date.UTC(2000, 0, 1, 12) + tt * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const H = 3600, at = (tt: number) => { stopClock(); setTime(tt); engine.system.update(engine.tt); };
  const scenes: Scene[] = [
    { seconds: 5, caption: `The next solar eclipse after the date shown: ${date(solar.tt)}`, enter: () => { layers(); at(solar.tt - 1.6 * H / 24); earthFrom(KM_HOME * 2.4); }, during: both(fly(KM_HOME * 2.4, KM_HOME * 1.1), turn(0.5)), hold: 1500 },
    { seconds: 9, caption: `The Moon’s shadow crosses Earth (${solar.solar.kind} eclipse). Two and a half hours pass.`, during: both(lapse(2.5 * H), flyTo(KM_HOME * 0.62), turn(-0.5, 0.25)) },
    { seconds: 7, caption: 'Swing round: the dark spot is where the Sun is hidden', during: both(lapse(0.6 * H), turn(1.1, -0.3), flyTo(KM_HOME * 0.9)) },
    { seconds: 7, caption: 'From beyond the Moon, looking back along its shadow to Earth', enter: () => { at(solar.tt); arrive('moon', 14); }, during: both(fly(R_MOON * 14, R_MOON * 5), turn(0.35, 0.1), lapse(0.5 * H)), hold: 1000 },
    { seconds: 6, caption: 'Sun, Moon and Earth in one line', enter: () => { layers('orbits'); earthFrom(KM_HOME * 3); }, during: both(fly(KM_HOME * 3, KM_MOON * 1.1), turn(0.9, 0.3)) },
  ];
  if (lunar?.lunar && ephemerisIsReal(lunar.tt)) scenes.push(
    { seconds: 6, caption: `Then the other way round. The next lunar eclipse: ${date(lunar.tt)}`, enter: () => { layers('orbits'); at(lunar.tt - 2 * H / 24); earthFrom(KM_MOON * 1.1, 'night'); }, during: both(fly(KM_MOON * 1.1, KM_HOME * 3), turn(0.8, 0.2)), hold: 1000 },
    { seconds: 10, caption: `The Moon slides into Earth’s shadow (${lunar.lunar.kind} eclipse). Four hours pass.`, enter: () => { layers(); arrive('moon', 6.5); }, during: both(lapse(4 * H), fly(R_MOON * 6.5, R_MOON * 3.6), turn(0.7)), hold: 1000 },
    { seconds: 6, caption: 'Pull back: Earth is between the Moon and the Sun', enter: () => layers('orbits'), during: both(flyTo(R_MOON * 60), turn(1.2, 0.3)) },
  );
  scenes.push(
    { seconds: 9, caption: 'Most months there is no eclipse. One month of the Moon’s phases:', enter: () => { layers(); arrive('moon', 5); }, during: both(lapse(29.53 * 86_400), turn(0.5), fly(R_MOON * 5, R_MOON * 4)), hold: 1000 },
    { seconds: 6, caption: 'The shadows are worked out from where the Sun, Earth and Moon really are', enter: () => { layers('orbits'); earthFrom(KM_MOON * 1.2); }, during: both(fly(KM_MOON * 1.2, KM_HOME * 1.5), turn(1.0, 0.2), lapse(86_400)) },
  );
  return scenes;
}

/** Once round the whole Milky Way, changing the kind of light at every landmark. */
function otherLight(): Scene[] {
  const order = (['haslam', 'planck', 'iris', 'wise', 'twomass', 'dss', 'halpha', 'fermi'] as string[]).filter((id): id is SurveyId => id in SURVEYS);
  // Landmarks along the band of the Milky Way, in order round the sky, ending back at its centre.
  const centre = sky(17.76, -29);
  const stops: [Vec3, string][] = [[sky(19.4, 6), 'Aquila'], [sky(20.6, 42), 'Cygnus'], [sky(1.0, 60), 'Cassiopeia'], [sky(4.8, 38), 'Perseus and Auriga'], [sky(5.6, -3), 'Orion'], [sky(9.4, -48), 'Vela'], [sky(11.6, -62), 'Carina and the Southern Cross'], [centre, 'the centre of the Galaxy']];
  const scenes: Scene[] = [
    ...launch('From Earth, the Milky Way is a band of light round the whole sky', 'Follow it once round, in eight kinds of light', KM_HOME * 1.6),
    { seconds: 6, caption: 'Start at the centre of the Galaxy, in the light our eyes see', enter: () => { layers(); app().setSurvey('dss'); aim(negate(centre)); cut(); lookOut(offFrom(centre, 55, 1), 50); }, during: both(panTo(centre), zoomTo(80)), hold: 3000 },
  ];
  order.forEach((id, i) => {
    const s = SURVEYS[id], [dir, name] = stops[i % stops.length];
    scenes.push({ seconds: 6.5, hold: 3500, caption: `${s.band}: ${s.label} (${s.range}). Toward ${name}.`, enter: () => app().setSurvey(id), during: both(panTo(dir), zoomTo(i % 2 ? 62 : 84)) });
  });
  // The same view in every kind of light, one after another.
  order.forEach((id, i) => scenes.push({ seconds: 1.4, hold: 6000, caption: i === 0 ? 'The same view, from radio waves to gamma rays' : `${SURVEYS[id].band}`, enter: () => app().setSurvey(id), during: zoomTo(84 - i * 3.5) }));
  return scenes;
}
const negate = (v: Vec3): Vec3 => [-v[0], -v[1], -v[2]];

/** Out from Earth, across to a picture, and down into three corners of it; then across the sky and into another. */
function intoAPicture(): Scene[] | string {
  const deepOnes = mapped().filter((x) => (x.m.tiles?.width ?? 0) > 8000).sort((a, b) => b.sizeRad - a.sizeRad);
  const im = deepOnes[0] ?? mapped()[0];
  if (!im) return 'The pictures have not loaded yet.';
  const other = deepOnes.find((x) => x.telescope !== im.telescope && !overlaps(x, im)) ?? mapped().find((x) => x.telescope !== im.telescope && !overlaps(x, im));
  const d = sizeDeg(im), deep = Math.max(0.03, d * 0.07);
  const scenes: Scene[] = [
    ...launch('Every picture on this site hangs where the telescope pointed', 'Leave Earth and find one'),
    ...goToPicture(im, `Out there: the ${im.title}`, `${scope(im)}’s picture, whole, in its place among the stars`),
    { seconds: 7, caption: 'Now go in. The picture sharpens as you fall into it.', during: both(panTo(offFrom(im.dir, d * 0.22, 0.6)), zoomTo(deep * 1.6)), hold: 2500 },
    { seconds: 6, caption: 'Glide across at this depth', during: both(panTo(offFrom(im.dir, d * 0.2, 3.4)), zoomTo(deep * 1.2)), hold: 2500 },
    { seconds: 5, caption: `Deeper still: ${Math.round((d * 1.9) / deep)} times closer than the whole picture`, during: both(panTo(offFrom(im.dir, d * 0.17, 3.9)), zoomTo(deep)), hold: 2500 },
    { seconds: 5, caption: 'And all the way back out', during: both(panTo(im.dir), zoomTo(d * 2.4)), hold: 1500 },
  ];
  if (other) {
    const e = sizeDeg(other);
    scenes.push(
      ...acrossTo(other, `Across the sky to the ${other.title}`, `${scope(other)} took this one`),
      { seconds: 7, caption: 'In again, to the heart of it', during: both(panTo(offFrom(other.dir, e * 0.12, 1.2)), zoomTo(Math.max(0.03, e * 0.1))), hold: 2500 },
      { seconds: 5, caption: 'Every picture here can be explored like this', during: both(panTo(offFrom(other.dir, e * 0.2, 4)), zoomTo(Math.max(0.04, e * 0.16))), hold: 2000 },
    );
  }
  scenes.push({ seconds: 6, caption: 'Back to the whole sky, and the next one', enter: () => layers('footprints'), during: both(zoomTo(75), turn(0.7, 0.15)), hold: 3000 });
  return scenes;
}

/** A day, a year and a month of Earth, from six places. */
function dayOnEarth(): Scene[] {
  const DAY = 86_400;
  const scenes: Scene[] = [
    { seconds: 8, caption: 'Earth turning, seen from a fixed point in space. Half a day passes.', enter: () => { layers(); stopClock(); earthFrom(KM_HOME * 1.4); }, during: both(lapse(DAY * 0.5), fly(KM_HOME * 1.4, KM_HOME * 0.6), turn(0.6)), hold: 1500 },
    { seconds: 7, caption: 'Chase the edge of night, where the Sun is setting', during: both(lapse(DAY * 0.15), flyTo(R_EARTH_EQ_KM + 5200), turn(1.5, 0.15)), hold: 1000 },
    { seconds: 8, caption: 'Over the night side: city lights', during: both(lapse(DAY * 0.3), turn(1.5, -0.2), flyTo(R_EARTH_EQ_KM + 9000)), hold: 1000 },
  ];
  if (there('iss')) scenes.push({ seconds: 6, caption: 'The space station crosses all of this every 93 minutes', enter: () => { layers('orbits'); arriveCraft('iss', 6); }, during: both(lapse(1500), fly(0.109 * 6, 0.109 * 2.8), turn(1.2, 0.2)), hold: 1200 });
  scenes.push(
    { seconds: 8, caption: 'From above the north pole: two days', enter: () => { layers(); earthFrom(KM_HOME * 0.9, 'above'); }, during: both(lapse(DAY * 2), fly(KM_HOME * 0.9, KM_HOME * 0.7), turn(0.4)), hold: 1000 },
    { seconds: 10, caption: 'Hold the spin still and run a year: the midnight sun comes and goes', enter: () => app().set({ frozen: { rotation: engine.tt } }), during: both(lapse(365.25 * DAY), turn(0.5, -0.25), flyTo(KM_HOME * 0.85)) },
    { seconds: 9, caption: 'Step back for a month: the Moon goes once round', enter: () => { app().set({ frozen: {} }); layers('orbits'); }, during: both(lapse(27.32 * DAY), flyTo(KM_MOON * 0.95), turn(0.8, -0.2)) },
    { seconds: 7, caption: 'And home again, to the sunlit side', enter: () => { layers(); earthFrom(KM_MOON * 0.6); }, during: both(fly(KM_MOON * 0.6, KM_CLOSE * 1.2), turn(1.0), lapse(DAY * 0.2)), hold: 1500 },
    { seconds: 5, caption: 'Sunlight and shadow are worked out for the date and time shown', during: both(flyTo(KM_HOME * 0.7), turn(0.6, 0.2), lapse(DAY * 0.1)) },
  );
  return scenes;
}

/** Whether a moon is inside its planet's shadow at the time shown (it would be a black disc on a black sky). */
function eclipsed(id: string): boolean {
  const b = BODY_BY_ID.get(id), parent = b?.kind === 'moon' && b.parent ? BODY_BY_ID.get(b.parent) : null;
  if (!parent?.radiusKm || !there(parent.id)) return false;
  const m = engine.system.graph.relative(id, parent.id), sun = normalize(engine.system.graph.relative('sun', parent.id));
  const behind = -(m[0] * sun[0] + m[1] * sun[1] + m[2] * sun[2]);
  if (behind <= 0) return false;
  const off = Math.hypot(m[0] + sun[0] * behind, m[1] + sun[1] * behind, m[2] + sun[2] * behind);
  return off < parent.radiusKm * 1.1;
}

/** Close passes of the Moon, the planets and some of their moons, each lit from where the Sun really is. */
function worlds(): Scene[] | string {
  const H = 3600;
  const stops: [string, string, number][] = [
    ['moon', 'The Moon, with the phase it has on the date shown', 0],
    ['mercury', 'Mercury, closest to the Sun', 0],
    ['venus', 'Venus, wrapped in cloud', 0],
    ['mars', 'Mars. Six hours pass.', 6 * H],
    ['jupiter', 'Jupiter turns once in under ten hours', 5 * H],
    ['io', 'Io, its volcanic moon', 0],
    ['europa', 'Europa: a shell of ice', 0],
    ['saturn', 'Saturn', 4 * H],
    ['titan', 'Titan, the only moon with a thick atmosphere', 0],
    ['uranus', 'Uranus, tipped on its side', 6 * H],
    ['neptune', 'Neptune, the farthest planet', 6 * H],
    ['pluto', 'Pluto, with Charon close by', 0],
  ];
  const ok = stops.filter(([id]) => there(id) && BODY_BY_ID.get(id)?.radiusKm && !eclipsed(id));
  if (ok.length < 4) return 'The planets’ positions are not available at the time shown.';
  return ok.map(([id, caption, span], i): Scene => {
    const r = BODY_BY_ID.get(id)!.radiusKm!;
    // Three ways of passing a world, in turn: fly in, sweep round low, pull away.
    const move = i % 3 === 0 ? both(fly(r * 9, r * 3.2), turn(0.9, 0.15)) : i % 3 === 1 ? both(fly(r * 3.4, r * 2.6), turn(1.8, -0.25)) : both(fly(r * 2.8, r * 8), turn(-1.1, 0.3));
    return { seconds: i === 0 ? 6.5 : 5.6, caption, hold: 1500, enter: () => { layers(); stopClock(); arrive(id, i % 3 === 0 ? 9 : i % 3 === 1 ? 3.4 : 2.8); }, during: both(move, span ? lapse(span) : () => undefined) };
  });
}

/** The stars are not fixed: familiar figures pulled out of shape, one after another, and then the whole sky. */
function starsOnTheMove(): Scene[] {
  const year = JULIAN_YEAR_DAYS * SECONDS_PER_DAY;
  const plough = sky(12.4, 56), cassiopeia = sky(1.0, 60), orion = sky(5.6, -1), cross_ = sky(13.2, -61), leo = sky(10.6, 16);
  return [
    ...launch('The constellations look fixed. They are not.', 'Look out from Earth', KM_HOME * 1.5),
    { seconds: 5, caption: 'The Plough (Big Dipper) as it looks today', enter: () => { layers('constellations', 'starNames'); aim(negate(plough)); cut(); lookOut(offFrom(plough, 40, 2), 70); }, during: both(panTo(plough), zoomTo(34)), hold: 1500 },
    { seconds: 7, caption: 'Run the clock forward 100,000 years', during: both(lapse(100_000 * year), zoomTo(28), turn(0.05)) },
    { seconds: 6, caption: 'Sweep across to Cassiopeia, still 100,000 years on', during: both(panTo(cassiopeia), zoomTo(40)) },
    { seconds: 6, caption: 'And wind it back to today: the W returns', during: both(lapse(-100_000 * year), zoomTo(26)) },
    { seconds: 6, caption: 'Down to Orion', during: both(panTo(orion), zoomTo(46)) },
    { seconds: 8, caption: 'Half a million years: the hunter comes apart', during: both(lapse(500_000 * year), zoomTo(36), turn(-0.08)) },
    { seconds: 5, caption: 'Back to today', during: both(lapse(-500_000 * year), zoomTo(44)) },
    { seconds: 6, caption: 'South, to the Southern Cross and Alpha Centauri, the nearest stars', during: both(panTo(cross_), zoomTo(30)) },
    { seconds: 6, caption: 'The nearest move fastest: 30,000 years', during: both(lapse(30_000 * year), zoomTo(24)) },
    { seconds: 9, caption: 'Now the whole sky, a million years on. Motions measured by Gaia and Hipparcos.', during: both(lapse(970_000 * year), panTo(leo), zoomTo(95)) },
    { seconds: 6, caption: 'And home, to the sky we know', during: both(lapse(-1_000_000 * year), panTo(plough), zoomTo(50)) },
  ];
}

/** Four planetary systems round other stars, each beside our own, then all the stars known to have planets. */
async function otherSuns(): Promise<Scene[] | string> {
  const first = FEATURED_SYSTEMS[0];
  if (!(await visitSystem(first.host))) return 'The list of planetary systems could not be loaded.';
  leaveSystem();
  const wanted = ['TRAPPIST-1', 'KOI-351', 'HR 8799', '55 Cnc'];
  const hosts = wanted.map((h) => FEATURED_SYSTEMS.find((f) => f.host === h)).filter((f): f is (typeof FEATURED_SYSTEMS)[number] => !!f);
  const above: Move = panTo(() => { const o = openSystem(); return o ? negate(offFrom(o.axes.up, 18, 1)) : looking(); });
  const scenes: Scene[] = [
    { seconds: 5, caption: 'Thousands of stars are known to have planets. Leave the Sun behind.', enter: () => { layers('planetHosts'); stopClock(); exitLook(); goToTier(4); cam().targetDist = TIERS[3].homeDistanceKm * 0.25; cut(); }, during: both(flyTo(TIERS[3].homeDistanceKm * 1.2), turn(0.9, 0.2)), hold: 1500 },
  ];
  hosts.forEach((h, i) => {
    const name = h.label ?? h.host;
    scenes.push(
      { seconds: 6, caption: `${name}: ${h.why}`, enter: () => { layers(); void visitSystem(h.host); }, during: after(0.3, both(turn(1.1, i % 2 ? -0.2 : 0.2), flyBy(1.7))), hold: 2500 },
      { seconds: 5, caption: i === 0 ? 'Each planet goes round in the time astronomers have measured for it' : 'Seen from above', during: both(above, flyBy(0.8)) },
      { seconds: 5, caption: 'With our own planets’ orbits drawn at the same scale', enter: () => setCompare(true), during: after(0.3, turn(0.8, 0.15)) },
    );
  });
  scenes.push({ seconds: 8, caption: 'Every marked star has at least one known planet', enter: () => { leaveSystem(); layers('planetHosts'); }, during: after(0.2, both(flyTo(TIERS[3].homeDistanceKm * 2.5), turn(1.3, -0.25))), hold: 1500 });
  return scenes;
}

/** The size ladder: from Hubble to the largest star whose width was measured, at one true scale, in one pull-back. */
function sizeLadder(): Scene[] {
  const things = ordered(LADDER), last = things.length - 1;
  const mapped = new Set(['ceres', 'moon', 'earth', 'jupiter', 'sun']);
  const scenes: Scene[] = [
    { seconds: 6, caption: `${things[0].label}: ${sizeLine(things[0])}. Everything that follows is at the same scale.`, enter: () => { void openLineup(LADDER, 0); }, during: both((u) => setWalk(0.12 * (1 - u)), turn(0.9, 0.12)), hold: 3500 },
  ];
  for (let k = 1; k <= last; k++)
    scenes.push({ seconds: 4.6, caption: compareWords(things[k], things[k - 1]), during: both((u) => setWalk(k - 1 + Math.min(1, u / 0.8)), turn(k % 2 ? -0.4 : 0.4, k % 2 ? -0.05 : 0.05)), hold: mapped.has(things[k].id) ? 1500 : 0 });
  scenes.push({ seconds: 7, caption: `Put ${things[last].label} where the Sun is and its edge would lie between the orbits of Jupiter and Saturn`, during: both(flyBy(0.72), turn(-0.7, 0.1)) });
  return scenes;
}

export const REELS: Reel[] = [
  { id: 'compared', title: 'One sky, many telescopes', blurb: 'In to Earth, out again, across to a picture, and the telescopes side by side, twice over', build: telescopesCompared },
  { id: 'edge', title: 'From Earth to the edge', blurb: 'Out past the Moon, Jupiter and Saturn to the largest scale there is', build: earthToTheEdge },
  { id: 'where', title: 'Where the telescopes are', blurb: 'Hubble, the space station, Chandra and TESS round Earth; Webb, Roman and Euclid at L2', build: whereTheyAre },
  { id: 'game', title: 'Where in the sky?', blurb: 'The daily game, played through twice (never with today’s picture)', build: theGame },
  { id: 'eclipse', title: 'The Moon’s shadow', blurb: 'The next solar and lunar eclipses from Earth, the Moon and far off, and a month of phases', build: eclipses },
  { id: 'light', title: 'The sky in other light', blurb: 'Once round the Milky Way, from radio waves to gamma rays', build: otherLight },
  { id: 'deep', title: 'Into a picture', blurb: 'Out from Earth, across to a picture and down into its finest detail, then on to another', build: intoAPicture },
  { id: 'day', title: 'A day on Earth', blurb: 'A day, a year and a month of Earth from six viewpoints', build: dayOnEarth },
  { id: 'worlds', title: 'Worlds next door', blurb: 'Twelve close passes, from the Moon to Pluto', build: worlds },
  { id: 'stars', title: 'Stars on the move', blurb: 'The Plough, Cassiopeia, Orion and the Southern Cross pulled apart over a million years', build: starsOnTheMove },
  { id: 'system', title: 'Another sun’s planets', blurb: 'Four planetary systems round other stars, each beside our own', build: otherSuns },
  { id: 'sizes', title: 'How big is big?', blurb: 'One pull-back at one true scale, from Hubble to the largest star ever measured', build: sizeLadder },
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
  closeLineup();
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
  closeLineup();
  endCompare();
  useImages.setState({ selected: null });
  exitLook();
  useApp.getState().set({ layers: s.layers, survey: s.survey, playing: s.playing, frozen: s.frozen, leftOpen: s.leftOpen, rightOpen: s.rightOpen });
  setTime(s.tt);
  saved = null;
  resetView();
}

/** The recorder's view of a reel: scenes entered in order as the clip's time passes them. */
export function runOf(reel: Reel, scenes: Scene[], insets: Map<string, { image: CanvasImageSource; aspect: number }> | null, now: () => number = () => performance.now()): ReelRun {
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
    inset: (t) => { const s = scenes[sceneAt(scenes, t).index], pic = s.inset ? insets?.get(s.inset) : undefined; return pic ? { ...pic, alpha: 1 } : null; },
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
  // The game's pictures to find are drawn in the corner; they are the only pictures a reel loads for itself.
  const insets = new Map<string, { image: CanvasImageSource; aspect: number }>();
  for (const url of new Set(scenes.map((x) => x.inset).filter((x): x is string => !!x))) { const pic = await loadPicture(url); if (pic) insets.set(url, pic); }
  const run = runOf(reel, scenes, insets);
  // Set the first scene before the recorder measures the frame, so the opening frame is already the reel's.
  run.tick(0);
  await recordVideo({ ...quality, seconds: Math.ceil(reelSeconds(scenes)), move: 'still', lapse: 'clock', cards: true, title: '', reel: run });
  // If the recorder refused to start, nothing will call the reel's end.
  const after = useCapture.getState();
  if (!after.recording && !after.busy) run.end();
  return null;
}
