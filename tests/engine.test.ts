import { describe, expect, it } from 'vitest';
import { AU_KM, GPC_KM, KPC_KM, LY_KM, PC_KM, R0_PC } from '../src/core/constants';
import { ICRS_TO_GALACTIC } from '../src/core/frames';
import { NodeGraph } from '../src/core/nodes';
import { formatDistance, niceScaleLength, tierForDistance, TIERS } from '../src/core/scale';
import { dateToTt } from '../src/core/time';
import { apply, length, sub, vecToSph, DEG, type Vec3 } from '../src/core/vec';
import { SolarSystem } from '../src/ephem/system';
import { loadTrack } from './helpers';

describe('constants', () => {
  it('derives the parsec and light-year from their definitions', () => {
    expect(PC_KM).toBeCloseTo(3.0856775814913674e13, -1);
    expect(LY_KM).toBeCloseTo(9.4607304725808e12, 0);
    expect(PC_KM / LY_KM).toBeCloseTo(3.26156, 5);
  });
});

describe('float64 scene graph (floating origin)', () => {
  it('differences nearby nodes through their common ancestor, without losing precision', () => {
    const g = new NodeGraph([
      { id: 'root', parent: null }, { id: 'ssb', parent: 'root' }, { id: 'earth', parent: 'ssb' },
      { id: 'a', parent: 'earth' }, { id: 'b', parent: 'earth' },
    ]);
    g.set('ssb', [2.5e17, -1.1e17, 0.7e17]);
    g.set('earth', [1.2e8, 0.6e8, 0.3e8]);
    g.set('a', [7000.000001, 0, 0]); // one millimetre apart
    g.set('b', [7000, 0, 0]);
    expect(g.relative('a', 'b')[0]).toBeCloseTo(1e-6, 12);
    // The naive route (absolute positions from the root) cannot resolve it: float64 spacing at 2.5e17 km is 32 km.
    const naive = sub(g.absolute('a'), g.absolute('b'))[0];
    expect(Math.abs(naive - 1e-6)).toBeGreaterThan(1e-7);
  });

  it('handles different depths and directions', () => {
    const g = new NodeGraph([{ id: 'r', parent: null }, { id: 'x', parent: 'r' }, { id: 'y', parent: 'x' }, { id: 'z', parent: 'r' }]);
    g.set('x', [10, 0, 0]); g.set('y', [0, 5, 0]); g.set('z', [0, 0, 3]);
    expect(g.relative('y', 'z')).toEqual([10, 5, -3]);
    expect(g.relative('z', 'y')).toEqual([-10, -5, 3]);
    expect(g.relative('y', 'r')).toEqual([10, 5, 0]);
    expect(g.relative('y', 'y')).toEqual([0, 0, 0]);
  });

  it('keeps Roman-to-Earth exact while the camera is anywhere in the galaxy', () => {
    const sys = new SolarSystem();
    sys.roman = loadTrack('roman');
    const tt = dateToTt(new Date('2026-12-09T00:00:00Z'));
    sys.update(tt);
    const direct = sys.roman.positionAt(tt)!;
    expect(sys.graph.relative('roman', 'earth')).toEqual(direct);
  });

  it('places the Sun 8,275 pc from the Galactic centre, which is seen at l = 0', () => {
    const sys = new SolarSystem();
    expect(sys.distance('ssb', 'galcenter') / PC_KM).toBeCloseTo(R0_PC, 0);
    const g = vecToSph(apply(ICRS_TO_GALACTIC, sys.graph.relative('galcenter', 'ssb') as Vec3));
    expect(Math.min(g.lon, 2 * Math.PI - g.lon) / DEG).toBeLessThan(1e-9);
    expect(g.lat / DEG).toBeCloseTo(-0.144, 2); // the Sun is 20.8 pc above the plane
    expect(length(sys.graph.relative('galcenter', 'ssb'))).toBeGreaterThan(8 * KPC_KM);
  });
});

describe('scale tiers', () => {
  it('assigns tiers by camera distance', () => {
    expect(tierForDistance(2e4).index).toBe(1);
    expect(tierForDistance(3e6).index).toBe(2);
    expect(tierForDistance(5 * AU_KM).index).toBe(3);
    expect(tierForDistance(50 * PC_KM).index).toBe(4);
    expect(tierForDistance(30 * KPC_KM).index).toBe(5);
    expect(tierForDistance(GPC_KM).index).toBe(6);
  });

  it('has each tier home inside its own range', () => {
    for (const t of TIERS) expect(tierForDistance(t.homeDistanceKm).index).toBe(t.index);
  });

  it('formats distances in natural units', () => {
    expect(formatDistance(384_400)).toBe('384,400 km');
    expect(formatDistance(1.5e6)).toBe('1,500,000 km');
    expect(formatDistance(5.2 * AU_KM)).toBe('5.2 AU');
    expect(formatDistance(4.2465 * LY_KM)).toBe('1.3 pc');
    expect(formatDistance(8275 * PC_KM)).toBe('8.28 kpc');
    expect(formatDistance(14.2 * GPC_KM)).toBe('14.2 Gpc');
  });

  it('picks round scale-bar lengths', () => {
    expect(niceScaleLength(7300).label).toBe('5,000 km');
    expect(niceScaleLength(3.3 * AU_KM).label).toBe('2 AU');
    expect(niceScaleLength(27 * KPC_KM).label).toBe('20 kpc');
    expect(niceScaleLength(27 * KPC_KM).km).toBeCloseTo(20 * KPC_KM, -6);
  });
});

describe('opening view', () => {
  it('keeps the Milky Way core in view and shows as much of the lit Earth as the date allows', async () => {
    const { engine, openingLook, setTime } = await import('../src/engine');
    const { GAL_TO_ICRS } = await import('../src/core/galactic');
    const { apply, normalize } = await import('../src/core/vec');
    const core = apply(GAL_TO_ICRS, [1, 0, 0]);
    const lit: Record<number, number> = {};
    for (let month = 0; month < 12; month++) {
      setTime(dateToTt(new Date(Date.UTC(2027, month, 15))));
      engine.system.update(engine.tt);
      const look = openingLook();
      const off = Math.acos(look[0] * core[0] + look[1] * core[1] + look[2] * core[2]) * 180 / Math.PI;
      expect(off).toBeCloseTo(16, 6);
      const sun = normalize(engine.system.graph.relative('sun', 'earth'));
      // The camera sits opposite the look direction; the fraction of the disc that is lit follows from the Sun angle.
      lit[month] = (1 - (look[0] * sun[0] + look[1] * sun[1] + look[2] * sun[2])) / 2;
    }
    expect(lit[5]).toBeGreaterThan(0.95); // June: Sun opposite the core
    expect(lit[11]).toBeLessThan(0.1); // December: Sun in front of the core
  });
});
