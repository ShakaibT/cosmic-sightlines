import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AU_KM, R_EARTH_EQ_KM } from '../src/core/constants';
import { ICRS_TO_ECLIPTIC, raDecToVec } from '../src/core/frames';
import { dateToTt } from '../src/core/time';
import { angleBetween, apply, DEG, length, sub, transpose, type Vec3 } from '../src/core/vec';
import { BODY_BY_ID, SolarSystem, sunEarthFrame } from '../src/ephem/system';
import { TleTrack, type TleSnapshot } from '../src/ephem/tle';
import {
  earthBlockedRadiusDeg, earthBlocks, inFieldOfRegard, JWST_FIELD_OF_REGARD, occultedFraction, ROMAN_FIELD_OF_REGARD, skyFraction, sunAngleDeg, visibilityWindows,
} from '../src/telescopes/pointing';
import { loadTrack } from './helpers';

const snap = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'tle-2026-12-09.json'), 'utf8')) as TleSnapshot;
const utc = (iso: string) => dateToTt(new Date(iso));

describe('SGP4 satellites (CelesTrak element sets of 2026-12-09)', () => {
  // Reference: JPL Horizons geocentric ICRF vectors (objects -48 and -125544), fetched 2026-12-10.
  it('places Hubble within 5 km of JPL Horizons at the element-set epoch', () => {
    const p = new TleTrack(snap.sets.hubble).positionAt(utc('2026-12-09T14:42:05.761Z'))!;
    expect(length(sub(p, [5214.246466371266, -4432.961401800498, -13.66529680337757]))).toBeLessThan(5);
  });
  it('places the ISS within 5 km of JPL Horizons at the element-set epoch', () => {
    const p = new TleTrack(snap.sets.iss).positionAt(utc('2026-12-09T12:26:59.258Z'))!;
    expect(length(sub(p, [-6002.904154038899, 3190.222244777159, 15.38136961616232]))).toBeLessThan(5);
  });
  it('stays within 25 km of Horizons for Hubble a day and a half later', () => {
    const p = new TleTrack(snap.sets.hubble).positionAt(utc('2026-12-11T02:00:00Z'))!;
    expect(length(sub(p, [-6136.006873938176, 2535.779591705062, -1671.057859469589]))).toBeLessThan(25);
  });
  it('keeps Hubble near 28.5 degrees inclination and its altitude when far from the epoch, then hides it', () => {
    const t = new TleTrack(snap.sets.hubble);
    expect(t.quality(t.epochTt + 5)).toBe('nominal');
    expect(t.quality(t.epochTt + 400)).toBe('frozen');
    expect(t.quality(t.epochTt + 3000)).toBeNull();
    expect(t.positionAt(t.epochTt + 3000)).toBeNull();
    let maxDec = 0;
    for (let i = 0; i < 200; i++) {
      const p = t.positionAt(t.epochTt + 400 + (i / 200) * t.periodDays)!;
      const alt = length(p) - R_EARTH_EQ_KM;
      expect(alt).toBeGreaterThan(440);
      expect(alt).toBeLessThan(560);
      maxDec = Math.max(maxDec, Math.abs(Math.asin(p[2] / length(p))) / DEG);
    }
    expect(maxDec).toBeCloseTo(28.47, 0);
    expect(t.periodDays * 1440).toBeCloseTo(93.96, 1);
  });
});

