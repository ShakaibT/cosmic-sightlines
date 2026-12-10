import { describe, expect, it } from 'vitest';
import { MakeTime, Rotation_EQJ_EQD, RotateVector, SiderealTime, Vector } from 'astronomy-engine';
import { OBLIQUITY_J2000 } from '../src/core/constants';
import { earthRotationAngle, geodeticToEarthFixed, ICRS_TO_ECLIPTIC, ICRS_TO_GALACTIC, icrsToEarthFixed, raDecToVec, vecToRaDec } from '../src/core/frames';
import { dateToTt, ttToUt } from '../src/core/time';
import { SolarSystem } from '../src/ephem/system';
import { angleBetween, apply, ARCSEC, DEG, mulMat, transpose, vecToSph, type Mat3, type Vec3 } from '../src/core/vec';

const hms = (h: number, m: number, s: number) => (h + m / 60 + s / 3600) * 15 * DEG;
const dms = (sign: 1 | -1, d: number, m: number, s: number) => sign * (d + m / 60 + s / 3600) * DEG;

describe('ICRS <-> galactic', () => {
  it('matches the matrix printed in ESA 1997, Hipparcos Vol. 1, eq. 1.5.11', () => {
    // A_G as printed (row-vector convention); ICRS->galactic for column vectors is its transpose.
    const AG: Mat3 = [
      -0.0548755604, +0.4941094279, -0.8676661490,
      -0.8734370902, -0.4448296300, -0.1980763734,
      -0.4838350155, +0.7469822445, +0.4559837762,
    ];
    const expected = transpose(AG);
    for (let i = 0; i < 9; i++) expect(ICRS_TO_GALACTIC[i]).toBeCloseTo(expected[i], 9);
  });

  it('is orthonormal', () => {
    const p = mulMat(ICRS_TO_GALACTIC, transpose(ICRS_TO_GALACTIC));
    [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => expect(p[i]).toBeCloseTo(v, 14));
  });

  it('puts the north galactic pole at b = +90', () => {
    const g = vecToSph(apply(ICRS_TO_GALACTIC, raDecToVec(192.85948 * DEG, 27.12825 * DEG)));
    expect(g.lat / DEG).toBeCloseTo(90, 9);
  });

  it('converts Sgr A* (RA 17:45:40.04, Dec -29:00:28.1) to l = 359.9442, b = -0.0462', () => {
    // Known galactic coordinates of Sgr A*: Reid & Brunthaler 2004, ApJ 616, 872.
    const g = vecToSph(apply(ICRS_TO_GALACTIC, raDecToVec(hms(17, 45, 40.04), dms(-1, 29, 0, 28.1))));
    expect(g.lon / DEG).toBeCloseTo(359.9442, 3);
    expect(g.lat / DEG).toBeCloseTo(-0.0462, 3);
  });

  it('maps l = 0, b = 0 back to RA 17:45:37.2, Dec -28:56:10 (J2000)', () => {
    const { ra, dec } = vecToRaDec(apply(transpose(ICRS_TO_GALACTIC), [1, 0, 0]));
    expect(ra / DEG).toBeCloseTo(266.40499, 3);
    expect(dec / DEG).toBeCloseTo(-28.93617, 3);
  });
});

describe('ICRS <-> ecliptic', () => {
  it('puts the north ecliptic pole at RA 18h, Dec 90 - obliquity', () => {
    const { ra, dec } = vecToRaDec(apply(transpose(ICRS_TO_ECLIPTIC), [0, 0, 1]));
    expect(ra / DEG).toBeCloseTo(270, 9);
    expect(dec).toBeCloseTo(Math.PI / 2 - OBLIQUITY_J2000, 12);
    expect(OBLIQUITY_J2000 / DEG).toBeCloseTo(23.4392794, 6);
  });

  it('keeps the equinox direction fixed', () => {
    const v = apply(ICRS_TO_ECLIPTIC, [1, 0, 0]);
    expect(v[0]).toBeCloseTo(1, 15);
  });

  it('tilts the galactic plane 60.19 degrees from the ecliptic', () => {
    const eclPole = apply(transpose(ICRS_TO_ECLIPTIC), [0, 0, 1]);
    const galPole = apply(transpose(ICRS_TO_GALACTIC), [0, 0, 1]);
    expect(angleBetween(eclPole, galPole) / DEG).toBeCloseTo(60.19, 1);
  });
});

