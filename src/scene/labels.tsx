/**
 * Screen-space labels. The DOM layer lives outside the canvas; a projector inside the canvas writes
 * each label's pixel position every frame. Only the direction to an object matters for projection,
 * so objects at any distance (kilometers to gigaparsecs) are handled identically.
 */
import { holeById, isAway, isHole, STARS, uasToKm } from '../sky/blackholes';
import { ringPointKm, starFromCameraKm, useHole } from '../sky/holeVisit';
import { lens } from './lens';
import { APP } from '../appMode';
import { useCapture } from '../capture/capture';
import { useFrame, useThree } from '@react-three/fiber';
import { useMemo } from 'react';
import { Vector3 } from 'three';
import { PC_KM } from '../core/constants';
import { ICRS_TO_ECLIPTIC, ICRS_TO_GALACTIC, raDecToVec } from '../core/frames';
import { add, angleBetween, apply, DEG, scale, transpose, type Vec3 } from '../core/vec';
import { engine, relToCamera, focusOn, setFocus, motionTime } from '../engine';
import { BODIES, BODY_BY_ID, type BodyInfo } from '../ephem/system';
import { selectImage, zoomFromHere } from '../images/actions';
import { shown, telescopeInfo, useImages } from '../images/catalog';
import { useSky } from '../sky/data';
import { matchStars, starAt, starDirAt, starYears } from '../sky/starMotion';
import { SOLAR_PLANETS, useSystems } from '../sky/systems';
import { EXO, exoPlanetKm, exoPointKm, openSystem } from '../sky/visit';
import { useMeasure } from '../sky/identify';
import { useGame } from '../game/game';
import { lined, nameKm, useLineup } from '../sky/lineup';
import { sizeLine } from '../sky/sizes';
import { markOf, MARKS, missWords } from '../game/daily';
import { formatAngle } from '../sky/measure';
import { fromAltAz } from '../sky/horizon';
import { NAMED_HOSTS, planetCount, useHosts } from '../sky/hosts';
import { localGalaxyPosKpc, useGalaxies } from '../sky/galaxies';
import { AU_KM, KPC_KM, MPC_KM } from '../core/constants';
import { STRUCTURES, structureDistanceMpc, structurePosMpc } from '../sky/structures';
import { formatDuration, formatYears, lightTravelYears } from '../core/cosmology';
import { LIGHT_TIME_BODIES, seenFromEarth } from '../ephem/lighttime';
import { useApp } from '../state/store';

/** Compass points along the horizon in night-sky mode, with their bearings in degrees. */
const COMPASS: [string, number][] = [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]];
/** The Sun, the Moon and the planets the eye can see: named in the night sky even where the zoom level would leave them out. */
const NIGHT_BODIES = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'];
/** Each label supplies a camera-relative vector (any length); null hides it. */
const registry = new Map<string, { el: HTMLElement; where: () => Vec3 | null }>();

export function useVisibleBodies() {
  const tier = useApp((s) => s.tier);
  const available = useApp((s) => s.available);
  const hidden = useApp((s) => s.hidden);
  const focus = useApp((s) => s.focus);
  const small = useApp((s) => s.layers.smallBodies);
  return useMemo(() => {
    // The size line-up is a stage of its own: nothing of the real solar system is named or dotted there.
    if (focus === 'lineup') return [];
    // Round a black hole, thousands of light-years from here, the solar system's names would all pile up on one point.
    if (isHole(focus)) return [];
    // Close to a planet or one of its moons the zoom level reads "near Earth", so the family in focus is kept by name:
    // the focused body, the body it circles, and the moons of either.
    const center = BODY_BY_ID.get(focus)?.kind === 'moon' ? BODY_BY_ID.get(focus)!.parent : focus;
    const family = (b: BodyInfo) => b.id !== 'moon' && (b.id === center || (b.kind === 'moon' && b.parent === center));
    // Comets and asteroids can be switched off as a group; the one in focus stays.
    const wanted = (b: BodyInfo) => (b.kind !== 'comet' && b.kind !== 'asteroid') || small || b.id === focus;
    return BODIES.filter((b) => wanted(b) && ((tier >= b.tiers[0] && tier <= b.tiers[1]) || (tier < b.tiers[0] && family(b))) && available[b.id] !== false && !hidden[b.id] && (b.kind !== 'spacecraft' || available[b.id]));
  }, [tier, available, hidden, focus, small]);
}

