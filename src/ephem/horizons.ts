/**
 * Interpolator for spacecraft state vectors pre-fetched from JPL Horizons by
 * scripts/fetch-horizons.mjs. Each object is a small JSON header plus a Float64 binary of
 * rows [x, y, z, vx, vy, vz] (km, km/s; ICRF axes; relative to `center`), in uniform-step segments.
 * Cubic Hermite interpolation uses the velocities, so coarse steps stay accurate.
 */
import { SECONDS_PER_DAY } from '../core/constants';
import type { Vec3 } from '../core/vec';

export interface HorizonsSegment {
  /** TDB days since J2000 of the first row. */
  t0: number;
  stepDays: number;
  count: number;
  /** Index of the segment's first row in the binary. */
  offset: number;
}
export interface HorizonsMeta {
  key: string;
  horizonsId: string;
  name: string;
  /** The body the positions are relative to; it must be the node's parent in the scene graph. */
  center: string;
  fetchedUtc: string;
  trajectoryNote: string;
  source: string;
  segments: HorizonsSegment[];
}

export class HorizonsTrack {
  readonly start: number;
  readonly end: number;
  constructor(readonly meta: HorizonsMeta, private readonly rows: Float64Array) {
    const first = meta.segments[0];
    const last = meta.segments[meta.segments.length - 1];
    this.start = first.t0;
    this.end = last.t0 + last.stepDays * (last.count - 1);
  }

  covers(ttDays: number): boolean {
    return ttDays >= this.start && ttDays <= this.end;
  }

  /** Position in km relative to `meta.center`, or null outside the fetched span. */
  positionAt(ttDays: number): Vec3 | null {
    if (!this.covers(ttDays)) return null;
    let seg = this.meta.segments[0];
    for (const s of this.meta.segments) if (ttDays >= s.t0) seg = s;
    const u = (ttDays - seg.t0) / seg.stepDays;
    const i = Math.min(Math.floor(u), seg.count - 2);
    const f = u - i;
    const a = (seg.offset + i) * 6, b = a + 6;
    const h = seg.stepDays * SECONDS_PER_DAY;
    const f2 = f * f, f3 = f2 * f;
    const h00 = 2 * f3 - 3 * f2 + 1, h10 = f3 - 2 * f2 + f, h01 = -2 * f3 + 3 * f2, h11 = f3 - f2;
    const r = this.rows;
    return [
      h00 * r[a] + h10 * h * r[a + 3] + h01 * r[b] + h11 * h * r[b + 3],
      h00 * r[a + 1] + h10 * h * r[a + 4] + h01 * r[b + 1] + h11 * h * r[b + 4],
      h00 * r[a + 2] + h10 * h * r[a + 5] + h01 * r[b + 2] + h11 * h * r[b + 5],
    ];
  }
}

/** Browser loader. */
export async function loadHorizonsTrack(key: string, base = '/data/ephem'): Promise<HorizonsTrack> {
  const [meta, buf] = await Promise.all([
    fetch(`${base}/${key}.json`).then((r) => {
      if (!r.ok) throw new Error(`ephemeris header ${key}: HTTP ${r.status}`);
      return r.json() as Promise<HorizonsMeta>;
    }),
    // Megabytes of trajectory: asked for at low priority, so they do not hold up the opening view's pictures on a slow connection.
    fetch(`${base}/${key}.bin`, { priority: 'low' } as RequestInit).then((r) => {
      if (!r.ok) throw new Error(`ephemeris data ${key}: HTTP ${r.status}`);
      return r.arrayBuffer();
    }),
  ]);
  return new HorizonsTrack(meta, new Float64Array(buf));
}
