/** Sky catalogs loaded at start-up: stars (Gaia DR3 and HYG v4.4) and constellations (d3-celestial). */
import { DETAIL } from '../detail';
import { create } from 'zustand';
import { readStars, type StarTable } from './starMotion';

export interface NamedStar { name: string; ra: number; dec: number; mag: number; distPc: number | null; con: string; bf: string }
export interface Constellation { id: string; name: string; rank: number; label: [number, number]; lines: [number, number][][] }

interface SkyData {
  /** The stars, brightest first: those to magnitude 8 at start-up, the fainter ones once they arrive. */
  stars: StarTable | null;
  /** How many stars the two files hold together, and what is known about them (from stars.json). */
  starCount: number;
  starsWithoutDistance: number;
  starsWithRadialVelocity: number;
  starMagLimit: number;
  namedStars: NamedStar[];
  constellations: Constellation[];
  error: string | null;
}

export const useSky = create<SkyData>(() => ({ stars: null, starCount: 0, starsWithoutDistance: 0, starsWithRadialVelocity: 0, starMagLimit: 8, namedStars: [], constellations: [], error: null }));

export async function loadSkyData(): Promise<void> {
  const get = async (path: string) => {
    const r = await fetch(path);
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status} (run "npm run build:assets")`);
    return r;
  };
  try {
    const [meta, bin, cons] = await Promise.all([
      get('/data/sky/stars.json').then((r) => r.json()),
      get('/data/sky/stars.bin').then((r) => r.arrayBuffer()),
      get('/data/sky/constellations.json').then((r) => r.json()),
    ]);
    useSky.setState({
      stars: readStars(bin), starCount: meta.count + (meta.faintCount ?? 0), starsWithoutDistance: meta.withoutDistance,
      starsWithRadialVelocity: meta.withRadialVelocity ?? 0, starMagLimit: meta.magLimit,
      namedStars: meta.named, constellations: cons.constellations,
    });
    // The fainter stars are too dim to show until the view is zoomed in, so they follow at low priority,
    // and not at all for a visitor who has asked their browser to save data.
    const saveData = !!DETAIL?.saver || !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    if (meta.faintCount && !saveData) {
      void fetch('/data/sky/stars-faint.bin', { priority: 'low' } as RequestInit)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((faint) => useSky.setState({ stars: readStars(bin, faint) }))
        .catch(() => { /* the bright stars are already showing */ });
    }
  } catch (e) {
    useSky.setState({ error: (e as Error).message });
  }
}
