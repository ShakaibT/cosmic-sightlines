import { describe, expect, it } from 'vitest';
import { B_CRIT, bend, bendFromTable, carlsonRF, closestApproach, deflection, imageFromTable, impactAt, lensTable, shadowAngle, sweep } from '../src/sky/lensing';

/**
 * An independent check: follow the light step by step. With u = 1/r the path obeys u'' = 3u² − u.
 * Starts far away with impact parameter b; returns the angle swept when the light is far away again, or
 * null if it crossed the horizon.
 */
function trace(b: number, uStart = 1e-7): number | null {
  let u = uStart, v = Math.sqrt(1 / (b * b) - u * u + 2 * u * u * u), phi = 0;
  const f = (x: number) => 3 * x * x - x;
  for (let i = 0; i < 4_000_000; i++) {
    // Smaller steps where the path curves fastest.
    const h = 2e-4;
    const k1u = v, k1v = f(u);
    const k2u = v + (h / 2) * k1v, k2v = f(u + (h / 2) * k1u);
    const k3u = v + (h / 2) * k2v, k3v = f(u + (h / 2) * k2u);
    const k4u = v + h * k3v, k4v = f(u + h * k3u);
    const un = u + (h / 6) * (k1u + 2 * k2u + 2 * k3u + k4u), vn = v + (h / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
    if (un >= 0.5) return null;
    if (un <= uStart && vn < 0) return phi + h * ((u - uStart) / (u - un)) + 2 * Math.asin(b * uStart);
    u = un; v = vn; phi += h;
  }
  throw new Error('the path did not end');
}

describe('Carlson’s integral', () => {
  it('gives the complete integral K(0) = π/2 and a known value', () => {
    expect(carlsonRF(0, 1, 1)).toBeCloseTo(Math.PI / 2, 12);
    // R_F(1, 2, 0) = 1.3110287771461 (Carlson 1995, Numerical Algorithms 10, 13).
    expect(carlsonRF(1, 2, 0)).toBeCloseTo(1.3110287771461, 10);
  });
});

describe('the bending of light by a hole that does not spin', () => {
  it('far out is the small-angle formula, 4GM/c²b, with its next two terms', () => {
    for (const b of [1e3, 1e4, 1e6]) {
      const a = deflection(b);
      expect(a / (4 / b), `b = ${b}`).toBeCloseTo(1, b >= 1e4 ? 3 : 2);
      // The series in GM/c²b: 4/b + 15π/4b² + 128/3b³ (Keeton and Petters 2005, Phys. Rev. D 72, 104006).
      expect(a, `b = ${b}`).toBeCloseTo(4 / b + (15 * Math.PI) / (4 * b * b) + 128 / (3 * b ** 3), 9);
    }
  });
  it('captures light below the critical impact parameter, √27, and lets it go above', () => {
    expect(B_CRIT).toBeCloseTo(5.196152422706632, 12);
    expect(deflection(B_CRIT)).toBe(Infinity);
    expect(deflection(5)).toBe(Infinity);
    expect(closestApproach(B_CRIT * (1 + 1e-12))).toBeCloseTo(3, 4);
    // Followed step by step: a hair inside falls in, a hair outside comes back out.
    expect(trace(B_CRIT * 0.999)).toBeNull();
    expect(trace(B_CRIT * 1.001)).not.toBeNull();
  });
  it('agrees with following the light step by step', () => {
    for (const b of [5.3, 6, 8, 20, 100]) {
      const swept = trace(b)!;
      expect(swept - Math.PI, `b = ${b}`).toBeCloseTo(deflection(b), 4);
    }
  });
  it('grows like a logarithm toward the critical value (the strong-bending limit)', () => {
    // Bozza 2002 (Phys. Rev. D 66, 103001): α = −ln(b/b_c − 1) + ln(216 (7 − 4√3)) − π, as b nears b_c.
    for (const x of [1e-4, 1e-6]) {
      const limit = -Math.log(x) + Math.log(216 * (7 - 4 * Math.sqrt(3))) - Math.PI;
      expect(deflection(B_CRIT * (1 + x)), `x = ${x}`).toBeCloseTo(limit, x < 1e-5 ? 4 : 2);
    }
  });
  it('the closest approach solves r³ = b²(r − 2)', () => {
    for (const b of [5.2, 5.5, 7, 30, 1e4]) {
      const p = closestApproach(b);
      expect(p ** 3 / (b * b * (p - 2)), `b = ${b}`).toBeCloseTo(1, 10);
      expect(p).toBeGreaterThan(3);
    }
  });
  it('the part of the path beyond a radius matches a plain numerical sum', () => {
    const plain = (b: number, u: number) => {
      // Midpoint rule in x, with u = top·(1 − x²) folded so the turning point does no harm.
      const n = 200_000;
      let s = 0;
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n) * u;
        s += u / n / Math.sqrt(1 / (b * b) - x * x + 2 * x * x * x);
      }
      return s;
    };
    for (const [b, u] of [[6, 0.1], [10, 0.05], [50, 0.01], [4, 0.1], [2, 0.15], [5.19, 0.16]] as const)
      expect(sweep(b, u), `b = ${b}, u = ${u}`).toBeCloseTo(plain(b, u), 5);
  });
});

