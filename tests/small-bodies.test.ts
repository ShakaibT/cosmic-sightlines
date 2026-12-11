import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AU_KM, PC_KM } from '../src/core/constants';
import type { SmallBodyFile } from '../src/ephem/kepler';
import { MOON_PERIOD_DAYS, SMALL_BODIES, SolarSystem } from '../src/ephem/system';
import type { PlanetHost } from '../src/sky/hosts';

const file = JSON.parse(readFileSync('public/data/ephem/smallbodies.json', 'utf8')) as SmallBodyFile;
const days = (y: number, m: number, d: number) => (Date.UTC(y, m - 1, d) - Date.UTC(2000, 0, 1, 12)) / 86400000;

describe('comets and asteroids in the system', () => {
  it('has orbital elements for every registered body, and no unused ones', () => {
    expect(SMALL_BODIES.map((b) => b.id).sort()).toEqual(Object.keys(file.bodies).sort());
  });

  it('is unavailable until the elements load, then sits at the right distance from the Sun', () => {
    const sys = new SolarSystem();
    sys.update(days(2027, 1, 1));
    expect(sys.status.available.vesta).toBe(false);
    Object.assign(sys.orbits, file.bodies);
    sys.update(days(2027, 1, 1));
    expect(sys.status.available.vesta).toBe(true);
    // Vesta stays between 2.15 and 2.57 AU; Halley, 41 years after its 1986 return, is out beyond Neptune.
    expect(sys.distance('vesta', 'sun') / AU_KM).toBeGreaterThan(2.1);
    expect(sys.distance('vesta', 'sun') / AU_KM).toBeLessThan(2.6);
    expect(sys.distance('halley', 'sun') / AU_KM).toBeGreaterThan(30);
    expect(sys.distance('halley', 'sun') / AU_KM).toBeLessThan(36);
  });

  it('brings Halley to perihelion in February 1986 and Apophis past Earth on 13 April 2029', () => {
    const sys = new SolarSystem();
    Object.assign(sys.orbits, file.bodies);
    sys.update(days(1986, 2, 9));
    expect(sys.distance('halley', 'sun') / AU_KM).toBeCloseTo(0.587, 2);
    // The real pass is 38,011 km from Earth's centre (JPL). A Sun-only orbit cannot bend round Earth, so only the rough distance is asked for.
    let nearest = Infinity;
    for (let h = 0; h < 48; h++) {
      sys.update(days(2029, 4, 13) + h / 24);
      nearest = Math.min(nearest, sys.distance('apophis', 'earth'));
    }
    expect(nearest).toBeLessThan(150_000);
  });

  it('gives a position for each moon whose orbit is drawn', () => {
    const sys = new SolarSystem();
    for (const id of ['io', 'europa', 'ganymede', 'callisto']) {
      const p = sys.moonPosition(id, 0)!, later = sys.moonPosition(id, MOON_PERIOD_DAYS[id])!;
      // One period later the moon is back where it began, to within a few per cent of its orbit.
      expect(Math.hypot(p[0] - later[0], p[1] - later[1], p[2] - later[2]) / Math.hypot(...p)).toBeLessThan(0.05);
    }
    expect(sys.moonPosition('titan', 0)).toBeNull();
  });
});

describe('stars with planets', () => {
  const hosts = JSON.parse(readFileSync('public/data/sky/planethosts.json', 'utf8')) as { count: number; planets: number; hosts: PlanetHost[] };
  it('lists hosts nearest first, each with at least one planet', () => {
    expect(hosts.hosts.length).toBe(hosts.count);
    expect(hosts.hosts[0][0]).toBe('Proxima Cen');
    expect(Math.hypot(hosts.hosts[0][1], hosts.hosts[0][2], hosts.hosts[0][3])).toBeCloseTo(1.30, 1);
    expect(hosts.hosts.every((h) => h[4] >= 1)).toBe(true);
    expect(hosts.hosts.reduce((n, h) => n + h[4], 0)).toBeLessThanOrEqual(hosts.planets);
    for (let i = 1; i < hosts.hosts.length; i++) expect(Math.hypot(...(hosts.hosts[i].slice(1, 4) as number[]))).toBeGreaterThanOrEqual(Math.hypot(...(hosts.hosts[i - 1].slice(1, 4) as number[])) - 1e-6);
  });
  it('puts a host that is in the star catalogue on its catalogue position', () => {
    // Tau Ceti: RA 26.017 deg, Dec -15.937 deg, 3.65 pc (HYG).
    const tau = hosts.hosts.find((h) => h[0] === 'tau Cet')!;
    expect(tau[5]).toBe(1);
    const d = Math.hypot(tau[1], tau[2], tau[3]);
    expect(d).toBeCloseTo(3.65, 1);
    expect((Math.atan2(tau[2], tau[1]) * 180) / Math.PI).toBeCloseTo(26.02, 1);
    expect((Math.asin(tau[3] / d) * 180) / Math.PI).toBeCloseTo(-15.94, 1);
    expect(d * PC_KM).toBeGreaterThan(1e14);
  });
});