/** Smallest gap on screen, in pixels, between a moon and its planet before the moon gets a dot and a label. */
const MOON_GAP_PX = 22;
/**
 * A moon's dot and label would sit on top of its planet from far away, so they appear only once the
 * two are far enough apart on screen (or the moon itself is in focus). Everything else is always clear.
 */
export function clearOfParent(b: BodyInfo): boolean {
  if (b.kind !== 'moon' || b.id === 'moon' || !b.parent || engine.cam.focus === b.id) return true;
  const m = relToCamera(b.id), p = relToCamera(b.parent);
  const dm = Math.hypot(m[0], m[1], m[2]), dp = Math.hypot(p[0], p[1], p[2]);
  if (dm === 0 || dp === 0) return true;
  const cos = (m[0] * p[0] + m[1] * p[1] + m[2] * p[2]) / (dm * dp);
  const gapPx = Math.acos(Math.max(-1, Math.min(1, cos))) * (engine.view.heightPx / engine.view.fovRad);
  return gapPx > MOON_GAP_PX;
}

/** A ground site is hidden when the solid Earth is between it and the camera. */
export function siteFacesCamera(id: string): boolean {
  const site = engine.system.graph.relative(id, 'earth');
  const toCam = relToCamera(id);
  return -(site[0] * toCam[0] + site[1] * toCam[1] + site[2] * toCam[2]) > 0;
}

