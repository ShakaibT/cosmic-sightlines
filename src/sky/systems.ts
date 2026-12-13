/**
 * Planetary systems round other stars, for the close-up view: the planets of each star (NASA Exoplanet
 * Archive, see scripts/fetch-exoplanets.mjs), their orbits, and the star's habitable zone.
 */
import { create } from 'zustand';
import type { Vec3 } from '../core/vec';

/** [temperature K, radius (Suns), mass (Suns), log10 luminosity (Suns), spectral type]; null where not known. */
export type SystemStar = [number | null, number | null, number | null, number | null, string | null];
/**
 * [letter, period (days), orbit size (au), eccentricity, argument of periastron (deg), mid-transit (days
 * from J2000), radius (Earths), 1 if that radius is an estimate from the mass, mass (Earths), mass kind
 * (0 measured, 1 minimum, 2 estimated from the radius), equilibrium temperature K, starlight received
 * (Earth = 1), year found, index into methods].
 */
export type SystemPlanet = [string, number | null, number | null, number | null, number | null, number | null, number | null, number, number | null, number, number | null, number | null, number | null, number];
export type PlanetSystem = [SystemStar, SystemPlanet[]];

const T_SUN = 5772;

/** The star's luminosity in Suns: as listed, or from its size and temperature, or null. */
export function luminosity(star: SystemStar): number | null {
  if (star[3] !== null) return 10 ** star[3];
  if (star[0] !== null && star[1] !== null) return star[1] ** 2 * (star[0] / T_SUN) ** 4;
  return null;
}

/**
 * Orbit size in au: as listed, or from the period and the star's mass by Kepler's third law
 * (a³ = M P², with a in au, M in Suns and P in years). `derived` says which.
 */
export function orbitAu(p: SystemPlanet, star: SystemStar): { au: number; derived: boolean } | null {
  if (p[2] !== null) return { au: p[2], derived: false };
  if (p[1] !== null && star[2] !== null) return { au: Math.cbrt(star[2] * (p[1] / 365.25) ** 2), derived: true };
  return null;
}

/** Kopparapu et al. 2014 (ApJ 787, L29), table 1, for a planet of one Earth mass: S☉, a, b, c, d. */
const HZ = {
  recentVenus: [1.776, 2.136e-4, 2.533e-8, -1.332e-11, -3.097e-15],
  runawayGreenhouse: [1.107, 1.332e-4, 1.58e-8, -8.308e-12, -1.931e-15],
  maximumGreenhouse: [0.356, 6.171e-5, 1.698e-9, -3.198e-12, -5.575e-16],
  earlyMars: [0.32, 5.547e-5, 1.526e-9, -2.874e-12, -5.011e-16],
} as const;
export const HZ_MIN_K = 2600, HZ_MAX_K = 7200;

export interface HabitableZone {
  /** au from the star: the cautious zone (runaway greenhouse to maximum greenhouse). */
  inner: number; outer: number;
  /** au: the generous zone (recent Venus to early Mars). */
  innerWide: number; outerWide: number;
  /** The star is cooler or hotter than the range the formula was made for; its nearest end was used. */
  outOfRange: boolean;
}

/**
 * Where a planet like Earth could keep liquid water on its surface, by the Kopparapu et al. 2014
 * formula: the starlight needed at each edge depends on the star's temperature, and the distance
 * follows from the star's luminosity. Null without a temperature and luminosity.
 */
export function habitableZone(star: SystemStar): HabitableZone | null {
  const lum = luminosity(star), teff = star[0];
  if (lum === null || teff === null) return null;
  const t = Math.max(HZ_MIN_K, Math.min(HZ_MAX_K, teff)) - 5780;
  const at = (c: readonly number[]) => Math.sqrt(lum / (c[0] + c[1] * t + c[2] * t ** 2 + c[3] * t ** 3 + c[4] * t ** 4));
  return { inner: at(HZ.runawayGreenhouse), outer: at(HZ.maximumGreenhouse), innerWide: at(HZ.recentVenus), outerWide: at(HZ.earlyMars), outOfRange: teff < HZ_MIN_K || teff > HZ_MAX_K };
}

