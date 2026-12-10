/** Galaxy data for the outer tiers: the Local Group catalogue and the 2MRS galaxy map. */
import { create } from 'zustand';
import { KPC_KM } from '../core/constants';
import { m31ApproachKpc } from '../core/galactic';
import { raDecToVec } from '../core/frames';
import { DEG, type Vec3 } from '../core/vec';
import { SUN_FROM_GALCENTER_KM } from '../ephem/system';

export interface LocalGalaxy {
  name: string; label: string; distKpc: number; absMagV: number | null;
  /** Position today relative to the Galactic centre, kpc, ICRS axes. */
  pos: Vec3;
  /** Travels with Andromeda in the schematic approach. */
  withM31: boolean;
}
interface GalaxyState {
  local: LocalGalaxy[];
  localSource: string;
  /** Unit vector from Andromeda toward the Milky Way and their separation today, kpc. */
  m31: { toward: Vec3; separationKpc: number } | null;
  /** 2MRS: x, y, z (Mpc, Sun-centred, ICRS axes), absolute K magnitude. */
  map: Float32Array | null;
  mapMeta: { count: number; source: string; droppedBelow500KmS: number } | null;
  error: string | null;
}
export const useGalaxies = create<GalaxyState>(() => ({ local: [], localSource: '', m31: null, map: null, mapMeta: null, error: null }));

/** "AndromedaXXI" -> "Andromeda XXI", "NGC205" -> "NGC 205", "SagittariusdSph" -> "Sagittarius dSph". */
export function prettyName(n: string): string {
  const m = /^(.*?)(dSph|dIrr)?$/.exec(n)!;
  const stem = m[1].replace(/\((\d)\)/, ' $1').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/, '$1 $2').replace(/\s+/g, ' ').trim();
  return m[2] ? `${stem} ${m[2]}` : stem;
}

const M31_GROUP_RADIUS_KPC = 300;

export async function loadGalaxies(): Promise<void> {
  try {
    const [lg, meta, bin] = await Promise.all([
      fetch('/data/sky/localgroup.json').then((r) => r.json()),
      fetch('/data/sky/galaxies.json').then((r) => r.json()),
      fetch('/data/sky/galaxies.bin').then((r) => r.arrayBuffer()),
    ]);
    const sun: Vec3 = [SUN_FROM_GALCENTER_KM[0] / KPC_KM, SUN_FROM_GALCENTER_KM[1] / KPC_KM, SUN_FROM_GALCENTER_KM[2] / KPC_KM];
    const local: LocalGalaxy[] = (lg.galaxies as { name: string; ra: number; dec: number; distKpc: number; absMagV: number | null }[]).map((g) => {
      const d = raDecToVec(g.ra * DEG, g.dec * DEG);
      return { name: g.name, label: prettyName(g.name), distKpc: g.distKpc, absMagV: g.absMagV, pos: [sun[0] + d[0] * g.distKpc, sun[1] + d[1] * g.distKpc, sun[2] + d[2] * g.distKpc], withM31: false };
    });
    const a = local.find((g) => g.name === 'Andromeda');
    let m31: GalaxyState['m31'] = null;
    if (a) {
      const sep = Math.hypot(...a.pos);
      m31 = { toward: [-a.pos[0] / sep, -a.pos[1] / sep, -a.pos[2] / sep], separationKpc: sep };
      for (const g of local) g.withM31 = Math.hypot(g.pos[0] - a.pos[0], g.pos[1] - a.pos[1], g.pos[2] - a.pos[2]) < M31_GROUP_RADIUS_KPC;
    }
    useGalaxies.setState({ local, localSource: lg.source, m31, map: new Float32Array(bin), mapMeta: { count: meta.count, source: meta.source, droppedBelow500KmS: meta.droppedBelow500KmS } });
  } catch (e) {
    useGalaxies.setState({ error: (e as Error).message });
  }
}

/** Where a Local Group galaxy is drawn at a simulation time (kpc from the Galactic centre). */
export function localGalaxyPosKpc(g: LocalGalaxy, ttDays: number): Vec3 {
  const { m31 } = useGalaxies.getState();
  if (!g.withM31 || !m31) return g.pos;
  const d = m31ApproachKpc(ttDays, m31.separationKpc);
  return [g.pos[0] + m31.toward[0] * d, g.pos[1] + m31.toward[1] * d, g.pos[2] + m31.toward[2] * d];
}