/** Inside the Canvas. */
export function LabelProjector() {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const v = useMemo(() => new Vector3(), []);
  useFrame(() => {
    for (const [id, { el, where }] of registry) {
      const p = where();
      const d = p ? Math.hypot(p[0], p[1], p[2]) : 0;
      if (!p || d === 0) { el.style.display = 'none'; continue; }
      v.set(p[0] / d, p[1] / d, p[2] / d).project(camera);
      // Close over Earth its own name would sit in the middle of the ground.
      // Standing on the ground, whatever is below the horizon is out of sight.
      const f = engine.night.on ? engine.night.frame : null;
      const below = !!f && !id.startsWith('compass:') && (p[0] * f.up[0] + p[1] * f.up[1] + p[2] * f.up[2]) / d < -0.004;
      const hidden = below || v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2 || (id === 'body:earth' && engine.cam.focus === 'earth' && engine.cam.mode === 'orbit' && engine.cam.dist < 15_000);
      el.style.display = hidden ? 'none' : '';
      if (!hidden) el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px)`;
    }
  });
  return null;
}

function Label({ id, where, className, color, onClick, onDoubleClick, children }: {
  id: string; where: () => Vec3 | null; className: string; color?: string; onClick?: () => void; onDoubleClick?: () => void; children: string;
}) {
  return (
    <button
      ref={(el) => {
        if (el) registry.set(id, { el, where });
        else registry.delete(id);
      }}
      data-of={id}
      className={`label ${className}`}
      style={{ color, display: 'none' }}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      tabIndex={onClick ? 0 : -1}
    >
      <span>{children}</span>
    </button>
  );
}

/** The stars of Sagittarius A* that are named on screen: S2 and the dozen brightest, so the names do not pile up. */
const NAMED_STARS = STARS.filter((s) => s[0] === 'S2' || s[9] <= 15.5);
const GAL_TO_ICRS = transpose(ICRS_TO_GALACTIC);
const ECL_TO_ICRS = transpose(ICRS_TO_ECLIPTIC);
const fixed = (v: Vec3) => () => v;

/** Outside the Canvas. */
export function LabelLayer() {
  const bodies = useVisibleBodies();
  const focus = useApp((s) => s.focus);
  const tier = useApp((s) => s.tier);
  const layers = useApp((s) => s.layers);
  const constellations = useSky((s) => s.constellations);
  const namedStars = useSky((s) => s.namedStars);
  const exoName = useSystems((s) => s.open), exoSystems = useSystems((s) => s.systems), exoCompare = useSystems((s) => s.compare);
  const hostList = useHosts((s) => s.hosts);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const exo = useMemo(() => openSystem(), [exoName, exoSystems, hostList]);
  const starTable = useSky((s) => s.stars);
  const namedMatch = useMemo(() => (starTable ? matchStars(starTable, namedStars.map((s) => raDecToVec(s.ra * DEG, s.dec * DEG)), 0.1 * DEG, 600) : null), [starTable, namedStars]);
  const hosts = useHosts((s) => s.hosts);
  const images = useImages((s) => s.images);
  const stage = useCapture((s) => s.stage);
  const measure = useMeasure();
  const game = useGame();
  const lineup = useLineup();
  const pin = useApp((s) => s.pin);
  const night = useApp((s) => s.night);
  const localGroup = useGalaxies((s) => s.local);
  const selectedImage = useImages((s) => s.selected);
  const onlyTelescope = useImages((s) => s.only);
  // Constellation figures are only meaningful from near the Sun.
  // At another star the Sun's sky is not the sky there, so its names stay behind.
  const nearSun = tier <= 3 && !isAway(focus);
  const hole = holeById(focus), holeSwitches = useHole();
  // Round a black hole nothing that is named by its direction from the Sun is shown: not a number, so every comparison below fails.
  const skyTier = hole && tier <= 4 ? Number.NaN : tier;
  return (
    <div className="labels" style={APP && stage ? { left: (window.innerWidth - stage.cssW) / 2, top: (window.innerHeight - stage.cssH) / 2 } : undefined}>
      {layers.labels && bodies.map((b) => (
        <Label key={b.id} id={`body:${b.id}`} where={() => ((engine.cam.mode === 'look' && engine.cam.focus === b.id) || (b.kind === 'site' && !siteFacesCamera(b.id)) || !clearOfParent(b) ? null : relToCamera(b.id))} className={`${focus === b.id ? 'label-focus' : ''} ${b.kind === 'site' ? 'label-site' : ''}`} color={b.color} onClick={() => (b.kind === 'spacecraft' ? focusOn(b.id) : setFocus(b.id))}>
          {b.label}
        </Label>
      ))}
      {night && COMPASS.map(([name, az]) => (
        <Label key={name} id={`compass:${name}`} className={`label-compass ${name.length === 1 ? 'label-cardinal' : ''}`} where={() => (engine.night.frame ? fromAltAz(-0.012, az * DEG, engine.night.frame) : null)}>{name}</Label>
      ))}
      {night && layers.labels && NIGHT_BODIES.filter((id) => !bodies.some((b) => b.id === id)).map((id) => (
        <Label key={`night:${id}`} id={`night:${id}`} className="label-night" color={BODY_BY_ID.get(id)?.color} where={() => relToCamera(id)}>{BODY_BY_ID.get(id)?.label ?? id}</Label>
      ))}
      {layers.footprints && !(hole && tier <= 4) && images.filter((im) => shown(im, onlyTelescope)).map((im) => {
        // Placed at the target's catalogd 3D position: from near the Sun that is its direction on the sky.
        const far = im.distanceKm ?? 1e9 * PC_KM;
        return (
          <Label key={im.id} id={`image:${im.id}`} where={() => { if (engine.cam.mode === 'look' && im.sizeRad > engine.view.fovRad * 0.15) return null; if (skyTier >= 4 && engine.system.graph.has(`target:${im.id}`)) return im.distanceKm! * 150 < engine.cam.dist ? null : relToCamera(`target:${im.id}`); const s = relToCamera('ssb'); return [s[0] + im.dir[0] * far, s[1] + im.dir[1] * far, s[2] + im.dir[2] * far]; }} className={`label-image ${selectedImage === im.id ? 'label-focus' : ''}`} color={im.color} onClick={() => selectImage(im.id)} onDoubleClick={() => { if (useApp.getState().tier <= 3) zoomFromHere(im.id); }}>
            {im.telescope === 'Roman' ? im.title : `${im.title} · ${telescopeInfo(im.telescope).label}`}
          </Label>
        );
      })}
      {layers.galaxyMap && skyTier >= 6 && STRUCTURES.map((st) => (
        <Label key={st.name} id={`structure:${st.name}`} where={() => { if (engine.cam.dist < 25 * MPC_KM || engine.cam.dist > 3000 * MPC_KM) return null; const c = relToCamera('ssb'), p = structurePosMpc(st), k = MPC_KM * engine.system.expansion; return [c[0] + p[0] * k, c[1] + p[1] * k, c[2] + p[2] * k]; }} className="label-sky label-structure">
          {layers.lightTime ? `${st.name} · light left ${formatYears(lightTravelYears(structureDistanceMpc(st) * MPC_KM))} ago` : st.name}
        </Label>
      ))}
      {layers.localGroup && skyTier >= 5 && localGroup.filter((g) => g.absMagV === null || g.absMagV <= (skyTier >= 6 ? -11 : -13)).map((g) => (
        <Label key={g.name} id={`lg:${g.name}`} where={() => { if (engine.cam.dist > 12_000 * KPC_KM) return null; const c = relToCamera('galcenter'), p = localGalaxyPosKpc(g, motionTime('expansion')); return [c[0] + p[0] * KPC_KM, c[1] + p[1] * KPC_KM, c[2] + p[2] * KPC_KM]; }} className="label-sky label-galaxy">
          {layers.lightTime && (g.absMagV === null || g.absMagV <= -16) ? `${g.label} · ${formatYears(lightTravelYears(g.distKpc * KPC_KM))}` : g.label}
        </Label>
      ))}
      {layers.lightTime && skyTier <= 3 && LIGHT_TIME_BODIES.filter((k) => k === focus || bodies.some((b) => b.id === k)).map((k) => (
        // Where Earth sees the body: where it was when the light now arriving set out. Shown once the gap is wide enough to see.
        <Label key={`seen:${k}`} id={`seen:${k}`} className="label-seen" where={() => {
          const seen = seenFromEarth(k, motionTime(k === 'moon' ? 'orbiters' : 'helio'));
          if (!seen) return null;
          const c = relToCamera(k), d = Math.hypot(c[0], c[1], c[2]);
          if ((seen.movedKm / d) * (engine.view.heightPx / engine.view.fovRad) < 14) return null;
          return add(c, seen.offset);
        }}>
          {`${BODY_BY_ID.get(k)!.label} as Earth sees it now · light left ${formatDuration(seenFromEarth(k, motionTime(k === 'moon' ? 'orbiters' : 'helio'))?.seconds ?? 0)} ago`}
        </Label>
      ))}
      {exo && (
        <>
          <Label id="exo-star" where={() => relToCamera(EXO)} className="label-pin label-exo">{engine.system.labelOf(EXO)}</Label>
          {exo.system[1].map((p, i) => (
            <Label key={`${exo.name}:${p[0]}`} id={`exo:${p[0]}`} where={() => exoPlanetKm(exo, i)} className="label-sky label-exo">{p[0]}</Label>
          ))}
          {exoCompare && SOLAR_PLANETS.map(([name, au]) => (
            <Label key={`ours:${name}`} id={`exo-ours:${name}`} where={() => exoPointKm(exo, [-au * 0.7071, -au * 0.7071])} className="label-sky label-ours">{`${name}’s orbit`}</Label>
          ))}
        </>
      )}
      {hole && (
        <>
          <Label id="hole" where={() => relToCamera(hole.id)} className="label-pin label-exo">{hole.label}</Label>
          {hole.id === 'sgra' && NAMED_STARS.map((s) => (
            <Label key={`sstar:${s[0]}`} id={`sstar:${s[0]}`} where={() => (lens.distanceKm < 60_000 * AU_KM && lens.distanceKm > 20 * AU_KM ? starFromCameraKm(s) : null)} className="label-sky">{s[0]}</Label>
          ))}
          {holeSwitches.compare && SOLAR_PLANETS.map(([name, au]) => (
            <Label key={`hole-ours:${name}`} id={`hole-ours:${name}`} where={() => (au * AU_KM > (name === 'Neptune' ? 0.006 : 0.04) * lens.distanceKm ? ringPointKm(hole, au) : null)} className="label-sky label-ours">{`${name}’s orbit`}</Label>
          ))}
          {holeSwitches.picture && <Label id="hole-ring" where={() => (uasToKm(hole, hole.ringUas) > 0.08 * lens.distanceKm ? ringPointKm(hole, (uasToKm(hole, hole.ringUas) / AU_KM / 2) * 1.02) : null)} className="label-sky label-ours">{`Measured ring, ${hole.ringUas} ± ${hole.ringErrUas} µas`}</Label>}
        </>
      )}
      {lineup.open && focus === 'lineup' && lined().things.map((t, i) => (
        <Label key={`lineup:${t.id}`} id={`lineup:${t.id}`} where={() => nameKm(i)} className="label-sky label-lineup">{`${t.label}\n${sizeLine(t)}`}</Label>
      ))}
      {measure.on && measure.mode === 'identify' && measure.at && <Label id="measure-at" where={fixed(measure.at)} className="label-pin label-measure">{measure.status === 'done' && measure.hits[0] ? measure.hits[0].name : measure.status === 'loading' ? '…' : 'here'}</Label>}
      {measure.on && measure.mode === 'ruler' && measure.a && <Label id="measure-a" where={fixed(measure.a)} className="label-pin label-measure">{measure.b ? `A · ${formatAngle(angleBetween(measure.a, measure.b))}` : 'A'}</Label>}
      {measure.on && measure.mode === 'ruler' && measure.b && <Label id="measure-b" where={fixed(measure.b)} className="label-pin label-measure">B</Label>}
      {game.on && game.guesses.map((x, i) => <Label key={`guess${i}`} id={`game-guess-${i}`} where={fixed(x.dir)} className="label-pin label-measure label-guess">{`${i + 1} ${MARKS[markOf(x)].square} ${x.hit ? 'found' : missWords(x.missRad)}`}</Label>)}
      {game.on && game.pending && !game.revealed && <Label id="game-mark" where={fixed(game.pending)} className="label-pin label-mark">Your mark</Label>}
      {pin && <Label id="pin" where={fixed(pin.dir)} className="label-pin" onClick={() => useApp.getState().set({ pin: null })}>{pin.label}</Label>}
      {layers.constellationNames && nearSun && constellations.map((c, i) => (
        <Label key={`${c.id}:${i}`} id={`con:${c.id}:${i}`} where={fixed(raDecToVec(c.label[0] * DEG, c.label[1] * DEG))} className="label-sky label-con">
          {c.name}
        </Label>
      ))}
      {layers.planetHosts && skyTier === 4 && hosts.slice(0, NAMED_HOSTS).map((h) => {
        // The nearest hosts are named, and only from close enough that the names do not pile up on the Sun.
        const posKm: Vec3 = [h[1] * PC_KM, h[2] * PC_KM, h[3] * PC_KM];
        return (
          <Label key={`host:${h[0]}`} id={`host:${h[0]}`} where={() => (engine.cam.dist > 40 * PC_KM ? null : add(posKm, relToCamera('ssb')))} className="label-sky label-host">
            {`${h[0]} · ${planetCount(h[4])}`}
          </Label>
        );
      })}
      {layers.starNames && skyTier <= 4 && namedStars.map((s, i) => {
        const dir = raDecToVec(s.ra * DEG, s.dec * DEG);
        const posKm = s.distPc ? scale(dir, s.distPc * PC_KM) : null;
        // A name follows its star when the star is in the table (it is, for all but a few).
        const k = starTable && namedMatch ? namedMatch[i] : -1;
        const where = k >= 0 && starTable
          ? () => { const p = starAt(starTable, k, starYears(motionTime('stars'))); return starTable.flags[k] & 1 ? add(scale(p, PC_KM), relToCamera('ssb')) : starDirAt(starTable, k, starYears(motionTime('stars'))); }
          : posKm ? () => add(posKm, relToCamera('ssb')) : fixed(dir);
        return (
          <Label key={`${s.name}:${i}`} id={`star:${s.name}:${i}`} where={where} className="label-sky label-star">
            {s.name}
          </Label>
        );
      })}
      {layers.equator && nearSun && (
        <>
          <Label id="ref:ncp" where={fixed([0, 0, 1])} className="label-sky label-eq">N celestial pole</Label>
          <Label id="ref:scp" where={fixed([0, 0, -1])} className="label-sky label-eq">S celestial pole</Label>
          <Label id="ref:eq" where={fixed([1, 0, 0])} className="label-sky label-eq">celestial equator · RA 0h</Label>
        </>
      )}
      {layers.ecliptic && nearSun && (
        <>
          <Label id="ref:nep" where={fixed(apply(ECL_TO_ICRS, [0, 0, 1]))} className="label-sky label-ecl">N ecliptic pole</Label>
          <Label id="ref:ecl" where={fixed(apply(ECL_TO_ICRS, [0, 1, 0]))} className="label-sky label-ecl">ecliptic</Label>
        </>
      )}
      {layers.galactic && skyTier <= 4 && (
        <>
          <Label id="ref:ngp" where={fixed(apply(GAL_TO_ICRS, [0, 0, 1]))} className="label-sky label-gal">N galactic pole</Label>
          <Label id="ref:gc" where={fixed(apply(GAL_TO_ICRS, [1, 0, 0]))} className="label-sky label-gal">galactic plane · toward center</Label>
        </>
      )}
    </div>
  );
}