describe('what a still viewer sees', () => {
  it('the shadow’s edge is at √27 GM/c² far away, and at a right angle on the light-circling radius', () => {
    expect(shadowAngle(1e6) * 1e6).toBeCloseTo(B_CRIT, 4);
    expect(shadowAngle(3)).toBeCloseTo(Math.PI / 2, 6);
    // Synge 1966: sin ψ = (√27 / r) √(1 − 2/r).
    expect(Math.sin(shadowAngle(10))).toBeCloseTo((B_CRIT / 10) * Math.sqrt(0.8), 12);
  });
  it('from far away the bending is the whole deflection, less the little still to come', () => {
    const r = 1e7;
    for (const psi of [1e-6, 1e-5, 1e-3]) {
      const b = impactAt(r, psi);
      expect(bend(r, psi) / deflection(b), `psi = ${psi}`).toBeCloseTo(1, 3);
    }
  });
  it('has no step where the view turns from toward the hole to away from it, and none looking straight away', () => {
    for (const r of [6, 20, 1000]) {
      expect(bend(r, Math.PI / 2 - 1e-7), `r = ${r}`).toBeCloseTo(bend(r, Math.PI / 2 + 1e-7), 5);
      expect(bend(r, Math.PI - 1e-9), `r = ${r}`).toBeCloseTo(0, 6);
      expect(bend(r, shadowAngle(r) * 0.99)).toBe(Infinity);
    }
  });
  it('always turns light toward the hole, more so nearer its edge', () => {
    for (const r of [6, 50, 1e4]) {
      const s = shadowAngle(r);
      let last = Infinity;
      for (let i = 1; i <= 40; i++) {
        const psi = s + ((Math.PI - s) * i) / 41, d = bend(r, psi);
        expect(d, `r = ${r}, psi = ${psi}`).toBeGreaterThan(0);
        expect(d, `r = ${r}, psi = ${psi}`).toBeLessThan(last);
        last = d;
      }
    }
  });
});

describe('the table the shaders read', () => {
  it('gives the bending to a small part of a pixel everywhere outside the shadow', () => {
    for (const r of [6, 30, 5000, 3e7]) {
      const t = lensTable(r);
      expect(t.shadow).toBeCloseTo(shadowAngle(r), 12);
      for (const x of [1e-5, 1e-3, 0.05, 0.5, 3, 40]) {
        const psi = t.shadow * (1 + x);
        if (psi >= Math.PI) continue;
        const exact = bend(r, psi);
        // A 45° view 800 pixels high is 1e-3 radians to the pixel.
        expect(Math.abs(bendFromTable(t, psi) - exact), `r = ${r}, x = ${x}`).toBeLessThan(Math.max(2e-5, exact * 2e-4));
      }
      expect(bendFromTable(t, t.shadow * 0.9)).toBe(Infinity);
    }
  });
  it('puts the main image of a point of sky where its light really arrives', () => {
    for (const r of [8, 200, 1e5]) {
      const t = lensTable(r);
      for (const beta of [0.02, 0.3, 1, 2, 3]) {
        const psi = imageFromTable(t, beta);
        expect(psi, `r = ${r}, beta = ${beta}`).toBeGreaterThan(t.shadow);
        expect(psi - bend(r, psi), `r = ${r}, beta = ${beta}`).toBeCloseTo(beta, 2);
      }
      // A point straight behind the hole is seen as a ring (Einstein's), outside the shadow.
      const ring = imageFromTable(t, 0);
      expect(ring - bend(r, ring)).toBeCloseTo(0, 2);
      // Looking straight away from the hole nothing moves.
      expect(imageFromTable(t, Math.PI)).toBeCloseTo(Math.PI, 5);
    }
  });
});
