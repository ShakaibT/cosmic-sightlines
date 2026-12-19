/**
 * A star's orbit about the center of mass it shares with a companion, as astrometry describes it.
 * Arithmetic only: nothing here draws. The same formulas as pipeline/gaia_pipeline/orbit.py, which
 * does the fitting; a test checks the two agree on the shipped data.
 *
 * Angles on the sky are measured from north toward east. `north` and `east` are offsets from the
 * center of mass in whatever unit the Thiele-Innes constants carry (milliarcseconds in the data).
 */
export interface ThieleInnes { A: number; B: number; F: number; G: number }
export interface OrbitShape { period: number; eccentricity: number; tPeriastron: number; ti: ThieleInnes }

/** Solve Kepler's equation E - e sin E = M by Newton's method, for e < 1. */
export function eccentricAnomaly(meanAnomaly: number, e: number): number {
  const twoPi = 2 * Math.PI;
  const m = ((((meanAnomaly + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  let big = m + (e * Math.sin(m)) / Math.sqrt(1 - 2 * e * Math.cos(m) + e * e + 1e-300);
  for (let k = 0; k < 60; k++) {
    const step = (big - e * Math.sin(big) - m) / (1 - e * Math.cos(big));
    big -= step;
    if (Math.abs(step) < 1e-14) break;
  }
  return big;
}

/** Place on the orbit in its own plane, in units of the semi-major axis, x toward periastron. Times in days. */
export function orbitXY(tDays: number, period: number, e: number, tPeriastron: number): [number, number] {
  const big = eccentricAnomaly((2 * Math.PI * (tDays - tPeriastron)) / period, e);
  return [Math.cos(big) - e, Math.sqrt(1 - e * e) * Math.sin(big)];
}

/** Thiele-Innes constants from the semi-major axis and the inclination, node and argument of periastron (radians). */
export function thieleInnes(a: number, inclination: number, node: number, argPeri: number): ThieleInnes {
  const ci = Math.cos(inclination), cn = Math.cos(node), sn = Math.sin(node), cw = Math.cos(argPeri), sw = Math.sin(argPeri);
  return { A: a * (cw * cn - sw * sn * ci), B: a * (cw * sn + sw * cn * ci), F: a * (-sw * cn - cw * sn * ci), G: a * (-sw * sn + cw * cn * ci) };
}

/**
 * Semi-major axis and angles (radians) from Thiele-Innes constants, the node in [0, 180 degrees):
 * astrometry cannot tell an orbit from the one with node and periastron both turned half a circle.
 */
export function campbell(ti: ThieleInnes): { a: number; inclination: number; node: number; argPeri: number } {
  const u = (ti.A ** 2 + ti.B ** 2 + ti.F ** 2 + ti.G ** 2) / 2, v = ti.A * ti.G - ti.B * ti.F;
  const a = Math.sqrt(u + Math.sqrt(Math.max(u * u - v * v, 0)));
  const plus = Math.atan2(ti.B - ti.F, ti.A + ti.G), minus = Math.atan2(-ti.B - ti.F, ti.A - ti.G);
  let node = (plus - minus) / 2, argPeri = (plus + minus) / 2;
  if (node < 0) { node += Math.PI; argPeri += Math.PI; } else if (node >= Math.PI) { node -= Math.PI; argPeri += Math.PI; }
  const twoPi = 2 * Math.PI;
  return { a, inclination: Math.acos(Math.max(-1, Math.min(1, v / (a * a)))), node, argPeri: ((argPeri % twoPi) + twoPi) % twoPi };
}

/**
 * Where the star is at a time: offsets north and east of the center of mass, and `away`, its offset
 * along the line of sight (positive is farther from us). `away` takes the node as given; with the
 * node in [0, 180) from astrometry alone its sign is a convention, and only a radial velocity can
 * say which half of the orbit is the near one.
 */
export function starOffset(o: OrbitShape, tDays: number): { north: number; east: number; away: number } {
  const [x, y] = orbitXY(tDays, o.period, o.eccentricity, o.tPeriastron);
  const c = campbell(o.ti), si = Math.sin(c.inclination);
  return { north: o.ti.A * x + o.ti.F * y, east: o.ti.B * x + o.ti.G * y, away: c.a * si * (Math.sin(c.argPeri) * x + Math.cos(c.argPeri) * y) };
}

/**
 * What one Gaia measurement sees of an offset on the sky: its component along the scan direction,
 * whose position angle is theta (radians, from north toward east). One number, not a position.
 */
export function alongScan(north: number, east: number, thetaRad: number): number {
  return east * Math.sin(thetaRad) + north * Math.cos(thetaRad);
}

/** Calendar year (Julian) for a time in days from J2017.5, the Gaia DR4 reference epoch. */
export const yearOf = (tDays: number): number => 2017.5 + tDays / 365.25;
