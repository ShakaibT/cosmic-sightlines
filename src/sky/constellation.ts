/** Which constellation a direction on the sky is in, near enough: the one whose figure has the nearest corner. */
import type { Vec3 } from '../core/vec';
import { useSky } from './data';

export function constellationOf(dir: Vec3): string | null {
  let best: { name: string; cos: number } | null = null;
  for (const c of useSky.getState().constellations) {
    for (const line of c.lines) for (const p of line) {
      const ra = (p[0] * Math.PI) / 180, dec = (p[1] * Math.PI) / 180;
      const cos = Math.cos(dec) * Math.cos(ra) * dir[0] + Math.cos(dec) * Math.sin(ra) * dir[1] + Math.sin(dec) * dir[2];
      if (!best || cos > best.cos) best = { name: c.name, cos };
    }
  }
  return best?.name ?? null;
}
