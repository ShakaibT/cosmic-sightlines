/**
 * Runtime engine state. Mutable and outside React on purpose: it changes every frame.
 * React components read it inside useFrame; slow-changing facts are mirrored into the zustand store.
 */
import { holeById, horizonKm } from './sky/blackholes';
import { R_EARTH_EQ_KM } from './core/constants';
import { SECONDS_PER_DAY, JULIAN_YEAR_DAYS } from './core/constants';
import { geodeticToEarthFixed, icrsToEarthFixed } from './core/frames';
import { fromAltAz, altAz, horizonFrame, screenUp, type HorizonFrame } from './sky/horizon';
import { levelForDistance, MAX_CAMERA_DISTANCE_KM, tierForDistance, TIERS, ZOOM_LEVELS } from './core/scale';
import { dateToTt, RATES, ttToUt } from './core/time';
import { apply, add, IDENTITY, length, normalize, scale, sub, transpose, type Mat3, type Vec3 } from './core/vec';
import { bodyToIcrs, ceresToIcrs, lockedFrame, ORIENTED_BODIES } from './ephem/orientation';
import { jupiterMoons } from './ephem/bodies';
import { BODY_BY_ID, SolarSystem } from './ephem/system';
import type { MotionKey } from './ephem/system';
import { GAL_TO_ICRS } from './core/galactic';
import { useApp } from './state/store';

/** Render-space limits. Camera sits at the origin; the focus is always about 1 unit away. */
export const NEAR = 1e-5;
export const FAR = 1e10;
/** Anything farther than this in render units is drawn at this distance with its angular size preserved. */
export const MAX_RENDER_DISTANCE = 1e9;
const MAX_TT_DAYS = 5e9 * JULIAN_YEAR_DAYS;

/** Bodies drawn with the same face always turned to their partner. */
const LOCKED = ['io', 'europa', 'ganymede', 'callisto', 'titan', 'iapetus', 'triton', 'pluto', 'charon'];

export const engine = {
  system: new SolarSystem(),
  /** TT days since J2000. */
  tt: dateToTt(new Date()),
  /** What the close view of Earth is showing, for the on-screen note and credit; null when it shows only the built-in globe map. */
  earthView: null as { note: string; credit: string; source: string } | null,
  /** How strongly those pictures are drawn, 0 to 1: they fade in while Earth is still a small disk. */
  earthTileOpacity: 0,
  /**
   * Night-sky mode: the camera stands on the ground at a place (latitude and longitude in radians) and looks
   * at a height above the horizon and a compass bearing, which stay put while the sky turns. `frame` is the
   * place's east, north and up among the stars this frame.
   */
  night: { on: false, lat: 0, lon: 0, alt: 0.4, az: Math.PI, frame: null as HorizonFrame | null },
  /** Terrain height at the spot on Earth the camera looks at, km (0 until its heights have loaded). */
  groundHeightKm: 0,
  /** That height as the camera uses it this frame: eased, and taken off with distance. */
  groundLiftKm: 0,
  /** Whether any of the ground on screen is raised to the terrain. */
  earthRelief: false,
  /** A running clock stops here (TT days) and this is cleared; null for no stop. Set by tour steps that play a stretch of time. */
  stopAt: null as number | null,
  /** Called every frame with the seconds since the last one while a tour step wants to move the camera; null otherwise. */
  tourTick: null as ((dt: number) => void) | null,
  /** The same for the size line-up, which moves the camera along its row; null when it is closed. */
  stageTick: null as ((dt: number) => void) | null,
  /** How close the camera may come to the size line-up, km (set to suit the smallest thing in it). */
  lineupMinKm: 0.005,
  cam: {
    focus: 'earth',
    /** Camera-to-focus distance, km (animated toward target). */
    dist: TIERS[0].homeDistanceKm,
    targetDist: TIERS[0].homeDistanceKm,
    /** Viewing direction angles in ICRS: azimuth about +z, elevation above the equator. */
    az: 0,
    el: 0.35,
    /** Residual offset of the look-at point from the focus node while a focus change animates, km. */
    blend: [0, 0, 0] as Vec3,
    /**
     * 'orbit': the camera circles the focus from outside (god view).
     * 'look': the camera sits at the focus (a spacecraft or a ground site) and looks out at the sky;
     * dragging pans the view and the wheel changes the field of view.
     */
    mode: 'orbit' as 'orbit' | 'look',
    /** Vertical field of view in degrees (animated toward target). */
    fov: 45,
    targetFov: 45,
    /** Sky direction the view is swinging toward (unit vector), or null. */
    lookTarget: null as Vec3 | null,
    /**
     * Close over Earth the camera can lean away from straight down, toward the horizon: `tilt` is that lean
     * in radians (0 is straight down) and `heading` the compass direction it then faces (0 is north,
     * a quarter turn is east). Both ease toward their targets; the lean is taken off again higher up.
     */
    tilt: 0,
    targetTilt: 0,
    heading: 0,
  },
  /** How far the camera is leaning this frame, after the lean has been taken off with height, radians. */
  tiltNow: 0,
  /** Which way is up on screen, when the camera is leaning (unit vector); null for the usual north-up. */
  camUp: null as Vec3 | null,
  /** Camera position relative to the focus node, km (recomputed each frame). */
  camOffset: [0, 0, 0] as Vec3,
  /** Unit vector from the look-at point toward the camera. */
  camDir: [1, 0, 0] as Vec3,
  /** Render units per km this frame. */
  s: 1,
  /** ICRS -> Earth-fixed rotation this frame. */
  earthFixed: IDENTITY as Mat3,
  /** Body-fixed -> ICRS rotation per textured body this frame (columns are the body axes). */
  orient: {} as Record<string, Mat3>,
  /** surveyFade: how strongly the detailed sky survey is drawn (0 to 1); it carries its own stars. */
  view: { heightPx: 800, fovRad: (45 * Math.PI) / 180, surveyFade: 0, /** Whether the survey sky is being drawn at all. */ surveyShown: false },
  /** Measured frames per second, averaged over about a second (0 until measured). */
  fps: 0,
  /** Mean and longest time between frames over the same second, milliseconds. */
  frameMs: { mean: 0, worst: 0 },
};

