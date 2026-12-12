import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { raDecToVec } from '../src/core/frames';
import { angleBetween, DEG, type Vec3 } from '../src/core/vec';
import { MAX_STAR_YEARS, matchStars, readStars, STAR_RECORD, starAt, starDirAt, starYears } from '../src/sky/starMotion';
// @ts-expect-error plain JavaScript module shared with the build script
import { absMag, basis, fitPoly, fromGaia, KMS_PC_YR, MAS_YR, moved, packStars, poly, RECORD, spaceVelocity } from '../scripts/lib/stars.mjs';

const SKY = join(__dirname, '..', 'public', 'data', 'sky');
const file = (name: string): ArrayBuffer => { const b = readFileSync(join(SKY, name)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const at = (raDeg: number, decDeg: number): Vec3 => raDecToVec(raDeg * DEG, decDeg * DEG);

describe('turning a catalogue row into a velocity', () => {
  it('uses the units it says', () => {
    // One kilometre a second is close to one parsec in a million years (0.978 Myr).
    expect(1 / KMS_PC_YR).toBeCloseTo(977_792, -1);
    // One arcsecond a year at one parsec is 4.74 km/s, the constant every textbook quotes.
    expect((1000 * MAS_YR) / KMS_PC_YR).toBeCloseTo(4.7405, 3);
  });

  it('agrees with the velocity HYG itself gives for its first star', () => {
    // HYG v4.4, id 1 (HIP 1): ra 0.00006 h, dec 1.089009°, 219.7802 pc, proper motion -5.2, -1.88 mas/yr, no radial velocity; vx, vy, vz as listed.
    const v = spaceVelocity(0.00006 * 15 * DEG, 1.089009 * DEG, 219.7802, -5.2, -1.88, NaN);
    expect(v[0]).toBeCloseTo(0.00000004, 8);
    expect(v[1]).toBeCloseTo(-0.00000554, 8);
    expect(v[2]).toBeCloseTo(-0.000002, 8);
  });

  it('moves a star north when its proper motion is north, east when east, and away when receding', () => {
    const ra = 100 * DEG, dec = 20 * DEG, { p } = basis(ra, dec), start: Vec3 = [p[0] * 10, p[1] * 10, p[2] * 10];
    const after = (pmRa: number, pmDec: number, rv: number) => moved(start, spaceVelocity(ra, dec, 10, pmRa, pmDec, rv), 1000) as Vec3;
    const sky = (v: Vec3) => ({ ra: Math.atan2(v[1], v[0]) / DEG, dec: Math.asin(v[2] / Math.hypot(...v)) / DEG });
    // 1000 mas/yr for 1000 years is 1000 arcseconds.
    expect(sky(after(0, 1000, NaN)).dec).toBeCloseTo(20 + 1000 / 3600, 2);
    expect(sky(after(1000, 0, NaN)).ra).toBeGreaterThan(100.29);
    expect(Math.hypot(...after(0, 0, 100))).toBeCloseTo(10 + 100 * KMS_PC_YR * 1000, 6);
    // No radial velocity: sideways only, so the star slowly gets farther as it slides.
    expect(angleBetween(start, after(1000, 0, NaN)) / DEG * 3600).toBeCloseTo(1000, -1);
  });

  it('runs a Gaia star back from 2016 to 2000, and gives no distance to a poor parallax', () => {
    // A made-up star 20 pc away moving 2 arcseconds a year due north.
    const s = fromGaia({ ra: 50, dec: 10, parallax: 50, parallaxOverError: 100, pmra: 0, pmdec: 2000, rv: -20 });
    expect(s.known).toBe(true);
    expect(s.hasRv).toBe(true);
    const dec2000 = Math.asin(s.pos[2] / Math.hypot(...s.pos)) / DEG;
    expect((10 - dec2000) * 3600).toBeCloseTo(32, 1);
    // Sixteen years on from there, it is back where Gaia saw it.
    const back = moved(s.pos, s.vel, 16) as Vec3;
    expect(angleBetween(back, at(50, 10)) / DEG * 3600).toBeLessThan(1e-3);
    const poor = fromGaia({ ra: 50, dec: 10, parallax: 0.3, parallaxOverError: 2, pmra: 5, pmdec: 5, rv: 30 });
    expect(poor.known).toBe(false);
    expect(poor.hasRv).toBe(false);
    expect(fromGaia({ ra: 50, dec: 10, parallax: NaN, parallaxOverError: NaN, pmra: NaN, pmdec: NaN, rv: NaN })).toBeNull();
  });

  it('fits a curve through points and packs a star so the app reads back the same star', () => {
    const xs = [-0.2, 0, 0.3, 0.8, 1.2, 1.9, 2.5], c = [0.01, -0.3, 0.2, -0.05];
    fitPoly(xs, xs.map((x) => poly(c, x)), 3).forEach((k: number, i: number) => expect(k).toBeCloseTo(c[i], 8));
    expect(absMag(5, 10)).toBe(5);
    expect(absMag(0.03, 7.68)).toBeCloseTo(0.60, 2);
    expect(RECORD).toBe(STAR_RECORD);
    const buf: Buffer = packStars([{ pos: [1, -2, 3], vel: [1e-6, 2e-6, -3e-6], mag: -1.44, abs: 1.45, rgb: [10, 20, 30], known: true, hasRv: false, hasPm: true }]);
    const t = readStars(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    expect(t.n).toBe(1);
    expect([...t.pos]).toEqual([1, -2, 3]);
    expect(t.vel[2]).toBeCloseTo(-3e-6, 12);
    expect(t.mag[0]).toBeCloseTo(-1.44, 3);
    expect(t.abs[0]).toBeCloseTo(1.45, 3);
    expect([...t.rgb]).toEqual([10, 20, 30]);
    expect(t.flags[0]).toBe(5);
    expect(starAt(t, 0, 1e6)[0]).toBeCloseTo(2, 5);
  });

  it('holds the stars still beyond a million years either way', () => {
    expect(starYears(0)).toBe(0);
    expect(starYears(365.25 * 100_000)).toBe(100_000);
    expect(starYears(365.25 * 5e9)).toBe(MAX_STAR_YEARS);
    expect(starYears(-365.25 * 5e9)).toBe(-MAX_STAR_YEARS);
  });
});

describe('the shipped star files', () => {
  const meta = JSON.parse(readFileSync(join(SKY, 'stars.json'), 'utf8'));
  const t = readStars(file('stars.bin'), file('stars-faint.bin'));
  const find = (raDeg: number, decDeg: number) => matchStars(t, [at(raDeg, decDeg)], 0.1 * DEG, 20_000)[0];
  const perYear = (i: number) => (angleBetween(starDirAt(t, i, 0), starDirAt(t, i, 1)) / DEG) * 3600;

  it('hold the stars the description says, brightest first', () => {
    expect(statSync(join(SKY, 'stars.bin')).size).toBe(meta.count * STAR_RECORD);
    expect(statSync(join(SKY, 'stars-faint.bin')).size).toBe(meta.faintCount * STAR_RECORD);
    expect(meta.recordBytes).toBe(STAR_RECORD);
    expect(t.n).toBeGreaterThan(120_000);
    for (let i = 1; i < t.n; i++) if (t.mag[i] < t.mag[i - 1] - 1e-6) throw new Error(`star ${i} is brighter than the one before it`);
    expect(t.mag[meta.count - 1]).toBeLessThanOrEqual(meta.brightLimit);
    // (Magnitudes are stored to a thousandth, so the first faint star can read exactly the limit.)
    expect(t.mag[meta.count]).toBeGreaterThanOrEqual(meta.brightLimit);
    expect(t.mag[t.n - 1]).toBeLessThanOrEqual(meta.magLimit);
    let noDistance = 0, rv = 0, still = 0;
    for (let i = 0; i < t.n; i++) { if (!(t.flags[i] & 1)) noDistance++; if (t.flags[i] & 2) rv++; if (!(t.flags[i] & 4)) still++; }
    expect(noDistance).toBe(meta.withoutDistance);
    expect(rv).toBe(meta.withRadialVelocity);
    expect(still).toBe(meta.withoutMotion);
    // Nearly every star has a measured motion and a distance; most have a line-of-sight speed.
    expect(still / t.n).toBeLessThan(0.01);
    expect(noDistance / t.n).toBeLessThan(0.02);
    expect(rv / t.n).toBeGreaterThan(0.8);
  });

  it('give well-known stars their published motions', () => {
    // Total proper motion in arcseconds a year, and distance in parsecs, from the usual references.
    const known: [string, number, number, number, number, number][] = [
      ['Sirius', 101.2872, -16.7161, 1.339, 2.64, -1.44],
      ['Arcturus', 213.9154, 19.1824, 2.279, 11.26, -0.05],
      ['Vega', 279.2347, 38.7837, 0.351, 7.68, 0.03],
      ['61 Cygni B', 316.7246, 38.7494, 5.17, 3.49, 6.05],
      ['Alioth', 193.507, 55.96, 0.112, 25.3, 1.76],
    ];
    for (const [name, ra, dec, pm, dist, mag] of known) {
      const i = find(ra, dec);
      expect(i, name).toBeGreaterThanOrEqual(0);
      expect(t.mag[i], name).toBeCloseTo(mag, 1);
      expect(perYear(i) / pm, name).toBeGreaterThan(0.98);
      expect(perYear(i) / pm, name).toBeLessThan(1.02);
      expect(Math.hypot(...starAt(t, i, 0)) / dist, name).toBeGreaterThan(0.97);
      expect(Math.hypot(...starAt(t, i, 0)) / dist, name).toBeLessThan(1.03);
    }
  });

  it('bend the Plough the way the textbooks draw it: five stars keep step, the two end stars leave', () => {
    const star = { Dubhe: find(165.932, 61.751), Merak: find(165.46, 56.382), Phecda: find(178.458, 53.695), Megrez: find(183.857, 57.033), Alioth: find(193.507, 55.96), Mizar: find(200.981, 54.925), Alkaid: find(206.885, 49.313) };
    for (const [n, i] of Object.entries(star)) { expect(i, n).toBeGreaterThanOrEqual(0); expect(t.flags[i] & 4, n).toBe(4); }
    const change = (a: number, b: number) => Math.abs(angleBetween(starDirAt(t, a, 1e5), starDirAt(t, b, 1e5)) - angleBetween(starDirAt(t, a, 0), starDirAt(t, b, 0))) / DEG;
    // The middle five belong to one moving group.
    expect(change(star.Mizar, star.Alioth)).toBeLessThan(0.5);
    expect(change(star.Megrez, star.Alioth)).toBeLessThan(0.8);
    expect(change(star.Merak, star.Phecda)).toBeLessThan(1);
    // Dubhe does not: the pointer stars' spacing changes by more than a degree in 100,000 years.
    expect(change(star.Dubhe, star.Merak)).toBeGreaterThan(1);
    // Alkaid heads the other way from the group across the sky.
    const drift = (i: number) => { const a = starDirAt(t, i, 0), b = starDirAt(t, i, 1e5); return [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as Vec3; };
    const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    expect(dot(drift(star.Alioth), drift(star.Mizar))).toBeGreaterThan(0);
    expect(dot(drift(star.Alkaid), drift(star.Alioth))).toBeLessThan(0);
    expect(dot(drift(star.Dubhe), drift(star.Alioth))).toBeLessThan(0);
  });

  it('tie every end of every constellation line to a star', () => {
    const cons = JSON.parse(readFileSync(join(SKY, 'constellations.json'), 'utf8')).constellations as { lines: [number, number][][] }[];
    const ends: Vec3[] = [];
    for (const c of cons) for (const l of c.lines) for (const v of l) ends.push(at(v[0], v[1]));
    const m = matchStars(t, ends, 0.2 * DEG, 9000);
    expect([...m].filter((i) => i < 0)).toHaveLength(0);
    // And each named star to its star, so the names travel with them.
    const named = matchStars(t, (meta.named as { ra: number; dec: number }[]).map((s) => at(s.ra, s.dec)), 0.1 * DEG, 600);
    expect([...named].filter((i) => i < 0).length).toBeLessThanOrEqual(2);
  });
});
