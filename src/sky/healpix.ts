/**
 * HEALPix (nested scheme) geometry for HiPS sky-survey tiles.
 * A HiPS tile at order k is one HEALPix pixel of nside 2^k; its image is that pixel cut into a
 * square grid. Formulae: Górski et al. 2005 (ApJ 622, 759); HiPS: IVOA Recommendation 1.0 (2017).
 */
import type { Vec3 } from '../core/vec';

const JRLL = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4];
const JPLL = [1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7];

/** Unit vector for a point of a base face; x and y run 0..1 across the face (x toward north-east, y toward north-west). */
export function faceToVec(face: number, x: number, y: number): Vec3 {
  const jr = JRLL[face] - x - y;
  let nr: number, z: number;
  if (jr < 1) { nr = jr; z = 1 - (nr * nr) / 3; }
  else if (jr > 3) { nr = 4 - jr; z = (nr * nr) / 3 - 1; }
  else { nr = 1; z = ((2 - jr) * 2) / 3; }
  let t = JPLL[face] * nr + x - y;
  if (t < 0) t += 8;
  if (t >= 8) t -= 8;
  const phi = nr < 1e-15 ? 0 : (Math.PI / 4) * t / nr;
  const s = Math.sqrt(Math.max(0, 1 - z * z));
  return [s * Math.cos(phi), s * Math.sin(phi), z];
}

/** Face and integer x, y of a nested pixel index. */
export function nestedToFaceXY(order: number, npix: number): { face: number; ix: number; iy: number } {
  const perFace = 4 ** order;
  const face = Math.floor(npix / perFace);
  let rest = npix - face * perFace, ix = 0, iy = 0;
  for (let b = 0; b < order; b++) {
    ix |= (rest & 1) << b;
    iy |= ((rest >> 1) & 1) << b;
    rest = Math.floor(rest / 4);
  }
  return { face, ix, iy };
}

/** A point inside a tile; u and v run 0..1 along the tile's x and y. */
export function tilePoint(order: number, npix: number, u: number, v: number): Vec3 {
  const { face, ix, iy } = nestedToFaceXY(order, npix);
  const n = 2 ** order;
  return faceToVec(face, (ix + u) / n, (iy + v) / n);
}

/** Centre of a tile and the angular radius (radians) of a cap that contains it. */
export function tileCap(order: number, npix: number): { centre: Vec3; radius: number } {
  const c = tilePoint(order, npix, 0.5, 0.5);
  let min = 1;
  // Edges of the coarsest tiles bulge, so their midpoints are checked as well as the corners.
  for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]]) {
    const p = tilePoint(order, npix, u, v);
    min = Math.min(min, c[0] * p[0] + c[1] * p[1] + c[2] * p[2]);
  }
  return { centre: c, radius: Math.acos(Math.max(-1, min)) * 1.05 };
}

/** Tiles of one order whose caps touch a cone of the sky. */
export function tilesInCone(order: number, dir: Vec3, radius: number): number[] {
  let list = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (let k = 0; ; k++) {
    list = list.filter((p) => {
      const cap = tileCap(k, p);
      const cos = cap.centre[0] * dir[0] + cap.centre[1] * dir[1] + cap.centre[2] * dir[2];
      return Math.acos(Math.max(-1, Math.min(1, cos))) < radius + cap.radius;
    });
    if (k === order) return list;
    list = list.flatMap((p) => [p * 4, p * 4 + 1, p * 4 + 2, p * 4 + 3]);
  }
}

/** Order whose tile pixels (tileWidth across a tile) are no coarser than `pixelRad` on the sky. */
export function orderForPixel(pixelRad: number, tileWidth: number, maxOrder: number): number {
  const base = Math.sqrt(Math.PI / 3) / tileWidth; // pixel size at order 0
  return Math.max(0, Math.min(maxOrder, Math.ceil(Math.log2(base / pixelRad))));
}

export function hipsTileUrl(base: string, order: number, npix: number, ext: string): string {
  return `${base}/Norder${order}/Dir${Math.floor(npix / 10000) * 10000}/Npix${npix}.${ext}`;
}