/** Set when the visitor's system asks for less motion: fly-to animations become jumps. */
const calm = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

export const minDistanceFor = (focus: string): number => {
  const b = BODY_BY_ID.get(focus);
  const target = engine.system.targets.get(focus);
  if (target) return target.sizeKm * 0.4;
  if (focus === 'earth') return R_EARTH_EQ_KM + EARTH_MIN_ALTITUDE_KM;
  if (focus === 'lineup') return engine.lineupMinKm;
  // A black hole: no nearer than three times the horizon's radius, where a still viewer can still hang.
  const hole = holeById(focus);
  if (hole) return 3 * horizonKm(hole);
  return b?.radiusKm ? b.radiusKm * 1.05 : b?.sizeKm ? b.sizeKm * 1.5 : 50;
};
/** How close the camera may come to Earth's surface, km: about where the deepest map imagery runs out of detail. */
export const EARTH_MIN_ALTITUDE_KM = 1;
/** Below this height above Earth the view turns with the ground, so the surface holds still while the clock runs, km. */
export const EARTH_FOLLOW_ALTITUDE_KM = 3000;
let groundEase = 0;
/** Below this height above Earth the camera may lean toward the horizon, km; the lean is taken off between this and twice this. */
export const EARTH_TILT_ALTITUDE_KM = 3000;
export const MAX_TILT_RAD = Math.PI;
/** Up to this lean the camera swings out round the spot it looks at; past it the camera stays put and only looks up: level at a quarter turn, straight up at a half turn. */
export const SWING_TILT_RAD = (80 * Math.PI) / 180;
/** How much of the asked-for lean applies at a height: all of it low down, none high up. */
export function tiltAllowed(rangeKm: number): number {
  const t = Math.max(0, Math.min(1, (2 * EARTH_TILT_ALTITUDE_KM - rangeKm) / EARTH_TILT_ALTITUDE_KM));
  return t * t * (3 - 2 * t);
}
/** Lean the camera (radians from straight down) and turn it (compass heading, radians). */
export function setTilt(tilt: number, heading = engine.cam.heading): void {
  engine.cam.targetTilt = Math.max(0, Math.min(MAX_TILT_RAD, tilt));
  engine.cam.heading = heading;
}
/** Whether the camera is close enough over Earth to lean. */
export const canTilt = (): boolean => engine.cam.focus === 'earth' && engine.cam.mode === 'orbit' && engine.cam.dist - R_EARTH_EQ_KM < EARTH_TILT_ALTITUDE_KM * 2;
/** Radius of the globe the camera is circling, km, or 0 when it is not circling a globe. */
export const focusRadiusKm = (): number => (engine.cam.mode === 'orbit' ? BODY_BY_ID.get(engine.cam.focus)?.radiusKm ?? 0 : 0);
/** Height of the camera above the globe it is circling, km (its distance when it is not circling a globe). */
export const cameraAltitudeKm = (): number => {
  const r = focusRadiusKm();
  // Leaning, the camera is lower than its distance from the spot it looks at.
  return Math.max(0, r && engine.tiltNow > 0 ? length(sub(engine.camOffset, engine.cam.blend)) - r - engine.groundLiftKm : engine.cam.dist - r);
};
/** Distance from the camera to the spot on the globe it is looking at, km (its height when looking straight down). */
export const cameraRangeKm = (): number => Math.max(0, engine.cam.dist - focusRadiusKm());
/**
 * Radians the view turns for one pixel of drag. Far out it is a fixed rate; close to a globe it is the
 * rate at which the ground keeps pace with the pointer.
 */
