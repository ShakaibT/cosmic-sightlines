import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { eccentricAnomaly, FEATURED_SYSTEMS, habitableZone, luminosity, orbitAu, orbitAxes, orbitPoint, planetAt, shapeOf, sizeClass, zoneOf, type PlanetSystem, type SystemPlanet, type SystemStar } from '../src/sky/systems';
import type { PlanetHost } from '../src/sky/hosts';

const SUN: SystemStar = [5780, 1, 1, 0, 'G2 V'];
const planet = (over: Partial<Record<number, number | string | null>>): SystemPlanet => {
  const p: SystemPlanet = ['b', null, null, null, null, null, null, 0, null, 0, null, null, null, 0];
  for (const [k, v] of Object.entries(over)) (p as unknown as unknown[])[Number(k)] = v;
  return p;
};

describe('habitable zone', () => {
  it('puts Earth and Mars inside the Sun’s zone and Venus outside it, as the paper does', () => {
    const hz = habitableZone(SUN)!;
    // Kopparapu et al. 2014: 0.95 to 1.68 au (cautious), 0.75 to 1.77 au (generous) for the Sun.
    expect(hz.inner).toBeCloseTo(0.95, 2);
    expect(hz.outer).toBeCloseTo(1.676, 2);
    expect(hz.innerWide).toBeCloseTo(0.75, 2);
    expect(hz.outerWide).toBeCloseTo(1.768, 2);
    expect(hz.outOfRange).toBe(false);
    expect(zoneOf(0.723, hz)).toBe('hot');
    expect(zoneOf(1, hz)).toBe('inside');
    expect(zoneOf(1.524, hz)).toBe('inside');
    expect(zoneOf(1.72, hz)).toBe('edge');
    expect(zoneOf(5.2, hz)).toBe('cold');
  });

  it('needs a temperature and a brightness, and says when a star is outside the formula’s range', () => {
    expect(habitableZone([null, 1, 1, 0, null])).toBeNull();
    expect(habitableZone([5000, null, 1, null, null])).toBeNull();
    // Luminosity from size and temperature when it is not listed.
    expect(luminosity([5772, 2, 1, null, null])).toBeCloseTo(4, 6);
    expect(habitableZone([2566, 0.1192, 0.0898, -3.257, 'M8.0 V'])!.outOfRange).toBe(true);
    expect(habitableZone([7204.6, 1.493, 1.5, 0.692, 'A5 V'])!.outOfRange).toBe(true);
  });
});

describe('orbits', () => {
  it('works out an orbit’s size from its year when the size is not listed', () => {
    expect(orbitAu(planet({ 1: 365.25 }), SUN)).toEqual({ au: 1, derived: true });
    expect(orbitAu(planet({ 1: 4332.6 }), SUN)!.au).toBeCloseTo(5.2, 1);
    expect(orbitAu(planet({ 1: 10, 2: 0.3 }), SUN)).toEqual({ au: 0.3, derived: false });
    expect(orbitAu(planet({ 1: 10 }), [5000, 1, null, 0, null])).toBeNull();
    expect(orbitAu(planet({}), SUN)).toBeNull();
  });

  it('solves Kepler’s equation', () => {
    for (const e of [0, 0.1, 0.5, 0.9]) for (const M of [0.1, 1, 3, 5.5]) {
      const E = eccentricAnomaly(M, e);
      expect(E - e * Math.sin(E)).toBeCloseTo(M, 10);
    }
  });

  it('puts a transiting planet on the line to us at mid-transit, and again one year later', () => {
    for (const p of [planet({ 1: 6.1, 2: 0.0293, 5: 6115.4 }), planet({ 1: 6.1, 2: 0.0293, 3: 0.3, 4: 40, 5: 6115.4 })]) {
      for (const t of [6115.4, 6115.4 + 6.1 * 7, 6115.4 - 6.1 * 1000]) {
        const at = planetAt(p, SUN, t)!;
        expect(at.known).toBe(true);
        expect(at.xy[0]).toBeCloseTo(0, 6);
        expect(at.xy[1]).toBeGreaterThan(0);
      }
      // Half a year on, a circular orbit is on the far side; a quarter on, it is to one side.
      if (shapeOf(p).e === 0) {
        expect(planetAt(p, SUN, 6115.4 + 3.05)!.xy[1]).toBeCloseTo(-0.0293, 6);
        expect(Math.abs(planetAt(p, SUN, 6115.4 + 1.525)!.xy[0])).toBeCloseTo(0.0293, 6);
      }
    }
  });

  it('keeps an eccentric planet on its ellipse and marks unknown places as unknown', () => {
    const p = planet({ 1: 100, 2: 1, 3: 0.5, 4: 0 });
    const at = planetAt(p, SUN, 0)!;
    expect(at.known).toBe(false);
    let near = Infinity, far = 0;
    for (let t = 0; t < 100; t += 0.5) { const r = Math.hypot(...planetAt(p, SUN, t)!.xy); near = Math.min(near, r); far = Math.max(far, r); }
    expect(near).toBeCloseTo(0.5, 2);
    expect(far).toBeCloseTo(1.5, 2);
    // Eccentricity without a direction for it is drawn as a circle rather than guessed.
    expect(shapeOf(planet({ 3: 0.4 }))).toEqual({ e: 0, omega: Math.PI / 2 });
    expect(orbitPoint(2, 0, Math.PI / 2, 0)[1]).toBeCloseTo(2, 12);
  });

  it('draws the orbits in a plane that contains the line back to the Sun', () => {
    for (const dir of [[1, 0, 0], [0.3, -0.5, 0.81], [0, 0, 1], [0, 0, -1]] as [number, number, number][]) {
      const l = Math.hypot(...dir), d = dir.map((v) => v / l) as [number, number, number], a = orbitAxes(d);
      const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
      expect(dot(a.toSun, d)).toBeCloseTo(-1, 12);
      expect(dot(a.side, a.toSun)).toBeCloseTo(0, 12);
      expect(dot(a.up, a.toSun)).toBeCloseTo(0, 12);
      expect(dot(a.up, a.side)).toBeCloseTo(0, 12);
      expect(Math.hypot(...a.side)).toBeCloseTo(1, 12);
    }
  });

  it('names sizes in plain words', () => {
    expect(sizeClass(null)).toBe('size not known');
    expect(sizeClass(1)).toBe('about Earth’s size');
    expect(sizeClass(1.6)).toBe('super-Earth');
    expect(sizeClass(4)).toBe('Neptune-like');
    expect(sizeClass(11)).toBe('gas giant');
  });
});