/** 'inside' the cautious zone, 'edge' (in the generous zone only), 'hot' or 'cold'; null if unknown. */
export function zoneOf(au: number, hz: HabitableZone | null): 'hot' | 'edge' | 'inside' | 'cold' | null {
  if (!hz) return null;
  if (au < hz.innerWide) return 'hot';
  if (au > hz.outerWide) return 'cold';
  return au >= hz.inner && au <= hz.outer ? 'inside' : 'edge';
}

/** Solve Kepler's equation M = E − e sin E for the eccentric anomaly. */
export function eccentricAnomaly(meanAnomaly: number, e: number): number {
  let E = e < 0.8 ? meanAnomaly : Math.PI;
  for (let i = 0; i < 30; i++) {
    const d = (E - e * Math.sin(E) - meanAnomaly) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

/** The orbit's shape as drawn: eccentricity and argument of periastron are used only when both are listed. */
export function shapeOf(p: SystemPlanet): { e: number; omega: number } {
  return p[3] !== null && p[4] !== null && p[3] > 0 && p[3] < 0.95 ? { e: p[3], omega: (p[4] * Math.PI) / 180 } : { e: 0, omega: Math.PI / 2 };
}

/**
 * A point on the orbit, in au, in the orbit's own plane: +y is toward the Sun (so toward us), +x is to
 * one side. `trueAnomaly` is the angle from periastron.
 */
export function orbitPoint(au: number, e: number, omega: number, trueAnomaly: number): [number, number] {
  const r = (au * (1 - e * e)) / (1 + e * Math.cos(trueAnomaly)), th = trueAnomaly + omega;
  return [r * Math.cos(th), r * Math.sin(th)];
}

/**
 * Where the planet is on its orbit at a date (days from J2000), as [x, y] in au, and whether that
 * place is real. A transiting planet crosses the line to us (+y) at its measured mid-transit time, so
 * its place follows from that and its period. For any other planet the starting place is not known:
 * it starts on the +x side at J2000 and `known` is false.
 */
export function planetAt(p: SystemPlanet, star: SystemStar, ttDays: number): { xy: [number, number]; known: boolean } | null {
  const orbit = orbitAu(p, star);
  if (!orbit) return null;
  const { e, omega } = shapeOf(p);
  // The period: as listed, or from the orbit size and the star's mass.
  const period = p[1] ?? (star[2] !== null ? Math.sqrt(orbit.au ** 3 / star[2]) * 365.25 : null);
  if (period === null) return { xy: orbitPoint(orbit.au, e, omega, -omega), known: false };
  const known = p[5] !== null;
  // True anomaly at the reference moment: at transit the planet is on +y (angle 90° from +x); otherwise on +x.
  const f0 = (known ? Math.PI / 2 : 0) - omega;
  const E0 = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(f0 / 2), Math.sqrt(1 + e) * Math.cos(f0 / 2));
  const M = E0 - e * Math.sin(E0) + (2 * Math.PI * (ttDays - (p[5] ?? 0))) / period;
  const E = eccentricAnomaly(((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), e);
  const f = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  return { xy: orbitPoint(orbit.au, e, omega, f), known };
}

/**
 * The two directions the orbits are drawn in, for a star in direction `dir` from the Sun: `toSun`
 * points back at us, `side` is square to it and to the sky's north. Planes of transiting planets
 * really do contain the line to us; how they are turned about that line is not known.
 */
export function orbitAxes(dir: Vec3): { toSun: Vec3; side: Vec3; up: Vec3 } {
  const toSun: Vec3 = [-dir[0], -dir[1], -dir[2]];
  const n: Vec3 = Math.abs(dir[2]) > 0.99 ? [1, 0, 0] : [0, 0, 1];
  const s: Vec3 = [n[1] * toSun[2] - n[2] * toSun[1], n[2] * toSun[0] - n[0] * toSun[2], n[0] * toSun[1] - n[1] * toSun[0]];
  const l = Math.hypot(s[0], s[1], s[2]);
  const side: Vec3 = [s[0] / l, s[1] / l, s[2] / l];
  const up: Vec3 = [side[1] * toSun[2] - side[2] * toSun[1], side[2] * toSun[0] - side[0] * toSun[2], side[0] * toSun[1] - side[1] * toSun[0]];
  return { toSun, side, up };
}

/** A star's colour from its temperature, for the drawn disc (a plain blackbody-like ramp, not measured). */
export function starColour(teff: number | null): string {
  const t = teff ?? T_SUN;
  if (t < 3000) return '#ff9a5c';
  if (t < 4000) return '#ffb67a';
  if (t < 5200) return '#ffd9a8';
  if (t < 6000) return '#fff1d6';
  if (t < 7500) return '#f8f6ff';
  return '#cfdcff';
}

/** A plain-words size class from the radius in Earths. */
export function sizeClass(radiusEarths: number | null): string {
  if (radiusEarths === null) return 'size not known';
  if (radiusEarths < 0.8) return 'smaller than Earth';
  if (radiusEarths < 1.25) return 'about Earth’s size';
  if (radiusEarths < 2) return 'super-Earth';
  if (radiusEarths < 6) return 'Neptune-like';
  return 'gas giant';
}

/** Our own planets, for the comparison rings: name, orbit size (au), period (days). */
export const SOLAR_PLANETS: [string, number, number][] = [
  ['Mercury', 0.387, 87.97], ['Venus', 0.723, 224.7], ['Earth', 1, 365.26], ['Mars', 1.524, 686.98],
  ['Jupiter', 5.203, 4332.6], ['Saturn', 9.537, 10759], ['Uranus', 19.19, 30687], ['Neptune', 30.07, 60190],
];

/** Systems offered by name in the menu: the archive's name, and the better-known name where it differs. */
export const FEATURED_SYSTEMS: { host: string; label?: string; why: string }[] = [
  { host: 'TRAPPIST-1', why: 'seven Earth-sized planets, three in the habitable zone' },
  { host: 'Proxima Cen', label: 'Proxima Centauri', why: 'the nearest star to the Sun' },
  { host: "Barnard's star", label: 'Barnard’s Star', why: 'four small planets, six light-years away' },
  { host: 'tau Cet', label: 'Tau Ceti', why: 'a Sun-like star twelve light-years away' },
  { host: '55 Cnc', label: '55 Cancri', why: 'five planets, one a lava world' },
  { host: 'TOI-700', why: 'two Earth-sized planets in the habitable zone' },
  { host: 'Kepler-186', why: 'the first Earth-sized planet found in a habitable zone' },
  { host: 'KOI-351', label: 'Kepler-90', why: 'eight planets, as many as the Sun' },
  { host: 'HD 110067', why: 'six planets keeping time with each other' },
  { host: '51 Peg', label: '51 Pegasi', why: 'the first planet found round a Sun-like star' },
  { host: 'HR 8799', why: 'four giant planets seen directly, far from their star' },
  { host: 'Kepler-452', why: 'an Earth-like year round a Sun-like star' },
];

interface SystemsData {
  systems: Record<string, PlanetSystem> | null;
  methods: string[];
  fetchedUtc: string | null;
  loading: boolean;
  /** The star whose system is open, by the archive's name. */
  open: string | null;
  /** Draw our own planets' orbits at the same scale. */
  compare: boolean;
}
export const useSystems = create<SystemsData>(() => ({ systems: null, methods: [], fetchedUtc: null, loading: false, open: null, compare: false }));

let pending: Promise<void> | null = null;
/** Fetch the planets file once, on first use. */
export function loadSystems(): Promise<void> {
  if (useSystems.getState().systems) return Promise.resolve();
  pending ??= (async () => {
    useSystems.setState({ loading: true });
    try {
      const r = await fetch('/data/sky/systems.json');
      if (!r.ok) throw new Error(String(r.status));
      const f = (await r.json()) as { systems: Record<string, PlanetSystem>; methods: string[]; fetchedUtc: string };
      useSystems.setState({ systems: f.systems, methods: f.methods, fetchedUtc: f.fetchedUtc, loading: false });
    } catch { useSystems.setState({ loading: false }); pending = null; }
  })();
  return pending;
}
