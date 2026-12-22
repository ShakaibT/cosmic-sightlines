/** Small tools the guided tours share: the clock, per-frame camera moves, and distances said in words. */
import { formatDuration, lightSeconds } from './core/cosmology';
import { formatInstant } from './core/time';
import { engine } from './engine';
import { nearestRateIndex, useApp, type LayerKey } from './state/store';

/** Run the clock at a rate (simulated seconds per second), optionally stopping at a time; null pauses it. */
export const clock = (rate: number | null, until: number | null = null): void => {
  const app = useApp.getState();
  engine.stopAt = until;
  if (rate === null) app.set({ playing: false });
  else { app.setRateIndex(nearestRateIndex(rate)); app.set({ playing: true, direction: 1 }); }
};
/** Per-frame camera moves for the step on screen. */
export const animate = (...moves: ((dt: number) => void)[]): void => { engine.tourTick = (dt) => { for (const m of moves) m(dt); }; };
/** Turn slowly round the thing in focus, so a scene with nothing else moving still has depth. */
export const drift = (radPerSec = 0.03) => (dt: number): void => { if (engine.cam.mode === 'orbit' && !engine.cam.lookTarget) engine.cam.az += radPerSec * dt; };
/** While looking out at the sky, close in slowly until the field of view is `toDeg` wide. */
export const closeIn = (toDeg: number, rate = 0.1) => (dt: number): void => { if (engine.cam.mode === 'look' && engine.cam.targetFov > toDeg) engine.cam.targetFov = Math.max(toDeg, engine.cam.targetFov * (1 - rate * dt)); };
/** How long light takes to cross a distance, in words. */
export const light = (km: number): string => formatDuration(lightSeconds(km));
export const date = (tt: number): string => formatInstant(tt).slice(0, 10);
export const dist = (a: string, b: string): number => engine.system.distance(a, b);
/** Whether a body has a position at the clock's time (its table may not have loaded yet). */
export const here = (id: string): boolean => engine.system.graph.has(id) && engine.system.status.available[id] !== false;
export const layer = (k: LayerKey, on: boolean): void => { const app = useApp.getState(); if (app.layers[k] !== on) app.toggleLayer(k); };
/** A count said the way a person would: 1,234. */
export const count = (n: number): string => Math.round(n).toLocaleString('en-US');
