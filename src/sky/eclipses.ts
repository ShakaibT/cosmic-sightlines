/**
 * Shadows between round bodies: how much of the Sun shows from a point, what kind of eclipse an instant is,
 * where the Moon's shadow meets the ground, phases, and a search for the next eclipse. No rendering here.
 *
 * SIMPLIFIED: the Sun is a disc of even brightness; bodies are spheres (Earth's flattening is used only to
 * name the place under the shadow); positions are for one instant, with no light-travel delay or aberration,
 * so a time can differ from a published one by up to about a minute.
 */
import { R_EARTH_EQ_KM, R_MOON_KM, R_SUN_KM, WGS84_F } from '../core/constants';
import { apply, cross, dot, length, normalize, scale, sub, type Mat3, type Vec3 } from '../core/vec';

/**
 * Earth's radius as a shadow-caster on the Moon, km. The air makes the shadow larger than the solid globe's:
 * Danjon's rule as NASA's lunar eclipse catalogue applies it, "Ru = 1.01 * Pm - Ss + Ps", where the 1.01
 * also allows for Earth's flattening (eclipse.gsfc.nasa.gov/LEcat5/shadow.html, read 2026-12-13).
 */
export const EARTH_SHADOW_RADIUS_KM = 1.01 * R_EARTH_EQ_KM;

/** Area shared by two discs of radius `a` and `b` whose centres are `d` apart. */
export function discOverlap(a: number, b: number, d: number): number {
  if (d >= a + b) return 0;
  const small = Math.min(a, b);
  if (d <= Math.abs(a - b)) return Math.PI * small * small;
  const x = (d * d + a * a - b * b) / (2 * d), y = d - x;
  return a * a * Math.acos(Math.max(-1, Math.min(1, x / a))) + b * b * Math.acos(Math.max(-1, Math.min(1, y / b)))
    - 0.5 * Math.sqrt(Math.max(0, (-d + a + b) * (d + a - b) * (d - a + b) * (d + a + b)));
}

export interface Ball { pos: Vec3; radiusKm: number }

/** How the Sun and a body in front of it look from a point: angular radii and the angle between their centres, radians. */
export function discsFrom(point: Vec3, sun: Ball, body: Ball): { sunRadius: number; bodyRadius: number; apart: number; inFront: boolean } {
  const s = sub(sun.pos, point), o = sub(body.pos, point);
  const ds = length(s), dO = length(o);
  return {
    sunRadius: Math.asin(Math.min(1, sun.radiusKm / ds)),
    bodyRadius: Math.asin(Math.min(1, body.radiusKm / dO)),
    apart: Math.atan2(length(cross(s, o)), dot(s, o)),
    inFront: dO < ds,
  };
}

/** Share of the Sun's disc left showing from a point when a round body may be in the way: 1 in full sunlight, 0 in the umbra. */
export function sunShowing(point: Vec3, sun: Ball, body: Ball): number {
  const v = discsFrom(point, sun, body);
  if (!v.inFront || v.apart >= v.sunRadius + v.bodyRadius) return 1;
  return Math.max(0, 1 - discOverlap(v.sunRadius, v.bodyRadius, v.apart) / (Math.PI * v.sunRadius * v.sunRadius));
}

/** The least share of the Sun showing past any of several bodies (shadows are not combined, the deepest wins). */
export const sunShowingPast = (point: Vec3, sun: Ball, bodies: Ball[]): number => Math.min(1, ...bodies.map((b) => sunShowing(point, sun, b)));

/**
 * How near a body's shadow is to a ball, km: the distance of the ball's centre from the shadow's axis, less the
 * ball's radius and the penumbra's radius there. Negative when some of the ball is in shadow. Infinity when the
 * shadow-caster is not on the Sun's side.
 */
export function shadowClearance(target: Ball, sun: Ball, caster: Ball): number {
  const axis = sub(caster.pos, sun.pos), D = length(axis), u = scale(axis, 1 / D);
  const rel = sub(target.pos, caster.pos), along = dot(rel, u);
  if (along <= -target.radiusKm) return Infinity;
  const off = length(sub(rel, scale(u, along)));
  const penumbra = caster.radiusKm + Math.max(0, along + target.radiusKm) * (sun.radiusKm + caster.radiusKm) / D;
  return off - target.radiusKm - penumbra;
}

export type SolarKind = 'none' | 'partial' | 'annular' | 'total';
export interface SolarEclipse {
  kind: SolarKind;
  /** Distance of the shadow's axis from Earth's centre, in Earth radii (the "gamma" of eclipse tables, unsigned). */
  gamma: number;
  /** Where the axis meets the globe, km from Earth's centre in the axes given; null when it misses. */
  axisPoint: Vec3 | null;
  /** Largest share of the Sun's disc hidden anywhere on the globe at this instant (at the point nearest the axis). */
  covered: number;
  /** Moon's width over the Sun's as seen from that point. */
  ratio: number;
}

