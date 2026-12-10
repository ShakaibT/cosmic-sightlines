/**
 * Where a telescope can and cannot point. Pure functions, unit-tested.
 *
 * Field of regard: the part of the sky a spacecraft may point at, set by the allowed angle between
 * the boresight and the Sun. Limits and their sources are in PLAN.md and the telescope registry.
 */
import { R_EARTH_EQ_KM } from '../core/constants';
import { angleBetween, DEG, dot, length, type Vec3 } from '../core/vec';

export interface SunAngleLimits { min: number; max: number }
/** Roman: 54 to 126 degrees from the Sun (Roman mission visibility code, see PLAN.md finding 9). */
export const ROMAN_FIELD_OF_REGARD: SunAngleLimits = { min: 54, max: 126 };
/** JWST: 85 to 135 degrees from the Sun (JWST User Documentation, "JWST Observatory Coordinate System and Field of Regard"). */
export const JWST_FIELD_OF_REGARD: SunAngleLimits = { min: 85, max: 135 };

/** Angle in degrees between a target direction and the Sun, both as seen from the spacecraft. */
export const sunAngleDeg = (targetDir: Vec3, toSun: Vec3): number => angleBetween(targetDir, toSun) / DEG;

export const inFieldOfRegard = (sunAngle: number, lim: SunAngleLimits): boolean => sunAngle >= lim.min && sunAngle <= lim.max;

/** Fraction of the whole sky inside the field of regard at any one moment. */
export const skyFraction = (lim: SunAngleLimits): number => (Math.cos(lim.min * DEG) - Math.cos(lim.max * DEG)) / 2;

export interface VisibilityWindow { start: number; end: number }
/**
 * When a fixed target is inside the field of regard between two times (TT days).
 * `toSunAt` gives the spacecraft-to-Sun vector at a time. Edges are found to `stepDays`.
 */
export function visibilityWindows(targetDir: Vec3, toSunAt: (tt: number) => Vec3, lim: SunAngleLimits, start: number, end: number, stepDays = 0.5): { windows: VisibilityWindow[]; fraction: number } {
  const windows: VisibilityWindow[] = [];
  let open: number | null = null, visible = 0, n = 0;
  for (let t = start; t <= end; t += stepDays, n++) {
    const ok = inFieldOfRegard(sunAngleDeg(targetDir, toSunAt(t)), lim);
    if (ok) visible++;
    if (ok && open === null) open = t;
    if (!ok && open !== null) { windows.push({ start: open, end: t }); open = null; }
  }
  if (open !== null) windows.push({ start: open, end });
  return { windows, fraction: n ? visible / n : 0 };
}

/**
 * Angular radius in degrees of the disc that Earth (plus a margin above the surface, km) blocks,
 * for an observer at geocentric distance `rKm`. Earth is taken as a sphere of equatorial radius.
 */
export const earthBlockedRadiusDeg = (rKm: number, marginKm = 0): number => Math.asin(Math.min(1, (R_EARTH_EQ_KM + marginKm) / rKm)) / DEG;

/** Does Earth block the direction `dir` (unit vector) for an observer at geocentric position `obs` (km)? */
export function earthBlocks(obs: Vec3, dir: Vec3, marginKm = 0): boolean {
  const r = length(obs);
  const cosToNadir = -dot(obs, dir) / r;
  return Math.acos(Math.max(-1, Math.min(1, cosToNadir))) / DEG < earthBlockedRadiusDeg(r, marginKm);
}

/** Fraction of an orbit (sampled positions, km) during which Earth blocks a fixed direction. */
export function occultedFraction(orbit: Vec3[], dir: Vec3, marginKm = 0): number {
  return orbit.filter((p) => earthBlocks(p, dir, marginKm)).length / orbit.length;
}