describe('spacecraft in the scene graph', () => {
  const sys = new SolarSystem();
  for (const id of ['roman', 'jwst', 'euclid', 'tess', 'chandra', 'gaia']) sys.tracks[id] = loadTrack(id);
  sys.tles.hubble = new TleTrack(snap.sets.hubble);
  const tt = utc('2026-12-10T00:00:00Z');
  sys.update(tt);

  it('has every spacecraft available on 2026-12-10', () => {
    for (const id of ['roman', 'jwst', 'euclid', 'tess', 'chandra', 'gaia', 'hubble']) expect(sys.status.available[id]).toBe(true);
    expect(sys.status.available.iss).toBe(false); // no element set loaded in this test
  });
  it('puts JWST and Euclid in halo orbits around Sun-Earth L2', () => {
    for (const id of ['jwst', 'euclid']) {
      const d = sys.distance(id, 'sel2');
      expect(d).toBeGreaterThan(1e5);
      expect(d).toBeLessThan(1.3e6);
      expect(sys.distance(id, 'earth')).toBeGreaterThan(1.2e6);
      expect(sys.distance(id, 'earth')).toBeLessThan(1.9e6);
    }
  });
  it('keeps the L2 craft near +x of the rotating Sun-Earth frame all year', () => {
    for (let d = 0; d < 365; d += 30) {
      const t = tt + d;
      const p = apply(transpose(sunEarthFrame(t)), sys.tracks.jwst.positionAt(t)!);
      expect(p[0]).toBeGreaterThan(1.0e6);
      expect(Math.hypot(p[1], p[2])).toBeLessThan(1.1e6);
    }
  });
  it('puts Gaia on its own orbit round the Sun, near 1 AU and far from Earth', () => {
    expect(sys.distance('gaia', 'sun') / AU_KM).toBeGreaterThan(0.9);
    expect(sys.distance('gaia', 'sun') / AU_KM).toBeLessThan(1.2);
    expect(sys.distance('gaia', 'earth')).toBeGreaterThan(5e6);
  });
  it('keeps TESS and Chandra in high Earth orbits', () => {
    expect(sys.distance('tess', 'earth')).toBeLessThan(4.2e5);
    expect(sys.distance('chandra', 'earth')).toBeLessThan(1.5e5);
    expect(sys.distance('chandra', 'earth')).toBeGreaterThan(R_EARTH_EQ_KM + 500);
  });
  it('places ground sites on the surface at their latitude, turning once a sidereal day', () => {
    const lat = (id: string) => { const p = sys.graph.relative(id, 'earth'); return Math.asin(p[2] / length(p)) / DEG; };
    // Geocentric latitude is up to 0.19 degrees smaller in size than geodetic.
    expect(lat('keck')).toBeCloseTo(BODY_BY_ID.get('keck')!.geodetic![0], 0);
    expect(lat('rubin')).toBeCloseTo(BODY_BY_ID.get('rubin')!.geodetic![0], 0);
    const r = length(sys.graph.relative('alma', 'earth'));
    expect(r).toBeGreaterThan(6370); expect(r).toBeLessThan(6385);
    const a = sys.graph.relative('vlt', 'earth');
    sys.update(tt + 0.99726957); // one sidereal day
    expect(angleBetween(a, sys.graph.relative('vlt', 'earth')) / DEG).toBeLessThan(0.01);
    sys.update(tt + 0.5);
    expect(angleBetween(a, sys.graph.relative('vlt', 'earth')) / DEG).toBeGreaterThan(120);
    sys.update(tt);
  });
});

