/**
 * Kiosk mode: `?kiosk=1` runs every tour in turn with the controls hidden, for an unattended screen.
 * Touching the screen pauses the tours so the visitor can explore; after a quiet spell the view is put
 * back and the tours carry on. `idle=<seconds>` sets the quiet spell (default 60).
 */
import { dateToTt } from './core/time';
import { exitLook, resetView, setTime } from './engine';
import { selectImage } from './images/actions';
import { useApp } from './state/store';
import { endTour, loopTours as allTours, showTourStep, type Tour } from './tours';

export interface KioskOptions { on: boolean; idleSeconds: number }
export function kioskOptions(search: string): KioskOptions {
  const q = new URLSearchParams(search);
  const idle = Number(q.get('idle'));
  return { on: q.get('kiosk') === '1', idleSeconds: Number.isFinite(idle) && idle >= 5 ? Math.min(idle, 3600) : 60 };
}
export const KIOSK: KioskOptions = typeof window !== 'undefined' ? kioskOptions(window.location.search) : { on: false, idleSeconds: 60 };

/** Seconds a step stays up: time for a slow reader to finish the text, and at least as long as the step's own animation plus a breath. */
export function dwellSeconds(text: string, animationSeconds = 0): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(12, Math.min(45, 6 + words / 2.5), animationSeconds + 3);
}

export interface Stop { tour: number; step: number }
/** The stop after this one: the next step, else the first step of the next tour, round to the first tour again. */
export function nextStop(tours: Pick<Tour, 'steps'>[], at: Stop | null): Stop | null {
  if (!tours.length) return null;
  if (!at || at.tour >= tours.length) return { tour: 0, step: 0 };
  if (at.step + 1 < tours[at.tour].steps.length) return { tour: at.tour, step: at.step + 1 };
  return { tour: (at.tour + 1) % tours.length, step: 0 };
}
/** Where to pick up after a visitor has been exploring: the start of the next tour. */
export const afterVisitor = (tours: Pick<Tour, 'steps'>[], at: Stop | null): Stop | null => (tours.length ? { tour: at ? (at.tour + 1) % tours.length : 0, step: 0 } : null);

/** Start the unattended run. Returns a function that stops it. */
export function runKiosk(opts: KioskOptions, wait = 4000): () => void {
  let at: Stop | null = null, timer = 0, idleTimer = 0, stopped = false;
  const set = (paused: boolean, dwell = 0) => useApp.getState().set({ kiosk: { paused, dwell, since: performance.now() } });

  const show = (stop: Stop | null): void => {
    if (stopped || !stop) return;
    const tours = allTours(), tour = tours[stop.tour];
    if (!tour) { at = null; timer = window.setTimeout(() => show(nextStop(allTours(), null)), 2000); return; }
    at = stop;
    if (stop.step === 0) {
      // Each tour starts from the opening view at the present moment, so one tour's camera and clock do not leak into the next.
      endTour(); exitLook(); selectImage(null); resetView(); setTime(dateToTt(new Date()));
      useApp.getState().set({ playing: true, pin: null });
    }
    showTourStep(tour, stop.step);
    const step = tour.steps[stop.step], dwell = dwellSeconds(step.text(), step.seconds);
    set(false, dwell);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => show(nextStop(allTours(), at)), dwell * 1000);
  };

  const visitor = (): void => {
    if (stopped) return;
    window.clearTimeout(timer);
    if (!useApp.getState().kiosk?.paused) set(true);
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => { endTour(); show(afterVisitor(allTours(), at)); }, opts.idleSeconds * 1000);
  };
  const events = ['pointerdown', 'wheel', 'keydown', 'touchstart'] as const;
  for (const e of events) window.addEventListener(e, visitor, { passive: true, capture: true });
  // The first tour waits a moment for the opening data to arrive.
  timer = window.setTimeout(() => show(nextStop(allTours(), null)), wait);
  return () => {
    stopped = true;
    window.clearTimeout(timer); window.clearTimeout(idleTimer);
    for (const e of events) window.removeEventListener(e, visitor, { capture: true });
    useApp.getState().set({ kiosk: null });
  };
}
