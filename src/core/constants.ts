/**
 * Physical and astronomical constants. Every value cites the primary source it was checked
 * against on 2026-12-10 (see PLAN.md section 4.6). Values marked DERIVED are our arithmetic.
 */
import { ARCSEC, DEG } from './vec';

/** Astronomical unit in km. IAU 2012 Resolution B2 (exact). */
export const AU_KM = 149_597_870.7;
/** Parsec in km: (648000/pi) au. IAU 2015 Resolution B2 (exact definition). */
export const PC_KM = (648_000 / Math.PI) * AU_KM;
export const KPC_KM = PC_KM * 1e3;
export const MPC_KM = PC_KM * 1e6;
export const GPC_KM = PC_KM * 1e9;
/** Speed of light, km/s (SI, exact). */
export const C_KM_S = 299_792.458;
/** Julian year in days and light-year in km (IAU convention: Julian year x c). */
export const JULIAN_YEAR_DAYS = 365.25;
export const SECONDS_PER_DAY = 86_400;
export const LY_KM = C_KM_S * SECONDS_PER_DAY * JULIAN_YEAR_DAYS;

/** Nominal radii, km. IAU 2015 Resolution B3. */
export const R_SUN_KM = 695_700;
export const R_EARTH_EQ_KM = 6_378.1;
export const R_EARTH_POL_KM = 6_356.8;
/** Moon mean radius, km. JPL Horizons object 301 ("Radius (IAU)"). */
export const R_MOON_KM = 1_737.4;

/** Nominal GM, km^3/s^2. IAU 2015 Resolution B3. */
export const GM_SUN = 1.327_124_4e11;
export const GM_EARTH = 3.986_004e5;
/** Earth/Moon mass ratio. JPL Horizons object 301. */
export const EARTH_MOON_MASS_RATIO = 81.300_569_076_9;

/** WGS 84 ellipsoid (defining parameters), used for ground-site positions. */
export const WGS84_A_KM = 6_378.137;
export const WGS84_F = 1 / 298.257_223_563;

/** Mean obliquity of the ecliptic at J2000.0, IAU 2006. IERS Conventions 2010 eq. 5.22. */
export const OBLIQUITY_J2000 = 84_381.406 * ARCSEC;

/** Julian date of J2000.0 (2000-01-01 12:00 TT). */
export const JD_J2000 = 2_451_545.0;
/** TT - TAI (exact) and TAI - UTC since 2017-01-01 (IERS Bulletin C 72: no change through 2026). */
export const TT_MINUS_TAI_S = 32.184;
export const TAI_MINUS_UTC_S = 37;

/**
 * Galactic coordinate system in ICRS. ESA 1997, Hipparcos and Tycho Catalogues Vol. 1, section 1.5.3:
 * north galactic pole (alpha_G, delta_G) and galactic longitude of the ascending node of the
 * galactic plane on the equator (l_Omega). "To be regarded as exact."
 */
export const NGP_RA = 192.859_48 * DEG;
export const NGP_DEC = 27.128_25 * DEG;
export const GAL_NODE_LON = 32.931_92 * DEG;

/** Sun to Galactic centre, pc. GRAVITY Collaboration 2021, A&A 647, A59. */
export const R0_PC = 8_275;
/** Sun's height above the Galactic mid-plane, pc. Bennett & Bovy 2019, MNRAS 482, 1417. */
export const Z_SUN_PC = 20.8;
/** Circular speed at the Sun, km/s. Reid et al. 2019, ApJ 885, 131. */
export const V_CIRC_KM_S = 236;
/** Period of the Sun's vertical oscillation, Myr. Konietzka et al. 2024, Nature 628, 62. */
export const SUN_VERTICAL_PERIOD_MYR = 95;

/** Hubble constant, km/s/Mpc. Planck 2018 VI, A&A 641, A6. */
export const H0_KM_S_MPC = 67.4;
/** DERIVED: comoving radius of the observable universe, Gpc, integrated from Planck 2018 parameters. */
export const OBSERVABLE_RADIUS_GPC = 14.15;

/** Roman field of regard: allowed angle between boresight and the Sun. RDox WFI Quick Reference. */
export const ROMAN_SUN_ANGLE_MIN = 54 * DEG;
export const ROMAN_SUN_ANGLE_MAX = 126 * DEG;
