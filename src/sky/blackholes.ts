/**
 * The two black holes that have been photographed, and the stars that circle ours: the published
 * measurements, where each hole is, how big it is, and where each star is at a date. No drawing and no
 * engine in this file. Every figure was read in the paper named beside it on 2026-12-19.
 */
import { AU_KM, C_KM_S, GM_SUN, JULIAN_YEAR_DAYS, PC_KM } from '../core/constants';
import { raDecToVec } from '../core/frames';
import { ARCSEC, cross, DEG, normalize, type Vec3 } from '../core/vec';
import { inOrbitPlane } from '../ephem/kepler';
import { B_CRIT } from './lensing';
import { S_STARS, type SStar } from './sstars.generated';

export interface BlackHole {
  /** The scene node. */
  id: 'sgra' | 'm87star';
  label: string;
  where: string;
  massSuns: number;
  massText: string;
  distancePc: number;
  distanceText: string;
  /** ICRS, radians. */
  ra: number; dec: number;
  /** The diameter of the bright ring the Event Horizon Telescope measured, microarcseconds. */
  ringUas: number; ringErrUas: number;
  sources: { mass: string; ring: string; position: string };
  /** Carried by the expansion of the universe (it is outside the Local Group). */
  expands: boolean;
  /** The Event Horizon Telescope's picture, cut square round the ring by scripts/build-eht.mjs: the file, and the square's width in ring diameters. */
  picture: { file: string; ringWidths: number; page: string; released: string };
}

const hms = (h: number, m: number, s: number) => (h + m / 60 + s / 3600) * 15 * DEG;
const dms = (sign: 1 | -1, d: number, m: number, s: number) => sign * (d + m / 60 + s / 3600) * DEG;

export const HOLES: BlackHole[] = [
  {
    id: 'sgra', label: 'Sagittarius A*', where: 'the black hole at the center of the Milky Way',
    // GRAVITY Collaboration 2022, A&A 657, L12, table B.1: 4.297 ± 0.012 million Suns at 8277 ± 9 pc (the Event Horizon Telescope's paper adds ± 33 pc systematic).
    massSuns: 4.297e6, massText: '4.297 ± 0.012 million Suns',
    distancePc: 8277, distanceText: '8,277 ± 9 ± 33 parsecs',
    // Reid and Brunthaler 2004, ApJ 616, 872, table 1 (J2000). It drifts 6 thousandths of an arcsecond a year, the Sun's own orbit seen in reflection; that is not applied.
    ra: hms(17, 45, 40.0409), dec: dms(-1, 29, 0, 28.118),
    // Event Horizon Telescope Collaboration 2022, ApJ 930, L12, table 1.
    ringUas: 51.8, ringErrUas: 2.3,
    sources: {
      mass: 'GRAVITY Collaboration 2022, A&A 657, L12',
      ring: 'Event Horizon Telescope Collaboration 2022, ApJ 930, L12',
      position: 'Reid and Brunthaler 2004, ApJ 616, 872',
    },
    expands: false,
    picture: { file: 'eht_sgra.jpg', ringWidths: 2.6, page: 'https://www.eso.org/public/images/eso2208-eht-mwa/', released: '12 May 2022' },
  },
  {
    id: 'm87star', label: 'M87*', where: 'the black hole at the center of the galaxy Messier 87',
    // Event Horizon Telescope Collaboration 2019, ApJ 875, L1, table 1: 6.5 ± 0.7 billion Suns, 16.8 ± 0.8 Mpc, ring 42 ± 3 microarcseconds.
    massSuns: 6.5e9, massText: '6.5 ± 0.7 billion Suns',
    distancePc: 16.8e6, distanceText: '16.8 ± 0.8 million parsecs',
    // ICRF3 (Charlot and others 2020, A&A 644, A159), source 1228+126, S/X band.
    ra: hms(12, 30, 49.42338414), dec: dms(1, 12, 23, 28.0436859),
    ringUas: 42, ringErrUas: 3,
    sources: {
      mass: 'Event Horizon Telescope Collaboration 2019, ApJ 875, L1',
      ring: 'Event Horizon Telescope Collaboration 2019, ApJ 875, L1',
      position: 'ICRF3: Charlot and others 2020, A&A 644, A159',
    },
    expands: true,
    picture: { file: 'eht_m87.jpg', ringWidths: 2.6, page: 'https://www.eso.org/public/images/eso1907a/', released: '10 April 2019' },
  },
];
export const holeById = (id: string): BlackHole | null => HOLES.find((h) => h.id === id) ?? null;
export const isHole = (id: string): boolean => id === 'sgra' || id === 'm87star';
/** Places that stand apart from the solar system: nothing of ours is named or drawn round them. */
export const isAway = (focus: string): boolean => focus === 'exo' || focus === 'lineup' || isHole(focus);

