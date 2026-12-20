/** Going to a black hole and coming back: the camera's set views, the switches of the close-up, the clock. */
import { create } from 'zustand';
import { AU_KM } from '../core/constants';
import { RATES } from '../core/time';
import { add, scale, type Vec3 } from '../core/vec';
import { engine, exitLook, exitNightSky, goToLevel, lookToward, motionTime, relToCamera, setFocus, setTime } from '../engine';
import { useApp } from '../state/store';
import { closestApproaches, holeById, horizonKm, isHole, SGRA, skyAxes, starAxisKm, starFromHoleKm, STARS, yearToTt, type BlackHole } from './blackholes';
import type { SStar } from './sstars.generated';

interface HoleSwitches {
  /** The Event Horizon Telescope's picture laid over the hole, with the measured ring drawn. */
  picture: boolean;
  /** Our planets' orbits drawn round the hole at the same scale. */
  compare: boolean;
  /** The lines of the stars' orbits (the stars themselves are always drawn). */
  orbits: boolean;
}
export const useHole = create<HoleSwitches>(() => ({ picture: false, compare: false, orbits: true }));

export const S2: SStar = STARS.find((s) => s[0] === 'S2')!;
/** The camera's distance in the close view: thirty times the horizon's radius, from where the shadow is about a quarter of the view's height. */
export const CLOSE_RADII = 30;
/** The camera's distance in the view of S2's orbit, km. */
const ORBIT_VIEW_KM = 3 * starAxisKm(S2) * (1 + S2[2]);

/** The hole in focus, or null. */
export const holeInFocus = (): BlackHole | null => holeById(engine.cam.focus);

/** The clock as it was before a visit set it, put back on leaving. */
let clockBefore: { rateIndex: number; playing: boolean; autoRate: boolean } | null = null;
function setClock(label: string): void {
  const app = useApp.getState();
  if (!clockBefore) clockBefore = { rateIndex: app.rateIndex, playing: app.playing, autoRate: app.autoRate };
  // After this turn: changing the focus sets the automatic speed for the new distance first.
  setTimeout(() => { useApp.getState().setRateIndex(RATES.findIndex((r) => r.label === label)); useApp.getState().set({ playing: true }); }, 0);
}
/** Put the clock back as it was (called when the visitor goes anywhere else). */
export function restoreClock(): void {
  if (!clockBefore) return;
  const app = useApp.getState();
  app.setRateIndex(clockBefore.rateIndex, false);
  app.set({ playing: clockBefore.playing, autoRate: clockBefore.autoRate });
  clockBefore = null;
}

/** Look at the hole from our side of it, north up: the direction Earth sees it from. */
export function viewFromEarth(h: BlackHole): void {
  lookToward(skyAxes(h).away);
}
/** Close in: the shadow and the bent sky round it. */
export function viewClose(h: BlackHole): void {
  engine.cam.targetDist = CLOSE_RADII * horizonKm(h);
}
/** Stand back to take in S2's orbit, with the clock at a year a second. */
export function viewOrbits(): void {
  engine.cam.targetDist = ORBIT_VIEW_KM;
  setClock('1 year/s');
}

/** Fly to a black hole. It opens close in, seen from Earth's side. */
export function visitHole(id: string): boolean {
  const h = holeById(id);
  if (!h) return false;
  if (engine.night.on) exitNightSky();
  exitLook();
  // Coming from the other hole, the clock set for its stars goes back first.
  if (engine.cam.focus !== h.id) restoreClock();
  setFocus(h.id);
  viewFromEarth(h);
  viewClose(h);
  return true;
}
/** The zoom level a hole sits in: the Milky Way for ours, the superclusters (Virgo among them) for M87*. */
export const wideLevel = (h: BlackHole): number => (h.id === 'sgra' ? 5 : 7);
/** Leave for the wide view the hole sits in: the Milky Way, or the Local Group and beyond. */
export function leaveHole(): void {
  const h = holeInFocus();
  if (!h) return;
  restoreClock();
  goToLevel(wideLevel(h));
}

/**
 * Set the date to five months before a closest approach of S2 and watch it swing round, from Earth's
 * side: the pass of May 2018 that GRAVITY followed, or the next one after the date on the clock.
 */
export function watchS2(which: 'measured' | 'next'): void {
  if (engine.cam.focus !== SGRA.id) visitHole(SGRA.id);
  const at = which === 'measured' ? yearToTt(S2[6]) : closestApproaches(S2, motionTime('stars')).next;
  // If the stars' clock is frozen the date would not show; the visitor unfreezes it from Motions.
  setTime(at - 150);
  viewFromEarth(SGRA);
  engine.cam.targetDist = 1400 * AU_KM;
  setClock('30 days/s');
}

/** A star of Sagittarius A* from the camera, km. */
export const starFromCameraKm = (s: SStar): Vec3 => add(relToCamera(SGRA.id), starFromHoleKm(s, motionTime('stars')));
/** A point of one of our planets' orbits as drawn round a hole (in the plane of our sky, toward the lower left), from the camera, km. */
export function ringPointKm(h: BlackHole, au: number): Vec3 {
  const { east, north } = skyAxes(h), k = au * AU_KM * Math.SQRT1_2;
  return add(relToCamera(h.id), add(scale(east, k), scale(north, -k)));
}
export { isHole };
