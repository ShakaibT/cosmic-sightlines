/** Scale tiers, distance formatting, and the scale-bar length picker. */
import { AU_KM, GPC_KM, KPC_KM, LY_KM, MPC_KM, PC_KM, SECONDS_PER_DAY, JULIAN_YEAR_DAYS } from './constants';

export interface Tier {
  index: number;
  name: string;
  short: string;
  unit: string;
  /** Camera-to-focus distance (km) above which the next tier takes over. */
  maxDistanceKm: number;
  /** Camera distance used when jumping to this tier. */
  homeDistanceKm: number;
  /** Node the camera focuses on when jumping to this tier. */
  focus: string;
  /** Default clock rate (simulated seconds per real second) when auto-speed is on. */
  rate: number;
  fidelity: 'real' | 'simplified' | 'schematic';
  note?: string;
}

const YEAR_S = JULIAN_YEAR_DAYS * SECONDS_PER_DAY;

export const TIERS: Tier[] = [
  { index: 1, name: 'Earth and near-Earth', short: 'Earth', unit: 'km', maxDistanceKm: 7e5, homeDistanceKm: 4e4, focus: 'earth', rate: 600, fidelity: 'real' },
  { index: 2, name: 'Earth–Moon–L2 system', short: 'Earth–Moon–L2', unit: 'km', maxDistanceKm: 1.5e7, homeDistanceKm: 4.5e6, focus: 'earth', rate: 86_400, fidelity: 'real' },
  { index: 3, name: 'Solar system', short: 'Solar system', unit: 'AU', maxDistanceKm: 1.5e12, homeDistanceKm: 6 * AU_KM, focus: 'sun', rate: 2_592_000, fidelity: 'real' },
  { index: 4, name: 'Solar neighbourhood', short: 'Neighbourhood', unit: 'pc', maxDistanceKm: 1.5e16, homeDistanceKm: 60 * PC_KM, focus: 'sun', rate: 1e3 * YEAR_S, fidelity: 'real' },
  { index: 5, name: 'Milky Way', short: 'Milky Way', unit: 'kpc', maxDistanceKm: 6e18, homeDistanceKm: 45 * KPC_KM, focus: 'galcenter', rate: 1e6 * YEAR_S, fidelity: 'simplified',
    note: 'The Galaxy picture is an illustration. The Sun’s distance, speed and Roman’s targets are at measured values; the Sun’s path is a simplified circle.' },
  { index: 6, name: 'Local Group to observable universe', short: 'Universe', unit: 'Mpc', maxDistanceKm: Infinity, homeDistanceKm: 3 * MPC_KM, focus: 'galcenter', rate: 1e7 * YEAR_S, fidelity: 'schematic',
    note: 'Galaxy positions come from catalogues (redshift distances beyond the Local Group). Expansion scales the whole map by the standard history; nothing else evolves.' },
];

export const MAX_CAMERA_DISTANCE_KM = 60 * GPC_KM;

/**
 * The stops offered in the zoom menu. They are finer than the tiers: the last tier (everything
 * beyond the Milky Way) is split into three stops, ending with the whole observable universe.
 */
