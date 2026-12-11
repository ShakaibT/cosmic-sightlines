/**
 * Map tiles for the close view of Earth. Tiles are addressed in the Web Mercator scheme used by map
 * servers: level z splits the world into 2^z by 2^z squares, x counted east from the antimeridian and
 * y counted south from latitude 85.0511° north. Nothing poleward of that latitude has tiles.
 */
import { R_EARTH_EQ_KM } from '../core/constants';

export const TILE_PX = 256;
/** The latitude at which the square Mercator map ends, radians. */
export const MERCATOR_MAX_LAT = Math.atan(Math.sinh(Math.PI));
export interface Tile { z: number; x: number; y: number }
export const tileKey = (t: Tile): string => `${t.z}/${t.x}/${t.y}`;

/** Longitude of a tile column's west edge, radians. */
export const tileLon = (x: number, z: number): number => (x / 2 ** z) * 2 * Math.PI - Math.PI;
/** Latitude of a tile row's north edge, radians. */
export const tileLat = (y: number, z: number): number => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z)));
/** Fractional tile coordinates of a place (longitude and latitude in radians) at a level. */
export function tileAt(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z, la = Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, lat));
  const wrapped = ((((lon + Math.PI) / (2 * Math.PI)) % 1) + 1) % 1;
  return { x: wrapped * n, y: ((1 - Math.asinh(Math.tan(la)) / Math.PI) / 2) * n };
}

/** Ground distance one screen pixel covers when looking straight down from a height, km. */
export const groundKmPerPixel = (altKm: number, fovRad: number, heightPx: number): number => (2 * altKm * Math.tan(fovRad / 2)) / heightPx;

/**
 * The tile level whose pixels are about the size of screen pixels: the coarsest level at which one tile
 * pixel covers no more ground than one screen pixel does, at this latitude.
 */
export function levelFor(altKm: number, lat: number, fovRad: number, heightPx: number, maxZ: number): number {
  return Math.max(0, Math.min(maxZ, Math.ceil(levelExact(altKm, lat, fovRad, heightPx))));
}
/** The same as a continuous number: it rises by one each time the camera's height halves. Used to fade between kinds of picture. */
export function levelExact(altKm: number, lat: number, fovRad: number, heightPx: number): number {
  const world = 2 * Math.PI * R_EARTH_EQ_KM * Math.cos(Math.min(Math.abs(lat), MERCATOR_MAX_LAT));
  return Math.log2(world / (TILE_PX * groundKmPerPixel(altKm, fovRad, heightPx)));
}

/** Angle at Earth's centre between the point below the camera and the edge of what it can see, radians. */
export function footprintAngle(altKm: number, fovRad: number, aspect: number): number {
  const horizon = Math.acos(R_EARTH_EQ_KM / (R_EARTH_EQ_KM + altKm));
  // Half the diagonal of the view, as an angle at the camera; the ray meets the ground at this central angle, if it meets it at all.
  const half = Math.atan(Math.tan(fovRad / 2) * Math.hypot(1, aspect));
  const s = ((R_EARTH_EQ_KM + altKm) / R_EARTH_EQ_KM) * Math.sin(half);
  return s >= 1 ? horizon : Math.min(horizon, Math.asin(s) - half);
}

/**
 * The tiles at one level that cover what the camera sees looking straight down at a place, nearest first.
 * If that would be more than `limit` tiles the level is lowered until it is not.
 */
export function visibleTiles(lon: number, lat: number, altKm: number, fovRad: number, aspect: number, z: number, limit = 48): Tile[] {
  const reach = footprintAngle(altKm, fovRad, aspect);
  for (let level = z; level >= 0; level--) {
    const n = 2 ** level;
    const north = Math.min(MERCATOR_MAX_LAT, lat + reach), south = Math.max(-MERCATOR_MAX_LAT, lat - reach);
    // Near a pole the view takes in every longitude.
    const polar = Math.abs(lat) + reach >= Math.PI / 2;
    const dLon = polar ? Math.PI : Math.min(Math.PI, Math.asin(Math.min(1, Math.sin(reach) / Math.cos(lat))));
    const c = tileAt(lon, lat, level);
    const y0 = Math.max(0, Math.floor(tileAt(lon, north, level).y)), y1 = Math.min(n - 1, Math.floor(tileAt(lon, south, level).y));
    const span = Math.min(n, Math.ceil((dLon / Math.PI) * n) + 1);
    const x0 = Math.floor(c.x - (dLon / (2 * Math.PI)) * n);
    if (span * (y1 - y0 + 1) > limit && level > 0) continue;
    const out: (Tile & { d: number })[] = [];
    for (let y = y0; y <= y1; y++)
      for (let i = 0; i < span; i++) {
        const x = (((x0 + i) % n) + n) % n;
        let dx = Math.abs(x + 0.5 - c.x);
        dx = Math.min(dx, n - dx);
        out.push({ z: level, x, y, d: Math.hypot(dx, y + 0.5 - c.y) });
      }
    out.sort((a, b) => a.d - b.d);
    return out.map(({ z: zz, x, y }) => ({ z: zz, x, y }));
  }
  return [];
}

/** The tile one level up that contains a tile. */
export const parentTile = (t: Tile): Tile | null => (t.z === 0 ? null : { z: t.z - 1, x: t.x >> 1, y: t.y >> 1 });
