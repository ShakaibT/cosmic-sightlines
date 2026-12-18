/** Going to another star's planetary system and coming back: the scene node, the camera, the clock. */
import { AU_KM, PC_KM } from '../core/constants';
import { RATES } from '../core/time';
import { add, normalize, type Vec3 } from '../core/vec';
import { engine, exitLook, goToTier, lookToward, relToCamera, setFocus } from '../engine';
import { useApp } from '../state/store';
import { loadHosts, useHosts } from './hosts';
import { FEATURED_SYSTEMS, loadSystems, orbitAu, orbitAxes, planetAt, SOLAR_PLANETS, useSystems, type PlanetSystem } from './systems';

/** The scene node the open system's star sits on. */
export const EXO = 'exo';

export interface OpenSystem {
  name: string;
  system: PlanetSystem;
  /** Parsecs from the Sun, ICRS axes. */
  posPc: Vec3;
  distPc: number;
  axes: ReturnType<typeof orbitAxes>;
  /** The largest orbit drawn, au. */
  maxAu: number;
}

/** The system now open, with where it is, or null. */
export function openSystem(): OpenSystem | null {
  const { open, systems } = useSystems.getState();
  if (!open || !systems?.[open]) return null;
  const h = useHosts.getState().hosts.find((x) => x[0] === open);
  if (!h) return null;
  const system = systems[open], distPc = Math.hypot(h[1], h[2], h[3]);
  const maxAu = Math.max(0.01, ...system[1].map((p) => orbitAu(p, system[0])?.au ?? 0));
  return { name: open, system, posPc: [h[1], h[2], h[3]], distPc, axes: orbitAxes([h[1] / distPc, h[2] / distPc, h[3] / distPc]), maxAu };
}

/** A point of the orbit plane, given in au, as kilometers from the camera. */
export function exoPointKm(o: OpenSystem, xy: [number, number]): Vec3 {
  const { side, toSun } = o.axes;
  return add(relToCamera(EXO), [(side[0] * xy[0] + toSun[0] * xy[1]) * AU_KM, (side[1] * xy[0] + toSun[1] * xy[1]) * AU_KM, (side[2] * xy[0] + toSun[2] * xy[1]) * AU_KM]);
}

/** Where planet `i` of the open system is now, kilometers from the camera; null if it has no orbit to draw. */
export function exoPlanetKm(o: OpenSystem, i: number): Vec3 | null {
  const at = planetAt(o.system[1][i], o.system[0], engine.tt);
  return at ? exoPointKm(o, at.xy) : null;
}

/** Frame the view on orbits out to `au`, from our side of the star and above the orbits. */
function frame(o: OpenSystem, au: number): void {
  const { side, toSun, up } = o.axes;
  const from = normalize([up[0] * 0.72 + toSun[0] * 0.62 + side[0] * 0.3, up[1] * 0.72 + toSun[1] * 0.62 + side[1] * 0.3, up[2] * 0.72 + toSun[2] * 0.62 + side[2] * 0.3]);
  lookToward([-from[0], -from[1], -from[2]]);
  engine.cam.targetDist = au * AU_KM * 3.1;
}

/** The clock as it was before the first system was opened, put back on leaving. */
let clockBefore: { rateIndex: number; playing: boolean; autoRate: boolean } | null = null;

/** Fly to a star's planetary system. False if the star or its planets are not in the data. */
export async function visitSystem(name: string): Promise<boolean> {
  await loadSystems();
  // A link can ask for a system before the list of stars has arrived.
  if (!useHosts.getState().hosts.length) await loadHosts();
  const h = useHosts.getState().hosts.find((x) => x[0] === name);
  if (!h || !useSystems.getState().systems?.[name]) return false;
  const graph = engine.system.graph;
  if (!graph.has(EXO)) graph.add({ id: EXO, parent: 'ssb' });
  graph.set(EXO, [h[1] * PC_KM, h[2] * PC_KM, h[3] * PC_KM]);
  engine.system.exoLabel = FEATURED_SYSTEMS.find((f) => f.host === name)?.label ?? name;
  if (!useSystems.getState().open) { const app = useApp.getState(); clockBefore = { rateIndex: app.rateIndex, playing: app.playing, autoRate: app.autoRate }; }
  useSystems.setState({ open: name, compare: false });
  const o = openSystem()!;
  exitLook();
  setFocus(EXO);
  frame(o, o.maxAu);
  // A clock speed at which the inner planet takes a few seconds to go round.
  const periods = o.system[1].map((p) => p[1]).filter((p): p is number => p !== null);
  const fastest = periods.length ? Math.min(...periods) : 365;
  const label = fastest < 3 ? '6 hours/s' : fastest < 20 ? '1 day/s' : fastest < 150 ? '1 week/s' : fastest < 2000 ? '30 days/s' : '1 year/s';
  setTimeout(() => { useApp.getState().setRateIndex(RATES.findIndex((r) => r.label === label)); useApp.getState().set({ playing: true }); }, 0);
  return true;
}

/** Show or hide our own planets' orbits at the same scale, and stand back far enough to see what is drawn. */
export function setCompare(on: boolean): void {
  useSystems.setState({ compare: on });
  const o = openSystem();
  if (!o) return;
  // With the comparison on, step back to whichever of our planets' orbits first encloses the system (at least Earth's).
  const reach = SOLAR_PLANETS.find((p) => p[1] >= Math.max(1, o.maxAu))?.[1] ?? o.maxAu;
  frame(o, on ? Math.max(o.maxAu, reach) : o.maxAu);
}

/** Leave the system and return to the stars round the Sun. */
export function leaveSystem(): void {
  if (!useSystems.getState().open) return;
  useSystems.setState({ open: null, compare: false });
  // The clock was sped up to make the planets go round; it goes back to how it was.
  if (clockBefore) { const app = useApp.getState(); app.setRateIndex(clockBefore.rateIndex, false); app.set({ playing: clockBefore.playing, autoRate: clockBefore.autoRate }); clockBefore = null; }
  if (engine.cam.focus === EXO) goToTier(4);
}
