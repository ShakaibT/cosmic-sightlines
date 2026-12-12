/**
 * Time system. Simulation time is Terrestrial Time (TT) as float64 days since J2000.0
 * (JD 2451545.0 TT). TDB is treated as equal to TT (they differ by < 2 ms).
 *
 * UTC <-> TT uses the IERS leap-second table for 1972 onward (Leap_Second.dat, checked
 * 2026-12-10; Bulletin C 72 confirms no leap second at the end of 2026). Outside the table the
 * Espenak-Meeus Delta-T model from astronomy-engine is used, which is an estimate.
 */
import { DeltaT_EspenakMeeus } from 'astronomy-engine';
import { JD_J2000, JULIAN_YEAR_DAYS, SECONDS_PER_DAY, TT_MINUS_TAI_S } from './constants';

const MS_PER_DAY = 86_400_000;
/** Unix ms of 2000-01-01T12:00:00Z (the UTC-labelled instant, not J2000 TT). */
const J2000_UTC_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

/** [UTC date the value takes effect, TAI-UTC seconds]. Source: IERS Leap_Second.dat. */
const LEAP_TABLE: [number, number][] = (
  [
    [1972, 1, 10], [1972, 7, 11], [1973, 1, 12], [1974, 1, 13], [1975, 1, 14], [1976, 1, 15], [1977, 1, 16],
    [1978, 1, 17], [1979, 1, 18], [1980, 1, 19], [1981, 7, 20], [1982, 7, 21], [1983, 7, 22], [1985, 7, 23],
    [1988, 1, 24], [1990, 1, 25], [1991, 1, 26], [1992, 7, 27], [1993, 7, 28], [1994, 7, 29], [1996, 1, 30],
    [1997, 7, 31], [1999, 1, 32], [2006, 1, 33], [2009, 1, 34], [2012, 7, 35], [2015, 7, 36], [2017, 1, 37],
  ] as const
).map(([y, m, s]) => [(Date.UTC(y, m - 1, 1) - J2000_UTC_MS) / MS_PER_DAY, s]);

const TABLE_START = LEAP_TABLE[0][0];
/** The current leap-second count is assumed to hold this long; beyond it the Delta-T model takes over. */
const TABLE_END = (Date.UTC(2035, 0, 1) - J2000_UTC_MS) / MS_PER_DAY;

/** TT - UT in seconds, for an instant given as UT days since 2000-01-01T12:00 UT. */
export function deltaTSeconds(utDays: number): { seconds: number; source: 'leap-table' | 'model' } {
  if (utDays >= TABLE_START && utDays < TABLE_END) {
    let leap = LEAP_TABLE[0][1];
    for (const [t, s] of LEAP_TABLE) if (utDays >= t) leap = s;
    return { seconds: TT_MINUS_TAI_S + leap, source: 'leap-table' };
  }
  // After the table the model carries on from the table's last value, so the clock does not jump at the hand-over.
  if (utDays >= TABLE_END) return { seconds: DeltaT_EspenakMeeus(utDays) - DeltaT_EspenakMeeus(TABLE_END) + TT_MINUS_TAI_S + LEAP_TABLE[LEAP_TABLE.length - 1][1], source: 'model' };
  return { seconds: DeltaT_EspenakMeeus(utDays), source: 'model' };
}

/** Beyond this distance from J2000 the UT/TT distinction is meaningless and Date cannot represent the instant. */
export const CIVIL_TIME_LIMIT_DAYS = 200_000 * JULIAN_YEAR_DAYS;

/** UT (taken as UTC = UT1) days since 2000-01-01T12:00, from TT days since J2000. */
export function ttToUt(ttDays: number): number {
  if (Math.abs(ttDays) > CIVIL_TIME_LIMIT_DAYS) return ttDays;
  // Delta-T is a function of UT; one fixed-point step is enough (it changes by < 1 s per year).
  let ut = ttDays - deltaTSeconds(ttDays).seconds / SECONDS_PER_DAY;
  ut = ttDays - deltaTSeconds(ut).seconds / SECONDS_PER_DAY;
  return ut;
}
export function utToTt(utDays: number): number {
  if (Math.abs(utDays) > CIVIL_TIME_LIMIT_DAYS) return utDays;
  return utDays + deltaTSeconds(utDays).seconds / SECONDS_PER_DAY;
}

export const dateToTt = (date: Date): number => utToTt((date.getTime() - J2000_UTC_MS) / MS_PER_DAY);
/** UTC Date for a TT instant, or null when it is outside the civil-time range. */
export const ttToDate = (ttDays: number): Date | null =>
  Math.abs(ttDays) > CIVIL_TIME_LIMIT_DAYS ? null : new Date(J2000_UTC_MS + ttToUt(ttDays) * MS_PER_DAY);

export const ttToJd = (ttDays: number): number => ttDays + JD_J2000;
export const jdToTt = (jd: number): number => jd - JD_J2000;
/** Julian epoch (e.g. 2026.94) of a TT instant. */
export const ttToJulianEpoch = (ttDays: number): number => 2000 + ttDays / JULIAN_YEAR_DAYS;

/** Human-readable instant: ISO-like UTC inside the civil range, otherwise years relative to J2000. */
export function formatInstant(ttDays: number): string {
  const d = ttToDate(ttDays);
  if (d) {
    const y = d.getUTCFullYear();
    const p = (n: number, w = 2) => String(n).padStart(w, '0');
    const year = y >= 0 && y <= 9999 ? p(y, 4) : y < 0 ? `${1 - y} BCE` : String(y);
    return `${year}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} UTC`;
  }
  const years = ttDays / JULIAN_YEAR_DAYS;
  const a = Math.abs(years);
  const sign = years < 0 ? '−' : '+';
  if (a >= 1e9) return `J2000 ${sign} ${(a / 1e9).toFixed(3)} Gyr`;
  if (a >= 1e6) return `J2000 ${sign} ${(a / 1e6).toFixed(3)} Myr`;
  return `J2000 ${sign} ${(a / 1e3).toFixed(1)} kyr`;
}

/** Selectable clock rates in simulated seconds per real second. */
export const RATES: { label: string; rate: number }[] = (() => {
  const yr = JULIAN_YEAR_DAYS * SECONDS_PER_DAY;
  return [
    { label: 'real time', rate: 1 },
    { label: '1 min/s', rate: 60 },
    { label: '10 min/s', rate: 600 },
    { label: '1 hour/s', rate: 3600 },
    { label: '6 hours/s', rate: 21_600 },
    { label: '1 day/s', rate: 86_400 },
    { label: '1 week/s', rate: 604_800 },
    { label: '30 days/s', rate: 2_592_000 },
    { label: '1 year/s', rate: yr },
    { label: '10 years/s', rate: 10 * yr },
    { label: '100 years/s', rate: 100 * yr },
    { label: '1,000 years/s', rate: 1e3 * yr },
    { label: '10,000 years/s', rate: 1e4 * yr },
    { label: '100,000 years/s', rate: 1e5 * yr },
    { label: '1 Myr/s', rate: 1e6 * yr },
    { label: '10 Myr/s', rate: 1e7 * yr },
    { label: '100 Myr/s', rate: 1e8 * yr },
  ];
})();
