import { describe, expect, it } from 'vitest';
import { eclipticPole, equatorPole, precessionMatrix } from '../src/core/precession';
import { angleBetween, ARCSEC, DEG } from '../src/core/vec';

// Reference values: ERFA test suite (liberfa/erfa, src/t_erfa_c.c: t_ltpequ, t_ltpecl, t_ltp).
describe('long-term precession (Vondrak et al. 2011)', () => {
  it('reproduces the ERFA equator pole at epoch -2500', () => {
    const v = equatorPole(-2500);
    expect(v[0]).toBeCloseTo(-0.3586652560237326659, 13);
    expect(v[1]).toBeCloseTo(-0.1996978910771128475, 13);
    expect(v[2]).toBeCloseTo(0.9118552442250819624, 13);
  });

  it('reproduces the ERFA ecliptic pole at epoch -1500', () => {
    const v = eclipticPole(-1500);
    expect(v[0]).toBeCloseTo(0.4768625676477096525e-3, 13);
    expect(v[1]).toBeCloseTo(-0.4052259533091875112, 13);
    expect(v[2]).toBeCloseTo(0.9142164401096448012, 13);
  });

  it('reproduces the ERFA precession matrix at epoch 1666.666', () => {
    const expected = [
      0.9967044141159213819, 0.7437801893193210840e-1, 0.3237624409345603401e-1,
      -0.7437802731819618167e-1, 0.9972293894454533070, -0.1205768842723593346e-2,
      -0.3237622482766575399e-1, -0.1206286039697609008e-2, 0.9994750246704010914,
    ];
    const m = precessionMatrix(1666.666);
    expected.forEach((v, i) => expect(m[i]).toBeCloseTo(v, 13));
  });

  it('has the pole within 0.02" of +z at J2000', () => {
    expect(angleBetween(equatorPole(2000), [0, 0, 1]) / ARCSEC).toBeLessThan(0.02);
  });

  it('moves the pole about 23.4 degrees from the ecliptic pole, returning close to its start after ~25,800 years', () => {
    const tilt = (e: number) => angleBetween(equatorPole(e), eclipticPole(e)) / DEG;
    expect(tilt(2000)).toBeCloseTo(23.439, 2);
    // Half a cycle away the pole is on the far side of the ecliptic pole: ~2 x obliquity from where it started.
    expect(angleBetween(equatorPole(2000), equatorPole(2000 + 12900)) / DEG).toBeGreaterThan(44);
    // Not an exact return: the rate and the obliquity both drift over a cycle.
    expect(angleBetween(equatorPole(2000), equatorPole(2000 + 25770)) / DEG).toBeLessThan(5);
  });
});
