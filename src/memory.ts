/**
 * How much graphics memory the page lets itself use. Every map, tile and frame buffer lives on the graphics
 * card, and a browser tab that takes too much is closed and reloaded (on phones and tablets, at well under
 * two gigabytes). So each kind of picture has a ceiling, and the ceilings are lower on touch devices and on
 * computers that report little memory.
 */
import { allowed, DETAIL, type MemoryLevel } from './detail';
import { thisDevice, type Device } from './quality';

export interface MemoryBudget {
  /** A phone, tablet or small computer. */
  constrained: boolean;
  /** Widest map of a planet or moon, in pixels. Wider files are swapped for their 4096-pixel copy. */
  maxTexture: number;
  /** Width of the Milky Way panorama on the graphics card. */
  skyWidth: number;
  /** Pixels of full-size planet and moon maps kept at once; the ones looked at longest ago go back to their small copy. */
  sharpPixels: number;
  /** Map tiles of Earth kept. */
  earthTiles: number;
  /** Tiles of telescope pictures kept, over all pictures together. */
  imageTiles: number;
  /** Tiles of an all-sky survey kept. */
  surveyTiles: number;
  /** Tiles the full-screen picture viewer keeps. */
  viewerTiles: number;
  /** Most pixels the 3D view is drawn with; larger windows are drawn a little less densely. */
  maxPixels: number;
}

const ROOMY: MemoryBudget = { constrained: false, maxTexture: 8192, skyWidth: 8192, sharpPixels: 80e6, earthTiles: 280, imageTiles: 260, surveyTiles: 150, viewerTiles: 220, maxPixels: 8e6 };
const TIGHT: MemoryBudget = { constrained: true, maxTexture: 4096, skyWidth: 4096, sharpPixels: 20e6, earthTiles: 170, imageTiles: 140, surveyTiles: 70, viewerTiles: 100, maxPixels: 3e6 };

/** For a visitor who asked for the least: half of what a phone is given. */
const SMALL: MemoryBudget = { constrained: true, maxTexture: 4096, skyWidth: 4096, sharpPixels: 10e6, earthTiles: 90, imageTiles: 80, surveyTiles: 40, viewerTiles: 60, maxPixels: 2e6 };
/** For a visitor who asked for the most, on a computer that is not short of memory: about twice the usual. */
const LARGEST: MemoryBudget = { constrained: false, maxTexture: 8192, skyWidth: 8192, sharpPixels: 200e6, earthTiles: 600, imageTiles: 560, surveyTiles: 320, viewerTiles: 480, maxPixels: 16e6 };
const BY_LEVEL: Record<MemoryLevel, MemoryBudget> = { small: SMALL, medium: TIGHT, large: ROOMY, largest: LARGEST };

const short = (d: Device): boolean => d.coarse || (d.memoryGb !== undefined && d.memoryGb <= 4);

/** The ceilings for a device, and for what its visitor chose in Settings; a small device is never given more than its own. */
export function budgetFor(d: Device, level?: MemoryLevel | null): MemoryBudget {
  if (level) return BY_LEVEL[allowed(level, short(d))];
  return short(d) ? TIGHT : ROOMY;
}

export const MEMORY: MemoryBudget = typeof window === 'undefined' ? ROOMY : budgetFor(thisDevice(), DETAIL?.memory);

/** The pixel density to draw at: the quality's own, lowered where the window is so large that it would pass the pixel ceiling. */
export function cappedDpr(dpr: number, cssWidth: number, cssHeight: number, maxPixels = MEMORY.maxPixels): number {
  return Math.max(1, Math.min(dpr, Math.sqrt(maxPixels / Math.max(1, cssWidth * cssHeight))));
}
