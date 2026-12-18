/** Rendering quality: how it is chosen for a device, and when it steps down by itself. */
export type Quality = 'low' | 'medium' | 'high';

export const QUALITY = {
  low: { dpr: 1, samples: 0, bloom: false },
  medium: { dpr: 1.5, samples: 2, bloom: true },
  // Two samples, not four: at two device pixels per point the edges look the same, and the multisampled buffer is the largest thing the page allocates.
  high: { dpr: 2, samples: 2, bloom: true },
} as const;

export interface Device {
  /** Screen size in CSS pixels. */
  width: number; height: number;
  /** The main pointer is a finger. */
  coarse: boolean;
  /** Processor threads and memory in GB, where the browser reports them. */
  cores?: number; memoryGb?: number;
}

/** The media query that switches the page to its phone layout (kept in step with styles.css). */
export const PHONE_QUERY = '(max-width: 768px), (max-height: 500px) and (pointer: coarse)';

/**
 * Starting quality for a device. Phones start on low: their screens pack three pixels into one, and drawing
 * all of them costs more than a phone's graphics chip can give at 60 frames a second.
 */
export function chooseQuality(d: Device): Quality {
  if (d.coarse && Math.min(d.width, d.height) < 768) return 'low';
  if (d.coarse || (d.cores !== undefined && d.cores <= 4) || (d.memoryGb !== undefined && d.memoryGb <= 4)) return 'medium';
  return 'high';
}

/** Seconds of slow drawing in a row before the quality steps down. */
export const SLOW_SECONDS = 6;
/** Below this many frames a second, a second counts as slow. */
export const SLOW_FPS = 28;

/** Quality after `slow` slow seconds in a row. A quality the visitor picked themselves is never changed. */
export function afterSlowSeconds(q: Quality, slow: number, chosen: boolean): Quality {
  if (chosen || slow < SLOW_SECONDS) return q;
  return q === 'high' ? 'medium' : 'low';
}

const KEY = 'cosmic-sightlines.quality';

export function savedQuality(): Quality | null {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === 'low' || v === 'medium' || v === 'high' ? v : null;
  } catch { return null; }
}

export function saveQuality(q: Quality): void {
  try { window.localStorage.setItem(KEY, q); } catch { /* private browsing: the choice lasts for this visit only */ }
}

/** Hands the choice back to the device: the saved quality is dropped. */
export function forgetQuality(): void {
  try { window.localStorage.removeItem(KEY); } catch { /* nothing was kept */ }
}

export function thisDevice(): Device {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    width: window.screen?.width ?? window.innerWidth, height: window.screen?.height ?? window.innerHeight,
    coarse: typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches,
    cores: nav.hardwareConcurrency, memoryGb: nav.deviceMemory,
  };
}

export function isPhone(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches;
}
