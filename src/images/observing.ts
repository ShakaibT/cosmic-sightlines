/**
 * Observing geometry for a target: where it is in a ground site's sky, and where Roman and the Sun
 * were when it was observed. Pure functions.
 */
import { icrsToEarthFixed } from '../core/frames';
import { ttToUt } from '../core/time';
import { apply, cross, DEG, dot, normalize, sub, transpose, type Vec3 } from '../core/vec';
import { bodyPosition } from '../ephem/bodies';
import type { HorizonsTrack } from '../ephem/horizons';

/** Altitude and azimuth (degrees; azimuth from north through east) of an ICRS direction at a site. No refraction. */
export function altAz(dir: Vec3, latDeg: number, lonDeg: number, ttDays: number): { alt: number; az: number } {
  const toIcrs = transpose(icrsToEarthFixed(ttDays, ttToUt(ttDays)).matrix);
  const lat = latDeg * DEG, lon = lonDeg * DEG;
  const up = apply(toIcrs, [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]);
  const pole = apply(toIcrs, [0, 0, 1]);
  const north = normalize(sub(pole, [up[0] * dot(pole, up), up[1] * dot(pole, up), up[2] * dot(pole, up)]));
  const east = cross(north, up);
  const alt = Math.asin(Math.max(-1, Math.min(1, dot(dir, up)))) / DEG;
  const az = ((Math.atan2(dot(dir, east), dot(dir, north)) / DEG) + 360) % 360;
  return { alt, az };
}

/** Next rise and set (TT days) within a day of `ttDays`, to about a minute; null where there is none. */
export function riseSet(dir: Vec3, latDeg: number, lonDeg: number, ttDays: number): { rise: number | null; set: number | null; maxAlt: number } {
  const step = 2 / 1440;
  let rise: number | null = null, set: number | null = null, maxAlt = -90;
  let prev = altAz(dir, latDeg, lonDeg, ttDays).alt;
  for (let t = ttDays + step; t <= ttDays + 1.0; t += step) {
    const a = altAz(dir, latDeg, lonDeg, t).alt;
    maxAlt = Math.max(maxAlt, a);
    if (prev < 0 && a >= 0 && rise === null) rise = t - step * (a / (a - prev));
    if (prev >= 0 && a < 0 && set === null) set = t - step * (a / (a - prev));
    prev = a;
  }
  return { rise, set, maxAlt };
}

/** Vector from a spacecraft (Earth-centred Horizons track) to the Sun at a time, km; null outside the track. */
export function craftToSun(track: HorizonsTrack, ttDays: number): Vec3 | null {
  const p = track.positionAt(ttDays);
  if (!p) return null;
  const earth = bodyPosition('earth', ttDays).pos, sun = bodyPosition('sun', ttDays).pos;
  return [sun[0] - earth[0] - p[0], sun[1] - earth[1] - p[1], sun[2] - earth[2] - p[2]];
}
