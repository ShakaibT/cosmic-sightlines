/**
 * The size line-up as a place in the scene: a row of bodies at one true scale, standing well away from
 * everything else, with the camera's moves along it. The rules and the sizes are in sizes.ts.
 */
import { create } from 'zustand';
import { AU_KM } from '../core/constants';
import { normalize, type Vec3 } from '../core/vec';
import { engine, exitLook, exitNightSky, ORBIT_FOV, relToCamera, setFocus } from '../engine';
import { leaveGame, useGame } from '../game/game';
import { useApp, tourLayers, type LayerKey } from '../state/store';
import { endTour } from '../tours';
import { between, fitDistance, height, MARGIN, footprint, HOST, ordered, rowOf, spanAlong, spanOf, type HostLookup, type Row, type Sized, type Span } from './sizes';
import { loadSystems, useSystems } from './systems';
import { leaveSystem } from './visit';

/** The scene node the row is centred on. */
export const LINEUP = 'lineup';

interface LineupState {
  open: boolean;
  /** What stands in the row, by id, smallest first. */
  ids: string[];
  /** Which step of the walk up the row the view is on; null when it shows the whole row. */
  step: number | null;
  /** The walk is playing by itself. */
  playing: boolean;
}
export const useLineup = create<LineupState>(() => ({ open: false, ids: [], step: null, playing: false }));

/**
 * Where the row stands: 10,000 au from the Sun, toward a quiet part of the sky. Far enough that the
 * whole solar system is a few pixels (and behind the camera), near enough that the stars look the same.
 */
const OUT: Vec3 = [1, 0, 0];
const STAND_KM = 10_000 * AU_KM;
/** From the row to the camera as the view opens: on the Sun's side, a little round and a little above, so the bodies are lit nearly face-on. */
const FROM: Vec3 = normalize([-Math.cos(0.5), -Math.sin(0.5), 0.1]);
const FLAT = normalize([FROM[0], FROM[1], 0]);
/** Along the row (to the right on screen as the view opens) and up. */
export const SIDE: Vec3 = [-FLAT[1], FLAT[0], 0];
export const UP: Vec3 = [0, 0, 1];
/** The direction of sunlight on the row, as a unit vector toward the Sun. */
export const TO_SUN: Vec3 = [-OUT[0], -OUT[1], -OUT[2]];

const hosts: HostLookup = (name) => { const s = useSystems.getState().systems?.[name]; return s ? [s[0][0], s[0][1]] : null; };

export interface Lined { things: Sized[]; widths: number[]; row: Row }
let cache: { key: string; systems: unknown; lined: Lined } | null = null;
/** The row as it stands now: the things, the room each takes, and where each is. */
export function lined(): Lined {
  const { ids } = useLineup.getState(), systems = useSystems.getState().systems, key = ids.join('|');
  if (cache && cache.key === key && cache.systems === systems) return cache.lined;
  const things = ordered(ids, hosts), widths = things.map(footprint);
  cache = { key, systems, lined: { things, widths, row: rowOf(widths) } };
  return cache.lined;
}

/** What the drawing reads each frame. */
export const stage = {
  /** The point of the row at the middle of the view, km along it, and how far the row is raised above the middle, km. */
  centreKm: 0,
  raiseKm: 0,
  /** The point of the row at the middle of the part of the view that is free of panels, km along it. */
  midKm: 0,
  /** The shares of the view covered by panels at its left, right, top and bottom edges (set by the drawing). */
  inset: { left: 0.05, right: 0.05, top: 0.1, bottom: 0.14 },
  /** The view's width over its height, set by the drawing. */
  aspect: 1.6,
  /** Which names are shown this frame (set by the drawing: crowded names give way). */
  named: [] as boolean[],
};
let fly: { from: Span; to: Span; u: number; seconds: number } | null = null;
let dwell = 0;

