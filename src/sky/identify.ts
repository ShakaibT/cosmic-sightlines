/** The identify-and-measure tool's state, and the one place the app asks SIMBAD what is at a spot on the sky. */
import { create } from 'zustand';
import { DEG, type Vec3 } from '../core/vec';
import { engine, enterLook } from '../engine';
import { identifyRadiusDeg, parseSimbad, simbadQuery, vecToRaDec, type SkyObject } from './measure';

/** SIMBAD at CDS in Strasbourg, then its mirror at the Center for Astrophysics, which may be some weeks behind. */
export const SIMBAD_HOSTS = ['https://simbad.cds.unistra.fr', 'https://simbad.cfa.harvard.edu'] as const;

interface MeasureState {
  on: boolean;
  mode: 'identify' | 'ruler';
  /** Direction under the mouse, when there is one. */
  cursor: Vec3 | null;
  /** Where the last identify click landed, and how wide a circle was searched. */
  at: Vec3 | null;
  radiusDeg: number;
  status: 'idle' | 'loading' | 'done' | 'empty' | 'error';
  hits: SkyObject[];
  /** Which server answered. */
  source: string | null;
  /** The ruler's two ends. */
  a: Vec3 | null;
  b: Vec3 | null;
}

export const useMeasure = create<MeasureState>(() => ({ on: false, mode: 'identify', cursor: null, at: null, radiusDeg: 0, status: 'idle', hits: [], source: null, a: null, b: null }));

let inFlight: AbortController | null = null;
/** The server that last answered, tried first from then on. */
let preferred = 0;

/** Ask SIMBAD what lies within a small circle. Only one question is out at a time: a new click drops the old one. */
export async function identifyAt(dir: Vec3): Promise<void> {
  inFlight?.abort();
  const mine = (inFlight = new AbortController());
  const radiusDeg = identifyRadiusDeg(engine.view.fovRad, engine.view.heightPx);
  useMeasure.setState({ at: dir, radiusDeg, status: 'loading', hits: [], source: null });
  const { ra, dec } = vecToRaDec(dir);
  const q = new URLSearchParams({ request: 'doQuery', lang: 'adql', format: 'json', query: simbadQuery(ra / DEG, dec / DEG, radiusDeg) });
  for (let k = 0; k < SIMBAD_HOSTS.length; k++) {
    const host = SIMBAD_HOSTS[(preferred + k) % SIMBAD_HOSTS.length];
    // Each server gets its own 15 seconds; a newer click stops whichever is being asked.
    const attempt = new AbortController();
    const stop = () => attempt.abort();
    mine.signal.addEventListener('abort', stop);
    const timer = setTimeout(stop, 15_000);
    try {
      const res = await fetch(`${host}/simbad/sim-tap/sync?${q}`, { signal: attempt.signal, referrerPolicy: 'no-referrer' });
      if (!res.ok) throw new Error(String(res.status));
      const hits = parseSimbad(await res.json());
      if (inFlight !== mine) return;
      preferred = (preferred + k) % SIMBAD_HOSTS.length;
      useMeasure.setState({ status: hits.length ? 'done' : 'empty', hits, source: host });
      return;
    } catch {
      // A newer click took over: say nothing. Otherwise try the next server.
      if (inFlight !== mine) return;
    } finally {
      clearTimeout(timer);
      mine.signal.removeEventListener('abort', stop);
    }
  }
  if (inFlight === mine) useMeasure.setState({ status: 'error' });
}

/** A click on the sky while the tool is on. */
export function measureClick(dir: Vec3): void {
  const m = useMeasure.getState();
  if (!m.on) return;
  if (m.mode === 'identify') void identifyAt(dir);
  else if (!m.a || m.b) useMeasure.setState({ a: dir, b: null });
  else useMeasure.setState({ b: dir });
}

/** Turn the tool on or off. It works on the sky, so from an outside view it first looks out from Earth the way the camera was facing. */
export function setMeasure(on: boolean): void {
  if (on && engine.cam.mode !== 'look') {
    const d = engine.camDir;
    enterLook('earth', [-d[0], -d[1], -d[2]], 60);
  }
  if (!on) { inFlight?.abort(); inFlight = null; }
  useMeasure.setState(on ? { on } : { on, cursor: null, at: null, hits: [], status: 'idle', a: null, b: null });
}