export function dragRate(): number {
  const r = focusRadiusKm();
  return r ? Math.min(0.005, (1.3 * cameraRangeKm() * engine.view.fovRad) / (engine.view.heightPx * r)) : 0.005;
}

/** Fly the camera in until a spacecraft's schematic model fills the view. */
export function zoomToCraft(id: string): void {
  const b = BODY_BY_ID.get(id);
  exitLook();
  setFocus(id);
  if (b?.sizeKm) engine.cam.targetDist = b.sizeKm * 4;
}

/** The instant a layer of motion is evaluated at: the simulation time, or the moment it was frozen. */
export const motionTime = (k: MotionKey): number => useApp.getState().frozen[k] ?? engine.tt;

/** Position of a node relative to the camera, km, float64. */
export function relToCamera(id: string): Vec3 {
  return sub(engine.system.graph.relative(id, engine.cam.focus), engine.camOffset);
}

/** Change the focus without a visual jump: the look-at point glides from the old focus to the new one. */
export function setFocus(id: string): void {
  const { cam, system } = engine;
  if (id === cam.focus || !system.graph.has(id)) return;
  cam.blend = add(system.graph.relative(cam.focus, id), cam.blend);
  cam.focus = id;
  if (cam.mode === 'orbit') cam.targetDist = Math.max(cam.targetDist, minDistanceFor(id));
  useApp.getState().set({ focus: id });
}

export function goToTier(index: number): void {
  const tier = TIERS[index - 1];
  if (!tier) return;
  exitLook();
  setFocus(tier.focus);
  engine.cam.targetDist = tier.homeDistanceKm;
  // The outer tiers open looking down on the Galaxy's disk from its north side, with the Sun toward the viewer.
  if (index >= 5) {
    const d = apply(GAL_TO_ICRS, [-0.45, -0.25, 0.86]);
    lookToward([-d[0], -d[1], -d[2]]);
  }
}

/** Jump to a stop in the zoom menu. The last one shows the whole observable universe and its edge. */
export function goToLevel(index: number): void {
  const level = ZOOM_LEVELS[index - 1];
  if (!level) return;
  goToTier(level.tier);
  engine.cam.targetDist = level.distanceKm;
  if (index === ZOOM_LEVELS.length) {
    const app = useApp.getState();
    if (!app.layers.horizon) app.set({ layers: { ...app.layers, horizon: true } });
  }
}

