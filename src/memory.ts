/**
 * How much graphics memory the page lets itself use. Every map, tile and frame buffer lives on the graphics
 * card, and a browser tab that takes too much is closed and reloaded (on phones and tablets, at well under
 * two gigabytes). So each kind of picture has a ceiling, and the ceilings are lower on touch devices and on
 * computers that report little memory.
 */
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

export function budgetFor(d: Device): MemoryBudget {
  return d.coarse || (d.memoryGb !== undefined && d.memoryGb <= 4) ? TIGHT : ROOMY;
}

export const MEMORY: MemoryBudget = typeof window === 'undefined' ? ROOMY : budgetFor(thisDevice());

/** The pixel density to draw at: the quality's own, lowered where the window is so large that it would pass the pixel ceiling. */
export function cappedDpr(dpr: number, cssWidth: number, cssHeight: number, maxPixels = MEMORY.maxPixels): number {
  return Math.max(1, Math.min(dpr, Math.sqrt(maxPixels / Math.max(1, cssWidth * cssHeight))));
}