describe('the shipped planets file', () => {
  const file = JSON.parse(readFileSync('public/data/sky/systems.json', 'utf8')) as { systems: Record<string, PlanetSystem>; methods: string[] };
  const hosts = JSON.parse(readFileSync('public/data/sky/planethosts.json', 'utf8')) as { hosts: PlanetHost[]; planets: number };

  it('has the planets of every placed star, and no others', () => {
    const names = Object.keys(file.systems);
    expect(names.length).toBe(hosts.hosts.length);
    for (const h of hosts.hosts) {
      const s = file.systems[h[0]];
      if (!s) throw new Error(`no planets for ${h[0]}`);
      if (s[1].length !== h[4]) throw new Error(`${h[0]}: ${s[1].length} planets listed, ${h[4]} counted`);
      for (const p of s[1]) {
        if (p.length !== 14) throw new Error(`${h[0]} ${p[0]}: wrong record length`);
        if (!(p[13] >= 0 && p[13] < file.methods.length)) throw new Error(`${h[0]} ${p[0]}: bad method`);
        if (p[3] !== null && !(p[3] >= 0 && p[3] < 1)) throw new Error(`${h[0]} ${p[0]}: eccentricity ${p[3]}`);
      }
    }
    expect(file.methods).toContain('Transit');
    expect(file.methods).toContain('Radial Velocity');
  });

  it('offers by name only systems it has, each with an orbit to draw', () => {
    for (const f of FEATURED_SYSTEMS) {
      const s = file.systems[f.host];
      expect(s, f.host).toBeTruthy();
      expect(s[1].some((p) => orbitAu(p, s[0])), f.host).toBe(true);
    }
  });

  it('gives TRAPPIST-1 seven planets, with e, f and g in the habitable zone', () => {
    const [star, planets] = file.systems['TRAPPIST-1'];
    expect(planets.map((p) => p[0]).join('')).toBe('bcdefgh');
    const hz = habitableZone(star)!;
    const zones = Object.fromEntries(planets.map((p) => [p[0], zoneOf(orbitAu(p, star)!.au, hz)]));
    expect(zones).toMatchObject({ b: 'hot', c: 'hot', e: 'inside', f: 'inside', g: 'inside', h: 'cold' });
    // All seven transit, so all seven have real places on their orbits.
    for (const p of planets) expect(planetAt(p, star, 9000)!.known).toBe(true);
    // And all fit well inside Mercury's orbit.
    expect(Math.max(...planets.map((p) => p[2]!))).toBeLessThan(0.1);
  });
});