/** Focus on a body and move in until it fills a good part of the view, as the Earth does at the start. */
export function focusOn(id: string): void {
  if (!engine.system.graph.has(id)) return;
  // A body with no position at this date (or whose table has not loaded yet) cannot be flown to.
  if (engine.system.status.available[id] === false) return;
  const b = BODY_BY_ID.get(id);
  exitLook();
  setFocus(id);
  if (b?.radiusKm) {
    engine.cam.targetDist = b.radiusKm * 6.3;
    // Arrive at a far moon or dwarf planet on its sunlit side, leaning toward the body it circles so
    // that body is in view when the geometry allows; a little off the line so neither hides the other.
    if ((b.kind === 'moon' && b.parent && id !== 'moon') || b.kind === 'dwarf') {
      const sun = normalize(engine.system.graph.relative('sun', id));
      const to = b.kind === 'moon' ? normalize(engine.system.graph.relative(b.parent!, id)) : [0, 0, 0];
      const side = normalize(Math.abs(sun[2]) < 0.9 ? [-sun[1], sun[0], 0] : [0, -sun[2], sun[1]]);
      lookToward(normalize([to[0] * 0.7 - sun[0] + side[0] * 0.3, to[1] * 0.7 - sun[1] + side[1] * 0.3, to[2] * 0.7 - sun[2] + side[2] * 0.3]));
    }
  } else if (b?.kind === 'dwarf' || b?.kind === 'comet' || b?.kind === 'asteroid') {
    // No size to frame: stand back a tenth of its distance from the Sun and look past it at the Sun.
    engine.cam.targetDist = engine.system.distance(id, 'sun') * 0.1;
    lookToward(normalize(engine.system.graph.relative('sun', id)));
  } else if (b?.kind === 'site') engine.cam.targetDist = 20_000;
  else if (b?.sizeKm) {
    engine.cam.targetDist = b.sizeKm * 2.4;
    // Arrive on the sunlit side, three-quarters on, so the model is lit rather than a silhouette.
    const sun = normalize(engine.system.graph.relative('sun', id));
    const side = normalize([-sun[1], sun[0], 0]);
    const from = normalize([sun[0] * 0.72 + side[0] * 0.6, sun[1] * 0.72 + side[1] * 0.6, sun[2] * 0.72 + 0.35]);
    lookToward([-from[0], -from[1], -from[2]]);
  }
}

export const ORBIT_FOV = 45;
const LOOK_DISTANCE_KM = 0.001;
// 0.01 degrees over a 900-pixel-high view is about three screen pixels per Roman detector pixel (0.11 arcsec).
export const MIN_FOV = 0.01, MAX_FOV = 100;

/** Swing the view so that a sky direction is at the center of the screen. */
export function lookToward(dir: Vec3): void {
  engine.cam.lookTarget = normalize(dir);
}

export type ViewSide = 'sunlit' | 'night' | 'above' | 'below';
/** Whether the camera is circling something it can be placed round (not looking out from a spot). */
export const canPlaceCamera = (): boolean => engine.cam.mode === 'orbit' && engine.cam.focus !== EYE;
/**
 * Move the camera to a named side of whatever it is circling, keeping its distance: the sunlit or
 * night side (a little off the line to the Sun, so the edge of the shadow shows), or straight above
 * or below the plane of the planets.
 */
export function viewFrom(side: ViewSide): void {
  if (!canPlaceCamera()) return;
  const id = engine.cam.focus;
  const e = 23.4392911 * (Math.PI / 180);
  const north: Vec3 = [0, -Math.sin(e), Math.cos(e)];
  let from: Vec3;
  if (side === 'above' || side === 'below') from = side === 'above' ? north : [-north[0], -north[1], -north[2]];
  else {
    const sun: Vec3 = id === 'sun' ? [1, 0, 0] : normalize(engine.system.graph.relative('sun', id));
    const k = side === 'sunlit' ? 1 : -1;
    const across = normalize([-sun[1], sun[0], 0]);
    from = normalize([sun[0] * k + across[0] * 0.35 + north[0] * 0.2, sun[1] * k + across[1] * 0.35 + north[1] * 0.2, sun[2] * k + across[2] * 0.35 + north[2] * 0.2]);
  }
  lookToward([-from[0], -from[1], -from[2]]);
}

/** Put the camera at a node, looking out at a sky direction with a given field of view (degrees). */
export function enterLook(eye: string, dir: Vec3, fovDeg: number): void {
  if (!engine.system.graph.has(eye)) return;
  setFocus(eye);
  const { cam } = engine;
  cam.mode = 'look';
  cam.targetDist = LOOK_DISTANCE_KM;
  cam.targetFov = Math.max(MIN_FOV, Math.min(MAX_FOV, fovDeg));
  cam.lookTarget = normalize(dir);
  useApp.getState().set({ viewMode: 'look' });
}

/**
 * The spot the camera was at when the user asked to look at something without moving: a node pinned
 * to the body that was in focus, so the viewpoint keeps traveling with that body.
 */
export const EYE = 'eye';
let eyeReturn: { focus: string; dist: number; tier: number } | null = null;
/** Where the outside view goes back to while the camera is pinned at `EYE` (null otherwise). */
export const eyeReturnInfo = (): { focus: string; dist: number } | null => eyeReturn;