describe('Earth rotation', () => {
  it('gives ERA = 280.46061837 degrees at J2000 UT1 (IERS 2010 eq. 5.14)', () => {
    expect(earthRotationAngle(0) / DEG).toBeCloseTo(360 * 0.779057273264, 9);
  });

  it('advances 1.00273781191135448 turns per UT1 day', () => {
    const a = earthRotationAngle(9800), b = earthRotationAngle(9801);
    const d = ((b - a) / DEG + 360) % 360;
    expect(d).toBeCloseTo(360 * 0.00273781191135448, 8);
  });

  it('agrees with astronomy-engine sidereal time and precession-nutation within nutation (25")', () => {
    for (const iso of ['2026-10-23T05:14:15Z', '2027-06-01T00:00:00Z', '2000-01-01T12:00:00Z', '1990-04-25T03:00:00Z']) {
      const time = MakeTime(new Date(iso));
      const star = raDecToVec(83.82 * DEG, -5.39 * DEG); // near the Orion Nebula
      // Independent route: true equator of date, then rotate by apparent sidereal time.
      const ofDate = RotateVector(Rotation_EQJ_EQD(time), new Vector(star[0], star[1], star[2], time));
      const gast = SiderealTime(time) * 15 * DEG;
      const c = Math.cos(gast), s = Math.sin(gast);
      const expected: Vec3 = [c * ofDate.x + s * ofDate.y, -s * ofDate.x + c * ofDate.y, ofDate.z];
      const mine = apply(icrsToEarthFixed(time.tt, time.ut).matrix, star);
      expect(angleBetween(mine, expected) / ARCSEC).toBeLessThan(25);
    }
  });

  it('puts the Sun over the Greenwich meridian at 12:00 UTC, at the right latitude for the season', () => {
    // End-to-end physical check: ephemeris + time scales + Earth orientation.
    // Longitude differs from 0 only by the equation of time (at most ~16.5 min = 4.1 degrees).
    const cases: [string, number][] = [['2026-12-10T12:00:00Z', -22.9], ['2026-06-21T12:00:00Z', 23.44], ['2027-03-20T12:00:00Z', -0.2]];
    for (const [iso, expectedLat] of cases) {
      const tt = dateToTt(new Date(iso));
      const sys = new SolarSystem();
      sys.update(tt);
      const sunEf = apply(icrsToEarthFixed(tt, ttToUt(tt)).matrix, sys.graph.relative('sun', 'earth'));
      const { lon, lat } = vecToSph(sunEf);
      const lonDeg = ((lon / DEG + 540) % 360) - 180;
      expect(Math.abs(lonDeg)).toBeLessThan(4.2);
      expect(lat / DEG).toBeCloseTo(expectedLat, 0);
    }
    // 10 December: the Sun crosses the meridian about 7 minutes before noon, so at 12:00 it is ~1.8 degrees west.
    const tt = dateToTt(new Date('2026-12-10T12:00:00Z'));
    const sys = new SolarSystem();
    sys.update(tt);
    const { lon } = vecToSph(apply(icrsToEarthFixed(tt, ttToUt(tt)).matrix, sys.graph.relative('sun', 'earth')));
    expect(((lon / DEG + 540) % 360) - 180).toBeCloseTo(-1.8, 0);
  });

  it('places a ground site on the WGS 84 ellipsoid', () => {
    const eq = geodeticToEarthFixed(0, 0, 0);
    expect(eq[0]).toBeCloseTo(6378.137, 6);
    const pole = geodeticToEarthFixed(Math.PI / 2, 0, 0);
    expect(pole[2]).toBeCloseTo(6356.752314, 5);
  });
});
