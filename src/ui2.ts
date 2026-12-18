/**
 * The site's layout since 2026-12-17. The one before it is still there at `?ui=1`.
 * It changes where the controls sit and what starts open; nothing in the simulation itself.
 */
import { create } from 'zustand';

export const UI2 = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('ui') !== '1';

/** Whether the picture tray is open. In the redesign the pictures wait behind a button. */
/** `left` is which of the two left-hand panels is showing: places to go, or what is drawn. */
export const useUi2 = create<{ pictures: boolean; left: 'explore' | 'layers' }>(() => ({ pictures: false, left: 'explore' }));
