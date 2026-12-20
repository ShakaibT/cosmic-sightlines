/**
 * Shareable links: capture the current view as a web address, and put the simulation into the view
 * an address describes. The text format lives in permalink.ts; this file is the glue to the engine.
 */
import { copyText, siteAddress } from '../appMode';
import { MAX_CAMERA_DISTANCE_KM, tierForDistance } from '../core/scale';
import { dateToTt, ttToDate } from '../core/time';
import { DEG, normalize, type Vec3 } from '../core/vec';
import { engine, enterLook, exitLook, EYE, eyeReturnInfo, lookFromHere, MAX_FOV, MIN_FOV, minDistanceFor, ORBIT_FOV, setFocus, setTime } from '../engine';
import { imageById, loadExposures, useImages } from '../images/catalog';
import { overlaps } from '../images/compare';
import { DEFAULT_SURVEY, SURVEYS, type SurveyId } from '../sky/surveys';
import { useSystems } from '../sky/systems';
import { EXO, visitSystem } from '../sky/visit';
import { layersBeforeLineup, LINEUP, openLineup, useLineup } from '../sky/lineup';
import { allTours, showTourStep } from '../tours';
import { LAYERS, useApp, type LayerKey } from './store';
import { decodeView, encodeView, type ViewLink } from './permalink';

const LAYER_KEYS = Object.keys(LAYERS) as LayerKey[];
/** The layer switches as the app starts, to compare against. */
const DEFAULT_LAYERS = { ...useApp.getState().layers };

const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

/** The view as it is now (or, mid-flight, as it will be once the camera settles). */
export function captureView(): ViewLink {
  const app = useApp.getState();
  const { cam, system } = engine;
  const date = ttToDate(engine.tt);
  const v: ViewLink = date ? { utcMs: date.getTime() } : { ttDays: engine.tt };
  if (!app.playing) v.paused = true;

  // Where the screen center points: straight at the swing target if one is pending, else the current angles.
  const t = cam.lookTarget;
  // Kept within one turn: the camera's own angle grows without limit as the view is dragged round.
  const azDeg = (t ? Math.atan2(-t[1], -t[0]) : cam.az) / DEG;
  v.azDeg = Math.abs(azDeg) <= 180 ? azDeg : ((azDeg % 360) + 540) % 360 - 180;
  v.elDeg = clamp((t ? -Math.asin(clamp(t[2], -1, 1)) : cam.el) / DEG, -89, 89);

  const back = eyeReturnInfo();
  if (cam.mode === 'look' && cam.focus === EYE && back) {
    v.focus = back.focus;
    v.distKm = back.dist;
    v.eyeKm = [...system.graph.local(EYE)] as [number, number, number];
    v.fovDeg = cam.targetFov;
  } else if (engine.night.on) {
    // Night-sky mode is left out of links: where the visitor stands is theirs and never goes into an address.
    v.focus = 'earth';
    v.distKm = 40_000;
  } else if (cam.mode === 'look') {
    v.focus = cam.focus;
    v.mode = 'look';
    v.fovDeg = cam.targetFov;
  } else if (cam.focus === LINEUP && useLineup.getState().open) {
    // The line-up is reopened by what is in it; the view of it starts from the standard one.
    const { ids, step } = useLineup.getState();
    v.lineup = { ids, ...(step === null ? {} : { step }) };
    v.azDeg = v.elDeg = undefined;
  } else if (cam.focus === EXO && useSystems.getState().open) {
    // A planetary system is reopened by its star's name; the view of it starts from the standard one.
    v.system = useSystems.getState().open!;
    v.distKm = cam.targetDist;
    v.azDeg = v.elDeg = undefined;
  } else {
    v.focus = cam.focus;
    v.distKm = cam.targetDist;
  }

  const image = useImages.getState().selected;
  if (image) v.image = image;
  const cmp = useImages.getState().compare;
  if (cmp && image === cmp.a) v.compare = { with: cmp.b, split: cmp.split };
  if (app.survey !== DEFAULT_SURVEY) v.survey = app.survey;
  if (app.clearView) v.clearView = true;
  // In clear view the guide lines are off only temporarily; share the switches the user actually chose.
  const layers = app.tourSaved?.layers ?? layersBeforeLineup() ?? app.savedLayers ?? app.layers;
  const changed = LAYER_KEYS.flatMap((k, i) => (layers[k] !== DEFAULT_LAYERS[k] ? [i] : []));
  if (changed.length) v.layersChanged = changed;
  if (app.tour) v.tour = { id: app.tour.id, step: app.tour.step };
  return v;
}

/** The full address of the current view. */
export function shareUrl(): string {
  const { origin, pathname, search } = siteAddress();
  return `${origin}${pathname}${search}#${encodeView(captureView())}`;
}

const lookDir = (azDeg: number, elDeg: number): Vec3 => {
  const az = azDeg * DEG, el = elDeg * DEG;
  return [-Math.cos(el) * Math.cos(az), -Math.cos(el) * Math.sin(az), -Math.sin(el)];
};

/**
 * Put the simulation into the view a link describes, at once (no fly-in). Time and camera fields the
 * link leaves out keep their current values; ids that name nothing are ignored. Call once the spacecraft paths and
 * the image list have loaded, or a link that points at them cannot be honored.
 */
