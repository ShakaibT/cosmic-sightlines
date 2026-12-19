import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { alongScan, campbell, eccentricAnomaly, orbitXY, starOffset, thieleInnes, yearOf } from '../src/gaia/orbit';
import { driftAuPerYear, orbitOf, systemAt, type SystemsFile } from '../src/gaia/systems';

const RAD = Math.PI / 180;

describe('orbit arithmetic', () => {
  it('solves Kepler’s equation', () => {
    for (const e of [0, 0.3, 0.9, 0.99]) for (let m = -9; m <= 9; m += 0.37) {
      const big = eccentricAnomaly(m, e), back = big - e * Math.sin(big);
      expect(Math.abs(Math.sin((back - m) / 2))).toBeLessThan(1e-10);
    }
  });
  it('starts at periastron and closes after one period', () => {
    expect(orbitXY(100, 100, 0.4, 100)).toEqual([0.6, 0]);
    const half = orbitXY(150, 100, 0.4, 100);
    expect(half[0]).toBeCloseTo(-1.4, 9); expect(half[1]).toBeCloseTo(0, 9);
  });
  it('a face-on circle runs from north toward east; tipped past 90 degrees it runs the other way', () => {
    const o = { period: 100, eccentricity: 0, tPeriastron: 0, ti: thieleInnes(2, 0, 0, 0) };
    expect(starOffset(o, 0).north).toBeCloseTo(2, 9);
    expect(starOffset(o, 25).east).toBeCloseTo(2, 9);
    expect(starOffset({ ...o, ti: thieleInnes(2, Math.PI, 0, 0) }, 25).east).toBeCloseTo(-2, 9);
    // Face on, nothing moves along the line of sight.
    expect(Math.abs(starOffset(o, 25).away)).toBeLessThan(1e-12);
  });
  it('goes from angles to Thiele-Innes constants and back', () => {
    for (const [a, i, node, w] of [[2.7, 126, 95, 10], [27, 110.5, 136.2, 78.1], [1, 30, 5, 300], [4, 89, 179, 181]]) {
      const c = campbell(thieleInnes(a, i * RAD, node * RAD, w * RAD));
      expect(c.a).toBeCloseTo(a, 9); expect(c.inclination / RAD).toBeCloseTo(i, 8); expect(c.node / RAD).toBeCloseTo(node, 8); expect(c.argPeri / RAD).toBeCloseTo(w, 8);
    }
  });
  it('an edge-on orbit moves along the line of sight as far as it is wide', () => {
    // Inclination 90, periastron at the node: a quarter of an orbit later the star is a full radius nearer or farther.
    const o = { period: 100, eccentricity: 0, tPeriastron: 0, ti: thieleInnes(3, Math.PI / 2, 0, 0) };
    expect(Math.abs(starOffset(o, 25).away)).toBeCloseTo(3, 9);
    expect(Math.hypot(starOffset(o, 25).north, starOffset(o, 25).east)).toBeLessThan(1e-9);
  });
  it('a measurement is one coordinate along the scan', () => {
    expect(alongScan(0, 1, 90 * RAD)).toBeCloseTo(1, 12);
    expect(alongScan(0, 1, 0)).toBeCloseTo(0, 12);
    expect(alongScan(1, 0, 0)).toBeCloseTo(1, 12);
    expect(alongScan(0, 1, 270 * RAD)).toBeCloseTo(-1, 12);
  });
  it('dates count from J2017.5', () => { expect(yearOf(0)).toBe(2017.5); expect(yearOf(365.25)).toBe(2018.5); });
});

describe('the shipped orbit fits', () => {
  const file = JSON.parse(readFileSync('public/data/gaia/systems.json', 'utf8')) as SystemsFile;
  it('holds the two known systems, built without a failed lookup', () => {
    expect(file.failed).toEqual([]);
    expect(file.systems.map((s) => s.id)).toEqual(['gaia-bh1', 'gaia-bh3']);
    expect(file.acknowledgment).toContain('European Space Agency (ESA) mission Gaia');
    for (const s of file.systems) {
      expect(s.sourceId).toMatch(/^\d{19}$/);
      expect(s.published.length).toBeGreaterThanOrEqual(3);
      for (const p of s.published) { expect(p.cite.length).toBeGreaterThan(10); expect(p.url).toMatch(/^https:\/\//); }
      for (const row of s.comparison) expect(row.published.length).toBe(s.published.length);
    }
  });
  it('the viewer’s orbit arithmetic reproduces the pipeline’s predictions at every crossing', () => {
    for (const s of file.systems) {
      const o = orbitOf(s), tr = s.transits!;
      tr.tDays.forEach((t, i) => {
        const at = starOffset(o, t);
        // Both sides are rounded to four decimals in the file; BH3's orbit moves a few thousandths of a mas in that rounding of time.
        expect(Math.abs(alongScan(at.north, at.east, tr.scanAngleDeg[i] * RAD) - tr.modelMas[i])).toBeLessThan(2e-3);
        expect(tr.residualMas[i]).toBeCloseTo(tr.wobbleMas[i] - tr.modelMas[i], 3);
      });
    }
  });
  it('the fitted size and angles match the Thiele-Innes constants beside them', () => {
    for (const s of file.systems) {
      const c = campbell(s.fit.thieleInnes), p = s.fit.parameters;
      expect(c.a).toBeCloseTo(p.a0.value, 9); expect(c.inclination / RAD).toBeCloseTo(p.inclination.value, 7); expect(c.node / RAD).toBeCloseTo(p.node.value, 7);
    }
  });
  it('flags are what the numbers say', () => {
    for (const s of file.systems) for (const row of s.comparison) for (const p of row.published) {
      if (p && p.sigmas !== null) expect(p.flag).toBe(p.sigmas > file.flagSigma);
    }
  });
  it('places the systems where Gaia DR4 puts them, beyond the 100 parsec sample', () => {
    for (const s of file.systems) {
      const q = systemAt(s, 17.5)!, d = Math.hypot(...q);
      expect(d).toBeCloseTo(s.distancePc!, 2);
      expect(d).toBeGreaterThan(400);
      expect(Math.asin(q[2] / d) / RAD).toBeCloseTo(s.dec, 4);
      expect(((Math.atan2(q[1], q[0]) / RAD) + 360) % 360).toBeCloseTo(s.ra, 4);
      // Drift in au per year: proper motion over parallax across the sky.
      const drift = driftAuPerYear(s)!, plx = s.fit.parameters.parallax.value - s.fit.parallaxBiasMas;
      expect(drift[1]).toBeCloseTo(s.fit.parameters.pm_north.value / plx, 9);
      expect(s.fit.orbitAu!).toBeCloseTo(s.fit.parameters.a0.value / plx, 9);
    }
  });
});
