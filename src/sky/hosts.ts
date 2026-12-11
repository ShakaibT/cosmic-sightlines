/** Stars known to have planets (NASA Exoplanet Archive), loaded after start-up. See scripts/fetch-exoplanets.mjs. */
import { create } from 'zustand';

/** [name, x, y, z in parsecs (ICRS axes, from the Sun), confirmed planets, 1 if placed on a star of the catalogue]. */
export type PlanetHost = [string, number, number, number, number, number];
export interface HostMeta { fetchedUtc: string; planets: number; count: number; onCatalogueStars: number; withoutDistance: number }

interface HostData { hosts: PlanetHost[]; meta: HostMeta | null }
export const useHosts = create<HostData>(() => ({ hosts: [], meta: null }));

/** How many of the nearest hosts are named on screen. */
export const NAMED_HOSTS = 24;
export const hostDistancePc = (h: PlanetHost): number => Math.hypot(h[1], h[2], h[3]);
export const planetCount = (n: number): string => (n === 1 ? '1 planet' : `${n} planets`);

export async function loadHosts(): Promise<void> {
  try {
    const r = await fetch('/data/sky/planethosts.json');
    if (!r.ok) return;
    const file = (await r.json()) as HostMeta & { hosts: PlanetHost[] };
    const { hosts, ...meta } = file;
    useHosts.setState({ hosts, meta });
  } catch { /* the layer stays empty */ }
}
