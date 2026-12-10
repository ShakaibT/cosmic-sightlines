/** Text formatting for sky coordinates and angular scale bars. */
import { DEG } from '../core/vec';

const pad = (n: number, w = 2) => String(Math.floor(n)).padStart(w, '0');
/** Right ascension as hours, minutes, seconds. */
export function formatRa(raRad: number): string {
  const h = ((raRad / DEG / 15) % 24 + 24) % 24, m = (h % 1) * 60, s = (m % 1) * 60;
  return `${pad(h)}h ${pad(m)}m ${s.toFixed(1).padStart(4, '0')}s`;
}
/** Declination as degrees, arcminutes, arcseconds. */
export function formatDec(decRad: number): string {
  const d = Math.abs(decRad / DEG), m = (d % 1) * 60, s = (m % 1) * 60;
  return `${decRad < 0 ? '−' : '+'}${pad(d)}° ${pad(m)}′ ${pad(s)}″`;
}
/** A round angle for a scale bar, as arcseconds and a label. */
export function niceAngle(maxArcsec: number): { arcsec: number; label: string } {
  const steps: [number, string][] = [[0.1, '0.1″'], [0.2, '0.2″'], [0.5, '0.5″'], [1, '1″'], [2, '2″'], [5, '5″'], [10, '10″'], [30, '30″'], [60, '1′'], [120, '2′'], [300, '5′'], [600, '10′'], [1800, '30′'], [3600, '1°'], [7200, '2°']];
  let best = steps[0];
  for (const s of steps) if (s[0] <= maxArcsec) best = s;
  return { arcsec: best[0], label: best[1] };
}

