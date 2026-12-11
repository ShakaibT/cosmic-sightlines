/**
 * Deep-time motions beyond the solar system. Pure functions; every number is sourced in
 * constants.ts or here, and every simplification is stated.
 */
import { H0_KM_S_MPC, JULIAN_YEAR_DAYS, MPC_KM, PC_KM, R0_PC, SECONDS_PER_DAY, SUN_VERTICAL_PERIOD_MYR, V_CIRC_KM_S, Z_SUN_PC } from './constants';
import { ICRS_TO_GALACTIC } from './frames';
import { apply, DEG, TAU, transpose, type Vec3 } from './vec';

const MYR_S = 1e6 * JULIAN_YEAR_DAYS * SECONDS_PER_DAY;
const KM_S_TO_PC_MYR = MYR_S / PC_KM;
export const GAL_TO_ICRS = transpose(ICRS_TO_GALACTIC);
export const ttToMyr = (ttDays: number): number => ttDays / (1e6 * JULIAN_YEAR_DAYS);

/** Sun's vertical speed relative to the local standard of rest, km/s (toward the north galactic pole). Schönrich, Binney & Dehnen 2010, MNRAS 403, 1829. */
export const SUN_W_KM_S = 7.25;
/** DERIVED: time for one circuit of the Galaxy at R0 and the circular speed, Myr (about 215). */
export const GALACTIC_YEAR_MYR = (TAU * R0_PC) / (V_CIRC_KM_S * KM_S_TO_PC_MYR);
/**
 * DERIVED: amplitude (pc) and phase of the Sun's vertical oscillation, treating it as a simple
 * harmonic motion of the published period that passes through today's height and vertical speed.
 */
const OMEGA_Z = TAU / SUN_VERTICAL_PERIOD_MYR;
export const SUN_Z_AMPLITUDE_PC = Math.hypot(Z_SUN_PC, (SUN_W_KM_S * KM_S_TO_PC_MYR) / OMEGA_Z);
const SUN_Z_PHASE = Math.atan2(Z_SUN_PC, (SUN_W_KM_S * KM_S_TO_PC_MYR) / OMEGA_Z);

/**
 * Sun relative to the Galactic centre in galactic axes (pc): +x from the Sun's present position
 * toward the centre, +y toward galactic longitude 90 degrees (the direction of rotation), +z north.
 *
 * SIMPLIFIED: a circle of radius R0 at the circular speed (the Sun's real orbit is slightly
 * eccentric), plus a sinusoidal bob through the disc. Good as a picture, not as a prediction.
 */
export function sunGalactocentricPc(tMyr: number): Vec3 {
  // The disc turns clockwise seen from the north galactic pole.
  const phi = Math.PI - (TAU * tMyr) / GALACTIC_YEAR_MYR;
  return [R0_PC * Math.cos(phi), R0_PC * Math.sin(phi), SUN_Z_AMPLITUDE_PC * Math.sin(OMEGA_Z * tMyr + SUN_Z_PHASE)];
}
/** The same in km with ICRS axes: the scene-graph offset of the solar system from the Galactic centre. */
export function sunFromGalacticCentreKm(ttDays: number): Vec3 {
  const p = sunGalactocentricPc(ttToMyr(ttDays));
  return apply(GAL_TO_ICRS, [p[0] * PC_KM, p[1] * PC_KM, p[2] * PC_KM]);
}

// ---------- cosmic expansion ----------

/** Matter density parameter, base LCDM. Planck 2018 VI, A&A 641, A6. */
export const OMEGA_M = 0.315;
const OMEGA_L = 1 - OMEGA_M; // flat universe, radiation neglected
export const HUBBLE_TIME_GYR = (MPC_KM / H0_KM_S_MPC / (JULIAN_YEAR_DAYS * SECONDS_PER_DAY)) / 1e9;
/** DERIVED: age of the universe in this model, Gyr (13.79; Planck 2018 gives 13.797 ± 0.023). */
export const AGE_GYR = ((2 / (3 * Math.sqrt(OMEGA_L))) * Math.asinh(Math.sqrt(OMEGA_L / OMEGA_M))) * HUBBLE_TIME_GYR;

/**
 * Scale factor of a flat matter + dark-energy universe at cosmic time t (Gyr since the Big Bang),
 * normalised to 1 today. Exact solution of the Friedmann equation without radiation, so it is
 * wrong in the first few hundred thousand years, far below anything drawn here.
 */
export function scaleFactor(tGyr: number): number {
  if (tGyr <= 0) return 0;
  const x = Math.sinh((1.5 * Math.sqrt(OMEGA_L) * tGyr) / HUBBLE_TIME_GYR);
  return Math.cbrt(OMEGA_M / OMEGA_L) * Math.pow(x, 2 / 3);
}
/** Earliest cosmic time the expansion display goes back to, Gyr. Before it the factor is held. */
export const EARLIEST_GYR = 0.3;
/** Factor by which distances between unbound galaxies differ from today's at a simulation time. */
export function expansionFactor(ttDays: number): number {
  return scaleFactor(Math.max(EARLIEST_GYR, AGE_GYR + ttToMyr(ttDays) / 1000));
}
/** Comoving distance to redshift z, Mpc (same model; Simpson's rule). */
export function comovingDistanceMpc(z: number): number {
  const n = 2 * Math.max(8, Math.ceil(z * 200));
  const f = (x: number) => 1 / Math.sqrt(OMEGA_M * (1 + x) ** 3 + OMEGA_L);
  let sum = f(0) + f(z);
  for (let i = 1; i < n; i++) sum += f((z * i) / n) * (i % 2 ? 4 : 2);
  return ((299_792.458 / H0_KM_S_MPC) * sum * z) / (3 * n);
}

// ---------- Local Group ----------

/** M31's speed toward the Milky Way, km/s. van der Marel et al. 2012, ApJ 753, 8 (radial 109.3 ± 4.4; tangential 17, consistent with zero). */
export const M31_APPROACH_KM_S = 109.3;
/**
 * How far (kpc) the Andromeda group has moved toward the Milky Way relative to today.
 * SCHEMATIC: a straight line at today's speed. Gravity speeds the real approach up, and the
 * sideways motion is not modelled; the display stops at `minSeparationKpc`.
 */
export function m31ApproachKpc(ttDays: number, separationKpc: number, minSeparationKpc = 60): number {
  const d = (M31_APPROACH_KM_S * KM_S_TO_PC_MYR * ttToMyr(ttDays)) / 1000;
  return Math.max(-separationKpc, Math.min(separationKpc - minSeparationKpc, d));
}

/** The Sun's velocity relative to the microwave background: Planck 2018 I, 369.82 km/s toward galactic (l, b) = (264.021, 48.253) degrees. */
export const CMB_DIPOLE_KM_S = 369.82;
export const CMB_APEX_ICRS: Vec3 = apply(GAL_TO_ICRS, [Math.cos(48.253 * DEG) * Math.cos(264.021 * DEG), Math.cos(48.253 * DEG) * Math.sin(264.021 * DEG), Math.sin(48.253 * DEG)]);
/** Recession velocity in the microwave-background frame from a heliocentric one, for an object in direction `dir` (ICRS unit vector). */
export function cmbFrameVelocity(vHelioKmS: number, dir: Vec3): number {
  return vHelioKmS + CMB_DIPOLE_KM_S * (dir[0] * CMB_APEX_ICRS[0] + dir[1] * CMB_APEX_ICRS[1] + dir[2] * CMB_APEX_ICRS[2]);
}
