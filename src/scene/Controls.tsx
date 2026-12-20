import { useLineup } from '../sky/lineup';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { Vector3, type PerspectiveCamera } from 'three';
import { imageAt, zoomFromHere } from '../images/actions';
import { captureStep, useCapture } from '../capture/capture';
import { measureClick, useMeasure } from '../sky/identify';
import { gameClick, guessing } from '../game/game';
import { useApp } from '../state/store';
import { appShift } from '../appMode';
import { EMBED } from '../embed';
import { canTilt, dragRate, engine, nightTurn, setTilt, FAR, NEAR, stepEngine, zoomBy } from '../engine';

/** The share of the picture's height its center is moved by now (see the tall export sizes). */
let shiftedX = 0, shiftedY = 0;

/** Runs the engine each frame, then orients the camera. The camera never leaves the origin. */
export function EngineDriver() {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    camera.near = NEAR;
    camera.far = FAR;
    camera.up.set(0, 0, 1);
    camera.position.set(0, 0, 0);
    camera.updateProjectionMatrix();
  }, [camera]);

  useEffect(() => {
    engine.view.heightPx = size.height;
  }, [size]);

  useEffect(() => {
    const el = gl.domElement;
    let dragging = false, lx = 0, ly = 0, pinch = 0;
    // Fingers (or the mouse) currently down. One drags the view; two pinch to zoom.
    const pts = new Map<number, { x: number; y: number }>();
    const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    // A touch that barely moves and lifts quickly is a tap; two close together are a double tap.
    let tapStart = { x: 0, y: 0, t: 0, ok: false }, lastTap = { x: 0, y: 0, t: -1e9 }, lastDouble = -1e9;
    // The sky direction under a point on the canvas.
    const skyAt = (x: number, y: number): [number, number, number] => {
      const r = el.getBoundingClientRect();
      const v = new Vector3(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1, 0.5).unproject(camera).normalize();
      return [v.x, v.y, v.z];
    };
    // Identify and measure: a press that lifts where it landed is a click on the sky; a drag still turns the view.
    let press = { x: 0, y: 0, t: 0, alone: false }, cursorQueued = false;
    const down = (e: PointerEvent) => {
      press = { x: e.clientX, y: e.clientY, t: e.timeStamp, alone: pts.size === 0 };
      tapStart = { x: e.clientX, y: e.clientY, t: e.timeStamp, ok: pts.size === 0 };
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragging = pts.size === 1; lx = e.clientX; ly = e.clientY;
      if (pts.size === 2) pinch = spread();
      el.setPointerCapture(e.pointerId);
    };
    const up = (e: PointerEvent) => {
      // The daily game: a press that lifts where it landed puts the visitor's mark on that spot of sky.
      if (e.type === 'pointerup' && guessing() && press.alone && pts.size === 1 && e.timeStamp - press.t < 600
        && Math.hypot(e.clientX - press.x, e.clientY - press.y) < (e.pointerType === 'mouse' ? 5 : 12)) gameClick(skyAt(e.clientX, e.clientY));
      if (e.type === 'pointerup' && useMeasure.getState().on && engine.cam.mode === 'look' && press.alone && pts.size === 1 && e.timeStamp - press.t < 600
        && Math.hypot(e.clientX - press.x, e.clientY - press.y) < (e.pointerType === 'mouse' ? 5 : 12)) measureClick(skyAt(e.clientX, e.clientY));
      if (e.type === 'pointerup' && e.pointerType !== 'mouse' && tapStart.ok && pts.size === 1 && e.timeStamp - tapStart.t < 350 && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 12) {
        if (e.timeStamp - lastTap.t < 400 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) { lastDouble = e.timeStamp; lastTap.t = -1e9; zoomToImageAt(e.clientX, e.clientY); }
        else lastTap = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      }
      pts.delete(e.pointerId);
      dragging = pts.size === 1;
      if (dragging) { const p = [...pts.values()][0]; lx = p.x; ly = p.y; }
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const d = spread();
        if (pinch > 0 && d > 0) zoomBy(pinch / d);
        pinch = d;
        return;
      }
      if (e.pointerType === 'mouse' && useMeasure.getState().on && !cursorQueued) {
        // The coordinates under the pointer, refreshed at most once a frame.
        cursorQueued = true;
        const x = e.clientX, y = e.clientY;
        requestAnimationFrame(() => { cursorQueued = false; if (useMeasure.getState().on) useMeasure.setState({ cursor: engine.cam.mode === 'look' ? skyAt(x, y) : null }); });
      }
      if (!dragging) return;
      const c = engine.cam;
      c.lookTarget = null;
      if (c.mode === 'look' && engine.night.on) {
        // Grab the sky: it follows the pointer, with the horizon kept level.
        const k = engine.view.fovRad / engine.view.heightPx;
        nightTurn(-(e.clientX - lx) * k, (e.clientY - ly) * k);
      } else if (c.mode === 'look') {
        // Grab the sky: the view direction moves against the drag, by the angle one pixel subtends.
        const k = engine.view.fovRad / engine.view.heightPx;
        c.az += ((e.clientX - lx) * k) / Math.max(0.05, Math.cos(c.el));
        c.el = Math.max(-1.553, Math.min(1.553, c.el - (e.clientY - ly) * k));
      } else {
        const dx = e.clientX - lx, dy = e.clientY - ly;
        if ((e.shiftKey || (e.buttons & 2)) && canTilt()) {
          // Shift-drag or right-drag over Earth: up and down leans the camera toward the horizon, sideways turns it.
          setTilt(c.targetTilt - dy * 0.006, c.heading - dx * 0.006);
        } else {
          // The ground follows the pointer whichever way the camera is facing.
          const k = dragRate(), ch = Math.cos(c.heading), sh = Math.sin(c.heading);
          c.az += (dy * sh - dx * ch) * k;
          c.el = Math.max(-1.553, Math.min(1.553, c.el + (dy * ch + dx * sh) * k));
        }
      }
      lx = e.clientX; ly = e.clientY;
    };
    // Double-click a released image where it sits on the sky: stay put, turn to it and zoom in.
    const zoomToImageAt = (x: number, y: number) => {
      const app = useApp.getState();
      if (app.tier > 3 || !app.layers.images || useMeasure.getState().on) return;
      const id = imageAt(skyAt(x, y));
      if (id) zoomFromHere(id);
    };
    // Some touch browsers also send a double-click after a double tap; it is ignored when the tap was already handled.
    const dbl = (e: MouseEvent) => { if (e.timeStamp - lastDouble > 700) zoomToImageAt(e.clientX, e.clientY); };
    // Inside a frame on another page the wheel scrolls that page until the visitor has pressed on the view;
    // it goes back to scrolling the page when the pointer leaves.
    let armed = !EMBED;
    const arm = () => { armed = true; };
    const disarm = () => { if (EMBED) armed = false; };
    const wheel = (e: WheelEvent) => { if (!armed) return; e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.0015)); };
    el.addEventListener('pointerdown', arm);
    el.addEventListener('pointerleave', disarm);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointermove', move);
    el.addEventListener('wheel', wheel, { passive: false });
    const noMenu = (e: MouseEvent) => { if (canTilt()) e.preventDefault(); };
    el.addEventListener('contextmenu', noMenu);
    el.addEventListener('dblclick', dbl);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerdown', arm);
      el.removeEventListener('pointerleave', disarm);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('dblclick', dbl);
      el.removeEventListener('contextmenu', noMenu);
    };
  }, [gl, camera]);

  useFrame((_, dt) => {
    stepEngine(captureStep(dt));
    const d = engine.camDir, up = engine.camUp;
    if (up) camera.up.set(up[0], up[1], up[2]); else camera.up.set(0, 0, 1);
    camera.position.set(0, 0, 0);
    camera.lookAt(-d[0], -d[1], -d[2]);
    const cam = camera as PerspectiveCamera;
    // A tall export puts the subject above the middle of the frame, clear of the video apps' captions: the
    // picture's center is moved, not the camera, so everything placed by the camera's projection follows.
    const cap = useCapture.getState(), shift = cap.stage?.shift ?? 0;
    // The iPhone and Mac apps move it too, to keep the subject clear of their panels.
    const still = shift !== 0 || cap.busy || cap.recording !== null;
    // The size line-up fits its row to the room the panels leave by itself.
    const row = useLineup.getState().open;
    const x = still || row ? 0 : -appShift.right, y = still ? -shift : row ? 0 : appShift.up;
    if (x !== shiftedX || y !== shiftedY) {
      shiftedX = x;
      shiftedY = y;
      // setViewOffset also sets the picture's proportions from the sizes it is given; keep the real ones.
      const aspect = cam.aspect;
      if (x || y) cam.setViewOffset(1, 1, x, y, 1, 1); else cam.clearViewOffset();
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
    }
    if (Math.abs(cam.fov - engine.cam.fov) > 1e-9) {
      cam.fov = engine.cam.fov;
      cam.updateProjectionMatrix();
    }
    // three.js refreshes the camera's matrices only when it draws, which is after the labels have been placed for
    // this frame. Without this the labels are placed with last frame's camera and trail their objects whenever the view turns.
    camera.updateMatrixWorld();
  }, -10);

  return null;
}
