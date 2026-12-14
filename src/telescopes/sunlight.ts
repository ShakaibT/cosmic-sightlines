/**
 * Sunlight on a spacecraft: how much of the Sun shows from where it is, with Earth and the Moon as the bodies
 * that can be in the way, and when a low satellite next crosses the edge of Earth's shadow.
 * SIMPLIFIED: spherical Earth with no air (the real edge of the shadow is softened and reddened by the atmosphere).
 */
import { R_EARTH_EQ_KM, R_MOON_KM, R_SUN_KM } from '../core/constants';
import type { Vec3 } from '../core/vec';
import { engine } from '../engine';
import { BODY_BY_ID } from '../ephem/system';
import { sunShowing, sunShowingPast } from '../sky/eclipses';

/** Share of the Sun's disc showing from a spacecraft now, 0 to 1. Craft that do not circle Earth are always in sunlight here. */
export function craftSunlight(id: string): number {
  if (BODY_BY_ID.get(id)?.parent !== 'earth') return 1;
  const g = engine.system.graph;
  return sunShowingPast([0, 0, 0], { pos: g.relative('sun', id), radiusKm: R_SUN_KM }, [
    { pos: g.relative('earth', id), radiusKm: R_EARTH_EQ_KM },
    { pos: g.relative('moon', id), radiusKm: R_MOON_KM },
  ]);
}

/**
 * For a satellite on a low orbit: whether it is in Earth's shadow, and the minutes until it next goes in or comes
 * out, looking up to two hours ahead (null if it does not change in that time, or its position is not known).
 * The Sun is held where it is now, which moves the answer by well under a second.
 */
export function nextShadowChange(id: string, tt = engine.tt): { dark: boolean; minutes: number | null } | null {
  const sys = engine.system;
  const sunFromEarth = sys.graph.relative('sun', 'earth');
  const showing = (t: number): number | null => {
    const p = sys.craftPosition(id, t);
    return p ? sunShowing(p, { pos: sunFromEarth, radiusKm: R_SUN_KM }, { pos: [0, 0, 0] as Vec3, radiusKm: R_EARTH_EQ_KM }) : null;
  };
  const now = showing(tt);
  if (now === null) return null;
  const dark = now < 0.5, step = 20 / 86_400;
  for (let t = tt + step; t < tt + 2 / 24; t += step) {
    const s = showing(t);
    if (s === null) break;
    if (s < 0.5 !== dark) {
      // Close in on the moment half the Sun shows.
      let lo = t - step, hi = t;
      for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2; if ((showing(mid) ?? now) < 0.5 === dark) lo = mid; else hi = mid; }
      return { dark, minutes: ((lo + hi) / 2 - tt) * 1440 };
    }
  }
  return { dark, minutes: null };
}
