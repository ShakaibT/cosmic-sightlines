/**
 * What is up tonight from one place on the ground: when it gets dark, when the Moon and the planets the eye
 * can see are above the horizon between sunset and sunrise, and the next eclipses. Used by the native app.
 * Times are milliseconds since 1970 (UTC). Rising and setting are for the body's upper edge, with air bending.
 */
import * as A from 'astronomy-engine';

export interface UpSpan { start: number; end: number }
export interface TonightBody {
  name: string;
  /** Stretches of the night it is above the horizon; empty when it stays down. */
  up: UpSpan[];
  /** First rising and first setting inside the night, if any. */
  rise: number | null; set: number | null;
}
export interface ComingEclipse { type: 'solar' | 'lunar'; kind: string; peak: number; here: boolean; lat: number | null; lon: number | null; covered: number }
export interface Tonight {
  /** Whether the Sun sets and rises as usual; false near the poles, where the next 24 hours stand in for the night. */
  usual: boolean;
  start: number; end: number;
  /** When the sky is fully dark (Sun 18° down), or null when it never is. */
  dark: number | null; dawn: number | null;
  moon: { lit: number; waxing: boolean; name: string; full: number };
  bodies: TonightBody[];
  eclipses: ComingEclipse[];
}

const DAY = 86_400_000;
const PLANETS = [A.Body.Moon, A.Body.Mercury, A.Body.Venus, A.Body.Mars, A.Body.Jupiter, A.Body.Saturn];
const ms = (t: A.AstroTime | null): number | null => (t ? t.date.getTime() : null);

export function altitude(body: A.Body, o: A.Observer, at: number): number {
  const t = new Date(at), e = A.Equator(body, t, o, true, true);
  return A.Horizon(t, o, e.ra, e.dec, 'normal').altitude;
}

export function moonName(phaseDeg: number, lit: number): string {
  if (lit > 0.985) return 'Full Moon';
  if (lit < 0.015) return 'New Moon';
  const waxing = phaseDeg < 180;
  if (Math.abs(lit - 0.5) < 0.04) return waxing ? 'First quarter' : 'Last quarter';
  return `${waxing ? 'Waxing' : 'Waning'} ${lit > 0.5 ? 'gibbous' : 'crescent'}`;
}

function spans(body: A.Body, o: A.Observer, start: number, end: number): TonightBody {
  const up: UpSpan[] = [];
  let rise: number | null = null, set: number | null = null, at = start;
  // Which comes first, the next setting or the next rising, says whether it is up now; that avoids a separate rule for the horizon.
  let nextSet = ms(A.SearchRiseSet(body, o, -1, new Date(at), 2)), nextRise = ms(A.SearchRiseSet(body, o, 1, new Date(at), 2));
  let isUp = nextSet !== null && nextRise !== null ? nextSet < nextRise : altitude(body, o, at) > 0;
  for (let i = 0; i < 6 && at < end; i++) {
    const next = isUp ? nextSet : nextRise, stop = next === null || next > end ? end : next;
    if (isUp) up.push({ start: at, end: stop });
    if (stop === end) break;
    if (isUp) set ??= stop; else rise ??= stop;
    at = stop;
    isUp = !isUp;
    // Start a minute on, so the event just used is not found again.
    const from = new Date(at + 60_000);
    if (isUp) nextSet = ms(A.SearchRiseSet(body, o, -1, from, 2)); else nextRise = ms(A.SearchRiseSet(body, o, 1, from, 2));
  }
  return { name: body, up, rise, set };
}

/** The next eclipses anywhere, with the next of each kind seen from here. Penumbral ones are left out: they are hardly visible. */
export function comingEclipses(o: A.Observer, now: number): ComingEclipse[] {
  const out: ComingEclipse[] = [];
  let s = A.SearchGlobalSolarEclipse(new Date(now));
  for (let i = 0; i < 2; i++) {
    out.push({ type: 'solar', kind: s.kind, peak: s.peak.date.getTime(), here: false, lat: s.latitude ?? null, lon: s.longitude ?? null, covered: s.obscuration ?? 0 });
    s = A.NextGlobalSolarEclipse(s.peak);
  }
  const local = (() => {
    let l = A.SearchLocalSolarEclipse(new Date(now), o);
    for (let i = 0; i < 20 && l.peak.altitude <= 0; i++) l = A.NextLocalSolarEclipse(l.peak.time, o);
    return l.peak.altitude > 0 ? l : null;
  })();
  if (local) {
    const peak = local.peak.time.date.getTime(), same = out.find((e) => Math.abs(e.peak - peak) < DAY / 2);
    if (same) same.here = true;
    else out.push({ type: 'solar', kind: local.kind, peak, here: true, lat: null, lon: null, covered: local.obscuration });
  }
  let l = A.SearchLunarEclipse(new Date(now)), first = true;
  for (let i = 0; i < 30; i++) {
    if (l.kind !== A.EclipseKind.Penumbral) {
      const peak = l.peak.date.getTime(), here = altitude(A.Body.Moon, o, peak) > 0;
      if (first || here) out.push({ type: 'lunar', kind: l.kind, peak, here, lat: null, lon: null, covered: l.obscuration });
      first = false;
      if (here) break;
    }
    l = A.NextLunarEclipse(l.peak);
  }
  return out.sort((a, b) => a.peak - b.peak);
}

export function tonightAt(latDeg: number, lonDeg: number, now: number): Tonight {
  const o = new A.Observer(latDeg, lonDeg, 0), sun = A.Body.Sun, t = new Date(now);
  const nextSet = ms(A.SearchRiseSet(sun, o, -1, t, 1.5)), nextRise = ms(A.SearchRiseSet(sun, o, 1, t, 1.5));
  let start = now, end = now + DAY, usual = false;
  if (nextSet !== null && nextRise !== null) {
    if (nextRise < nextSet) {
      // It is night already: go back to the sunset it began with.
      const before = ms(A.SearchRiseSet(sun, o, -1, t, -1.5));
      if (before !== null) { start = before; end = nextRise; usual = true; }
    } else {
      const after = ms(A.SearchRiseSet(sun, o, 1, new Date(nextSet), 1.5));
      if (after !== null) { start = nextSet; end = after; usual = true; }
    }
  }
  const inside = (x: number | null): number | null => (x !== null && x < end ? x : null);
  const dark = inside(ms(A.SearchAltitude(sun, o, -1, new Date(start), 1, -18)));
  const dawn = dark === null ? null : inside(ms(A.SearchAltitude(sun, o, 1, new Date(dark), 1, -18)));
  const at = new Date(Math.max(now, start)), lit = A.Illumination(A.Body.Moon, at).phase_fraction, phase = A.MoonPhase(at);
  return {
    usual, start, end, dark, dawn,
    moon: { lit, waxing: phase < 180, name: moonName(phase, lit), full: A.SearchMoonPhase(180, t, 40)!.date.getTime() },
    bodies: PLANETS.map((b) => spans(b, o, start, end)),
    eclipses: comingEclipses(o, now),
  };
}
