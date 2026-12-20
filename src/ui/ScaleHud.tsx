import { useRef, useState } from 'react';
import { APP } from '../appMode';
import { COSMOLOGY_NAME, formatDuration, formatYears, lightSeconds, lightTravelYears, lookbackGyr, Z_CMB, dependsOnCosmology } from '../core/cosmology';
import { formatDistance, niceScaleLength, TIERS } from '../core/scale';
import { imageById, useImages } from '../images/catalog';
import { cameraAltitudeKm, canTilt, engine, focusRadiusKm, MAX_TILT_RAD, setTilt } from '../engine';
import { DEFAULT_SURVEY, SURVEYS, type Survey } from '../sky/surveys';
import { useApp } from '../state/store';
import { UI2 } from '../ui2';
import { Badge } from './Badge';
import { useTick } from './hooks';

/** Persistent scale bar and "you are here" breadcrumb. */
export function ScaleHud() {
  useTick(10);
  const tier = useApp((s) => s.tier);
  const rightOpen = useApp((s) => s.rightOpen);
  const focus = useApp((s) => s.focus);
  const t = TIERS[tier - 1];
  // Round a globe the bar measures the ground under the camera, so it goes by height above the surface.
  const globe = focusRadiusKm(), alt = cameraAltitudeKm(), near = globe > 0 && alt < 5 * globe;
  const kmPerPx = (2 * alt * Math.tan(engine.view.fovRad / 2)) / engine.view.heightPx;
  const bar = niceScaleLength(kmPerPx * 180);
  const look = useApp((s) => s.viewMode) === 'look';
  const surveyId = useApp((s) => (s.layers.survey ? s.survey : DEFAULT_SURVEY));
  const sky: Survey = SURVEYS[surveyId];
  const lightOn = useApp((s) => s.layers.lightTime);
  const level = useApp((s) => s.level);
  const horizonOn = useApp((s) => s.layers.horizon);
  const image = imageById(useImages((s) => s.selected));
  // Looking out at the sky there is no length scale, only an angular one.
  const fov = engine.cam.fov, pxPerDeg = engine.view.heightPx / fov;
  const steps: [number, string][] = [[30, '30°'], [10, '10°'], [5, '5°'], [1, '1°'], [0.5, '30′'], [1 / 6, '10′'], [1 / 60, '1′'], [1 / 360, '10″'], [1 / 3600, '1″'], [0.11 / 3600, '0.11″ (one Roman pixel)']];
  const ang = steps.find(([d]) => d * pxPerDeg <= 220) ?? steps[steps.length - 1];
  return (
    <div className="scalehud">
      <div className="crumbs" aria-label="You are here">
        {TIERS.slice(0, tier).map((x, i) => (
          <span key={x.index} className={i === tier - 1 ? 'here' : ''}>
            {i > 0 && <i>›</i>}
            {x.short}
          </span>
        ))}
      </div>
      {UI2 && !rightOpen && <button className="hud-info" onClick={() => useApp.getState().set({ rightOpen: true })} title="Open the details of what is in view">{engine.system.labelOf(focus)} · details ›</button>}
      <div className="scalebar">
        <div className="bar" style={{ width: `${look ? ang[0] * pxPerDeg : bar.km / kmPerPx}px` }} />
        <span>{look ? ang[1] : bar.label}</span>
        <span className="dim">{look ? `on the sky · looking out from ${engine.system.labelOf(focus)} · field of view ${fov >= 1 ? `${fov.toFixed(1)}°` : `${(fov * 60).toFixed(1)}′`}` : `at ${engine.system.labelOf(focus)} · camera ${near ? `${formatDistance(alt)} above the surface` : `${formatDistance(engine.cam.dist)} away`}`}</span>
      </div>
      {lightOn && !look && (
        <div className="lighttime">Light crosses the bar in {formatDuration(lightSeconds(bar.km))}{tier >= 6 && <span className="dim"> · at today’s distances; space stretches while light travels</span>}</div>
      )}
      {lightOn && look && tier <= 3 && image?.distanceKm && (
        <div className="lighttime">Light from {image.title} left {formatYears(lightTravelYears(image.distanceKm))} ago{dependsOnCosmology(image.distanceKm) && <span className="dim"> · {COSMOLOGY_NAME}</span>}</div>
      )}
      {lightOn && level === 8 && horizonOn && (
        <div className="lighttime">The edge is the microwave background: its light left {formatYears(lookbackGyr(Z_CMB) * 1e9)} ago <span className="dim">· {COSMOLOGY_NAME}</span></div>
      )}
      {surveyId !== DEFAULT_SURVEY && tier <= 3 && <div className="skyband">Sky in {sky.band.toLowerCase()} light <span className="dim">· {sky.label}, {sky.range} · W for the next</span></div>}
      {t.fidelity !== 'real' && t.note && <Badge kind={t.fidelity} note={t.note} />}
    </div>
  );
}

/** What the close view of Earth is showing and whose pictures they are. Stays on screen whenever those pictures do, as their license asks. */
export function EarthCredit() {
  useTick(2);
  const v = engine.earthView;
  if (!v) return null;
  return <EarthCreditButton source={v.source} note={v.note} credit={v.credit} />;
}