/**
 * Turn toward a sky direction and narrow the field of view from exactly where the camera is now.
 * Nothing moves: the surroundings stay where they were on screen and only the view turns and zooms,
 * so the thing looked at is seen in its real context. `exitLook` goes back to the outside view.
 */
export function lookFromHere(dir: Vec3, fovDeg: number): void {
  const { cam, system } = engine;
  if (cam.mode !== 'look') {
    const parent = cam.focus;
    system.graph.add({ id: EYE, parent });
    system.graph.reparent(EYE, parent);
    system.graph.set(EYE, [...engine.camOffset]);
    eyeReturn = { focus: parent, dist: cam.targetDist, tier: useApp.getState().tier };
    cam.focus = EYE;
    cam.blend = [0, 0, 0];
    cam.dist = cam.targetDist = LOOK_DISTANCE_KM;
    cam.mode = 'look';
    useApp.getState().set({ focus: EYE, viewMode: 'look' });
  }
  cam.targetFov = Math.max(MIN_FOV, Math.min(MAX_FOV, fovDeg));
  cam.lookTarget = normalize(dir);
}

/** Back to the outside view of the current focus. */
export function exitLook(): void {
  const { cam } = engine;
  if (cam.mode !== 'look') return;
  if (cam.focus === EYE && eyeReturn) {
    // Go back to circling the body that was in focus, from the same side as before.
    const from = normalize(engine.system.graph.local(EYE));
    cam.mode = 'orbit';
    cam.targetFov = ORBIT_FOV;
    setFocus(eyeReturn.focus);
    cam.targetDist = eyeReturn.dist;
    cam.lookTarget = [-from[0], -from[1], -from[2]];
    eyeReturn = null;
    useApp.getState().set({ viewMode: 'orbit' });
    return;
  }
  cam.mode = 'orbit';
  cam.targetFov = ORBIT_FOV;
  const b = BODY_BY_ID.get(cam.focus);
  cam.targetDist = b?.kind === 'spacecraft' && b.parent === 'earth' && engine.system.distance(cam.focus, 'earth') > 5e5 ? 4.5e6 : 40_000;
  if (b?.kind === 'site') setFocus('earth');
  useApp.getState().set({ viewMode: 'orbit' });
}

/** The observer's node in night-sky mode, and how far above the ellipsoid their eyes are, km. */
export const OBSERVER = 'observer';
const OBSERVER_HEIGHT_KM = 0.002;
/** Stand on the ground at a place (degrees, east and north positive) and look at the sky. */
export function enterNightSky(latDeg: number, lonDeg: number): void {
  const { cam, system, night } = engine, rad = Math.PI / 180;
  if (cam.mode === 'look') exitLook();
  night.lat = Math.max(-89.9, Math.min(89.9, latDeg)) * rad;
  night.lon = lonDeg * rad;
  if (!system.graph.has(OBSERVER)) system.graph.add({ id: OBSERVER, parent: 'earth' });
  system.graph.set(OBSERVER, apply(transpose(engine.earthFixed), geodeticToEarthFixed(night.lat, night.lon, OBSERVER_HEIGHT_KM)));
  night.frame = horizonFrame(night.lat, night.lon, engine.earthFixed);
  // Start facing the half of the sky the Sun, Moon and planets cross: south from the northern half of the world, north from the southern.
  night.az = latDeg >= 0 ? Math.PI : 0;
  night.alt = 0.4;
  night.on = true;
  enterLook(OBSERVER, fromAltAz(night.alt, night.az, night.frame), 80);
  useApp.getState().set({ night: true });
}
export function exitNightSky(): void {
  if (!engine.night.on) return;
  engine.night.on = false;
  engine.night.frame = null;
  exitLook();
  setFocus('earth');
  useApp.getState().set({ night: false });
}
/** Point the night-sky view at a height above the horizon and a compass bearing, radians. */
export function nightLook(alt: number, az: number): void {
  const n = engine.night, turn = 2 * Math.PI;
  engine.cam.lookTarget = null;
  n.alt = Math.max(-0.5, Math.min(Math.PI / 2, alt));
  n.az = ((az % turn) + turn) % turn;
}
/** Turn the night-sky view by angles on screen: right and up positive. */
export function nightTurn(right: number, up: number): void {
  const n = engine.night;
  nightLook(n.alt + up, n.az + right / Math.max(0.05, Math.cos(n.alt)));
}

