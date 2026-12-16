/**
 * One-click clips: a tall video of what the visitor is looking at, with a shot chosen to suit it. Each
 * sets the scene, waits for the camera to arrive, and hands over to the recorder; every option stays
 * open in the Capture menu for those who want to choose.
 */
import { SECONDS_PER_DAY } from '../core/constants';
import { engine, setTime } from '../engine';
import { zoomFromHere } from '../images/actions';
import { useApp } from '../state/store';
import { recordVideo, settled, useCapture, type CaptureOptions } from './capture';
import { TIME_LAPSES } from './credits';

/** What every one-click clip has in common: tall, twelve seconds, with a title and the site's address. */
export const CLIP: Partial<CaptureOptions> = { size: 'tall', seconds: 12, fps: 30, cards: true, lapse: 'clock', move: 'still' };
const idle = (): boolean => { const c = useCapture.getState(); return !c.recording && !c.busy; };

/** A telescope picture: from its surroundings in to the picture, where it sits on the sky. */
export async function clipOfImage(id: string): Promise<void> {
  if (!idle()) return;
  zoomFromHere(id);
  await settled();
  await recordVideo({ ...CLIP, move: 'push' });
}

/** An eclipse: four hours of the clock, half before the moment in view and half after, the camera held still. */
export async function clipOfEclipse(): Promise<void> {
  if (!idle()) return;
  useApp.getState().set({ playing: false });
  await settled();
  setTime(engine.tt - TIME_LAPSES.hours.seconds / 2 / SECONDS_PER_DAY);
  await recordVideo({ ...CLIP, lapse: 'hours' });
}

/** Whatever is in view: half a turn round the thing the camera is circling, or a push in when it is looking out at the sky. */
export async function clipOfSubject(): Promise<void> {
  if (!idle()) return;
  await settled();
  await recordVideo({ ...CLIP, move: engine.cam.mode === 'orbit' ? 'half' : 'push' });
}