/** Point the camera at a stretch of the row. */
function show(span: Span): void {
  const i = stage.inset;
  stage.midKm = (span.left + span.right) / 2;
  engine.cam.dist = engine.cam.targetDist = Math.max(engine.lineupMinKm, fitDistance(span, stage.aspect, (ORBIT_FOV * Math.PI) / 180, 1 - i.left - i.right, 1 - i.top - i.bottom));
  settle();
  fitted = { span, dist: engine.cam.dist };
}
/** The stretch last fitted, and the distance that put the camera at: while the visitor has not zoomed since, a change of layout fits it again. */
let fitted: { span: Span; dist: number } | null = null;
/** The panels moved (one opened, the window changed shape): fit the same stretch to the room there is now. */
export function refit(): void {
  if (fitted && !fly && Math.abs(engine.cam.targetDist / fitted.dist - 1) < 1e-6) show(fitted.span);
}
/** Keep the row in the part of the view that is free of panels, at whatever distance the camera now stands. */
export function settle(): void {
  const i = stage.inset, high = 2 * engine.cam.dist * Math.tan((ORBIT_FOV * Math.PI) / 360);
  stage.centreKm = stage.midKm + ((i.right - i.left) / 2) * high * stage.aspect;
  stage.raiseKm = ((i.bottom - i.top) / 2) * high;
}
/** The stretch of the row the camera shows now, wherever the visitor has zoomed to. */
function showing(): Span {
  const i = stage.inset, high = 2 * engine.cam.dist * Math.tan((ORBIT_FOV * Math.PI) / 360);
  const half = (high * stage.aspect * (1 - i.left - i.right)) / MARGIN / 2;
  return { left: stage.midKm - half, right: stage.midKm + half, tall: (high * (1 - i.top - i.bottom)) / MARGIN };
}
/** Glide to a stretch of the row; the time taken grows with how far the scale changes. */
function flyTo(to: Span): void {
  const from = showing(), ratio = Math.abs(Math.log((to.right - to.left) / (from.right - from.left)));
  fly = { from, to, u: 0, seconds: Math.max(1.2, Math.min(4.5, 0.9 + 0.42 * ratio)) };
}

/** Seconds a step is held while the walk plays by itself. */
const DWELL = 1.6;
function tick(dt: number): void {
  const s = useLineup.getState();
  if (!s.open) return;
  if (fly) {
    fly.u = Math.min(1, fly.u + dt / fly.seconds);
    const e = fly.u * fly.u * (3 - 2 * fly.u);
    show(between(fly.from, fly.to, e));
    if (fly.u >= 1) { fly = null; dwell = 0; }
    return;
  }
  if (!s.playing) return;
  dwell += dt;
  if (dwell < DWELL) return;
  const last = lined().things.length - 1;
  if ((s.step ?? last) >= last) useLineup.setState({ playing: false });
  else goToStep((s.step ?? -1) + 1);
}

/** What leaving puts back. */
let before: { focus: string; dist: number; az: number; el: number; layers: Record<LayerKey, boolean>; rightOpen: boolean; playing: boolean } | null = null;
/** The layer switches as they were before the line-up cleared the scene (for a link, which shares the visitor's own choices). */
export const layersBeforeLineup = (): Record<LayerKey, boolean> | null => before?.layers ?? null;

/**
 * Open the line-up with these things (or change what is in it). `step` is where the walk starts; null
 * shows the whole row. False if nothing named has a size.
 */