/** A small button in the corner; the full credit and license text for the pictures on screen opens from it. */
function EarthCreditButton({ source, note, credit }: { source: string; note: string; credit: string }) {
  const [open, setOpen] = useState(false);
  // Sit just above the timeline, whatever height it has at this window size; with no timeline, above the corner buttons.
  const bar = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.timeline');
  const barHeight = bar && bar.offsetParent !== null ? bar.offsetHeight : 0;
  return (
    <div className="earth-credit" style={barHeight ? { bottom: barHeight + 8 } : undefined}>
      {open && (
        <div className="panel earth-credit-text" role="dialog" aria-label="Imagery credits">
          <b>Earth close-up now on screen</b>
          <p>{source}: {note}.</p>
          <ul>{credit.split(/\. (?!Geological)/).filter(Boolean).map((c) => <li key={c}>{c.replace(/\.$/, '')}</li>)}</ul>
          <small>Licenses and the full list are under About.</small>
        </div>
      )}
      <button onClick={() => setOpen(!open)} aria-expanded={open} title="Who made the pictures of Earth now on screen, and their licenses">Imagery credits</button>
    </div>
  );
}

const CAMERA_BOX_KEY = 'cosmic-sightlines:camera-box';
interface CameraBox { x: number | null; y: number | null; hidden: boolean }
function readCameraBox(): CameraBox {
  try {
    const v = JSON.parse(localStorage.getItem(CAMERA_BOX_KEY) ?? '{}');
    return { x: Number.isFinite(v.x) ? v.x : null, y: Number.isFinite(v.y) ? v.y : null, hidden: typeof v.hidden === 'boolean' ? v.hidden : APP };
  } catch { return { x: null, y: null, hidden: APP }; }
}

/**
 * Lean and turn the camera when it is close over Earth. Shift-drag or right-drag on the view does the same.
 * The box can be dragged anywhere by its title, and folded down to a small button; both are remembered.
 * It stays on screen in the clear view.
 */
export function TiltControl() {
  useTick(5);
  const [box, setBox] = useState(readCameraBox);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const save = (next: CameraBox) => { setBox(next); try { localStorage.setItem(CAMERA_BOX_KEY, JSON.stringify(next)); } catch { /* private mode */ } };
  if (!canTilt()) return null;
  const deg = (r: number) => Math.round((r * 180) / Math.PI);
  const heading = ((deg(engine.cam.heading) % 360) + 360) % 360, tilt = deg(engine.cam.targetTilt);
  const placed = box.x !== null && box.y !== null
    ? { left: Math.max(0, Math.min(window.innerWidth - 60, box.x)), top: Math.max(0, Math.min(window.innerHeight - 30, box.y)), right: 'auto', bottom: 'auto' } : undefined;
  const grip = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      const r = e.currentTarget.parentElement!.getBoundingClientRect(), host = e.currentTarget.closest('.app')?.getBoundingClientRect();
      drag.current = { dx: e.clientX - r.left + (host?.left ?? 0), dy: e.clientY - r.top + (host?.top ?? 0) };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => { if (drag.current) setBox({ ...box, x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy }); },
    onPointerUp: () => { if (drag.current) { drag.current = null; save(box); } },
  };
  if (box.hidden)
    return (
      <div className="tiltbox panel folded" style={placed}>
        <span className="grip" {...grip} title="Drag to move">⠿</span>
        <button onClick={() => save({ ...box, hidden: false })} title="Show the camera controls">Camera {tilt}°</button>
      </div>
    );
  return (
    <div className="tiltbox panel" role="group" aria-label="Camera tilt" style={placed}>
      <div className="grip bar" {...grip} title="Drag to move">
        <span>⠿ Camera</span>
        <button onPointerDown={(e) => e.stopPropagation()} onClick={() => save({ ...box, hidden: true })} title="Fold these controls away" aria-label="Hide camera controls">–</button>
      </div>
      <label><span>Tilt</span>
        <input type="range" min={0} max={deg(MAX_TILT_RAD)} step={1} value={tilt} onChange={(e) => setTilt((Number(e.target.value) * Math.PI) / 180)} aria-label="Lean the camera: 0 straight down, 90 level with the horizon, 180 straight up" />
        <b>{tilt}°</b>
      </label>
      <label><span>Facing</span>
        <input type="range" min={0} max={359} step={1} value={heading} onChange={(e) => setTilt(engine.cam.targetTilt, (Number(e.target.value) * Math.PI) / 180)} aria-label="Compass direction the camera faces" />
        <b>{heading}°</b>
      </label>
      <div className="row">
        <button onClick={() => setTilt(0, 0)} title="Look straight down with north at the top">Down</button>
        <button onClick={() => setTilt(Math.PI / 2)} title="Look level, at the horizon">Horizon</button>
        <button onClick={() => setTilt(Math.PI)} title="Look straight up at the sky">Sky</button>
      </div>
      <small>0° down · 90° horizon · 180° up. Or shift-drag on the view.</small>
    </div>
  );
}
