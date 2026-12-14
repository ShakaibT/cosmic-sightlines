/**
 * Sun, Moon and planet positions from astronomy-engine (VSOP87-based, J2000 mean equator axes,
 * treated as ICRS). Outside +/-EPHEMERIS_VALID_YEARS the published theory is not trustworthy, so the
 * body is carried on a circular orbit matched to its state at the boundary. That mode is schematic
 * and reported to the caller so the UI can badge it.
 */
import { BaryState, Body, GeoMoonState, AstroTime, JupiterMoons } from 'astronomy-engine';
import { AU_KM, JULIAN_YEAR_DAYS } from '../core/constants';
import { cross, length, normalize, rotateAbout, type Vec3 } from '../core/vec';

export const EPHEMERIS_VALID_YEARS = 3000;
const LIMIT_DAYS = EPHEMERIS_VALID_YEARS * JULIAN_YEAR_DAYS;

export type BodyKey = 'sun' | 'mercury' | 'venus' | 'earth' | 'mars' | 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'moon';

const BODY: Record<Exclude<BodyKey, 'moon'>, Body> = {
  sun: Body.Sun, mercury: Body.Mercury, venus: Body.Venus, earth: Body.Earth, mars: Body.Mars,
  jupiter: Body.Jupiter, saturn: Body.Saturn, uranus: Body.Uranus, neptune: Body.Neptune,
};

interface State { pos: Vec3; vel: Vec3 }

/** km and km/day. Barycentric for Sun and planets; geocentric for the Moon. */
function rawState(key: BodyKey, ttDays: number): State {
  const t = AstroTime.FromTerrestrialTime(ttDays);
  const s = key === 'moon' ? GeoMoonState(t) : BaryState(BODY[key], t);
  return { pos: [s.x * AU_KM, s.y * AU_KM, s.z * AU_KM], vel: [s.vx * AU_KM, s.vy * AU_KM, s.vz * AU_KM] };
}

const boundaryCache = new Map<string, State>();

export interface BodyPosition {
  /** km. Relative to the solar-system barycentre, except the Moon which is relative to Earth. */
  pos: Vec3;
  schematic: boolean;
}

export function bodyPosition(key: BodyKey, ttDays: number): BodyPosition {
  if (Math.abs(ttDays) <= LIMIT_DAYS) return { pos: rawState(key, ttDays).pos, schematic: false };
  const edge = Math.sign(ttDays) * LIMIT_DAYS;
  const cacheKey = `${key}${edge}`;
  let s = boundaryCache.get(cacheKey);
  if (!s) boundaryCache.set(cacheKey, (s = rawState(key, edge)));
  const r = length(s.pos);
  if (r === 0) return { pos: s.pos, schematic: true };
  const h = cross(s.pos, s.vel);
  const omega = length(h) / (r * r); // rad/day
  // Angle reduced modulo a turn before rotating, to keep precision over millions of years.
  const angle = (omega * (ttDays - edge)) % (2 * Math.PI);
  return { pos: rotateAbout(s.pos, normalize(h), angle), schematic: true };
}

/** True when the ephemeris for this instant is the published theory rather than the schematic fallback. */
export const ephemerisIsReal = (ttDays: number): boolean => Math.abs(ttDays) <= LIMIT_DAYS;

/**
 * Jupiter's four large moons relative to Jupiter's centre, km (J2000 mean equator axes, treated as ICRS).
 * From astronomy-engine's JupiterMoons, a translation of the L1.2 theory of Lainey, Duriez and Vienne
 * (IMCCE). Outside the planetary theory's trusted span the moons are simply held where they were.
 */
export function jupiterMoons(ttDays: number): Record<'io' | 'europa' | 'ganymede' | 'callisto', Vec3> {
  const m = JupiterMoons(AstroTime.FromTerrestrialTime(Math.max(-LIMIT_DAYS, Math.min(LIMIT_DAYS, ttDays))));
  const km = (s: { x: number; y: number; z: number }): Vec3 => [s.x * AU_KM, s.y * AU_KM, s.z * AU_KM];
  return { io: km(m.io), europa: km(m.europa), ganymede: km(m.ganymede), callisto: km(m.callisto) };
}

/** The Sun and the Moon from Earth's centre at one instant, km (for eclipse searches, which look at times other than the clock's). */
export function sunMoonAt(ttDays: number): { sun: Vec3; moon: Vec3 } {
  const s = bodyPosition('sun', ttDays).pos, e = bodyPosition('earth', ttDays).pos;
  return { sun: [s[0] - e[0], s[1] - e[1], s[2] - e[2]], moon: bodyPosition('moon', ttDays).pos };
}