/** What the Moon's shadow is doing to Earth at one instant. Positions are from Earth's centre, km. */
export function solarEclipseAt(sunFromEarth: Vec3, moonFromEarth: Vec3, earthRadiusKm = R_EARTH_EQ_KM): SolarEclipse {
  const u = normalize(sub(moonFromEarth, sunFromEarth)); // the way the shadow travels
  const along = -dot(moonFromEarth, u); // from the Moon to the point of the axis nearest Earth's centre
  const foot = sub(moonFromEarth, scale(u, -along));
  const miss = length(foot), gamma = miss / earthRadiusKm;
  const none: SolarEclipse = { kind: 'none', gamma, axisPoint: null, covered: 0, ratio: 0 };
  if (along <= 0) return none; // the Moon is on the night side
  let point: Vec3, axisPoint: Vec3 | null = null;
  if (miss < earthRadiusKm) {
    axisPoint = sub(foot, scale(u, Math.sqrt(earthRadiusKm * earthRadiusKm - miss * miss)));
    point = axisPoint;
  } else point = scale(foot, earthRadiusKm / miss);
  const sun: Ball = { pos: sunFromEarth, radiusKm: R_SUN_KM }, moon: Ball = { pos: moonFromEarth, radiusKm: R_MOON_KM };
  const v = discsFrom(point, sun, moon);
  const covered = 1 - sunShowing(point, sun, moon);
  if (covered <= 0) return none;
  const ratio = v.bodyRadius / v.sunRadius;
  return { kind: axisPoint ? (ratio >= 1 ? 'total' : 'annular') : 'partial', gamma, axisPoint, covered, ratio };
}

/** Geodetic latitude and longitude (radians, east positive) of a point on the ground given in Earth-fixed axes. */
export function groundPlace(fixed: Vec3): { lat: number; lon: number } {
  const e2 = WGS84_F * (2 - WGS84_F);
  return { lat: Math.atan2(fixed[2], (1 - e2) * Math.hypot(fixed[0], fixed[1])), lon: Math.atan2(fixed[1], fixed[0]) };
}

/**
 * Where the centre line of the Moon's shadow meets the ground, on the flattened Earth, or null when it misses.
 * `toFixed` turns the axes the positions are given in (ICRS) into Earth-fixed axes.
 */
export function shadowPlace(sunFromEarth: Vec3, moonFromEarth: Vec3, toFixed: Mat3): { lat: number; lon: number } | null {
  // Squash the polar axis so the ellipsoid becomes a sphere of the equatorial radius; straight lines stay straight.
  const k = 1 / (1 - WGS84_F);
  const sq = (v: Vec3): Vec3 => { const f = apply(toFixed, v); return [f[0], f[1], f[2] * k]; };
  const s = sq(sunFromEarth), m = sq(moonFromEarth);
  const u = normalize(sub(m, s)), b = dot(m, u), c = dot(m, m) - R_EARTH_EQ_KM * R_EARTH_EQ_KM, h = b * b - c;
  if (h < 0 || b > 0) return null;
  const t = -b - Math.sqrt(h);
  const p: Vec3 = [m[0] + u[0] * t, m[1] + u[1] * t, (m[2] + u[2] * t) / k];
  return groundPlace(p);
}

export type LunarKind = 'none' | 'penumbral' | 'partial' | 'total';
export interface LunarEclipse {
  kind: LunarKind;
  /** Share of the Moon's width inside the umbra and inside the penumbra, as eclipse tables give them; negative when outside. */
  umbral: number;
  penumbral: number;
  /** Moon's centre from the shadow's axis, km. */
  offAxisKm: number;
}

/** What Earth's shadow is doing to the Moon at one instant. Positions are from Earth's centre, km. */
export function lunarEclipseAt(sunFromEarth: Vec3, moonFromEarth: Vec3): LunarEclipse {
  const D = length(sunFromEarth), u = scale(sunFromEarth, -1 / D);
  const z = dot(moonFromEarth, u), off = length(sub(moonFromEarth, scale(u, z)));
  if (z <= 0) return { kind: 'none', umbral: -Infinity, penumbral: -Infinity, offAxisKm: off };
  const R = EARTH_SHADOW_RADIUS_KM;
  const umbra = R - z * (R_SUN_KM - R) / D, penumbra = R + z * (R_SUN_KM + R) / D;
  const umbral = (umbra + R_MOON_KM - off) / (2 * R_MOON_KM), penumbral = (penumbra + R_MOON_KM - off) / (2 * R_MOON_KM);
  return { kind: umbral >= 1 ? 'total' : umbral > 0 ? 'partial' : penumbral > 0 ? 'penumbral' : 'none', umbral, penumbral, offAxisKm: off };
}

