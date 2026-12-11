/**
 * Two-body motion round the Sun from orbital elements: closed, open and nearly parabolic orbits alike.
 *
 * SIMPLIFIED: a two-body orbit ignores the pull of the planets, so it drifts from the real path. To keep
 * the drift small each body carries many element sets (JPL Horizons' own full integration sampled every
 * two years, see scripts/fetch-smallbodies.mjs) and the set nearest in time is used. Where one set hands
 * over to the next the position steps by the drift between them.
 */
import { GM_SUN } from '../core/constants';
import { ICRS_TO_ECLIPTIC } from '../core/frames';
import { apply, DEG, transpose, type Vec3 } from '../core/vec';

/** [epoch, eccentricity, perihelion distance km, inclination, node, argument of perihelion (deg), time of perihelion]; ecliptic of J2000; days of TT from J2000. */
export type ElementSet = [number, number, number, number, number, number, number];
export interface SmallBodyOrbit { name: string; horizonsId: string; sets: ElementSet[] }
export interface SmallBodyFile { source: string; fetchedUtc: string; bodies: Record<string, SmallBodyOrbit> }

const ECLIPTIC_TO_ICRS = transpose(ICRS_TO_ECLIPTIC);
/** GM of the Sun in km^3 per day^2. */
const MU = GM_SUN * 86400 ** 2;
const SQRT_MU = Math.sqrt(MU);

/** Stumpff functions C(z) and S(z). */
function stumpff(z: number): [number, number] {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    return [(1 - Math.cos(s)) / z, (s - Math.sin(s)) / (s * z)];
  }
  if (z < -1e-6) {
    const s = Math.sqrt(-z);
    return [(Math.cosh(s) - 1) / -z, (Math.sinh(s) - s) / (s * -z)];
  }
  return [1 / 2 - z / 24 + (z * z) / 720, 1 / 6 - z / 120 + (z * z) / 5040];
}

/**
 * Position in the orbit plane (km; x toward perihelion, y in the direction of travel there) a time
 * `dtDays` after perihelion. Solves Kepler's equation in its universal form, which has one smooth
 * solution for every eccentricity, by Newton steps kept inside a bracket.
 */
export function inOrbitPlane(e: number, qKm: number, dtDays: number): [number, number] {
  const alpha = (1 - e) / qKm;
  let dt = dtDays;
  if (alpha > 0) {
    // A closed orbit repeats: keep within half a period of perihelion.
    const period = (2 * Math.PI) / (SQRT_MU * alpha ** 1.5);
    dt -= Math.round(dt / period) * period;
  }
  const target = SQRT_MU * dt;
  // F(chi) = e chi^3 S(alpha chi^2) + q chi rises steadily (its slope is the distance from the Sun), so its root is unique.
  const f = (chi: number): [number, number] => {
    const [c, s] = stumpff(alpha * chi * chi);
    return [e * chi ** 3 * s + qKm * chi - target, qKm + e * chi * chi * c];
  };
  let lo = 0, hi = target / qKm;
  if (target < 0) [lo, hi] = [hi, 0];
  // First guess: the mean motion on a closed orbit; on an open one the far-from-the-Sun limit, where sinh F = M/e.
  let chi = hi / 2;
  if (alpha > 0) chi = target * alpha;
  else if (alpha < 0) chi = Math.asinh((target * (-alpha) ** 1.5) / e) / Math.sqrt(-alpha);
  if (!(chi > lo && chi < hi)) chi = (lo + hi) / 2;
  for (let i = 0; i < 200; i++) {
    const [v, slope] = f(chi);
    if (v > 0) hi = chi; else lo = chi;
    let next = chi - v / slope;
    if (!(next > lo && next < hi)) next = (lo + hi) / 2;
    if (Math.abs(next - chi) <= 1e-14 * Math.max(1, Math.abs(chi))) { chi = next; break; }
    chi = next;
  }
  const [c, s] = stumpff(alpha * chi * chi);
  const speedAtPerihelion = Math.sqrt((MU * (1 + e)) / qKm);
  return [qKm - chi * chi * c, (dt - (chi ** 3 * s) / SQRT_MU) * speedAtPerihelion];
}

/** Turn a point in the orbit plane into ICRS axes. */
function toIcrs(set: ElementSet, x: number, y: number): Vec3 {
  const i = set[3] * DEG, node = set[4] * DEG, peri = set[5] * DEG;
  const cw = Math.cos(peri), sw = Math.sin(peri), cn = Math.cos(node), sn = Math.sin(node), ci = Math.cos(i), si = Math.sin(i);
  return apply(ECLIPTIC_TO_ICRS, [
    (cn * cw - sn * sw * ci) * x + (-cn * sw - sn * cw * ci) * y,
    (sn * cw + cn * sw * ci) * x + (-sn * sw + cn * cw * ci) * y,
    sw * si * x + cw * si * y,
  ]);
}

/** The element set whose epoch is nearest to the given time. */
export function nearestSet(sets: ElementSet[], ttDays: number): ElementSet {
  let lo = 0, hi = sets.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (sets[mid][0] <= ttDays) lo = mid; else hi = mid;
  }
  return Math.abs(sets[lo][0] - ttDays) <= Math.abs(sets[hi][0] - ttDays) ? sets[lo] : sets[hi];
}

/** Position relative to the Sun (km, ICRS axes) on one element set. */
export function positionOnSet(set: ElementSet, ttDays: number): Vec3 {
  const [x, y] = inOrbitPlane(set[1], set[2], ttDays - set[6]);
  return toIcrs(set, x, y);
}

/** Position relative to the Sun (km, ICRS axes) from the element set nearest in time. */
export function smallBodyPosition(orbit: SmallBodyOrbit, ttDays: number): Vec3 {
  return positionOnSet(nearestSet(orbit.sets, ttDays), ttDays);
}

/** Orbital period in days of a closed orbit; null for an open one. */
export function periodDays(set: ElementSet): number | null {
  if (set[1] >= 1) return null;
  return (2 * Math.PI) / (SQRT_MU * ((1 - set[1]) / set[2]) ** 1.5);
}

/**
 * The whole orbit as a line (km, ICRS axes, relative to the Sun): the full ellipse of a closed orbit,
 * or the stretch of an open one within `maxKm` of the Sun. Points are spaced evenly in angle from the Sun.
 */
export function orbitPath(set: ElementSet, samples: number, maxKm: number): Vec3[] {
  const e = set[1], p = set[2] * (1 + e);
  // Angle from perihelion at which the orbit reaches maxKm (or the far point of a closed orbit).
  const cosLimit = (p / maxKm - 1) / e;
  const limit = e < 1 && cosLimit < -1 ? Math.PI : Math.acos(Math.max(-1, Math.min(1, cosLimit)));
  const pts: Vec3[] = [];
  for (let k = 0; k <= samples; k++) {
    const nu = -limit + (2 * limit * k) / samples;
    const r = p / (1 + e * Math.cos(nu));
    pts.push(toIcrs(set, r * Math.cos(nu), r * Math.sin(nu)));
  }
  return pts;
}
