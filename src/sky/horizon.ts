/**
 * The sky as seen from a spot on the ground: the local horizon, compass directions, and how high things are.
 *
 * Simplified: no bending of light by the air (it lifts things near the horizon by up to about half a degree),
 * and the ground is the reference ellipsoid, so hills do not hide anything.
 */
import { apply, DEG, transpose, type Mat3, type Vec3 } from '../core/vec';
import { CITIES } from './cities.generated';

/** East, north and straight up at a place, as directions among the stars (ICRS), for one orientation of Earth. */
export interface HorizonFrame { east: Vec3; north: Vec3; up: Vec3 }

/** `earthFixed` turns ICRS directions into Earth-fixed ones; latitude (geodetic) and longitude in radians, east positive. */
export function horizonFrame(lat: number, lon: number, earthFixed: Mat3): HorizonFrame {
  const toIcrs = transpose(earthFixed), sl = Math.sin(lat), cl = Math.cos(lat), so = Math.sin(lon), co = Math.cos(lon);
  return { east: apply(toIcrs, [-so, co, 0]), north: apply(toIcrs, [-sl * co, -sl * so, cl]), up: apply(toIcrs, [cl * co, cl * so, sl]) };
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Height above the horizon and compass bearing (from north through east) of a direction, radians. */
export function altAz(dir: Vec3, f: HorizonFrame): { alt: number; az: number } {
  const n = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const az = Math.atan2(dot(dir, f.east), dot(dir, f.north));
  return { alt: Math.asin(Math.max(-1, Math.min(1, dot(dir, f.up) / n))), az: az < 0 ? az + 2 * Math.PI : az };
}

/** The direction among the stars at a height and bearing. */
export function fromAltAz(alt: number, az: number, f: HorizonFrame): Vec3 {
  const c = Math.cos(alt), n = c * Math.cos(az), e = c * Math.sin(az), u = Math.sin(alt);
  return [f.north[0] * n + f.east[0] * e + f.up[0] * u, f.north[1] * n + f.east[1] * e + f.up[1] * u, f.north[2] * n + f.east[2] * e + f.up[2] * u];
}

/** Which way is up on screen when looking at a height and bearing with the horizon level. */
export function screenUp(alt: number, az: number, f: HorizonFrame): Vec3 {
  const s = -Math.sin(alt), n = s * Math.cos(az), e = s * Math.sin(az), u = Math.cos(alt);
  return [f.north[0] * n + f.east[0] * e + f.up[0] * u, f.north[1] * n + f.east[1] * e + f.up[1] * u, f.north[2] * n + f.east[2] * e + f.up[2] * u];
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
/** The nearest of sixteen compass points to a bearing in radians. */
export const compassPoint = (az: number): string => POINTS[((Math.round(az / (Math.PI / 8)) % 16) + 16) % 16];

/** What the Sun's height means for the real sky. */
export function daylight(sunAltDeg: number): string {
  if (sunAltDeg > 0) return 'The Sun is up. The real sky is bright and hides the stars; they are drawn anyway.';
  if (sunAltDeg > -6) return 'Twilight: the Sun is just below the horizon. Only the brightest stars and planets show in the real sky.';
  if (sunAltDeg > -18) return 'Dusk or dawn: the real sky is still getting dark (or light).';
  return 'Night: the Sun is far below the horizon.';
}

/**
 * Coordinates typed by hand: "51.5, -0.13", "51.5 N 0.13 W", "30°14'S 70°44'W". Latitude first.
 * Degrees, east and north positive. Null when the text is not a pair of coordinates in range.
 */
export function parseCoordinates(text: string): { lat: number; lon: number } | null {
  const part = /([+-]?\d+(?:\.\d+)?)\s*(?:°|d|deg)?\s*(?:(\d+(?:\.\d+)?)\s*['′m]\s*)?(?:(\d+(?:\.\d+)?)\s*(?:"|″|s)\s*)?([NSEW])?/gi;
  const found: { value: number; side: string }[] = [];
  for (const m of text.trim().matchAll(part)) {
    if (m[0].trim() === '') continue;
    const deg = Number(m[1]), sign = deg < 0 || /^-/.test(m[1]) ? -1 : 1, side = (m[4] ?? '').toUpperCase();
    const size = Math.abs(deg) + Number(m[2] ?? 0) / 60 + Number(m[3] ?? 0) / 3600;
    found.push({ value: size * sign * (side === 'S' || side === 'W' ? -1 : 1), side });
  }
  if (found.length !== 2 || /[^\s\d.,;+\-°'′"″NSEWnsewdegms]/.test(text)) return null;
  let [a, b] = found;
  if (/[EW]/.test(a.side) && /[NS]/.test(b.side)) [a, b] = [b, a];
  if (/[EW]/.test(a.side) || /[NS]/.test(b.side)) return null;
  if (Math.abs(a.value) > 90 || Math.abs(b.value) > 180) return null;
  return { lat: a.value, lon: b.value };
}

export interface City { name: string; country: string; lat: number; lon: number }
const plain = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Cities whose name starts with (or, failing that, contains) the typed text, largest first. Looked up in the list kept in the app. */
export function findCities(text: string, limit = 6): City[] {
  const q = plain(text.trim());
  if (q.length < 2) return [];
  const starts: City[] = [], inside: City[] = [];
  for (const [name, country, lat, lon] of CITIES) {
    const n = plain(name);
    if (n.startsWith(q)) starts.push({ name, country, lat, lon });
    else if (n.includes(q) || plain(`${name}, ${country}`).startsWith(q)) inside.push({ name, country, lat, lon });
    if (starts.length >= limit) break;
  }
  return [...starts, ...inside].slice(0, limit);
}

/**
 * Where the back of a phone points, from its orientation sensors (W3C deviceorientation angles in degrees):
 * `alpha` its turn about the vertical, counted counterclockwise from north, `beta` its tilt front to back,
 * `gamma` its tilt side to side. The horizon is kept level on screen, so only the pointing direction is used.
 */
export function deviceLook(alpha: number, beta: number, gamma: number): { alt: number; az: number } {
  const a = alpha * DEG, b = beta * DEG, g = gamma * DEG;
  // The device's -z axis (out of its back) in east, north, up: the third column of Rz(alpha) Rx(beta) Ry(gamma), negated.
  const x = -(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g));
  const y = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g));
  const z = -(Math.cos(b) * Math.cos(g));
  const az = Math.atan2(x, y);
  return { alt: Math.asin(Math.max(-1, Math.min(1, z))), az: az < 0 ? az + 2 * Math.PI : az };
}
