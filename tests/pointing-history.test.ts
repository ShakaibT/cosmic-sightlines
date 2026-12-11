import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { angleBetween, DEG, dot, normalize, type Vec3 } from '../src/core/vec';
import { mjdUtcToTt } from '../src/images/catalog';
import {
  facingAt, firstCovered, HOLD_DAYS, inLog, lastStartedBefore, parsePointing, pointingAt, POINTING_EPOCH_MJD, prettyTarget, raDecToDir, RECORD_BYTES,
  targetFrame, ttToMjdUtc, type PointingMeta,
} from '../src/telescopes/history';
// @ts-expect-error plain script without types
import { EPOCH_MJD, merge } from '../scripts/fetch-pointing.mjs';

const DATA = join(__dirname, '..', 'public', 'data');
const meta = (names: string[]): PointingMeta => ({ telescope: 'test', fetchedUtc: '2026-12-10T00:00:00Z', source: 'test', archiveRows: 0, pointings: names.length, mergeDeg: 0.1, firstMjd: null, lastMjd: null, names });
/** Build a log file in memory: [start MJD, end MJD, ra, dec, name index, calibration]. */
function file(rows: [number, number, number, number, number, boolean][]): ArrayBuffer {
  const buf = new ArrayBuffer(rows.length * RECORD_BYTES), v = new DataView(buf);
  rows.forEach(([a, b, ra, dec, n, cal], i) => {
    const o = i * RECORD_BYTES;
    v.setUint32(o, Math.round((a - POINTING_EPOCH_MJD) * 86_400), true);
    v.setUint32(o + 4, Math.round((b - POINTING_EPOCH_MJD) * 86_400), true);
    v.setFloat32(o + 8, ra, true); v.setFloat32(o + 12, dec, true);
    v.setUint32(o + 16, n | (cal ? 1 << 24 : 0), true);
  });
  return buf;
}

describe('reading a pointing log', () => {
  const log = parsePointing(file([[61000, 61000.1, 10, 20, 0, false], [61000.2, 61000.3, 200, -45, 1, true], [61002, 61002.5, 83.8, -5.4, 2, false]]), meta(['NGC-253', 'DARK', 'CAR-916.5: Orion Nebula/Trapezium Cluster']));

  it('finds the pointing under way, and nothing between exposures or outside the log', () => {
    expect(pointingAt(log, 61000.05)!.name).toBe('NGC-253');
    expect(pointingAt(log, 61000.25)).toMatchObject({ name: 'DARK', calibration: true, raDeg: 200, decDeg: -45 });
    expect(pointingAt(log, 61000.15)).toBeNull();
    expect(pointingAt(log, 60999)).toBeNull();
    expect(pointingAt(log, 61003)).toBeNull();
    expect(pointingAt(log, 61000)!.index).toBe(0); // the start belongs to the pointing
    expect(pointingAt(log, 61000.1 + 1e-6)).toBeNull(); // the end does not (a millionth of a day clears rounding to whole seconds)
    expect(lastStartedBefore(log, 60999)).toBe(-1);
    expect(lastStartedBefore(log, 61001)).toBe(1);
    expect(inLog(log, 61001)).toBe(true);
    expect(inLog(log, 61003)).toBe(false);
  });

  it('keeps the model on its last target for a while after an exposure, then lets go', () => {
    expect(facingAt(log, 61000.05)).toMatchObject({ held: false });
    expect(facingAt(log, 61000.3 + HOLD_DAYS / 2)).toMatchObject({ held: true, pointing: { name: 'DARK' } });
    expect(facingAt(log, 61000.3 + HOLD_DAYS * 2)).toBeNull();
    expect(facingAt(log, 60999)).toBeNull();
  });

  it('rejects a file that is not whole records', () => {
    expect(() => parsePointing(new ArrayBuffer(RECORD_BYTES + 3), meta([]))).toThrow();
  });

  it('writes target names as people would', () => {
    expect(prettyTarget('NGC-253')).toBe('NGC 253');
    expect(prettyTarget('NAME-LMC')).toBe('LMC');
    expect(prettyTarget('CAR-916.5: Orion Nebula/Trapezium Cluster')).toBe('CAR-916.5: Orion Nebula/Trapezium Cluster');
    expect(prettyTarget('')).toBe('an unnamed field');
  });

  it('converts the clock to the log\'s time scale and back', () => {
    expect(ttToMjdUtc(mjdUtcToTt(61321.5))).toBeCloseTo(61321.5, 8);
    expect(EPOCH_MJD).toBe(POINTING_EPOCH_MJD);
  });
});

