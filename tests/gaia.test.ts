import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAIA_FLAG, GAIA_RECORD, PC_YR_KMS, apparentMagnitude, gaiaAt, gaiaColor, gaiaFacts, pickGaia, readGaia } from '../src/gaia/catalog';

const DIR = join(__dirname, '..', 'public', 'data', 'gaia');

/** One record, written with the offsets given in pipeline/README.md. */
function record(id: bigint, pos: number[], vel: number[], g: number, abs: number, color: number | null, flags: number, snr: number): Uint8Array {
  const b = new ArrayBuffer(GAIA_RECORD), v = new DataView(b);
  v.setBigUint64(0, id, true);
  pos.forEach((x, k) => v.setFloat32(8 + 4 * k, x, true));
  vel.forEach((x, k) => v.setFloat32(20 + 4 * k, x, true));
  v.setInt16(32, Math.round(g * 1000), true); v.setInt16(34, Math.round(abs * 1000), true); v.setInt16(36, color === null ? -32768 : Math.round(color * 1000), true);
  v.setUint8(38, flags); v.setUint8(39, snr);
  return new Uint8Array(b);
}
function file(...records: Uint8Array[]): ArrayBuffer {
  const out = new Uint8Array(records.length * GAIA_RECORD);
  records.forEach((r, i) => out.set(r, i * GAIA_RECORD));
  return out.buffer;
}
// A star 10 pc out along +x, receding at 1e-4 pc/yr (about 98 km/s), and one along +y with no color.
const TWO = () => readGaia(file(
  record(4064904147312116480n, [10, 0, 0], [1e-4, 0, 0], 5, 5, 0.82, GAIA_FLAG.radialVelocity | GAIA_FLAG.color | GAIA_FLAG.bright, 255),
  record((1n << 63n) + 5n, [0, 50, 0], [0, 0, 2e-5], 12, 8.505, null, GAIA_FLAG.binary, 40),
));

describe('reading the Gaia star file', () => {
  it('reads every field at its documented offset', () => {
    const t = TWO();
    expect(t.n).toBe(2);
    // Source IDs above 2^53 survive whole.
    expect(t.ids[0].toString()).toBe('4064904147312116480');
    expect(t.ids[1]).toBe((1n << 63n) + 5n);
    expect([...t.pos.slice(0, 3)]).toEqual([10, 0, 0]);
    expect(t.vel[5]).toBeCloseTo(2e-5, 10);
    expect(t.g[1]).toBe(12);
    expect(t.absG[1]).toBeCloseTo(8.505, 3);
    expect(t.bpRp[0]).toBeCloseTo(0.82, 3);
    expect(Number.isNaN(t.bpRp[1])).toBe(true);
    expect(t.flags[1]).toBe(GAIA_FLAG.binary);
    expect(t.parallaxSnr[1]).toBe(40);
  });

  it('refuses a file that is cut off', () => {
    expect(() => readGaia(new ArrayBuffer(GAIA_RECORD + 3))).toThrow(/whole number/);
  });
});

describe('a star at another date', () => {
  it('moves in a straight line and changes brightness with distance', () => {
    const t = TWO();
    expect(gaiaAt(t, 0, 10_000)[0]).toBeCloseTo(11, 4);
    const now = gaiaFacts(t, 0, 0), later = gaiaFacts(t, 0, 10_000);
    expect(now.distancePc).toBeCloseTo(10, 5);
    expect(later.distancePc).toBeCloseTo(11, 4);
    // Absolute magnitude is the apparent magnitude at 10 pc; farther is fainter.
    expect(now.gThen).toBeCloseTo(5, 5);
    expect(later.gThen).toBeCloseTo(5 + 5 * Math.log10(1.1), 4);
    expect(apparentMagnitude(0, 100)).toBeCloseTo(5, 10);
  });

  it('gives speeds in km/s, and no radial speed where none was measured', () => {
    const t = TWO();
    // One parsec in a million years is close to one kilometer a second.
    expect(PC_YR_KMS * 1e-6).toBeCloseTo(0.9778, 3);
    const a = gaiaFacts(t, 0, 0), b = gaiaFacts(t, 1, 0);
    expect(a.speedKmS).toBeCloseTo(97.78, 1);
    expect(a.radialKmS).toBeCloseTo(97.78, 1);
    expect(b.radialKmS).toBeNull();
    expect(b.bpRp).toBeNull();
    expect(b.binary).toBe(true);
    expect(a.suspectSpeed).toBe(false);
  });
});