export async function openLineup(ids: readonly string[], step: number | null = null): Promise<boolean> {
  if (ids.some((id) => id.startsWith(HOST))) await loadSystems();
  const things = ordered(ids, hosts);
  if (!things.length) return false;
  const app = useApp.getState(), { cam, system } = engine, was = useLineup.getState().open;
  if (!was) {
    if (useGame.getState().on) leaveGame();
    if (app.tour) endTour();
    if (useSystems.getState().open) leaveSystem();
    if (engine.night.on) exitNightSky();
    exitLook();
    const now = useApp.getState();
    before = { focus: cam.focus, dist: cam.targetDist, az: cam.az, el: cam.el, layers: now.layers, rightOpen: now.rightOpen, playing: now.playing };
    // A plain stage: the guide lines, orbits and telescope pictures go, the names stay.
    // The clock stops: nothing in the row moves, and the date should not run on unseen.
    // The details panel has nothing to say about a row of bodies that are not where they really are, so it makes room.
    now.set({ layers: { ...tourLayers(now.layers, []), images: false }, pin: null, rightOpen: false, playing: false });
    if (!system.graph.has(LINEUP)) system.graph.add({ id: LINEUP, parent: 'ssb' });
    system.graph.set(LINEUP, [OUT[0] * STAND_KM, OUT[1] * STAND_KM, OUT[2] * STAND_KM]);
    setFocus(LINEUP);
    // A cut, not a flight: the row is nowhere in particular.
    cam.blend = [0, 0, 0];
    cam.lookTarget = null;
    cam.az = Math.atan2(FROM[1], FROM[0]);
    cam.el = Math.asin(FROM[2]);
    cam.fov = cam.targetFov = ORBIT_FOV;
  }
  useLineup.setState({ open: true, ids: things.map((t) => t.id), step, playing: false });
  engine.lineupMinKm = things[0].widthKm * 0.7;
  engine.stageTick = tick;
  const { row, widths } = lined(), to = spanOf(row, widths, step);
  if (was) flyTo(to); else { fly = null; show(to); }
  return true;
}

/** Leave the line-up. `back` returns the camera to where it was; without it only the layers are put back. */
export function closeLineup(back = true): void {
  if (!useLineup.getState().open) return;
  useLineup.setState({ open: false, playing: false });
  engine.stageTick = null;
  fly = null;
  const b = before;
  before = null;
  if (!b) return;
  useApp.getState().set({ layers: b.layers, rightOpen: b.rightOpen || useApp.getState().rightOpen, playing: b.playing });
  if (!back || engine.cam.focus !== LINEUP) return;
  const { cam, system } = engine;
  setFocus(system.graph.has(b.focus) && system.status.available[b.focus] !== false ? b.focus : 'earth');
  cam.blend = [0, 0, 0];
  cam.lookTarget = null;
  cam.dist = cam.targetDist = b.dist;
  cam.az = b.az;
  cam.el = b.el;
}

/** Go to a step of the walk up the row (null: the whole row). */
export function goToStep(step: number | null): void {
  const { row, widths, things } = lined();
  const k = step === null ? null : Math.max(0, Math.min(things.length - 1, step));
  useLineup.setState({ step: k });
  flyTo(spanOf(row, widths, k));
}

/** Play the walk from the smallest thing to the largest, or stop it. */
export function playWalk(on: boolean): void {
  if (!on) { useLineup.setState({ playing: false }); return; }
  const { row, widths } = lined();
  fly = null;
  show(spanOf(row, widths, 0));
  dwell = 0;
  useLineup.setState({ step: 0, playing: true });
}

/** Put the view at a point along the walk at once (whole numbers are the steps). Used by recordings, which keep their own time. */
export function setWalk(p: number): void {
  const { row, widths } = lined();
  fly = null;
  show(spanAlong(row, widths, p));
  const k = Math.round(p);
  if (useLineup.getState().step !== k || useLineup.getState().playing) useLineup.setState({ step: k, playing: false });
}

/** Thing `i` of the row, km from the camera. */
export function thingKm(i: number): Vec3 {
  const c = relToCamera(LINEUP), x = lined().row.centre[i] - stage.centreKm;
  const u = stage.raiseKm;
  return [c[0] + SIDE[0] * x + UP[0] * u, c[1] + SIDE[1] * x + UP[1] * u, c[2] + SIDE[2] * x + UP[2] * u];
}
/** Where thing `i`'s name goes: just under it; null while its name is crowded out. */
export function nameKm(i: number): Vec3 | null {
  if (!stage.named[i]) return null;
  const p = thingKm(i), drop = height(lined().things[i]) * 0.56;
  return [p[0] - UP[0] * drop, p[1] - UP[1] * drop, p[2] - UP[2] * drop];
}