/** Lit share of a body's disc as seen by an observer: (1 + cos phase angle) / 2. Positions in any one set of axes. */
export function litShare(body: Vec3, sun: Vec3, observer: Vec3): number {
  const toSun = normalize(sub(sun, body)), toObs = normalize(sub(observer, body));
  return (1 + dot(toSun, toObs)) / 2;
}

export interface MoonPhase { lit: number; waxing: boolean; name: string }
/**
 * The Moon's phase seen from Earth's centre. Waxing means the Moon is east of the Sun, judged about the pole of
 * Earth's orbit (`eclipticPole`, a unit vector in the same axes).
 */
export function moonPhase(sunFromEarth: Vec3, moonFromEarth: Vec3, eclipticPole: Vec3): MoonPhase {
  const lit = litShare(moonFromEarth, sunFromEarth, [0, 0, 0]);
  const waxing = dot(cross(sunFromEarth, moonFromEarth), eclipticPole) > 0;
  const name = lit < 0.02 ? 'new Moon' : lit > 0.98 ? 'full Moon' : Math.abs(lit - 0.5) < 0.04 ? (waxing ? 'first quarter' : 'last quarter')
    : `${waxing ? 'waxing' : 'waning'} ${lit < 0.5 ? 'crescent' : 'gibbous'}`;
  return { lit, waxing, name };
}

/** Sun and Moon from Earth's centre at a time (TT days from J2000), km. */
export type SunMoon = (ttDays: number) => { sun: Vec3; moon: Vec3 };
export interface FoundEclipse { tt: number; solar: SolarEclipse | null; lunar: LunarEclipse | null }

/**
 * The next (`direction` 1) or previous (-1) eclipse of one type after `fromTt`: the instant the shadow's axis is
 * nearest Earth's centre (solar) or the Moon nearest the shadow's axis (lunar), which is what tables call
 * greatest eclipse. Penumbral lunar eclipses count only when `penumbral` is set. Null if none within `spanDays`.
 */
export function findEclipse(at: SunMoon, fromTt: number, type: 'solar' | 'lunar', direction: 1 | -1 = 1, penumbral = false, spanDays = 800): FoundEclipse | null {
  // Angle between the Moon and the Sun (solar) or the point opposite the Sun (lunar): smallest at new or full Moon.
  const angle = (t: number): number => {
    const { sun, moon } = at(t);
    const c = dot(normalize(sun), normalize(moon)) * (type === 'solar' ? 1 : -1);
    return Math.acos(Math.max(-1, Math.min(1, c)));
  };
  // Distance that greatest eclipse makes smallest, km.
  const miss = (t: number): number => {
    const { sun, moon } = at(t);
    return type === 'solar' ? solarEclipseAt(sun, moon).gamma : lunarEclipseAt(sun, moon).offAxisKm;
  };
  const step = 0.5 * direction;
  let t0 = fromTt - step, a0 = angle(t0), t1 = fromTt, a1 = angle(t1);
  for (let n = 0; n < spanDays * 2; n++) {
    const t2 = t1 + step, a2 = angle(t2);
    if (a1 <= a0 && a1 <= a2 && a1 < 0.35) {
      // A new or full Moon lies between t0 and t2: close in on the nearest approach by thirds.
      let lo = Math.min(t0, t2), hi = Math.max(t0, t2);
      while (hi - lo > 2e-6) {
        const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
        if (miss(m1) < miss(m2)) hi = m2; else lo = m1;
      }
      const tt = (lo + hi) / 2;
      if ((tt - fromTt) * direction > 1e-5) {
        const { sun, moon } = at(tt);
        if (type === 'solar') {
          const solar = solarEclipseAt(sun, moon);
          if (solar.kind !== 'none') return { tt, solar, lunar: null };
        } else {
          const lunar = lunarEclipseAt(sun, moon);
          if (lunar.kind !== 'none' && (penumbral || lunar.kind !== 'penumbral')) return { tt, solar: null, lunar };
        }
      }
    }
    t0 = t1; a0 = a1; t1 = t2; a1 = a2;
  }
  return null;
}

/** Plain words for a share of the Sun showing. */
export function sunlightWords(showing: number, behind = 'Earth'): string {
  if (showing >= 0.9995) return 'In full sunlight';
  if (showing <= 0.0005) return `In ${behind}’s shadow: the Sun is hidden`;
  return `At the edge of ${behind}’s shadow: ${(showing * 100).toFixed(0)}% of the Sun showing`;
}
