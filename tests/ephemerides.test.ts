import { describe, expect, it } from 'vitest';
import { AU_KM } from '../src/core/constants';
import { dateToTt, jdToTt } from '../src/core/time';
import { angleBetween, ARCSEC, DEG, length, sub, type Vec3 } from '../src/core/vec';
import { bodyPosition, EPHEMERIS_VALID_YEARS } from '../src/ephem/bodies';
import { SolarSystem, SUN_EARTH_L2_FRACTION } from '../src/ephem/system';
import { loadTrack } from './helpers';

/**
 * Reference vectors fetched from JPL Horizons on 2026-12-10 (API v1.2): EPHEM_TYPE=VECTORS,
 * REF_SYSTEM=ICRF, REF_PLANE=FRAME, OUT_UNITS=KM-S, VEC_CORR=NONE, TIME_TYPE=TDB.
 */
const JD = 2461336.5; // 2026-Oct-23 00:00 TDB
const HORIZONS: Record<string, Vec3> = {
  earthSsb: [1.297415763684879e8, 6.598989819981407e7, 2.861922666035055e7], // COMMAND=399, CENTER=500@0
  marsSsb: [-2.536735656392888e7, 2.132550523668138e8, 9.852745638508826e7], // COMMAND=499, CENTER=500@0
  sunSsb: [-1.664868732789277e5, -7.031672451901053e5, -2.898893787916613e5], // COMMAND=10, CENTER=500@0
  moonGeo: [3.762872229780736e5, -7.462920129572674e4, -1.906969652402277e4], // COMMAND=301, CENTER=500@399
};

describe('Sun, Moon and planets against JPL Horizons', () => {
  const tt = jdToTt(JD);
  const check = (key: Parameters<typeof bodyPosition>[0], ref: Vec3, maxArcsec: number, maxKm: number) => {
    const p = bodyPosition(key, tt).pos;
    expect(angleBetween(p, ref) / ARCSEC).toBeLessThan(maxArcsec);
    expect(length(sub(p, ref))).toBeLessThan(maxKm);
  };
  it('Earth (barycentric) within 5" and 2,000 km', () => check('earth', HORIZONS.earthSsb, 5, 2000));
  it('Mars (barycentric) within 10" and 10,000 km', () => check('mars', HORIZONS.marsSsb, 10, 10000));
  it('Sun (barycentric) within 500 km', () => expect(length(sub(bodyPosition('sun', tt).pos, HORIZONS.sunSsb))).toBeLessThan(500));
  it('Moon (geocentric) within 10" and 20 km', () => check('moon', HORIZONS.moonGeo, 10, 20));
});

describe('schematic fallback outside the ephemeris range', () => {
  it('is continuous at the boundary and keeps the orbit radius', () => {
    const edge = EPHEMERIS_VALID_YEARS * 365.25;
    const inside = bodyPosition('earth', edge);
    const outside = bodyPosition('earth', edge + 1e-6);
    expect(inside.schematic).toBe(false);
    expect(outside.schematic).toBe(true);
    expect(length(sub(inside.pos, outside.pos))).toBeLessThan(5);
    const far = bodyPosition('earth', 1e9 * 365.25);
    expect(length(far.pos) / AU_KM).toBeGreaterThan(0.97);
    expect(length(far.pos) / AU_KM).toBeLessThan(1.03);
  });
});

describe('Roman trajectory (Horizons -211)', () => {
  const roman = loadTrack('roman');

  it('covers launch to the end of the published prediction', () => {
    expect(roman.covers(dateToTt(new Date('2026-08-30T12:05:00Z')))).toBe(true);
    expect(roman.covers(dateToTt(new Date('2028-12-01T00:00:00Z')))).toBe(true);
    expect(roman.covers(dateToTt(new Date('2026-08-30T11:00:00Z')))).toBe(false);
    expect(roman.positionAt(dateToTt(new Date('2030-01-01T00:00:00Z')))).toBeNull();
  });

  it('interpolates to within 1 km of Horizons at off-grid times', () => {
    // COMMAND=-211, CENTER=500@399, queried separately at instants that are not on the stored grid.
    const refs: [number, Vec3][] = [
      [2461336.7604167, [1.488111126500364e6, -4.102144480699651e4, -1.186144474546054e5]],
      [2461400.3333, [-5.540850526437594e5, 1.018460647404713e6, 5.843691340411754e5]],
    ];
    for (const [jd, ref] of refs) expect(length(sub(roman.positionAt(jdToTt(jd))!, ref))).toBeLessThan(1);
  });

  it('matches the position stored in the science archive header of the first Carina exposure', () => {
    // Level-2 file r0105901001001001001_0001_wfi01_f062_cal.asdf: ephemeris (ICRS/BCRS) at MJD 61336.25625.
    // The header states neither unit nor time scale; this test establishes km and UTC. Read as TDB instead,
    // the mismatch is ~2,000 km; read as UTC it is ~120 km, the level expected between a predicted and a
    // reconstructed trajectory.
    const headerBary: Vec3 = [130894931.7, 66475491.1, 28728826.0];
    const tt = dateToTt(new Date((61336.25625 - 40587) * 86400000)); // MJD (UTC) -> Date
    expect(tt + 2451545).toBeCloseTo(2461336.75705074, 7);
    // Horizons: COMMAND=399, CENTER=500@0 at JD 2461336.75705074 TDB.
    const earthBary: Vec3 = [1.294067107011619e8, 6.651652911298155e7, 2.884748302603413e7];
    const headerGeo = sub(headerBary, earthBary);
    expect(length(sub(roman.positionAt(tt)!, headerGeo))).toBeLessThan(300);

    // End to end through the scene graph the barycentric position also carries astronomy-engine's
    // error in Earth's barycentric position (about 1,000 km, i.e. ~1.5" seen from the Sun).
    const sys = new SolarSystem();
    sys.roman = roman;
    sys.update(tt);
    expect(length(sub(sys.graph.relative('roman', 'ssb'), headerBary))).toBeLessThan(2500);
  });

  it('sits near Sun-Earth L2, 1.1 to 1.8 million km from Earth, once on station', () => {
    const sys = new SolarSystem();
    sys.roman = roman;
    for (const iso of ['2026-12-09T00:00:00Z', '2027-06-01T00:00:00Z', '2028-06-01T00:00:00Z']) {
      sys.update(dateToTt(new Date(iso)));
      const d = sys.distance('roman', 'earth');
      expect(d).toBeGreaterThan(1.1e6);
      expect(d).toBeLessThan(1.8e6);
      // Seen from Earth, Roman stays within ~31 degrees of the anti-Sun direction.
      const antiSun = sys.graph.relative('earth', 'sun');
      expect(angleBetween(sys.graph.relative('roman', 'earth'), antiSun) / DEG).toBeLessThan(31);
    }
  });
});

describe('Sun-Earth L2', () => {
  it('is about 1.5 million km beyond Earth', () => {
    expect(SUN_EARTH_L2_FRACTION).toBeCloseTo(0.01008, 4);
    const sys = new SolarSystem();
    sys.update(dateToTt(new Date('2026-12-09T00:00:00Z')));
    const d = sys.distance('sel2', 'earth');
    // Horizons SEMB-L2 geocentric range through 2026: 1.483 to 1.537 million km.
    expect(d).toBeGreaterThan(1.47e6);
    expect(d).toBeLessThan(1.55e6);
  });
});