/** Turn the view from the keyboard: a tenth of the field when looking out, about six degrees when circling a body. */
export function nudgeView(dx: number, dy: number): void {
  const c = engine.cam;
  c.lookTarget = null;
  if (c.mode === 'look' && engine.night.on) nightTurn(dx * engine.view.fovRad * 0.1, dy * engine.view.fovRad * 0.1);
  else if (c.mode === 'look') {
    const step = engine.view.fovRad * 0.1;
    c.az -= (dx * step) / Math.max(0.05, Math.cos(c.el));
    c.el = Math.max(-1.553, Math.min(1.553, c.el + dy * step));
  } else {
    const step = dragRate() * 20;
    c.az += dx * step;
    c.el = Math.max(-1.553, Math.min(1.553, c.el - dy * step));
  }
}

export function zoomBy(factor: number): void {
  const { cam } = engine;
  if (cam.mode === 'look') {
    cam.targetFov = Math.max(MIN_FOV, Math.min(MAX_FOV, cam.targetFov * factor));
    return;
  }
  // Round a globe the zoom acts on the height above the surface, so each step feels the same all the way down.
  const r = focusRadiusKm();
  cam.targetDist = Math.min(MAX_CAMERA_DISTANCE_KM, Math.max(minDistanceFor(cam.focus), r + (cam.targetDist - r) * factor));
}

export function setTime(ttDays: number): void {
  engine.tt = Math.max(-MAX_TT_DAYS, Math.min(MAX_TT_DAYS, ttDays));
}

/** Earth's spin against the stars, radians per day. */
const EARTH_SPIN_RAD_PER_DAY = 2 * Math.PI * 1.00273781191135448;
let lastTt = Number.NaN;

