/**
 * Looking far is looking back: how long light has been travelling.
 *
 * Nearby (inside the Local Group) that is simply distance over the speed of light. Farther out, space has
 * expanded while the light travelled, so the time comes from the expansion history: the same flat
 * matter + dark-energy model the galaxy map already uses (Planck 2018 VI: H0 = 67.4 km/s/Mpc,
 * Omega_m = 0.315, radiation neglected).
 */
import { C_KM_S, H0_KM_S_MPC, JULIAN_YEAR_DAYS, LY_KM, MPC_KM, SECONDS_PER_DAY } from './constants';
import { AGE_GYR, comovingDistanceMpc, HUBBLE_TIME_GYR, OMEGA_M } from './galactic';

/** The cosmology every lookback time here depends on, as shown next to those times. */
export const COSMOLOGY_NAME = `flat ΛCDM, Planck 2018: H₀ ${H0_KM_S_MPC} km/s/Mpc, Ωm ${OMEGA_M}`;
/** Redshift of last scattering, where the microwave background's light set out. Planck 2018 VI, Table 2 (TT,TE,EE+lowE+lensing): 1089.92 ± 0.25. */
export const Z_CMB = 1089.92;
const OMEGA_L = 1 - OMEGA_M;

/** Age of the universe when light we now see at redshift z set out, Gyr (exact for this model). */
export function ageAtRedshiftGyr(z: number): number {
  return ((2 / (3 * Math.sqrt(OMEGA_L))) * Math.asinh(Math.sqrt(OMEGA_L / OMEGA_M) * Math.pow(1 + z, -1.5))) * HUBBLE_TIME_GYR;
}
/** How long ago light we now see at redshift z set out, Gyr. */
export const lookbackGyr = (z: number): number => AGE_GYR - ageAtRedshiftGyr(z);

/** Redshift of something at a present-day (comoving) distance, by bisection on the distance integral. */
export function redshiftAtDistanceMpc(dMpc: number): number {
  if (dMpc <= 0) return 0;
  let lo = 0, hi = 1;
  while (comovingDistanceMpc(hi) < dMpc) { hi *= 4; if (hi > 1e7) return Infinity; }
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (comovingDistanceMpc(mid) < dMpc) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Beyond this present-day distance the expansion of space is taken into account. */
export const EXPANSION_MATTERS_BEYOND_KM = 1 * MPC_KM;
const YEAR_S = JULIAN_YEAR_DAYS * SECONDS_PER_DAY;

/**
 * Years since the light now arriving left something at this present-day distance. Up to a megaparsec:
 * distance over the speed of light. Beyond: the lookback time at the redshift that distance corresponds
 * to, capped at the microwave background (nothing farther can be seen in light).
 */
export function lightTravelYears(distanceKm: number): number {
  if (distanceKm <= EXPANSION_MATTERS_BEYOND_KM) return distanceKm / LY_KM;
  const z = Math.min(Z_CMB, redshiftAtDistanceMpc(distanceKm / MPC_KM));
  return lookbackGyr(z) * 1e9;
}
/** Whether a light-travel time for this distance depends on the cosmology (and should name it). */
export const dependsOnCosmology = (distanceKm: number): boolean => distanceKm > EXPANSION_MATTERS_BEYOND_KM;

/** Seconds for light to cross a length, ignoring expansion. */
export const lightSeconds = (km: number): number => km / C_KM_S;

/** Three significant figures or so, without trailing zeros. */
const fix = (x: number): string => { const s = x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2); return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s; };
/** A span of time in everyday units, from fractions of a second to billions of years. */
export function formatDuration(seconds: number): string {
  const s = Math.abs(seconds);
  if (s < 1e-3) return `${fix(s * 1e6)} millionths of a second`;
  if (s < 1) return `${fix(s * 1000)} thousandths of a second`;
  if (s < 120) return `${fix(s)} seconds`;
  if (s < 2 * 3600) return `${fix(s / 60)} minutes`;
  if (s < 2 * 86_400) return `${fix(s / 3600)} hours`;
  if (s < YEAR_S) return `${fix(s / 86_400)} days`;
  return formatYears(s / YEAR_S);
}
/** A number of years: "4.2 years", "26,000 years", "2.5 million years", "13.8 billion years". */
export function formatYears(years: number): string {
  const y = Math.abs(years);
  if (y < 1000) return `${fix(y)} years`;
  if (y < 1e6) return `${Number(y.toPrecision(3)).toLocaleString('en-US')} years`;
  if (y < 1e9) return `${fix(Number((y / 1e6).toPrecision(3)))} million years`;
  return `${fix(Number((y / 1e9).toPrecision(3)))} billion years`;
}