const UAS = ARCSEC * 1e-6;

/** GM/c²: half the radius of the event horizon of a hole that does not spin, km. */
export const gravRadiusKm = (h: BlackHole): number => (GM_SUN * h.massSuns) / (C_KM_S * C_KM_S);
export const horizonKm = (h: BlackHole): number => 2 * gravRadiusKm(h);
/** The width of the hole's shadow as light bending makes it appear from far away: 2√27 GM/c², km. */
export const shadowKm = (h: BlackHole): number => 2 * B_CRIT * gravRadiusKm(h);
/** That shadow's width in our sky, microarcseconds: worked out from the mass and distance alone. */
export const shadowUas = (h: BlackHole): number => shadowKm(h) / (h.distancePc * PC_KM) / UAS;
/** The width in km, at the hole, of something that many microarcseconds wide in our sky. */
export const uasToKm = (h: BlackHole, uas: number): number => uas * UAS * h.distancePc * PC_KM;

/** The unit vector from the Sun to the hole, and north and east on the sky there (ICRS axes). */
export function skyAxes(h: BlackHole): { away: Vec3; north: Vec3; east: Vec3 } {
  const away = raDecToVec(h.ra, h.dec);
  const east = normalize(cross([0, 0, 1], away));
  return { away, east, north: cross(away, east) };
}
/** The hole from the Sun, km, ICRS axes, today. */
export const holeFromSunKm = (h: BlackHole): Vec3 => { const d = raDecToVec(h.ra, h.dec), r = h.distancePc * PC_KM; return [d[0] * r, d[1] * r, d[2] * r]; };

// ---------------------------------------------------------------------------------------------------
// The stars round Sagittarius A*.

/**
 * S2 on the orbit GRAVITY fitted, in place of the 2017 row: a, e, i, Ω, ω and the closest approach of
 * 2018.3789 (19 May 2018) from GRAVITY Collaboration 2022, A&A 657, L12, table B.1; the period, 16.0455
 * years, from GRAVITY Collaboration 2020, A&A 636, L5, table E.1 (the 2022 paper does not print one).
 */
const S2_GRAVITY: SStar = ['S2', 0.12495, 0.88441, 134.7, 228.19, 66.25, 2018.3789, 16.0455, 'e', 13.95];
export const STARS: SStar[] = S_STARS.map((s) => (s[0] === 'S2' ? S2_GRAVITY : s));
export const STARS_SOURCE = 'Gillessen and others 2017, ApJ 837, 30, table 3 (39 stars); S2 from GRAVITY Collaboration 2022, A&A 657, L12';
export const SGRA = HOLES[0];

/** A year as these papers count it (Julian years from 2000.0) to days of TT from J2000, and back. */
export const yearToTt = (year: number): number => (year - 2000) * JULIAN_YEAR_DAYS;
export const ttToYear = (ttDays: number): number => 2000 + ttDays / JULIAN_YEAR_DAYS;

const SQRT_MU_SUN = Math.sqrt(GM_SUN * 86400 ** 2);
/** A star's semi-major axis, km, at the distance the hole is drawn at. */
export const starAxisKm = (s: SStar, distancePc = SGRA.distancePc): number => s[1] * ARCSEC * distancePc * PC_KM;

/**
 * Where a star is in its own orbit plane (km; x toward its closest approach), and its speed, km/s.
 * The orbit solver is the one the comets use: it is written for the Sun's pull, and a time stretched
 * by the right factor makes it serve any central mass. The factor is set from the star's own period
 * and orbit size, so each star keeps its published period exactly.
 */
function inPlane(s: SStar, ttDays: number, distancePc: number): { x: number; y: number; speed: number } {
  const a = starAxisKm(s, distancePc), e = s[2], periodDays = s[7] * JULIAN_YEAR_DAYS;
  const sqrtMu = (2 * Math.PI * a ** 1.5) / periodDays;
  const [x, y] = inOrbitPlane(e, a * (1 - e), ((ttDays - yearToTt(s[6])) * sqrtMu) / SQRT_MU_SUN);
  const r = Math.hypot(x, y);
  return { x, y, speed: (sqrtMu * Math.sqrt(2 / r - 1 / a)) / 86400 };
}