/** Advance the simulation by `dt` real seconds and refresh every per-frame quantity. */
export function stepEngine(dt: number): void {
  const app = useApp.getState();
  const { cam, system } = engine;
  const step = Math.min(dt, 0.1);

  if (app.playing) setTime(engine.tt + (step * RATES[app.rateIndex].rate * app.direction) / SECONDS_PER_DAY);
  if (app.playing && engine.stopAt !== null && (engine.tt - engine.stopAt) * app.direction >= 0) {
    setTime(engine.stopAt);
    engine.stopAt = null;
    app.set({ playing: false });
  }
  engine.tourTick?.(step);
  engine.stageTick?.(step);
  // Close to the ground the view is carried round with Earth's spin.
  if (cam.focus === 'earth' && cam.mode === 'orbit' && !cam.lookTarget && cam.dist - R_EARTH_EQ_KM < EARTH_FOLLOW_ALTITUDE_KM && app.frozen.rotation === undefined && engine.tt !== lastTt && Math.abs(engine.tt - lastTt) < 1)
    cam.az += (engine.tt - lastTt) * EARTH_SPIN_RAD_PER_DAY;
  lastTt = engine.tt;
  // A frozen layer of motion is evaluated at the instant it was frozen.
  const at = (k: MotionKey): number => app.frozen[k] ?? engine.tt;
  system.update(engine.tt, at);
  const ef = icrsToEarthFixed(at('precession'), ttToUt(at('rotation')));
  engine.earthFixed = ef.matrix;
  const night = engine.night;
  if (night.on) {
    // Left by some other route (a tour, Reset view, a click on a body): the mode ends cleanly.
    if (cam.mode !== 'look' || cam.focus !== OBSERVER) { night.on = false; night.frame = null; if (cam.focus === OBSERVER) setFocus('earth'); useApp.getState().set({ night: false }); }
    else {
      system.graph.set(OBSERVER, apply(transpose(ef.matrix), geodeticToEarthFixed(night.lat, night.lon, OBSERVER_HEIGHT_KM)));
      night.frame = horizonFrame(night.lat, night.lon, ef.matrix);
    }
  }
  engine.orient.earth = transpose(ef.matrix);
  for (const id of ORIENTED_BODIES) engine.orient[id] = bodyToIcrs(id, at('helio'));
  // The Moon is placed on the orbiters clock, so it is turned on that clock too.
  engine.orient.moon = bodyToIcrs('moon', at('orbiters'));
  // Moons that keep one face to their planet (and Pluto and Charon to each other), then Ceres.
  const th = at('helio'), later = th + 0.02;
  const jNow = jupiterMoons(th), jLater = jupiterMoons(later);
  for (const id of LOCKED) {
    const r = id in jNow ? jNow[id as keyof typeof jNow] : system.tracks[id]?.positionAt(th);
    const r2 = id in jNow ? jLater[id as keyof typeof jNow] : system.tracks[id]?.positionAt(later);
    if (r && r2) engine.orient[id] = lockedFrame(r, r2, id === 'pluto' || id === 'charon');
  }
  engine.orient.ceres = ceresToIcrs(th);

  // Zoom in log space; focus glide decays exponentially.
  // Camera easing uses real elapsed time (not the clamped simulation step) so it converges even at low frame rates.
  const k = calm?.matches ? 1 : 1 - Math.exp(-Math.min(dt, 1) * 6);
  cam.dist = Math.exp(Math.log(cam.dist) + (Math.log(cam.targetDist) - Math.log(cam.dist)) * k);
  cam.fov = Math.exp(Math.log(cam.fov) + (Math.log(cam.targetFov) - Math.log(cam.fov)) * k);
  engine.view.fovRad = (cam.fov * Math.PI) / 180;
  if (cam.lookTarget) {
    // The screen center looks along -camDir. Ease that direction toward the target.
    const ce0 = Math.cos(cam.el);
    const look: Vec3 = [-ce0 * Math.cos(cam.az), -ce0 * Math.sin(cam.az), -Math.sin(cam.el)];
    const t = cam.lookTarget;
    const cosA = look[0] * t[0] + look[1] * t[1] + look[2] * t[2];
    const next = cosA > 0.99999999 ? t : normalize([look[0] + (t[0] - look[0]) * k, look[1] + (t[1] - look[1]) * k, look[2] + (t[2] - look[2]) * k]);
    if (cosA < -0.999) next[2] += 0.05; // straight behind: nudge off the antipode so the swing has a direction
    cam.el = Math.max(-1.553, Math.min(1.553, -Math.asin(Math.max(-1, Math.min(1, next[2])))));
    cam.az = Math.atan2(-next[1], -next[0]);
    if (next === t) cam.lookTarget = null;
  }
  const blendLen = length(cam.blend);
  cam.blend = blendLen < cam.dist * 1e-6 ? [0, 0, 0] : scale(cam.blend, 1 - k);

  if (night.on && night.frame) {
    if (cam.lookTarget) {
      // Swinging toward something: the height and bearing follow the swing.
      const c0 = Math.cos(cam.el), now = altAz([-c0 * Math.cos(cam.az), -c0 * Math.sin(cam.az), -Math.sin(cam.el)], night.frame);
      night.alt = now.alt; night.az = now.az;
    } else {
      // Otherwise the view is fixed to the ground and the sky turns through it.
      const look = fromAltAz(night.alt, night.az, night.frame);
      cam.el = Math.max(-1.553, Math.min(1.553, -Math.asin(Math.max(-1, Math.min(1, look[2])))));
      cam.az = Math.atan2(-look[1], -look[0]);
    }
  }
  const ce = Math.cos(cam.el);
  engine.camDir = normalize([ce * Math.cos(cam.az), ce * Math.sin(cam.az), Math.sin(cam.el)]);
  // Close over Earth the camera rides on the terrain: its height is counted from the ground at the spot it looks at, so it cannot sink into a mountain.
  const near = cam.focus === 'earth' && cam.mode === 'orbit' ? Math.max(0, Math.min(1, (600 - (cam.dist - R_EARTH_EQ_KM)) / 400)) : 0;
  groundEase += (engine.groundHeightKm - groundEase) * k;
  const lift = (engine.groundLiftKm = groundEase * near);
  engine.camOffset = add(cam.blend, scale(engine.camDir, cam.dist + lift));
  // Leaning toward the horizon, close over Earth: the camera swings out from above the spot it is looking at and looks back at it.
  cam.tilt += (cam.targetTilt - cam.tilt) * k;
  const range = cam.dist - R_EARTH_EQ_KM;
  const lean = cam.focus === 'earth' && cam.mode === 'orbit' && !cam.lookTarget ? cam.tilt * tiltAllowed(range) : 0;
  engine.tiltNow = lean;
  engine.camUp = null;
  if (lean > 1e-4 || Math.abs(cam.heading) > 1e-4 && cam.focus === 'earth' && cam.mode === 'orbit' && range < EARTH_TILT_ALTITUDE_KM * 2) {
    const up = engine.camDir;
    const east: Vec3 = [-Math.sin(cam.az), Math.cos(cam.az), 0], north: Vec3 = [-Math.sin(cam.el) * Math.cos(cam.az), -Math.sin(cam.el) * Math.sin(cam.az), ce];
    const ch = Math.cos(cam.heading), sh = Math.sin(cam.heading);
    const fwd: Vec3 = [north[0] * ch + east[0] * sh, north[1] * ch + east[1] * sh, north[2] * ch + east[2] * sh];
    const ct = Math.cos(lean), stl = Math.sin(lean);
    // From the spot on the ground to the camera: up, leaning back from the way it faces.
    const sw = Math.min(lean, SWING_TILT_RAD), cs = Math.cos(sw), ss = Math.sin(sw);
    const arm: Vec3 = normalize([up[0] * cs - fwd[0] * ss, up[1] * cs - fwd[1] * ss, up[2] * cs - fwd[2] * ss]);
    engine.camOffset = add(cam.blend, add(scale(up, R_EARTH_EQ_KM + lift), scale(arm, range)));
    // The view points `lean` away from straight down, toward the way the camera faces: past the horizon it looks at the sky.
    const out: Vec3 = normalize([up[0] * ct - fwd[0] * stl, up[1] * ct - fwd[1] * stl, up[2] * ct - fwd[2] * stl]);
    engine.camUp = normalize([fwd[0] * ct + up[0] * stl, fwd[1] * ct + up[1] * stl, fwd[2] * ct + up[2] * stl]);
    engine.camDir = out;
  }
  if (night.on && night.frame) engine.camUp = screenUp(night.alt, night.az, night.frame);
  engine.s = 1 / cam.dist;

  // While looking out from a node the scale tier is that of the node's surroundings, not the 1 m eye offset.
  const tier = cam.mode === 'look' ? (cam.focus === EYE && eyeReturn ? eyeReturn.tier : 1) : tierForDistance(cam.dist).index;
  if (tier !== app.tier) app.setTier(tier);
  if (cam.mode === 'orbit') {
    const level = levelForDistance(cam.dist).index;
    if (level !== app.level) app.set({ level });
  }
  const st = system.status;
  if (st.key !== app.statusKey || ef.clamped !== app.rotationClamped)
    app.set({ ephemerisReal: st.ephemerisReal, romanAvailable: st.romanAvailable, rotationClamped: ef.clamped, available: st.available, tleQuality: st.tleQuality, statusKey: st.key });
  // If the focused spacecraft has no position at this time, fall back to Earth.
  if (st.available[cam.focus] === false) {
    exitLook();
    setFocus('earth');
  }
}

