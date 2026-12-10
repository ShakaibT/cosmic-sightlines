import { describe, expect, it } from 'vitest';
import { hipsTileUrl, nestedToFaceXY, orderForPixel, tileCap, tilePoint, tilesInCone } from '../src/sky/healpix';

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe('HEALPix tiles', () => {
  it('puts the twelve base tiles where the standard does', () => {
    // Faces 0-3 are centred at z = 2/3, faces 4-7 on the equator, faces 8-11 at z = -2/3.
    expect(tilePoint(0, 0, 0.5, 0.5)[2]).toBeCloseTo(2 / 3, 12);
    const c4 = tilePoint(0, 4, 0.5, 0.5);
    expect(c4[2]).toBeCloseTo(0, 12);
    expect(c4[0]).toBeCloseTo(1, 12); // face 4 is centred on longitude 0
    expect(tilePoint(0, 9, 0.5, 0.5)[2]).toBeCloseTo(-2 / 3, 12);
    // The far corner of a north face is the pole.
    expect(tilePoint(0, 1, 1, 1)[2]).toBeCloseTo(1, 12);
  });

  it('gives every point a unit vector and children that tile their parent', () => {
    for (const npix of [0, 5, 11]) {
      const parent = tilePoint(0, npix, 0.25, 0.75);
      expect(dot(parent, parent)).toBeCloseTo(1, 12);
      // Child 2 of a nested pixel has ix = 0, iy = 1: its centre is the parent's (0.25, 0.75).
      const child = tilePoint(1, npix * 4 + 2, 0.5, 0.5);
      expect(dot(parent, child)).toBeCloseTo(1, 12);
    }
    expect(nestedToFaceXY(3, 5 * 64 + 0b100111)).toEqual({ face: 5, ix: 0b011, iy: 0b101 });
  });

  it('finds the tiles around a direction, including the one that contains it', () => {
    const dir = tilePoint(6, 31234, 0.3, 0.6);
    const found = tilesInCone(6, dir, 0.01);
    expect(found).toContain(31234);
    expect(found.length).toBeLessThan(12);
    expect(tilesInCone(0, [0, 0, 1], 0.1).sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    expect(tileCap(0, 4).radius).toBeGreaterThan(0.7);
  });

  it('picks tile orders and builds tile addresses', () => {
    const base = Math.sqrt(Math.PI / 3) / 512;
    expect(orderForPixel(base, 512, 9)).toBe(0);
    expect(orderForPixel(base / 8.1, 512, 9)).toBe(4);
    expect(orderForPixel(1e-9, 512, 9)).toBe(9);
    expect(hipsTileUrl('https://x/y', 7, 123456, 'jpg')).toBe('https://x/y/Norder7/Dir120000/Npix123456.jpg');
  });
});