describe('field of regard', () => {
  const eclToIcrs = transpose(ICRS_TO_ECLIPTIC);
  const sys = new SolarSystem();
  sys.tracks.roman = loadTrack('roman');
  const toSun = (t: number): Vec3 => { sys.update(t); return sys.graph.relative('sun', 'roman'); };
  const start = utc('2027-01-01T00:00:00Z');

  it('covers 59% of the sky for Roman and 40% for JWST at any moment', () => {
    expect(skyFraction(ROMAN_FIELD_OF_REGARD)).toBeCloseTo(0.588, 3);
    expect(skyFraction(JWST_FIELD_OF_REGARD)).toBeCloseTo(0.397, 3);
  });
  it('applies the limits inclusively', () => {
    expect(inFieldOfRegard(54, ROMAN_FIELD_OF_REGARD)).toBe(true);
    expect(inFieldOfRegard(53.9, ROMAN_FIELD_OF_REGARD)).toBe(false);
    expect(inFieldOfRegard(126.1, ROMAN_FIELD_OF_REGARD)).toBe(false);
    expect(sunAngleDeg([1, 0, 0], [0, 1, 0])).toBeCloseTo(90, 10);
  });
  it('always sees the ecliptic poles (continuous viewing zones)', () => {
    for (const z of [1, -1]) expect(visibilityWindows(apply(eclToIcrs, [0, 0, z]), toSun, ROMAN_FIELD_OF_REGARD, start, start + 365, 2).fraction).toBe(1);
  });
  it('sees a target on the ecliptic in two windows a year, 40% of the time', () => {
    const v = visibilityWindows(apply(eclToIcrs, [Math.cos(2), Math.sin(2), 0]), toSun, ROMAN_FIELD_OF_REGARD, start, start + 365.25, 0.5);
    expect(v.fraction).toBeCloseTo(144 / 360, 1);
    expect(v.windows.length).toBeGreaterThanOrEqual(2);
    expect(v.windows.length).toBeLessThanOrEqual(3);
    for (const w of v.windows.slice(1, 2)) expect(w.end - w.start).toBeCloseTo(73, -1);
  });
  it('sees the Galactic bulge field only in spring and autumn', () => {
    // Galactic bulge time-domain survey field, near RA 268.5, Dec -29.2 (close to the ecliptic).
    const bulge = raDecToVec(268.5 * DEG, -29.2 * DEG);
    const inJune = sunAngleDeg(bulge, toSun(utc('2027-06-20T00:00:00Z')));
    const inDec = sunAngleDeg(bulge, toSun(utc('2027-12-20T00:00:00Z')));
    expect(inJune).toBeGreaterThan(126); // opposite the Sun: too far
    expect(inDec).toBeLessThan(54); // behind the Sun
    expect(inFieldOfRegard(sunAngleDeg(bulge, toSun(utc('2027-03-20T00:00:00Z'))), ROMAN_FIELD_OF_REGARD)).toBe(true);
    expect(inFieldOfRegard(sunAngleDeg(bulge, toSun(utc('2027-09-20T00:00:00Z'))), ROMAN_FIELD_OF_REGARD)).toBe(true);
  });
});

describe('Earth occultation', () => {
  it('blocks a 68-degree-radius disc from Hubble\'s altitude and almost nothing from L2', () => {
    expect(earthBlockedRadiusDeg(R_EARTH_EQ_KM + 500)).toBeCloseTo(68.0, 0);
    expect(earthBlockedRadiusDeg(1.5e6)).toBeLessThan(0.25);
  });
  it('blocks straight down, not straight up or along the track', () => {
    const obs: Vec3 = [R_EARTH_EQ_KM + 500, 0, 0];
    expect(earthBlocks(obs, [-1, 0, 0])).toBe(true);
    expect(earthBlocks(obs, [1, 0, 0])).toBe(false);
    expect(earthBlocks(obs, [0, 1, 0])).toBe(false);
    expect(earthBlocks(obs, [-Math.cos(67 * DEG), Math.sin(67 * DEG), 0])).toBe(true);
    expect(earthBlocks(obs, [-Math.cos(69 * DEG), Math.sin(69 * DEG), 0])).toBe(false);
  });
  it('never blocks the orbit pole, and blocks an in-plane target for 38% of each orbit', () => {
    const t = new TleTrack(snap.sets.hubble);
    const orbit: Vec3[] = [];
    for (let i = 0; i < 360; i++) orbit.push(t.positionAt(t.epochTt + (i / 360) * t.periodDays)!);
    const normal: Vec3 = (() => { const a = orbit[0], b = orbit[90]; const n: Vec3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const l = length(n); return [n[0] / l, n[1] / l, n[2] / l]; })();
    expect(occultedFraction(orbit, normal)).toBe(0);
    const inPlane: Vec3 = (() => { const l = length(orbit[0]); return [orbit[0][0] / l, orbit[0][1] / l, orbit[0][2] / l]; })();
    expect(occultedFraction(orbit, inPlane)).toBeCloseTo((2 * 68) / 360, 1);
  });
});
