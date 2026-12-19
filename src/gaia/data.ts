/** The Gaia DR4 star file in the page: fetched the first time its layer is switched on, never before. */
import { create } from 'zustand';
import { readGaia, type GaiaTable } from './catalog';

export const GAIA_FILE = '/data/gaia/dr4-100pc.bin';

interface GaiaState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  table: GaiaTable | null;
  error: string | null;
  /** Star under the pointer (index into the table) and where the pointer is, in page pixels. */
  hover: { index: number; x: number; y: number } | null;
  /** Star whose details are open. */
  selected: number | null;
}

export const useGaia = create<GaiaState>(() => ({ status: 'idle', table: null, error: null, hover: null, selected: null }));

export async function loadGaia(): Promise<void> {
  if (useGaia.getState().status !== 'idle') return;
  useGaia.setState({ status: 'loading' });
  try {
    const r = await fetch(GAIA_FILE);
    if (!r.ok) throw new Error(`${GAIA_FILE}: HTTP ${r.status} (run pipeline/regenerate.sh)`);
    useGaia.setState({ status: 'ready', table: readGaia(await r.arrayBuffer()) });
  } catch (e) {
    useGaia.setState({ status: 'error', error: (e as Error).message });
  }
}