describe('turning the model to a target', () => {
  const col = (m: number[], j: number): Vec3 => [m[j], m[3 + j], m[6 + j]];
  it('puts the boresight on the target and the Sun side as near the Sun as that allows', () => {
    const dir = raDecToDir(83.8, -5.4), toSun: Vec3 = [-1.2e8, 0.7e8, 0.3e8];
    const m = targetFrame(dir, toSun), x = col(m, 0), y = col(m, 1), z = col(m, 2);
    expect(angleBetween(z, dir)).toBeLessThan(1e-9);
    expect(Math.abs(dot(x, z))).toBeLessThan(1e-12);
    expect(Math.abs(dot(y, normalize(toSun)))).toBeLessThan(1e-12); // the Sun lies in the model's x-z plane
    expect(dot(x, toSun)).toBeGreaterThan(0);
    expect(dot(y, [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]])).toBeCloseTo(1, 12); // right-handed
  });
  it('still gives a proper rotation when looking straight away from the Sun', () => {
    const m = targetFrame([0, 0, 1], [0, 0, -5]);
    for (const j of [0, 1, 2]) expect(Math.hypot(...col(m, j))).toBeCloseTo(1, 12);
    expect(dot(col(m, 0), col(m, 2))).toBeCloseTo(0, 12);
  });
});

describe('merging exposures into pointings (the fetch script)', () => {
  const row = (t: number, ra: number, dec: number, name = 'A', cal = 0) => [t, t + 0.002, ra, dec, name, '', cal, ''];
  it('joins exposures on one patch, splits on a move or a long gap, and never overlaps', () => {
    const out = merge([row(61000, 10, 10), row(61000.003, 10.01, 10), row(61000.006, 10, 10.02), row(61000.01, 50, -30, 'B'), row(61000.5, 50, -30, 'B'), row(61000.5005, 50.01, -30, 'B')], 0.1);
    expect(out.map((p: { name: string }) => p.name)).toEqual(['A', 'B', 'B']);
    expect(out[0].end).toBeCloseTo(61000.008, 6);
    expect(out[0].ra).toBeCloseTo(10.003, 2);
    for (let i = 0; i + 1 < out.length; i++) expect(out[i].end).toBeLessThanOrEqual(out[i + 1].start);
  });
  it('uses the programme title when the target name says nothing, and marks calibration by majority', () => {
    const out = merge([[61000, 61000.002, 10, 10, 'FIELD', 'CAR-168: Backgrounds', 1, ''], [61000.003, 61000.005, 10, 10, 'FIELD', 'CAR-168: Backgrounds', 1, ''], [61000.006, 61000.008, 10, 10, 'FIELD', 'CAR-168: Backgrounds', 0, '']], 0.1);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ name: 'CAR-168: Backgrounds', cal: true });
  });
});

describe('survey cells reached by real pointings', () => {
  it('marks a cell from the first pointing near it and leaves the rest', () => {
    const log = parsePointing(file([[61000, 61000.1, 150.2, 2.2, 0, false], [61001, 61001.1, 150.3, 2.3, 0, false], [61002, 61002.1, 30, -60, 0, false]]), meta(['x']));
    const got = firstCovered(log, [[150.25, 2.25], [151.25, 2.25], [30.2, -60.1], [150.25, 3.25]], 0.45);
    expect(got[0]).toBe(Math.round((61000 - POINTING_EPOCH_MJD) * 86_400));
    expect(got[1]).toBe(0);
    expect(got[2]).toBe(Math.round((61002 - POINTING_EPOCH_MJD) * 86_400));
    expect(got[3]).toBe(0);
  });
});

