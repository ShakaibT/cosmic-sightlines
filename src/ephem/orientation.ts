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
