import { COSMOLOGY_NAME, formatDuration, formatYears, lightSeconds, lightTravelYears, lookbackGyr, Z_CMB, dependsOnCosmology } from '../core/cosmology';
import { formatDistance, niceScaleLength, TIERS } from '../core/scale';
import { imageById, useImages } from '../images/catalog';
import { engine } from '../engine';
import { DEFAULT_SURVEY, SURVEYS, type Survey } from '../sky/surveys';
import { useApp } from '../state/store';
import { Badge } from './Badge';
import { useTick } from './hooks';

/** Persistent scale bar and "you are here" breadcrumb. */
export function ScaleHud() {
  useTick(10);
  const tier = useApp((s) => s.tier);
  const focus = useApp((s) => s.focus);
  const t = TIERS[tier - 1];
  const kmPerPx = (2 * engine.cam.dist * Math.tan(engine.view.fovRad / 2)) / engine.view.heightPx;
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
      <div className="scalebar">
        <div className="bar" style={{ width: `${look ? ang[0] * pxPerDeg : bar.km / kmPerPx}px` }} />
        <span>{look ? ang[1] : bar.label}</span>
        <span className="dim">{look ? `on the sky · looking out from ${engine.system.labelOf(focus)} · field of view ${fov >= 1 ? `${fov.toFixed(1)}°` : `${(fov * 60).toFixed(1)}′`}` : `at ${engine.system.labelOf(focus)} · camera ${formatDistance(engine.cam.dist)} away`}</span>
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
