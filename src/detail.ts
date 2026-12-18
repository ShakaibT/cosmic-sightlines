/**
 * How much the page downloads and keeps: one choice in Settings, with presets from a data saver to the
 * most a strong computer can hold. Three things follow from it: how much graphics memory pictures may
 * take (`memory.ts`), how many files are fetched at once, and whether full-size maps are fetched ahead
 * of need. Picture quality (how finely the view is drawn) is its own setting and changes at once; these
 * are read when the page starts, so a change here takes a reload.
 */
export type MemoryLevel = 'small' | 'medium' | 'large' | 'largest';

export interface Detail {
  /** Ceiling on pictures kept on the graphics card. */
  memory: MemoryLevel;
  /** Files of one kind fetched at the same time. Fewer is gentler on a slow or shared connection. */
  parallel: number;
  /** Fetch every planet's and moon's full-size map in the background, before it is visited. */
  ahead: boolean;
  /** Skip what is only a refinement: the faintest stars, the larger opening maps. */
  saver: boolean;
}

export type PresetId = 'saver' | 'balanced' | 'high' | 'max';

export const PRESETS: Record<PresetId, Detail & { label: string; note: string; quality: 'low' | 'medium' | 'high' }> = {
  saver: { label: 'Data saver', note: 'Smallest downloads and least memory. For a phone plan, a slow connection or an old computer.', quality: 'low', memory: 'small', parallel: 3, ahead: false, saver: true },
  balanced: { label: 'Balanced', note: 'Sharp where you look, modest everywhere else. Right for most laptops and tablets.', quality: 'medium', memory: 'medium', parallel: 8, ahead: false, saver: false },
  high: { label: 'High detail', note: 'Full-size maps and more of each picture kept ready. For a recent computer on a good connection.', quality: 'high', memory: 'large', parallel: 10, ahead: false, saver: false },
  max: { label: 'Everything', note: 'Fetches every full-size map ahead of time and keeps the most. Several hundred megabytes; for a desktop with a strong graphics card.', quality: 'high', memory: 'largest', parallel: 16, ahead: true, saver: false },
};

export const MEMORY_LEVELS: Record<MemoryLevel, string> = { small: 'Small', medium: 'Medium', large: 'Large', largest: 'Largest' };
export const PARALLEL_CHOICES = [2, 3, 6, 8, 10, 16] as const;

const KEY = 'cosmic-sightlines.detail';

/** What the visitor chose, or null where the device decides (the default). */
export function savedDetail(): Detail | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<Detail> | null;
    if (!v || !(v.memory! in MEMORY_LEVELS)) return null;
    const parallel = Math.max(1, Math.min(16, Math.round(Number(v.parallel) || 8)));
    return { memory: v.memory!, parallel, ahead: !!v.ahead, saver: !!v.saver };
  } catch { return null; }
}

export function saveDetail(d: Detail | null): void {
  try {
    if (d) window.localStorage.setItem(KEY, JSON.stringify(d));
    else window.localStorage.removeItem(KEY);
  } catch { /* private browsing: nothing is kept */ }
}

/** A touch device, or one that reports little memory, is never given the two larger ceilings: its browser would close the page. */
export function allowed(level: MemoryLevel, constrained: boolean): MemoryLevel {
  return constrained && (level === 'large' || level === 'largest') ? 'medium' : level;
}

/** Which preset a set of choices is, if any. */
export function presetOf(d: Detail | null, quality: string): PresetId | null {
  if (!d) return null;
  return (Object.keys(PRESETS) as PresetId[]).find((k) => { const p = PRESETS[k]; return p.memory === d.memory && p.parallel === d.parallel && p.ahead === d.ahead && p.saver === d.saver && p.quality === quality; }) ?? null;
}

/** The choices in force for this visit, read once as the page starts. */
export const DETAIL: Detail | null = typeof window === 'undefined' ? null : savedDetail();
/** Files of one kind fetched at once: the visitor's figure, or each loader's own. */
export const parallelOr = (own: number): number => DETAIL?.parallel ?? own;