/** How far the Milky Way's core sits from the center of the opening view, radians. */
const CORE_OFFSET = 16 * (Math.PI / 180);

/**
 * The direction the opening view looks along: toward the bright core of the Milky Way, so it fills
 * the background behind Earth. The core is put a little to one side, on whichever side turns the
 * camera farthest from the Sun, so as much of Earth's lit side shows as the date allows. Around
 * June the Sun is opposite the core and Earth is fully lit; around December the Sun is in front of
 * the core and the view is of Earth's night side. The lighting is never faked to hide that.
 */
export function openingLook(): Vec3 {
  const core = apply(GAL_TO_ICRS, [1, 0, 0]);
  const sun = normalize(engine.system.graph.relative('sun', 'earth'));
  const along = sun[0] * core[0] + sun[1] * core[1] + sun[2] * core[2];
  let side: Vec3 = [sun[0] - along * core[0], sun[1] - along * core[1], sun[2] - along * core[2]];
  // Sun in line with the core (in front of it or opposite): either side is as good, so use the galactic plane.
  if (length(side) < 0.05) side = apply(GAL_TO_ICRS, [0, -1, 0]);
  side = normalize(side);
  const c = Math.cos(CORE_OFFSET), k = Math.sin(CORE_OFFSET);
  return normalize([core[0] * c - side[0] * k, core[1] * c - side[1] * k, core[2] * c - side[2] * k]);
}

/** Back to the opening view: outside Earth with the Milky Way's core behind it, normal field of view. */
export function resetView(): void {
  exitLook();
  setTilt(0, 0);
  goToLevel(1);
  lookToward(openingLook());
  useApp.getState().set({ pin: null });
}

export function initCamera(): void {
  engine.system.update(engine.tt);
  const look = openingLook();
  engine.cam.az = Math.atan2(-look[1], -look[0]);
  engine.cam.el = -Math.asin(Math.max(-1, Math.min(1, look[2])));
}
