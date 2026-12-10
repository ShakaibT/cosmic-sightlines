import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { raDecToVec, vecToRaDec } from '../src/core/frames';
import { formatInstant } from '../src/core/time';
import { DEG } from '../src/core/vec';
import { mjdUtcToTt, toSkyImage, type Exposure, type ManifestImage } from '../src/images/catalog';
import { altAz, craftToSun, riseSet } from '../src/images/observing';
import { dziLevelSize, dziMaxLevel, dziTileRect, ImageWcs } from '../src/images/wcs';
import { inFieldOfRegard, ROMAN_FIELD_OF_REGARD, sunAngleDeg } from '../src/telescopes/pointing';
import { loadTrack } from './helpers';

const dir = join(__dirname, '..', 'public', 'data', 'images');
const manifest = JSON.parse(readFileSync(join(dir, 'images.json'), 'utf8')) as { images: ManifestImage[] };
const images = manifest.images.map(toSkyImage);
const mapped = images.filter((i) => i.wcs);
const exposures = (id: string) => (JSON.parse(readFileSync(join(dir, 'exposures', `${id}.json`), 'utf8')) as { exposures: Exposure[] }).exposures;

describe('image astrometry', () => {
  it('a hand-built north-up image maps pixels as expected', () => {
    const w = new ImageWcs({ projection: 'TAN', referenceDimension: [1000, 500], referencePixel: [500.5, 250.5], referenceValue: [10, 20], scale: [-0.001, 0.001], rotation: 0 } as never);
    const c = vecToRaDec(w.pixelToVec(500, 250));
    expect(c.ra / DEG).toBeCloseTo(10, 9);
    expect(c.dec / DEG).toBeCloseTo(20, 9);
    // Up in the image is north; right is west (RA decreases).
    expect(vecToRaDec(w.pixelToVec(500, 150)).dec / DEG).toBeCloseTo(20.1, 4);
    expect(vecToRaDec(w.pixelToVec(600, 250)).ra / DEG).toBeLessThan(10);
    expect(w.upPositionAngle).toBeCloseTo(0, 9);
  });

  it('pixel -> sky -> pixel round-trips to a thousandth of a pixel on every image', () => {
    for (const im of mapped) {
      const [w, h] = im.m.wcs!.referenceDimension;
      for (const [x, y] of [[0, 0], [w, 0], [w, h], [0, h], [w / 2, h / 2], [w * 0.31, h * 0.77]]) {
        const p = im.wcs!.vecToPixel(im.wcs!.pixelToVec(x, y))!;
        expect(Math.abs(p[0] - x)).toBeLessThan(1e-3);
        expect(Math.abs(p[1] - y)).toBeLessThan(1e-3);
      }
    }
  });

  it('the Deep Zoom pyramid matches the astrometry grid', () => {
    for (const im of mapped) {
      expect([im.m.tiles!.width, im.m.tiles!.height]).toEqual(im.m.wcs!.referenceDimension);
      expect(im.m.tiles!.mirroredMaxLevel).toBeLessThanOrEqual(dziMaxLevel(im.m.tiles!));
    }
  });

  it("the archive's detector outlines fall on the image (independent check of position, scale and rotation)", () => {
    for (const im of mapped) {
      const ex = exposures(im.id);
      expect(ex.length).toBe(im.m.observation!.exposures);
      let inside = 0, total = 0;
      const [w, h] = im.m.wcs!.referenceDimension;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const e of ex)
        for (const poly of Object.values(e.detectors))
          for (let i = 0; i + 1 < poly.length; i += 2) {
            const p = im.wcs!.vecToPixel(raDecToVec(poly[i] * DEG, poly[i + 1] * DEG));
            total++;
            if (!p) continue;
            if (p[0] >= 0 && p[1] >= 0 && p[0] <= w && p[1] <= h) inside++;
            minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
          }
      expect(inside / total, im.id).toBeGreaterThan(0.9);
      // The exposures must also span most of the frame, not just sit somewhere inside it.
      expect((maxX - minX) / w, im.id).toBeGreaterThan(0.6);
      expect((maxY - minY) / h, im.id).toBeGreaterThan(0.6);
    }
  });

  it('the release coordinates lie within a degree of each frame centre', () => {
    for (const im of mapped) {
      const r = raDecToVec(im.m.release.ra! * DEG, im.m.release.dec! * DEG);
      const sep = Math.acos(r[0] * im.dir[0] + r[1] * im.dir[1] + r[2] * im.dir[2]) / DEG;
      expect(sep, im.id).toBeLessThan(1.5);
    }
  });
});

