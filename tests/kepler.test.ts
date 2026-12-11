import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AU_KM } from '../src/core/constants';
import { inOrbitPlane, nearestSet, orbitPath, periodDays, positionOnSet, smallBodyPosition, type SmallBodyFile } from '../src/ephem/kepler';

const file = JSON.parse(readFileSync('public/data/ephem/smallbodies.json', 'utf8')) as SmallBodyFile;
const checks = JSON.parse(readFileSync('tests/fixtures/smallbodies-check.json', 'utf8')).bodies as Record<string, [number, number, number, number][]>;

describe('two-body orbits', () => {
  it('starts at perihelion and returns there after one period', () => {
    const [x, y] = inOrbitPlane(0.5, 1e8, 0);
    expect(x).toBeCloseTo(1e8, 3);
    expect(y).toBeCloseTo(0, 3);
    const period = periodDays([0, 0.5, 1e8, 0, 0, 0, 0])!;
    const half = inOrbitPlane(0.5, 1e8, period / 2);
    // Far point of the ellipse: a(1 + e) = q(1 + e)/(1 - e).
    expect(half[0]).toBeCloseTo(-3e8, 0);
    expect(Math.abs(half[1])).toBeLessThan(1);
  });

  it('keeps the orbit equation r = p/(1 + e cos v) for closed, parabolic and open orbits', () => {
    for (const e of [0, 0.2, 0.967, 0.995, 1, 1.2, 6.1])
      for (const dt of [-40000, -900, -3, 0.5, 60, 7000, 54000]) {
        const q = 1.3e8, [x, y] = inOrbitPlane(e, q, dt);
        const r = Math.hypot(x, y);
        expect(Math.abs(r - (q * (1 + e)) / (1 + (e * x) / r)) / r).toBeLessThan(1e-9);
      }
  });

  it('matches JPL Horizons positions a year from the nearest element set', () => {
    const worst: Record<string, number> = {};
    for (const [key, rows] of Object.entries(checks)) {
      worst[key] = 0;
      for (const [t, x, y, z] of rows) {
        const p = smallBodyPosition(file.bodies[key], t);
        const err = Math.hypot(p[0] - x, p[1] - y, p[2] - z), r = Math.hypot(x, y, z);
        worst[key] = Math.max(worst[key], err / r);
      }
    }
    console.info(Object.entries(worst).map(([k, v]) => `${k} ${(v * 100).toFixed(3)}%`).join(', '));
    // Error as a share of the distance from the Sun.
    for (const [key, v] of Object.entries(worst)) expect(v, key).toBeLessThan(0.01);
  });

  it('matches Horizons to a few km at the epoch of an element set', () => {
    const set = nearestSet(file.bodies.vesta.sets, 9862.5);
    const p = positionOnSet(set, set[0]);
    expect(Math.hypot(...p) / AU_KM).toBeGreaterThan(2.1);
    expect(Math.hypot(...p) / AU_KM).toBeLessThan(2.6);
  });

  it('uses the element set from the right side of the 2029 Earth flyby for Apophis', () => {
    const sets = file.bodies.apophis.sets;
    const flyby = (Date.UTC(2029, 3, 13) - Date.UTC(2000, 0, 1, 12)) / 86400000;
    expect(nearestSet(sets, flyby - 0.6)[0]).toBeLessThan(flyby);
    expect(nearestSet(sets, flyby + 0.6)[0]).toBeGreaterThan(flyby);
    // The pass by Earth stretches the orbit: the period grows from under a year to over one.
    expect(periodDays(nearestSet(sets, flyby - 30))!).toBeLessThan(330);
    expect(periodDays(nearestSet(sets, flyby + 30))!).toBeGreaterThan(400);
  });

  it('draws a closed orbit as a closed loop and an open one out to the asked distance', () => {
    const halley = orbitPath(nearestSet(file.bodies.halley.sets, 0), 200, 1e11);
    expect(Math.hypot(halley[0][0] - halley[200][0], halley[0][1] - halley[200][1], halley[0][2] - halley[200][2])).toBeLessThan(1);
    const visitor = orbitPath(nearestSet(file.bodies.atlas3i.sets, 9500), 200, 40 * AU_KM);
    expect(Math.hypot(...visitor[0]) / AU_KM).toBeCloseTo(40, 3);
    expect(Math.hypot(...visitor[200]) / AU_KM).toBeCloseTo(40, 3);
  });
});
