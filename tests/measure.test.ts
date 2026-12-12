import { describe, expect, it } from 'vitest';
import { raDecToVec } from '../src/core/frames';
import { angleBetween, DEG } from '../src/core/vec';
import { arcPoints, distanceFrom, formatAngle, formatLength, identifyRadiusDeg, parseSimbad, parseSkyPosition, positionAngle, simbadQuery, sizeAtPc, tidyName, vecToRaDec } from '../src/sky/measure';

const at = (raDeg: number, decDeg: number) => raDecToVec(raDeg * DEG, decDeg * DEG);

describe('sky positions', () => {
  it('turns a direction back into the right ascension and declination it came from', () => {
    for (const [ra, dec] of [[0, 0], [83.6331, 22.0145], [359.9, -89.5], [180, 45], [270.9, -24.38]]) {
      const p = vecToRaDec(at(ra, dec));
      expect(p.ra / DEG).toBeCloseTo(ra, 9);
      expect(p.dec / DEG).toBeCloseTo(dec, 9);
    }
  });

  it('reads the ways people write a position', () => {
    const crab = { ra: 83.63333, dec: 22.01444 };
    for (const t of ['5h 34m 32s +22° 00′ 52″', '05:34:32 +22:00:52', '05 34 32.0 +22 00 52', '5h34m32s, +22d00m52s']) {
      const p = parseSkyPosition(t);
      expect(p, t).not.toBeNull();
      expect(p!.ra / DEG, t).toBeCloseTo(crab.ra, 4);
      expect(p!.dec / DEG, t).toBeCloseTo(crab.dec, 4);
    }
    expect(parseSkyPosition('83.633 22.014')!.ra / DEG).toBeCloseTo(83.633, 9);
    expect(parseSkyPosition('83.633, −5.4')!.dec / DEG).toBeCloseTo(-5.4, 9);
    expect(parseSkyPosition('5h 34.5m +22d 01m')!.ra / DEG).toBeCloseTo(83.625, 9);
    // South of the equator, where the sign applies to the minutes and seconds too.
    expect(parseSkyPosition('18:03:37 -24:23:12')!.dec / DEG).toBeCloseTo(-(24 + 23 / 60 + 12 / 3600), 9);
    expect(parseSkyPosition('00 42 44 -00 30 00')!.dec / DEG).toBeCloseTo(-0.5, 9);
  });

  it('refuses names and values that cannot be a position', () => {
    for (const t of ['', 'M 31', 'Crab Nebula', '433', 'NGC 6302', '25h 00m 00s +10 00 00', '05 34 32 +95 00 00', '05 61 00 +22 00 00', '400 10', '10 95', 'TRAPPIST-1'])
      expect(parseSkyPosition(t), t).toBeNull();
  });
});

describe('angles on the sky', () => {
  it('measures position angle from north through east', () => {
    const a = at(100, 20);
    expect(positionAngle(a, at(100, 21)) / DEG).toBeCloseTo(0, 6);
    expect(positionAngle(a, at(100, 19)) / DEG).toBeCloseTo(180, 6);
    // East is toward larger right ascension.
    expect(positionAngle(a, at(100.01, 20)) / DEG).toBeCloseTo(90, 2);
    expect(positionAngle(a, at(99.99, 20)) / DEG).toBeCloseTo(270, 2);
  });

  it('agrees with a known pair: Mizar and Alcor are about 11.8 arcminutes apart', () => {
    // Mizar 13h 23m 55.5s +54° 55′ 31″, Alcor 13h 25m 13.5s +54° 59′ 17″ (J2000).
    const sep = angleBetween(at(200.98125, 54.92528), at(201.30625, 54.98806));
    expect(sep / DEG * 60).toBeGreaterThan(11.6);
    expect(sep / DEG * 60).toBeLessThan(12.0);
    expect(formatAngle(sep)).toMatch(/^11\.\d′$/);
  });

  it('writes an angle in the unit that suits it', () => {
    expect(formatAngle(12.345 * DEG)).toBe('12.3°');
    expect(formatAngle(1.5 * DEG)).toBe('1.50°');
    expect(formatAngle(0.5 * DEG)).toBe('30.0′');
    expect(formatAngle(DEG / 3600 * 2.5)).toBe('2.50″');
  });

  it('draws the ruler along the shortest arc, in even steps', () => {
    const a = at(10, 80), b = at(190, 80), pts = arcPoints(a, b, 20);
    expect(pts).toHaveLength(21);
    expect(angleBetween(pts[0], a)).toBeLessThan(1e-9);
    expect(angleBetween(pts[20], b)).toBeLessThan(1e-9);
    // Straight over the pole, not round the parallel.
    expect(vecToRaDec(pts[10]).dec / DEG).toBeCloseTo(90, 6);
    for (let i = 1; i < pts.length; i++) expect(angleBetween(pts[i - 1], pts[i]) / DEG).toBeCloseTo(1, 6);
  });
});

