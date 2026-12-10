import { describe, expect, it } from 'vitest';
import { equatorPole } from '../src/core/precession';
import { dateToTt, ttToJulianEpoch } from '../src/core/time';
import { angleBetween, apply, DEG, mulMat, transpose, type Vec3 } from '../src/core/vec';
import { bodyToIcrs } from '../src/ephem/orientation';
import { SolarSystem } from '../src/ephem/system';
import { ICRS_TO_ECLIPTIC } from '../src/core/frames';

const col = (m: number[], i: number): Vec3 => [m[i], m[3 + i], m[6 + i]];

describe('body orientation', () => {
  const tt = dateToTt(new Date('2026-12-10T00:00:00Z'));

  it('returns a proper rotation', () => {
    for (const id of ['moon', 'mars', 'saturn', 'sun']) {
      const m = bodyToIcrs(id, tt);
      const p = mulMat(m, transpose(m));
      [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => expect(p[i]).toBeCloseTo(v, 12));
    }
  });

  it('keeps the Moon\'s near side (0 deg, 0 deg) facing Earth within libration', () => {
    const sys = new SolarSystem();
    for (const iso of ['2026-12-10T00:00:00Z', '2027-03-03T06:00:00Z', '2027-08-20T18:00:00Z']) {
      const t = dateToTt(new Date(iso));
      sys.update(t);
      const toEarth = sys.graph.relative('earth', 'moon');
      // Optical libration reaches about 8 degrees in longitude and 7 in latitude.
      expect(angleBetween(col(bodyToIcrs('moon', t), 0), toEarth) / DEG).toBeLessThan(10.5);
    }
  });

  it('tilts Saturn\'s pole 26.7 degrees and Mars\'s 25.2 degrees from their orbit normals (NSSDC)', () => {
    const sys = new SolarSystem();
    const orbitNormal = (id: string): Vec3 => {
      sys.update(tt);
      const a = sys.graph.relative(id, 'sun');
      sys.update(tt + 200);
      const b = sys.graph.relative(id, 'sun');
      return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    };
    expect(angleBetween(col(bodyToIcrs('saturn', tt), 2), orbitNormal('saturn')) / DEG).toBeCloseTo(26.7, 0);
    expect(angleBetween(col(bodyToIcrs('mars', tt), 2), orbitNormal('mars')) / DEG).toBeCloseTo(25.2, 0);
  });

  it('puts the Sun\'s pole 7.25 degrees from the ecliptic pole', () => {
    const eclPole = apply(transpose(ICRS_TO_ECLIPTIC), [0, 0, 1]);
    expect(angleBetween(col(bodyToIcrs('sun', tt), 2), eclPole) / DEG).toBeCloseTo(7.25, 1);
  });

  it('has Earth\'s precessed pole 23.44 degrees from the ecliptic pole today', () => {
    const eclPole = apply(transpose(ICRS_TO_ECLIPTIC), [0, 0, 1]);
    expect(angleBetween(equatorPole(ttToJulianEpoch(tt)), eclPole) / DEG).toBeCloseTo(23.44, 1);
  });
});