describe('the shipped logs', () => {
  const load = (id: string) => {
    const b = readFileSync(join(DATA, 'pointing', `${id}.bin`));
    return parsePointing(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, JSON.parse(readFileSync(join(DATA, 'pointing', `${id}.json`), 'utf8')));
  };
  const logs = readdirSync(join(DATA, 'pointing')).filter((f) => f.endsWith('.bin')).map((f) => f.replace('.bin', ''));

  it.each(logs)('%s: times ascend without overlap, positions are on the sky, names resolve', (id) => {
    const log = load(id);
    expect(log.n).toBe(log.meta.pointings);
    expect(log.n).toBeGreaterThan(100);
    for (let i = 0; i < log.n; i++) {
      expect(log.end[i]).toBeGreaterThan(log.start[i]);
      if (i) expect(log.start[i]).toBeGreaterThanOrEqual(log.end[i - 1]);
      if (!(log.ra[i] >= 0 && log.ra[i] <= 360 && Math.abs(log.dec[i]) <= 90)) throw new Error(`${id} record ${i}: ${log.ra[i]}, ${log.dec[i]}`);
      if ((log.tag[i] & 0xffffff) >= log.meta.names.length) throw new Error(`${id} record ${i}: no name`);
    }
  });

  // The phase's own test: at the time of every exposure behind a gallery image, Roman's log points at that exposure.
  it('Roman was pointed at each gallery image while its exposures were being taken', () => {
    const log = load('roman');
    const dir = join(DATA, 'images', 'exposures');
    let total = 0;
    for (const f of readdirSync(dir)) {
      const { exposures } = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { exposures: { mjdStart: number; mjdEnd: number; detectors: Record<string, number[]> }[] };
      for (const e of exposures) {
        const c: Vec3 = [0, 0, 0];
        for (const o of Object.values(e.detectors)) for (let i = 0; i < o.length; i += 2) { const u = raDecToDir(o[i], o[i + 1]); c[0] += u[0]; c[1] += u[1]; c[2] += u[2]; }
        const p = pointingAt(log, (e.mjdStart + e.mjdEnd) / 2);
        if (!p) throw new Error(`${f}: no pointing at MJD ${e.mjdStart}`);
        // Within 0.25 degrees of the middle of the detectors that exposure used (the camera is 0.8 degrees long).
        const sep = angleBetween(p.dir, c) / DEG;
        if (sep > 0.25) throw new Error(`${f}: log is ${sep.toFixed(3)} degrees from the exposure at MJD ${e.mjdStart}`);
        total++;
      }
    }
    expect(total).toBeGreaterThan(1500);
  });
  // Webb's released pictures carry no exposure dates, so the check is the other way round: the log must hold a visit to each one.
  it('Webb\'s log holds at least one pointing at each of the ten Webb images in the gallery', () => {
    const log = load('jwst');
    const { images } = JSON.parse(readFileSync(join(DATA, 'images', 'images.json'), 'utf8')) as { images: { id: string; telescope?: string; wcs?: { referenceValue: [number, number] }; position?: { ra: number; dec: number } }[] };
    const webb = images.filter((i) => i.telescope === 'JWST');
    expect(webb).toHaveLength(10);
    for (const im of webb) {
      const c = im.wcs ? im.wcs.referenceValue : [im.position!.ra, im.position!.dec];
      const v = raDecToDir(c[0], c[1]);
      let hits = 0;
      for (let k = 0; k < log.n; k++) if (dot(raDecToDir(log.ra[k], log.dec[k]), v) > Math.cos(0.15 * DEG)) hits++;
      if (!hits) throw new Error(`no Webb pointing within 0.15 degrees of ${im.id}`);
    }
  });
});