export interface ZoomLevel {
  index: number;
  name: string;
  blurb: string;
  /** Tier whose rules (frames, fidelity, clock rate) apply at this stop. */
  tier: number;
  /** Camera distance when jumping here, km. */
  distanceKm: number;
  /** Camera distance above which the next stop takes over, km. */
  maxDistanceKm: number;
}
export const ZOOM_LEVELS: ZoomLevel[] = [
  { index: 1, name: 'Earth', blurb: 'Satellites, ground observatories, the day and night sides', tier: 1, distanceKm: 4e4, maxDistanceKm: 7e5 },
  { index: 2, name: 'Earth, Moon and L2', blurb: 'Where Roman, Webb, Euclid and Gaia fly', tier: 2, distanceKm: 4.5e6, maxDistanceKm: 1.5e7 },
  { index: 3, name: 'Solar system', blurb: 'The planets and their orbits', tier: 3, distanceKm: 6 * AU_KM, maxDistanceKm: 1.5e12 },
  { index: 4, name: 'Solar neighbourhood', blurb: 'Nearby stars at measured distances', tier: 4, distanceKm: 60 * PC_KM, maxDistanceKm: 1.5e16 },
  { index: 5, name: 'Milky Way', blurb: 'Our galaxy, the Sun’s orbit and Roman’s targets', tier: 5, distanceKm: 45 * KPC_KM, maxDistanceKm: 6e18 },
  { index: 6, name: 'Local Group', blurb: 'Andromeda, Triangulum and the dwarf galaxies', tier: 6, distanceKm: 3 * MPC_KM, maxDistanceKm: 20 * MPC_KM },
  { index: 7, name: 'Superclusters', blurb: 'Virgo, the Great Attractor region, Coma, Shapley', tier: 6, distanceKm: 450 * MPC_KM, maxDistanceKm: 4 * GPC_KM },
  { index: 8, name: 'Observable universe', blurb: 'Out to the cosmic microwave background', tier: 6, distanceKm: 42 * GPC_KM, maxDistanceKm: Infinity },
];
export function levelForDistance(distanceKm: number): ZoomLevel {
  for (const l of ZOOM_LEVELS) if (distanceKm < l.maxDistanceKm) return l;
  return ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
}

export function tierForDistance(distanceKm: number): Tier {
  for (const t of TIERS) if (distanceKm < t.maxDistanceKm) return t;
  return TIERS[TIERS.length - 1];
}

const trim = (x: number): string => {
  const a = Math.abs(x);
  const s = a >= 100 ? x.toFixed(0) : a >= 10 ? x.toFixed(1) : a >= 1 ? x.toFixed(2) : x.toPrecision(2);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
};
const group = (x: number): string => Math.round(x).toLocaleString('en-US');

/** A distance in the unit a reader would expect at that magnitude. */
export function formatDistance(km: number): string {
  const a = Math.abs(km);
  if (a < 1) return `${trim(km * 1000)} m`;
  if (a < 1e7) return `${a < 1000 ? trim(km) : group(km)} km`;
  if (a < 0.01 * AU_KM) return `${trim(km / 1e6)} million km`;
  if (a < 0.2 * LY_KM) return `${trim(km / AU_KM)} AU`;
  if (a < 1 * PC_KM) return `${trim(km / LY_KM)} ly`;
  if (a < 1e3 * PC_KM) return `${trim(km / PC_KM)} pc`;
  if (a < 1e3 * KPC_KM) return `${trim(km / KPC_KM)} kpc`;
  if (a < 1e3 * MPC_KM) return `${trim(km / MPC_KM)} Mpc`;
  return `${trim(km / GPC_KM)} Gpc`;
}

/** Largest "nice" length (1, 2 or 5 times a power of ten of a natural unit) not exceeding maxKm. */
export function niceScaleLength(maxKm: number): { km: number; label: string } {
  const units: [number, string][] = [[1e-3, 'm'], [1, 'km'], [AU_KM, 'AU'], [LY_KM, 'ly'], [PC_KM, 'pc'], [KPC_KM, 'kpc'], [MPC_KM, 'Mpc'], [GPC_KM, 'Gpc']];
  // Pick the largest unit that still gives a value >= 1 (km keeps going up to 0.1 AU, like the labels above).
  let unit = units[0];
  for (const u of units) {
    if (u[1] === 'AU' ? maxKm >= 0.1 * AU_KM : u[1] === 'ly' ? maxKm >= 0.2 * LY_KM : u[1] === 'pc' ? maxKm >= 2 * PC_KM : maxKm >= u[0]) unit = u;
  }
  const v = maxKm / unit[0];
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p >= 5 ? 5 : v / p >= 2 ? 2 : 1;
  const value = m * p;
  const text = value >= 1e6 && unit[1] === 'km' ? `${trim(value / 1e6)} million km` : `${value >= 1000 ? group(value) : trim(value)} ${unit[1]}`;
  return { km: value * unit[0], label: text };
}