describe('sizes and distances', () => {
  it('turns an angle and a distance into a width', () => {
    // One arcsecond at one parsec is one astronomical unit: the definition of the parsec.
    expect(formatLength(sizeAtPc(1, DEG / 3600))).toBe('1 AU');
    // The Moon: 0.52 degrees at 384,400 km.
    const moonPc = 384_400 / 3.0856775814913673e13;
    expect(sizeAtPc(moonPc, 0.5181 * DEG) * 3.0856775814913673e13).toBeCloseTo(3476, -1.5);
    expect(formatLength(sizeAtPc(2000, 5 * DEG / 60))).toBe('9.49 light-years');
    expect(formatLength(770_000 * 0.05)).toBe('126,000 light-years');
    expect(formatLength(5e6)).toBe('16.3 million light-years');
  });

  it('takes a distance from a good parallax, a modest redshift, or not at all', () => {
    expect(distanceFrom(0.511, 0.0788, null)).toEqual({ distancePc: 1000 / 0.511, distanceFrom: 'parallax' });
    // A parallax no better than its error says nothing.
    expect(distanceFrom(0.2, 0.15, null).distancePc).toBeNull();
    expect(distanceFrom(-0.1, 0.05, null).distancePc).toBeNull();
    const d = distanceFrom(null, null, 0.0231);
    expect(d.distanceFrom).toBe('redshift');
    expect(d.distancePc! / 1e6).toBeCloseTo(98.9, 0);
    // Too near for the expansion to dominate, and too far for the simple law.
    expect(distanceFrom(null, null, 0.0005).distancePc).toBeNull();
    expect(distanceFrom(null, null, 0.8).distancePc).toBeNull();
  });
});

describe('asking SIMBAD', () => {
  it('searches about fourteen pixels round the click, within limits', () => {
    expect(identifyRadiusDeg(60 * DEG, 900)).toBeCloseTo(0.25, 9);
    expect(identifyRadiusDeg(1 * DEG, 900)).toBeCloseTo(14 / 900, 9);
    expect(identifyRadiusDeg(0.01 * DEG, 900)).toBeCloseTo(2 / 3600, 9);
  });

  it('asks for the most-cited objects inside the circle', () => {
    const q = simbadQuery(83.6331, 22.0145, 0.05);
    expect(q).toContain("CIRCLE('ICRS', 83.633100, 22.014500, 0.050000)");
    expect(q).toContain('ORDER BY nbref DESC');
    expect(q).toMatch(/^SELECT TOP 6 /);
  });

  // The start of SIMBAD's answer for a circle round the Crab pulsar, as its mirror gave it on 12 December 2026.
  const answer = {
    metadata: ['main_id', 'kind', 'ra', 'dec', 'plx_value', 'plx_err', 'rvz_redshift', 'nbref', 'sep'].map((name) => ({ name })),
    data: [
      ['M   1', 'SuperNova Remnant', 83.6324, 22.0174, null, null, null, 6598, 0.0029717239891853373],
      ['V* CM Tau', 'Pulsar', 83.63311445609, 22.01448713834, 0.511, 0.0788, null, 5543, 1.857520189672111e-5],
      [null, 'Star', 83.6, 22.0, null, null, null, 1, 0.01],
      ['NAME Somewhere', null, 'bad', 22.0, null, null, null, 1, 0.01],
    ],
  };

  it('reads the answer, dropping rows it cannot place', () => {
    const hits = parseSimbad(answer);
    expect(hits.map((h) => h.name)).toEqual(['M 1', 'CM Tau']);
    expect(hits[0]).toMatchObject({ kind: 'SuperNova Remnant', refs: 6598, distancePc: null, distanceFrom: null, redshift: null });
    expect(hits[0].sepRad / DEG * 3600).toBeCloseTo(10.7, 1);
    expect(hits[1].distanceFrom).toBe('parallax');
    expect(hits[1].distancePc).toBeCloseTo(1957, 0);
  });

  it('gives nothing for an answer of the wrong shape', () => {
    for (const bad of [null, 'oops', {}, { metadata: [], data: 'x' }, { data: [] }]) expect(parseSimbad(bad)).toEqual([]);
  });

  it('tidies SIMBAD names', () => {
    expect(tidyName('NAME Crab Nebula')).toBe('Crab Nebula');
    expect(tidyName('* alf Lyr')).toBe('alf Lyr');
    expect(tidyName('M   1')).toBe('M 1');
    expect(tidyName('NGC  6543')).toBe('NGC 6543');
  });
});
