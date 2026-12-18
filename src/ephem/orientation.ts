/**
 * Body orientation: the rotation from a body-fixed frame (+z north pole, +x through the prime
 * meridian on the equator) to ICRS. Returned as a row-major matrix whose columns are the body axes.
 *
 * Earth uses this project's own precession + Earth Rotation Angle transform (core/frames.ts).
 * Every other body uses the IAU pole and prime-meridian model as implemented by astronomy-engine
 * (RotationAxis). Outside the ephemeris range the model is evaluated at the range limit.
 */
import { AstroTime, Body, RotationAxis } from 'astronomy-engine';
import { JULIAN_YEAR_DAYS } from '../core/constants';
import { cross, DEG, normalize, type Mat3, type Vec3 } from '../core/vec';
import { EPHEMERIS_VALID_YEARS } from './bodies';

const BODY: Record<string, Body> = {
  sun: Body.Sun, mercury: Body.Mercury, venus: Body.Venus, mars: Body.Mars, jupiter: Body.Jupiter,
  saturn: Body.Saturn, uranus: Body.Uranus, neptune: Body.Neptune, moon: Body.Moon,
};
export const ORIENTED_BODIES = Object.keys(BODY);

export function bodyToIcrs(id: string, ttDays: number): Mat3 {
  const limit = EPHEMERIS_VALID_YEARS * JULIAN_YEAR_DAYS;
  const t = Math.max(-limit, Math.min(limit, ttDays));
  const axis = RotationAxis(BODY[id], AstroTime.FromTerrestrialTime(t));
  const z = normalize([axis.north.x, axis.north.y, axis.north.z]);
  // Q: ascending node of the body's equator on the ICRS equator (RA = alpha0 + 90 deg).
  const q = normalize(cross([0, 0, 1], z));
  const m = cross(z, q);
  const w = axis.spin * DEG;
  const c = Math.cos(w), s = Math.sin(w);
  const x: Vec3 = [q[0] * c + m[0] * s, q[1] * c + m[1] * s, q[2] * c + m[2] * s];
  const y = cross(z, x);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

/** North pole of the ecliptic in ICRS. */
const ECLIPTIC_NORTH: Vec3 = [0, -Math.sin(23.4392911 * DEG), Math.cos(23.4392911 * DEG)];

/**
 * SIMPLIFIED orientation of a body that always keeps one face to its partner (every large moon here,
 * and Pluto and Charon to each other). Longitude 0 points at the partner and the pole is square to
 * the orbit, so the real few-degree rocking (libration) and any tilt of the spin to the orbit are
 * left out. `r` and `rLater` are the body's position relative to its partner now and a little later.
 *
 * Which of the two poles is "north" follows the IAU: for a planet's moon it is the one on the north
 * side of the solar system's plane (so backwards-orbiting Triton still has north up); for the dwarf
 * planet Pluto and its moon Charon it is the one the spin is counterclockwise about.
 */
export function lockedFrame(r: Vec3, rLater: Vec3, spinPole: boolean): Mat3 {
  let z = normalize(cross(r, rLater));
  if (!spinPole && z[0] * ECLIPTIC_NORTH[0] + z[1] * ECLIPTIC_NORTH[1] + z[2] * ECLIPTIC_NORTH[2] < 0) z = [-z[0], -z[1], -z[2]];
  const y = normalize(cross(z, [-r[0], -r[1], -r[2]]));
  const x = cross(y, z);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

/**
 * Ceres: IAU 2015 pole (RA 291.418, Dec +66.764 degrees) and prime meridian
 * W = 170.650 + 952.1532 degrees per day from J2000, from the Dawn mission.
 */
export function ceresToIcrs(ttDays: number): Mat3 {
  const a = 291.418 * DEG, d = 66.764 * DEG;
  const z: Vec3 = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  const q = normalize(cross([0, 0, 1], z));
  const m = cross(z, q);
  const w = ((170.65 + 952.1532 * ttDays) % 360) * DEG;
  const c = Math.cos(w), s = Math.sin(w);
  const x: Vec3 = [q[0] * c + m[0] * s, q[1] * c + m[1] * s, q[2] * c + m[2] * s];
  const y = cross(z, x);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}
