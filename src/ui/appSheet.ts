/** Which of the site's panels the iPhone and Mac apps have opened over the view, beyond what the site's own stores say. */
import { create } from 'zustand';
import { APP } from '../appMode';

const SCALE_KEY = 'cosmic-sightlines:app-scale';
const savedScale = (): boolean => { try { const v = window.localStorage.getItem(SCALE_KEY); return v ? v === 'on' : !window.matchMedia('(pointer: coarse)').matches; } catch { return false; } };

interface AppSheet {
  open: 'capture' | 'settings' | null;
  /** The panel about the planetary system or black hole in view. On the site it opens by itself; in the app it waits to be asked for. */
  facts: boolean;
  /** The scale bar (shown from the start on the Mac, which has the room), with what is known about the distance in view. */
  scale: boolean;
}
export const useAppSheet = create<AppSheet>(() => ({ open: null, facts: false, scale: APP && savedScale() }));
export function setScale(scale: boolean): void {
  useAppSheet.setState({ scale });
  try { window.localStorage.setItem(SCALE_KEY, scale ? 'on' : 'off'); } catch { /* kept for this visit only */ }
}
export const closeFacts = (): void => useAppSheet.setState({ facts: false });
