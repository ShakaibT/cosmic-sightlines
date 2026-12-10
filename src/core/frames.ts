/**
 * Reference frames. The canonical frame of the whole application is ICRS (equatorial, J2000 axes):
 * +x toward RA 0h Dec 0, +z toward the north celestial pole, right-handed.
 *
 * Every matrix here maps an ICRS vector into the named frame; use transpose() to go back.
 *
 * Simplifications (surfaced in the UI):
 *  - The ~23 mas frame bias between ICRS and the J2000 mean equator is ignored.
 *  - Nutation (up to ~17") and polar motion (<1") are ignored in the Earth-fixed transform.
 *  - UT1 is taken equal to UTC (difference < 0.9 s, i.e. < 13.5" of rotation).
 */
import { GAL_NODE_LON, NGP_DEC, NGP_RA, OBLIQUITY_J2000, WGS84_A_KM, WGS84_F } from './constants';
import { clampEpoch, equatorPole } from './precession';
import { cross, mulMat, normalize, rotX, rotY, rotZ, sphToVec, TAU, vecToSph, type Mat3, type Vec3 } from './vec';

/** ICRS -> ecliptic of J2000 (IAU 2006 obliquity). */
export const ICRS_TO_ECLIPTIC: Mat3 = rotX(OBLIQUITY_J2000);

/**
 * ICRS -> galactic, built from the three defining angles of ESA 1997 (Hipparcos Vol. 1, 1.5.3).
 * The test suite checks it against the matrix A_G printed there (eq. 1.5.11).
 */
export const ICRS_TO_GALACTIC: Mat3 = (() => {
  const zGal = sphToVec(NGP_RA, NGP_DEC);
  // Ascending node of the galactic plane on the ICRS equator; it has galactic longitude GAL_NODE_LON.
  const node = normalize(cross([0, 0, 1], zGal));
  const inPlane90 = cross(zGal, node);
  const c = Math.cos(GAL_NODE_LON), s = Math.sin(GAL_NODE_LON);
  const xGal: Vec3 = [node[0] * c - inPlane90[0] * s, node[1] * c - inPlane90[1] * s, node[2] * c - inPlane90[2] * s];
  const yGal = cross(zGal, xGal);
  return [xGal[0], xGal[1], xGal[2], yGal[0], yGal[1], yGal[2], zGal[0], zGal[1], zGal[2]];
})();

/** Earth Rotation Angle in radians, IERS Conventions 2010 eq. 5.14. Argument: UT1 days since J2000. */
export function earthRotationAngle(ut1Days: number): number {
  // Split the whole turns off before multiplying to keep precision.
  const f = (ut1Days % 1) + 0.7790572732640 + 0.00273781191135448 * ut1Days;
  const turns = f - Math.floor(f);
  return turns * TAU;
}

/**
 * Celestial-to-intermediate matrix from the pole of date (CIO-based, IAU 2006 without nutation).
 * Follows ERFA c2ixys with the CIO locator approximated by s = -XY/2 (sub-0.01" per century near J2000).
 */
export function celestialToIntermediate(julianEpoch: number): { matrix: Mat3; clamped: boolean } {
  const { epoch, clamped } = clampEpoch(julianEpoch);
  const [x, y, z] = equatorPole(epoch);
  const r2 = x * x + y * y;
  const e = r2 > 0 ? Math.atan2(y, x) : 0;
  const d = Math.atan2(Math.sqrt(r2), z);
  const s = -(x * y) / 2;
  return { matrix: mulMat(rotZ(-(e + s)), mulMat(rotY(d), rotZ(e))), clamped };
}

/**
 * ICRS -> Earth-fixed (ITRS-like: +x through the Greenwich meridian on the equator, +z the pole of date).
 * @param ttDays  TT days since J2000 (drives precession)
 * @param ut1Days UT1 days since J2000 (drives rotation)
 */
export function icrsToEarthFixed(ttDays: number, ut1Days: number): { matrix: Mat3; clamped: boolean } {
  const { matrix, clamped } = celestialToIntermediate(2000 + ttDays / 365.25);
  return { matrix: mulMat(rotZ(earthRotationAngle(ut1Days)), matrix), clamped };
}

/** Geodetic latitude/longitude (radians) and height (km) on WGS 84 -> Earth-fixed Cartesian km. */
export function geodeticToEarthFixed(lat: number, lon: number, heightKm = 0): Vec3 {
  const e2 = WGS84_F * (2 - WGS84_F);
  const sl = Math.sin(lat), cl = Math.cos(lat);
  const n = WGS84_A_KM / Math.sqrt(1 - e2 * sl * sl);
  return [(n + heightKm) * cl * Math.cos(lon), (n + heightKm) * cl * Math.sin(lon), (n * (1 - e2) + heightKm) * sl];
}

/** Unit vector in ICRS from right ascension and declination in radians. */
export const raDecToVec = (ra: number, dec: number): Vec3 => sphToVec(ra, dec);
/** Right ascension in [0, 2pi) and declination, radians. */
export const vecToRaDec = (v: Vec3): { ra: number; dec: number } => {
  const s = vecToSph(v);
  return { ra: s.lon, dec: s.lat };
};