/**
 * The orbit's two in-plane axes written on the sky: [east, north, away from us] for a step toward the
 * closest approach and for a step a quarter turn on. The convention of visual binary stars: the node's
 * angle is counted from north toward east, and at the ascending node the star is moving away from us.
 */
function orbitAxes(s: SStar): { p: Vec3; q: Vec3 } {
  const i = s[3] * DEG, node = s[4] * DEG, w = s[5] * DEG;
  const cw = Math.cos(w), sw = Math.sin(w), cn = Math.cos(node), sn = Math.sin(node), ci = Math.cos(i), si = Math.sin(i);
  return {
    p: [cw * sn + sw * cn * ci, cw * cn - sw * sn * ci, sw * si],
    q: [-sw * sn + cw * cn * ci, -sw * cn - cw * sn * ci, cw * si],
  };
}

export interface StarNow {
  /** From the hole: east and north on our sky and away from us, km. */
  east: number; north: number; away: number;
  /** Distance from the hole, km, and speed, km/s. */
  distanceKm: number; speedKmS: number;
}
export function starAt(s: SStar, ttDays: number, distancePc = SGRA.distancePc): StarNow {
  const { x, y, speed } = inPlane(s, ttDays, distancePc), { p, q } = orbitAxes(s);
  return { east: p[0] * x + q[0] * y, north: p[1] * x + q[1] * y, away: p[2] * x + q[2] * y, distanceKm: Math.hypot(x, y), speedKmS: speed };
}
/** A star's place on our sky from the hole, thousandths of an arcsecond east and north. Independent of the distance adopted. */
export function starOnSky(s: SStar, ttDays: number): { eastMas: number; northMas: number } {
  const at = starAt(s, ttDays, 1);
  const mas = ARCSEC * 1e-3 * PC_KM;
  return { eastMas: at.east / mas, northMas: at.north / mas };
}
/** How fast a star is moving away from us (negative: toward us), km/s. */
export function starRecession(s: SStar, ttDays: number, distancePc = SGRA.distancePc): number {
  const h = 0.01;
  return (starAt(s, ttDays + h, distancePc).away - starAt(s, ttDays - h, distancePc).away) / (2 * h * 86400);
}

const SGRA_AXES = skyAxes(SGRA);
const toIcrs = (east: number, north: number, away: number): Vec3 => [
  SGRA_AXES.east[0] * east + SGRA_AXES.north[0] * north + SGRA_AXES.away[0] * away,
  SGRA_AXES.east[1] * east + SGRA_AXES.north[1] * north + SGRA_AXES.away[1] * away,
  SGRA_AXES.east[2] * east + SGRA_AXES.north[2] * north + SGRA_AXES.away[2] * away,
];
/** A star from the hole, km, ICRS axes. */
export function starFromHoleKm(s: SStar, ttDays: number): Vec3 {
  const at = starAt(s, ttDays);
  return toIcrs(at.east, at.north, at.away);
}
/** A star's whole orbit as a closed line round the hole, au, ICRS axes; points evenly spaced in angle from the hole. */
export function starOrbitAu(s: SStar, samples: number): Vec3[] {
  const a = starAxisKm(s) / AU_KM, e = s[2], { p, q } = orbitAxes(s), pts: Vec3[] = [];
  for (let k = 0; k < samples; k++) {
    const nu = (2 * Math.PI * k) / samples, r = (a * (1 - e * e)) / (1 + e * Math.cos(nu)), x = r * Math.cos(nu), y = r * Math.sin(nu);
    pts.push(toIcrs(p[0] * x + q[0] * y, p[1] * x + q[1] * y, p[2] * x + q[2] * y));
  }
  return pts;
}

/** The star's closest approaches nearest a date: the last one at or before it and the next one after, days of TT. */
export function closestApproaches(s: SStar, ttDays: number): { last: number; next: number } {
  const t0 = yearToTt(s[6]), period = s[7] * JULIAN_YEAR_DAYS, n = Math.floor((ttDays - t0) / period);
  return { last: t0 + n * period, next: t0 + (n + 1) * period };
}
/** Distance from the hole (km) and speed (km/s) at closest approach. */
export function atClosest(s: SStar, distancePc = SGRA.distancePc): { distanceKm: number; speedKmS: number } {
  const at = starAt(s, yearToTt(s[6]), distancePc);
  return { distanceKm: at.distanceKm, speedKmS: at.speedKmS };
}
/** The largest distance from the hole any star's orbit reaches, au. */
export const starsReachAu = (): number => Math.max(...STARS.map((s) => (starAxisKm(s) * (1 + s[2])) / AU_KM));
