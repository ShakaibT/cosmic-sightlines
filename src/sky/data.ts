/** Sky catalogues loaded at start-up: stars (HYG v4.4) and constellations (d3-celestial). */
import { create } from 'zustand';

export interface NamedStar { name: string; ra: number; dec: number; mag: number; distPc: number | null; con: string; bf: string }
export interface Constellation { id: string; name: string; rank: number; label: [number, number]; lines: [number, number][][] }

interface SkyData {
  /** 24-byte records, see scripts/build-assets.mjs. */
  starBuffer: ArrayBuffer | null;
  starCount: number;
  starsWithoutDistance: number;
  namedStars: NamedStar[];
  constellations: Constellation[];
  error: string | null;
}

export const useSky = create<SkyData>(() => ({ starBuffer: null, starCount: 0, starsWithoutDistance: 0, namedStars: [], constellations: [], error: null }));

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
      starBuffer: bin, starCount: meta.count, starsWithoutDistance: meta.withoutDistance,
      namedStars: meta.named, constellations: cons.constellations,
    });
  } catch (e) {
    useSky.setState({ error: (e as Error).message });
  }
}