describe('display color', () => {
  it('runs from blue through white to red as BP-RP grows', () => {
    const hot = gaiaColor(-0.3), sun = gaiaColor(0.82), cool = gaiaColor(3.2);
    expect(hot[2]).toBeGreaterThan(hot[0]);
    expect(sun[0]).toBeCloseTo(1, 5);
    expect(sun[2]).toBeGreaterThan(0.85);
    expect(cool[0]).toBeGreaterThan(cool[2] * 2);
    // Redder never means more blue.
    let last = 2;
    for (let c = -0.6; c <= 5; c += 0.1) { const b = gaiaColor(c)[2]; expect(b).toBeLessThanOrEqual(last + 1e-9); last = b; }
    // Beyond the ends it holds the end colors; no color at all is gray.
    expect(gaiaColor(-3)).toEqual(gaiaColor(-0.5));
    expect(gaiaColor(9)).toEqual(gaiaColor(4.5));
    const none = gaiaColor(NaN);
    expect(none[0]).toBe(none[1]);
    expect(none[1]).toBe(none[2]);
  });
});

describe('the star under the pointer', () => {
  // A camera at the Sun looking along +x: screen x is -y, screen y is z, depth is x. Column-major.
  const LOOK_X = [0, 0, 0, 1, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
  it('finds the star drawn at the point, and nothing far from one', () => {
    const t = TWO();
    expect(pickGaia(t, 0, LOOK_X, 0, 0, 500, 500, 8)).toBe(0);
    expect(pickGaia(t, 0, LOOK_X, 0.01, 0, 500, 500, 8)).toBe(0);
    expect(pickGaia(t, 0, LOOK_X, 0.5, 0.5, 500, 500, 8)).toBe(-1);
  });
  it('passes over stars the layer is not drawing, and stars behind the camera', () => {
    const t = TWO();
    expect(pickGaia(t, 0, LOOK_X, 0, 0, 500, 500, 8, GAIA_FLAG.bright)).toBe(-1);
    const behind = readGaia(file(record(1n, [-10, 0, 0], [0, 0, 0], 5, 5, 1, 0, 50)));
    expect(pickGaia(behind, 0, LOOK_X, 0, 0, 500, 500, 8)).toBe(-1);
  });
  it('follows a star as it moves', () => {
    // 50 pc out along +x, drifting toward +z: after 100,000 years it is 2 pc up, 0.04 of the half-screen.
    const t = readGaia(file(record(1n, [50, 0, 0], [0, 0, 2e-5], 5, 5, 1, 0, 50)));
    expect(pickGaia(t, 100_000, LOOK_X, 0, 0, 500, 500, 8)).toBe(-1);
    expect(pickGaia(t, 100_000, LOOK_X, 0, 0.04, 500, 500, 8)).toBe(0);
  });
});

// The file itself is 12 MB of data; these run wherever it is present (it is built by pipeline/regenerate.sh).
describe.skipIf(!existsSync(join(DIR, 'dr4-100pc.bin')))('the star file as built', () => {
  const b = readFileSync(join(DIR, 'dr4-100pc.bin'));
  const t = readGaia(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  const manifest = JSON.parse(readFileSync(join(DIR, 'dr4-100pc.json'), 'utf8'));

  it('matches its manifest', () => {
    expect(t.n).toBe(manifest.count);
    expect(b.byteLength).toBe(manifest.bytes);
    expect(manifest.recordBytes).toBe(GAIA_RECORD);
    expect(manifest.release).toBe('Gaia DR4');
    expect(manifest.acknowledgment).toMatch(/European Space Agency \(ESA\) mission Gaia/);
    for (const [name, bit] of Object.entries({ radial_velocity: 1, color: 2, binary_solution: 4, recovered: 8, bright: 16, no_bias: 32, suspect_speed: 64 })) expect(manifest.flags[name]).toBe(bit);
  });

  it('holds only stars within 100 parsecs, brightest first, none twice', () => {
    let far = 0, last = -Infinity;
    for (let i = 0; i < t.n; i++) {
      // Positions are for J2000; the cut was made at Gaia's epoch, 17.5 years later.
      const p = gaiaAt(t, i, 17.5);
      far = Math.max(far, Math.hypot(p[0], p[1], p[2]));
      expect(t.g[i]).toBeGreaterThanOrEqual(last);
      last = t.g[i];
    }
    expect(far).toBeLessThanOrEqual(100.001);
    expect(new Set(t.ids).size).toBe(t.n);
  });

  it('puts the nearest star where Proxima Centauri is', () => {
    let near = 0, d = Infinity;
    for (let i = 0; i < t.n; i++) { const r = Math.hypot(t.pos[i * 3], t.pos[i * 3 + 1], t.pos[i * 3 + 2]); if (r < d) { d = r; near = i; } }
    // Proxima: 1.30 pc, RA 217.4, Dec -62.7 (ICRS). It is a red dwarf: very red and faint.
    expect(d).toBeCloseTo(1.302, 2);
    const p = gaiaAt(t, near, 0);
    expect((Math.atan2(p[1], p[0]) * 180 / Math.PI + 360) % 360).toBeCloseTo(217.4, 0);
    expect(Math.asin(p[2] / d) * 180 / Math.PI).toBeCloseTo(-62.7, 0);
    expect(t.bpRp[near]).toBeGreaterThan(3);
    expect(t.absG[near]).toBeGreaterThan(13);
  });
});
