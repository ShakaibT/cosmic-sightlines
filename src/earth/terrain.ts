/**
 * Terrain height for the close view of Earth, from the open "Terrain Tiles" set (Mapzen, hosted on AWS):
 * Web Mercator tiles whose pixels encode height above sea level.
 *
 * Simplified: heights are above mean sea level but are laid on the reference ellipsoid (the two differ
 * by up to about 100 m); land below sea level and the sea floor are drawn at sea level.
 */
import { TILE_PX, type Tile } from './tiles';

/** The finest level of height tile fetched: about 38 m per pixel at the equator. */
export const TERRAIN_MAX_Z = 12;
/** Picture tiles coarser than this stay flat: from that far up the relief does not show. */
export const RELIEF_MIN_Z = 7;
/** Rows and columns of squares in a picture tile's raised surface. */
export const RELIEF_SEG = 24;

export const terrainUrl = (t: Tile): string => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${t.z}/${t.x}/${t.y}.png`;

/** The credit the height data asks for (tilezen/joerd, docs/attribution.md, read 2026-12-11). */
export const TERRAIN_CREDIT = 'Terrain: Mapzen Terrain Tiles on AWS; includes data courtesy of the U.S. Geological Survey (3DEP, SRTM, GMTED2010), NOAA (ETOPO1), Copernicus EU-DEM and others listed under About';

/** Height in metres from one pixel of a "terrarium" tile. */
export const terrariumMetres = (r: number, g: number, b: number): number => r * 256 + g + b / 256 - 32768;

/** Heights in metres for every pixel of a height tile (RGBA bytes in, row by row). Below sea level is drawn at sea level. */
export function decodeTerrarium(rgba: ArrayLike<number>): Float32Array {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(0, terrariumMetres(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]));
  return out;
}

/** Which height tile covers a picture tile, and which part of it: `u0`, `v0` its corner and `span` its width, as fractions of the height tile. */
export function reliefSource(t: Tile): { tile: Tile; u0: number; v0: number; span: number } | null {
  if (t.z < RELIEF_MIN_Z) return null;
  // Two levels coarser than the picture: one height tile serves sixteen picture tiles, and still gives several heights per square.
  const z = Math.min(TERRAIN_MAX_Z, t.z - 2), k = 2 ** (t.z - z);
  return { tile: { z, x: Math.floor(t.x / k), y: Math.floor(t.y / k) }, u0: (t.x % k) / k, v0: (t.y % k) / k, span: 1 / k };
}

/** Height in metres at a point of a height tile (u across from the west edge, v down from the north edge, 0 to 1), smoothed between pixels. */
export function sampleHeight(metres: Float32Array, u: number, v: number, px = TILE_PX): number {
  const x = Math.max(0, Math.min(px - 1, u * px - 0.5)), y = Math.max(0, Math.min(px - 1, v * px - 0.5));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(px - 1, x0 + 1), y1 = Math.min(px - 1, y0 + 1), fx = x - x0, fy = y - y0;
  const top = metres[y0 * px + x0] * (1 - fx) + metres[y0 * px + x1] * fx, bottom = metres[y1 * px + x0] * (1 - fx) + metres[y1 * px + x1] * fx;
  return top * (1 - fy) + bottom * fy;
}

/** Where a longitude and latitude (radians) fall at a tile level: whole part the tile, fraction the place within it. */
export function mercatorXY(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  return { x: ((lon + Math.PI) / (2 * Math.PI)) * n, y: ((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * n };
}