export function applyView(given: ViewLink): void {
  let v = given;
  const app = useApp.getState();
  const { cam, system } = engine;

  if (v.utcMs !== undefined) setTime(dateToTt(new Date(v.utcMs)));
  else if (v.ttDays !== undefined) setTime(v.ttDays);
  if (v.paused) app.set({ playing: false });
  system.update(engine.tt);

  // A link describes these switches completely: what it leaves out is at its default.
  app.set({ survey: v.survey && v.survey in SURVEYS ? (v.survey as SurveyId) : DEFAULT_SURVEY });
  const layers = { ...DEFAULT_LAYERS };
  for (const i of v.layersChanged ?? []) { const k = LAYER_KEYS[i]; if (k) layers[k] = !DEFAULT_LAYERS[k]; }
  useApp.getState().setClearView(false);
  useApp.getState().set({ layers });
  const image = v.image && imageById(v.image) ? v.image : null;
  const other = image && v.compare ? imageById(v.compare.with) : null;
  const compare = image && other && overlaps(imageById(image)!, other) ? { a: image, b: other.id, split: Math.max(0.02, Math.min(0.98, v.compare!.split)), show: 'split' as const, blink: false } : null;
  useImages.setState({ selected: image, exposureIndex: 0, only: null, compare });
  if (image) void loadExposures(image);

  // A tour step sets up its own camera, clock and layers, so it replaces the camera fields.
  const tour = v.tour && allTours().find((t) => t.id === v.tour!.id);
  if (tour && v.tour!.step < tour.steps.length) {
    showTourStep(tour, v.tour!.step);
    if (v.clearView) useApp.getState().setClearView(true);
    return;
  }

  if (v.lineup) {
    void openLineup(v.lineup.ids, v.lineup.step ?? null);
    useApp.getState().setClearView(!!v.clearView);
    return;
  }
  if (v.system) {
    const dist = v.distKm;
    void visitSystem(v.system).then((ok) => { if (ok && dist !== undefined) cam.targetDist = clamp(dist, 50, 1e14); });
    v = { ...v, focus: undefined, distKm: undefined, azDeg: undefined, elDeg: undefined, eyeKm: undefined, mode: undefined };
  }
  const focus = v.focus && system.graph.has(v.focus) && system.status.available[v.focus] !== false ? v.focus : null;
  if (focus || v.distKm !== undefined || v.azDeg !== undefined || v.eyeKm) {
    exitLook();
    if (focus) setFocus(focus);
    const az = v.azDeg ?? cam.az / DEG, el = v.elDeg ?? cam.el / DEG;
    const settle = (dist: number, azDeg: number, elDeg: number, fov: number) => {
      cam.blend = [0, 0, 0];
      cam.lookTarget = null;
      cam.dist = cam.targetDist = dist;
      cam.az = azDeg * DEG;
      cam.el = clamp(elDeg, -89, 89) * DEG;
      cam.fov = cam.targetFov = clamp(fov, MIN_FOV, MAX_FOV);
    };
    const dist = clamp(v.distKm ?? cam.targetDist, minDistanceFor(cam.focus), MAX_CAMERA_DISTANCE_KM);
    const eyeLen = v.eyeKm ? Math.hypot(...v.eyeKm) : 0;
    if (focus && v.eyeKm && eyeLen > 0 && eyeLen <= MAX_CAMERA_DISTANCE_KM) {
      // The camera was pinned at a point near the focus, looking out. Stand there, then turn the view.
      const from = normalize(v.eyeKm);
      settle(dist, Math.atan2(from[1], from[0]) / DEG, Math.asin(clamp(from[2], -1, 1)) / DEG, ORBIT_FOV);
      engine.camOffset = [...v.eyeKm];
      useApp.getState().setTier(tierForDistance(dist).index);
      lookFromHere(lookDir(az, el), v.fovDeg ?? ORBIT_FOV);
      settle(cam.targetDist, az, el, v.fovDeg ?? ORBIT_FOV);
    } else if (focus && v.mode === 'look') {
      enterLook(focus, lookDir(az, el), v.fovDeg ?? 50);
      settle(cam.targetDist, az, el, v.fovDeg ?? 50);
    } else settle(dist, az, el, ORBIT_FOV);
  }
  useApp.getState().setClearView(!!v.clearView);
}

/** The view link in the page address, if there is one. */
export const linkInAddress = (): ViewLink | null => (typeof window === 'undefined' ? null : decodeView(window.location.hash));

/**
 * Apply the link in the address, then take it out of the address bar: the view moves on from there,
 * and a stale address would misdescribe it. "Copy link" writes a fresh one on request.
 */
export function openLinkInAddress(): boolean {
  const v = linkInAddress();
  if (!v) return false;
  applyView(v);
  history.replaceState(null, '', window.location.pathname + window.location.search);
  return true;
}

/** Copy the address of the current view. Resolves false if the browser refuses clipboard access. */
export async function copyShareUrl(): Promise<{ ok: boolean; url: string }> {
  const url = shareUrl();
  try {
    await copyText(url);
    return { ok: true, url };
  } catch {
    return { ok: false, url };
  }
}
