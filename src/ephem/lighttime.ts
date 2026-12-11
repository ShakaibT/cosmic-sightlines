/**
 * Light-time: where a body appears from Earth. Light takes minutes to hours to cross the solar system,
 * and the body keeps moving meanwhile, so we see it where it was when the light set out.
 */
import { C_KM_S, SECONDS_PER_DAY } from '../core/constants';
import { add, length, sub, type Vec3 } from '../core/vec';
import { bodyPosition, type BodyKey } from './bodies';

/**
 * Solve for the moment light now reaching `observer` left a moving body.
 * @param posAt the body's position at a time (same frame and origin as `observer`), km
 * @returns light-travel time in seconds and the body's position when the light left
 */
export function retarded(observer: Vec3, posAt: (ttDays: number) => Vec3, ttDays: number): { seconds: number; pos: Vec3 } {
  let seconds = 0, pos = posAt(ttDays);
  // Each pass refines the travel time with the position at the previous estimate; bodies move far slower than light, so it settles fast.
  for (let i = 0; i < 12; i++) {
    const next = length(sub(pos, observer)) / C_KM_S;
    const settled = Math.abs(next - seconds) < 1e-6;
    seconds = next;
    pos = posAt(ttDays - seconds / SECONDS_PER_DAY);
    if (settled) break;
  }
  return { seconds, pos };
}

/** Position relative to the solar-system barycentre, km (the Moon's is Earth's plus its own). */
export function barycentric(key: BodyKey, ttDays: number): Vec3 {
  return key === 'moon' ? add(bodyPosition('earth', ttDays).pos, bodyPosition('moon', ttDays).pos) : bodyPosition(key, ttDays).pos;
}

export interface Seen {
  /** How long ago the light now reaching Earth's centre left the body, seconds. */
  seconds: number;
  /** From where the body is now to where Earth sees it, km. */
  offset: Vec3;
  /** Length of that offset, km. */
  movedKm: number;
}
let memo: { key: string; value: Seen } | null = null;
/** Where Earth sees a body compared with where it is, at a time. Null for Earth itself. */
export function seenFromEarth(key: BodyKey, ttDays: number): Seen | null {
  if (key === 'earth') return null;
  const id = `${key}:${ttDays}`;
  if (memo?.key === id) return memo.value;
  const earth = barycentric('earth', ttDays), now = barycentric(key, ttDays);
  const r = retarded(earth, (t) => barycentric(key, t), ttDays);
  const offset = sub(r.pos, now);
  const value = { seconds: r.seconds, offset, movedKm: length(offset) };
  memo = { key: id, value };
  return value;
}
/** The bodies light-time is worked out for. */
export const LIGHT_TIME_BODIES: BodyKey[] = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