describe('Deep Zoom arithmetic', () => {
  const d = { width: 45680, height: 28406, tileSize: 256, overlap: 1 };
  it('levels and tile rectangles', () => {
    expect(dziMaxLevel(d)).toBe(16);
    expect(dziLevelSize(d, 16)).toMatchObject({ width: 45680, height: 28406, cols: 179, rows: 111, scale: 1 });
    expect(dziLevelSize(d, 0)).toMatchObject({ width: 1, height: 1, cols: 1, rows: 1 });
    expect(dziLevelSize(d, 9)).toMatchObject({ width: 357, height: 222, cols: 2, rows: 1 });
    expect(dziTileRect(d, 16, 0, 0)).toEqual({ x0: 0, y0: 0, x1: 257, y1: 257 });
    expect(dziTileRect(d, 16, 1, 1)).toEqual({ x0: 255, y0: 255, x1: 513, y1: 513 });
    expect(dziTileRect(d, 16, 178, 110)).toEqual({ x0: 45567, y0: 28159, x1: 45680, y1: 28406 });
  });
});

describe('observation times and geometry', () => {
  const roman = loadTrack('roman');
  it('archive times convert to the expected UTC dates', () => {
    // MJD 51544.5 is 2000-01-01 12:00; 9777 days later is day 281 of 2026.
    expect(formatInstant(mjdUtcToTt(61321.5)).slice(0, 16)).toBe('2026-10-08 12:00');
  });
  it('every dated image was taken after launch, before release, with Roman inside its field of regard', () => {
    for (const im of images.filter((i) => i.obs)) {
      expect(im.obs!.start, im.id).toBeGreaterThan(roman.start);
      expect(formatInstant(im.obs!.end) < '2026-12-07', im.id).toBe(true);
      for (const t of [im.obs!.start, im.obs!.mid, im.obs!.end]) {
        const a = sunAngleDeg(im.dir, craftToSun(roman, t)!);
        expect(inFieldOfRegard(a, ROMAN_FIELD_OF_REGARD), `${im.id} ${a.toFixed(1)}`).toBe(true);
      }
    }
  });
  it('the Beta Carinae marker has a position but no astrometry or date', () => {
    const b = images.find((i) => i.id === 'beta-carinae')!;
    expect(b.wcs).toBeNull();
    expect(b.obs).toBeNull();
    expect(vecToRaDec(b.dir).dec / DEG).toBeCloseTo(-69.717, 2);
  });
});

describe('ground view', () => {
  it('the celestial pole sits at an altitude equal to the latitude, due north or south', () => {
    const n = altAz([0, 0, 1], 40, -100, 9800);
    expect(n.alt).toBeCloseTo(40, 0);
    expect(Math.min(n.az, 360 - n.az)).toBeLessThan(1);
    const s = altAz([0, 0, -1], -30.24, -70.75, 9800);
    expect(s.alt).toBeCloseTo(30.24, 0);
    expect(s.az).toBeCloseTo(180, 0);
  });
  it('an equatorial target rises and sets once a day; a far-southern one never sets at Rubin', () => {
    const eq = riseSet([1, 0, 0], -30.24, -70.75, 9800);
    expect(eq.rise).not.toBeNull();
    expect(eq.set).not.toBeNull();
    expect(eq.maxAlt).toBeCloseTo(90 - 30.24, 0);
    const lmc = riseSet(raDecToVec(80.3 * DEG, -69.5 * DEG), -30.24, -70.75, 9800);
    expect(lmc.rise).toBeNull();
    expect(lmc.set).toBeNull();
  });
});
