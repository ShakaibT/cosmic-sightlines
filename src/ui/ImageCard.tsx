import { UI2 } from '../ui2';
import { clipOfImage } from '../capture/clips';
import { useCapture } from '../capture/capture';
import { useMemo, useState } from 'react';
import { PC_KM } from '../core/constants';
import { vecToRaDec } from '../core/frames';
import { COSMOLOGY_NAME, dependsOnCosmology, formatYears, lightTravelYears } from '../core/cosmology';
import { formatDistance } from '../core/scale';
import { formatInstant } from '../core/time';
import { DEG } from '../core/vec';
import { engine, setTime } from '../engine';
import { BODIES, BODY_BY_ID } from '../ephem/system';
import { endCompare, godView, goToObservation, selectImage, showInDepth, startCompare, viewFromSite, viewFromTelescope, zoomFromHere } from '../images/actions';
import { mjdUtcToTt, telescopeInfo, useImages, type SkyImage } from '../images/catalog';
import { overlapping } from '../images/compare';
import { altAz, craftToSun, riseSet } from '../images/observing';
import { dziMaxLevel } from '../images/wcs';
import { useApp } from '../state/store';
import { inFieldOfRegard, JWST_FIELD_OF_REGARD, occultedFraction, ROMAN_FIELD_OF_REGARD, sunAngleDeg, visibilityWindows } from '../telescopes/pointing';
import { INSTRUMENTS, MOON_COLOR, MOON_DIAMETER_ARCSEC } from '../telescopes/footprints';
import { Badge } from './Badge';
import { allTours, startTour } from '../tours';

const SITES = BODIES.filter((b) => b.kind === 'site');
// Rounded once, as whole seconds or whole arcminutes, so a field never reads 60.
const hms = (deg: number) => { const t = Math.round((((deg % 360) + 360) % 360) * 240) % 86_400; return `${Math.floor(t / 3600)}h ${Math.floor((t % 3600) / 60).toString().padStart(2, '0')}m ${(t % 60).toString().padStart(2, '0')}s`; };
const dms = (deg: number) => { const t = Math.round(Math.abs(deg) * 60); return `${deg < 0 ? '−' : '+'}${Math.floor(t / 60)}° ${(t % 60).toString().padStart(2, '0')}′`; };
const arcmin = (rad: number) => { const a = rad / DEG * 60; return a.toFixed(a < 10 ? 1 : 0); };
const clock = (tt: number | null) => (tt === null ? '—' : formatInstant(tt).slice(11, 16) + ' UTC');

/** When in a year the target is inside Roman's field of regard, with the observation marked. */
function VisibilityStrip({ im }: { im: SkyImage }) {
  const version = useApp((s) => s.dataVersion);
  const data = useMemo(() => {
    const track = engine.system.roman;
    if (!track) return null;
    const center = im.obs?.mid ?? engine.tt;
    const start = Math.max(track.start, center - 182.6), end = Math.min(track.end, start + 365.25);
    const v = visibilityWindows(im.dir, (t) => craftToSun(track, t)!, ROMAN_FIELD_OF_REGARD, start, end - 0.01, 1);
    return { start, end, ...v };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [im, version]);
  if (!data) return null;
  const x = (t: number) => ((t - data.start) / (data.end - data.start)) * 100;
  return (
    <div className="strip" title="Green: target inside Roman’s 54°–126° Sun-angle band">
      <svg viewBox="0 0 100 10" preserveAspectRatio="none">
        <rect x="0" y="2" width="100" height="6" fill="rgba(255,90,60,0.35)" />
        {data.windows.map((w) => <rect key={w.start} x={x(w.start)} y="2" width={x(w.end) - x(w.start)} height="6" fill="#4fd08a" />)}
        {im.obs && <rect x={x(im.obs.mid) - 0.4} y="0" width="0.8" height="10" fill="#fff" />}
      </svg>
      <div className="strip-labels"><span>{formatInstant(data.start).slice(0, 10)}</span><span>observable {(data.fraction * 100).toFixed(0)}% of this year</span><span>{formatInstant(data.end).slice(0, 10)}</span></div>
    </div>
  );
}

export function ImageCard({ im }: { im: SkyImage }) {
  const [site, setSite] = useState('rubin');
  const layers = useApp((s) => s.layers);
  const toggle = useApp((s) => s.toggleLayer);
  const mode = useApp((s) => s.viewMode);
  const capturing = useCapture((c) => c.recording !== null || c.busy);
  const focus = useApp((s) => s.focus);
  const romanNow = useApp((s) => s.available.roman);
  const tel = telescopeInfo(im.telescope);
  const isRoman = im.telescope === 'Roman';
  const check = useImages((s) => s.checks[im.id]);
  const corrected = (im.m.wcs as { corrected?: string } | null)?.corrected;
  const sourcePage = (im.m.release as { sourcePage?: string | null }).sourcePage?.replace(/^http:/, 'https:');
  const images = useImages((s) => s.images);
  const comparing = useImages((s) => s.compare);
  const others = useMemo(() => overlapping(im, images), [im, images]);
  const exposures = useImages((s) => s.exposures[im.id]);
  const exposureIndex = useImages((s) => s.exposureIndex);
  const { m } = im;
  const sys = engine.system;
  const c = vecToRaDec(im.dir);
  // Roman and Webb have a trajectory to place them at the observation; Hubble's orbit is only known near today.
  const track = im.telescope === 'Hubble' || !tel.craft ? null : sys.tracks[tel.craft] ?? null;
  const regard = isRoman ? ROMAN_FIELD_OF_REGARD : JWST_FIELD_OF_REGARD;

  // Geometry at the observation midpoint, from the telescope's trajectory.
  const atObs = useMemo(() => {
    if (!im.obs || !track) return null;
    const toSun = craftToSun(track, im.obs.mid);
    const p = track.positionAt(im.obs.mid);
    if (!toSun || !p) return null;
    return { sunAngle: sunAngleDeg(im.dir, toSun), fromEarth: Math.hypot(p[0], p[1], p[2]) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [im, track]);
  const sunAngleNow = isRoman && romanNow ? sunAngleDeg(im.dir, sys.graph.relative('sun', 'roman')) : null;

  const s = BODY_BY_ID.get(site)!;
  const [lat, lon] = s.geodetic!;
  const sky = altAz(im.dir, lat, lon, engine.tt);
  const rs = useMemo(() => riseSet(im.dir, lat, lon, engine.tt), [im, lat, lon, Math.floor(engine.tt * 48)]); // eslint-disable-line react-hooks/exhaustive-deps

  const hubbleBlocked = useMemo(() => {
    const h = sys.tles.hubble;
    if (!h) return null;
    const orbit = [];
    for (let i = 0; i < 180; i++) { const p = h.positionAt(engine.tt + (i / 180) * h.periodDays); if (p) orbit.push(p); }
    return orbit.length ? occultedFraction(orbit, im.dir) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [im, Math.floor(engine.tt * 4)]);

  const exp = exposures?.[exposureIndex];
  const top = m.tiles ? dziMaxLevel(m.tiles) : 0;
  const lookingFromRoman = mode === 'look' && !!tel.craft && focus === tel.craft;
  // Chandra and Euclid have a path in the app but their pictures here carry no dates: the view is from where the telescope is at the shown time.
  const fromShownTime = !!tel.craft && im.telescope !== 'Hubble' && !im.obs;
  const released = m.releaseDate ? /\d{4}/.exec(m.releaseDate)?.[0] : null;
  const lookingFromSite = mode === 'look' && BODY_BY_ID.get(focus)?.kind === 'site';

  return (
    <section className="card imagecard">
      <button className="close" onClick={() => selectImage(null)} aria-label="Close image details">×</button>
      {UI2 && m.preview && (
        <button className="card-picture" disabled={!(m.tiles && im.wcs)} onClick={() => useApp.getState().set({ viewer: im.id })} title="Open the whole image and zoom in (V)" aria-label={`Open ${im.title} full size`}>
          <img src={m.preview.file} alt="" loading="lazy" />
        </button>
      )}
      <h3 style={UI2 ? undefined : { color: im.color }}>{im.title}</h3>
      <p className="dim imagecard-from">{tel.full}{tel.light ? ` · ${tel.light}` : ''}{m.instrument ? ` · ${m.instrument}` : ''}{!isRoman && released ? ` · released ${released}` : ''}</p>
      <p>{m.curated.summary}</p>

      {m.tiles && im.wcs && <button className="primary" onClick={() => useApp.getState().set({ viewer: im.id })} title="Open the whole image flat, with nothing in the way, and zoom to single pixels (V)">Explore the full image</button>}
      {allTours().some((t) => t.id === `image:${im.id}`) && <button onClick={() => startTour(`image:${im.id}`)} title="A short guided tour of this picture: where it is on the sky, how the telescope saw it, what lies near it">Take the guided tour</button>}
      <button className="clip-button" disabled={capturing} onClick={() => void clipOfImage(im.id)} title="A 12-second tall video (9:16) that pushes in on this picture where it sits on the sky, with its title and credits. For Reels, Shorts and TikTok; more choices are in the Capture menu.">Make a clip</button>
      <div className="viewfrom dim">View it from</div>
      <div className="viewmodes" role="group" aria-label="Viewpoint">
        <button className={mode === 'look' && focus === 'eye' ? 'active' : ''} onClick={() => zoomFromHere(im.id)} title="Stay where you are, turn to the image and zoom in on it in place (or double-click the image in space)">Here</button>
        {tel.craft && <button className={lookingFromRoman ? 'active' : ''} onClick={() => viewFromTelescope(im.id)} title={im.telescope === 'Hubble' ? 'Sit at Hubble as it orbits now and look at the target. Where Hubble was on its orbit when it took this picture is not known here.' : fromShownTime ? `Sit at ${tel.label} where it is at the shown time and look at the target. When this picture was taken is not in its source record.` : `Sit at ${tel.label} when the image was taken and look at the target`}>{tel.label}</button>}
        <button className={lookingFromSite ? 'active' : ''} onClick={() => viewFromSite(im.id, site)} title="Stand at a ground observatory now and look toward the target">Earth</button>
        <button className={mode === 'orbit' ? 'active' : ''} onClick={godView} title="Outside (god) view">Outside</button>
      </div>
      {others.length > 0 && (
        <div className="comparewith">
          {others.map((o) => {
            const on = comparing && [comparing.a, comparing.b].includes(im.id) && [comparing.a, comparing.b].includes(o.id);
            return (
              <button key={o.id} className={on ? 'active' : ''} aria-pressed={!!on} onClick={() => (on ? endCompare() : startCompare(im.id, o.id))} title={`${o.title} covers some of the same sky. Put the two either side of a divider you can drag, or blink between them.`}>
                {on ? 'Stop comparing' : `Compare with ${telescopeInfo(o.telescope).label}’s ${o.telescope === im.telescope ? o.title : 'view'}`}
              </button>
            );
          })}
        </div>
      )}
      {im.distanceKm && <button onClick={() => showInDepth(im.id)} title="Step back until the Sun and this target are both in view">Show its distance in 3D</button>}
      {mode === 'look' && <p className="hint">Drag to pan, scroll to zoom{m.tiles ? (m.tiles.local ? ` (shown here at ${m.tiles.width.toLocaleString('en-US')} × ${m.tiles.height.toLocaleString('en-US')} pixels)` : ` (full resolution is ${(m.tiles.width / 1000).toFixed(0)}k × ${(m.tiles.height / 1000).toFixed(0)}k pixels)`) : ''}.</p>}

      <h4>On the sky</h4>
      <dl>
        <div><dt>Center</dt><dd>RA {hms(c.ra / DEG)}, Dec {dms(c.dec / DEG)}</dd></div>
        <div><dt>Constellation</dt><dd>{m.release.constellation ?? '—'}</dd></div>
        {im.wcs && <div><dt>Field</dt><dd>{arcmin(im.wcs.fieldSize[0])}′ × {arcmin(im.wcs.fieldSize[1])}′; image “up” is {((im.wcs.upPositionAngle + 360) % 360).toFixed(1)}° east of north</dd></div>}
        {!im.wcs && <div><dt>Field</dt><dd>{m.fieldArcsec}″ across ({m.instrument})</dd></div>}
        <div><dt>Distance</dt><dd>{m.curated.distancePc ? formatDistance(m.curated.distancePc * PC_KM) : '—'}<small> {m.curated.distanceSource}</small>{m.release.distance && <small> Release text: {m.release.distance}.</small>}{im.distanceKm && <small> The light arriving now left {formatYears(lightTravelYears(im.distanceKm))} ago{dependsOnCosmology(im.distanceKm) ? ` (${COSMOLOGY_NAME})` : ''}.</small>}</dd></div>
      </dl>

      <h4>When and from where</h4>
      {im.obs && !m.observation ? (
        <dl>
          <div><dt>Taken</dt><dd>{m.release.exposureDates}<small> (dates as listed on the release page)</small></dd></div>
          {atObs && <div><dt>{tel.label} was</dt><dd>{formatDistance(atObs.fromEarth)} from Earth, near L2</dd></div>}
          {atObs && <div><dt>Sun angle</dt><dd>{atObs.sunAngle.toFixed(1)}° — {inFieldOfRegard(atObs.sunAngle, regard) ? 'inside' : 'OUTSIDE'} {tel.label}’s {regard.min}°–{regard.max}° band</dd></div>}
        </dl>
      ) : im.obs && m.observation ? (
        <dl>
          <div><dt>Taken</dt><dd>{formatInstant(im.obs.start).slice(0, 16)} to {formatInstant(im.obs.end).slice(0, 16)} UTC</dd></div>
          <div><dt>Exposures</dt><dd>{m.observation.exposures} ({(m.observation.exposureSeconds / 3600).toFixed(1)} h open shutter), filters {m.observation.filters.join(', ')}</dd></div>
          {atObs && <div><dt>Roman was</dt><dd>{formatDistance(atObs.fromEarth)} from Earth</dd></div>}
          {atObs && <div><dt>Sun angle</dt><dd>{atObs.sunAngle.toFixed(1)}° — {inFieldOfRegard(atObs.sunAngle, ROMAN_FIELD_OF_REGARD) ? 'inside' : 'OUTSIDE'} the 54°–126° band</dd></div>}
        </dl>
      ) : (
        <p className="dim">{isRoman ? 'Observation date not published.' : `Exposure dates are not listed in the source record${released ? `; the picture was released in ${released}` : ''}.${im.telescope === 'Hubble' ? ' Hubble circles Earth about every 95 minutes, so it took this from low Earth orbit.' : ''}${tel.noCraft ? ` ${tel.noCraft}` : ''}`}</p>
      )}
      {sunAngleNow !== null && <dl><div><dt>At shown time</dt><dd>{sunAngleNow.toFixed(1)}° from the Sun: {inFieldOfRegard(sunAngleNow, ROMAN_FIELD_OF_REGARD) ? 'Roman could point here' : 'Roman could not point here'}</dd></div></dl>}
      {isRoman && <VisibilityStrip im={im} />}
      {im.obs && <button onClick={() => goToObservation(im.id)}>Go to observation time</button>}

      {exposures && exposures.length > 0 && exp && (
        <>
          <h4>Detector layout, exposure {exposureIndex + 1} of {exposures.length}</h4>
          <input type="range" min={0} max={exposures.length - 1} value={exposureIndex} aria-label="Exposure" onChange={(e) => useImages.setState({ exposureIndex: Number(e.target.value) })} />
          <p className="hint">{exp.filter}, {exp.exptime.toFixed(0)} s, started {formatInstant(mjdUtcToTt(exp.mjdStart)).slice(0, 19)} UTC, {Object.keys(exp.detectors).length} of 18 detectors in the archive.{' '}
            <button className="link" onClick={() => { setTime(mjdUtcToTt(exp.mjdStart)); useApp.getState().set({ playing: false }); }}>Set clock to this exposure</button>
          </p>
        </>
      )}

      <h4>From the ground, at the shown time</h4>
      <label className="row"><span>Site</span>
        <select value={site} onChange={(e) => setSite(e.target.value)}>{SITES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
      </label>
      <dl>
        <div><dt>Altitude</dt><dd>{sky.alt.toFixed(1)}° ({sky.alt > 0 ? 'above' : 'below'} the horizon), azimuth {sky.az.toFixed(0)}°</dd></div>
        <div><dt>Next 24 h</dt><dd>{rs.rise === null && rs.set === null ? (sky.alt > 0 ? 'never sets' : 'never rises') : `rises ${clock(rs.rise)}, sets ${clock(rs.set)}`}; highest {rs.maxAlt.toFixed(0)}°</dd></div>
        {hubbleBlocked !== null && <div><dt>From Hubble</dt><dd>Earth hides this target for {(hubbleBlocked * 100).toFixed(0)}% of each orbit</dd></div>}
      </dl>

      <h4>Overlays</h4>
      <div className="checks">
        {(['detectors', 'compare', 'lineOfSight', 'forRoman'] as const).filter((k) => isRoman || k === 'compare').map((k) => (
          <label key={k}><input type="checkbox" checked={layers[k]} onChange={() => toggle(k)} /> {{ detectors: 'Detector layout', compare: 'Camera fields of view', lineOfSight: 'Line of sight', forRoman: 'Field of regard' }[k]}</label>
        ))}
      </div>
      {layers.compare && (
        <ul className="legend">
          <li><i style={{ background: MOON_COLOR }} />Full Moon ({MOON_DIAMETER_ARCSEC}″ across)</li>
          {INSTRUMENTS.map((x) => <li key={x.key}><i style={{ background: x.color }} />{x.label} ({x.published.text})</li>)}
        </ul>
      )}

      <h4>Release details</h4>
      <dl>
        {m.release.objectName && <div><dt>Object</dt><dd>{m.release.objectName}{m.release.objectDescription ? ` — ${m.release.objectDescription}` : ''}</dd></div>}
        {m.release.filters && <div><dt>Filters listed</dt><dd>{m.release.filters.join(', ')}</dd></div>}
        {m.release.colors && <div><dt>Colors</dt><dd>{m.release.colors}</dd></div>}
        {m.program && <div><dt>Program</dt><dd>{m.program}</dd></div>}
        {m.release.credit && <div><dt>Credit</dt><dd>{m.release.credit}{m.release.imageProcessing ? `. Image processing: ${m.release.imageProcessing}` : ''}</dd></div>}
        {m.license && <div><dt>License</dt><dd>{m.license}</dd></div>}
        {m.original && <div><dt>Original</dt><dd>{m.original.width.toLocaleString('en-US')} × {m.original.height.toLocaleString('en-US')} pixels, on the source page</dd></div>}
        <div><dt>Source</dt><dd><a href={m.pageUrl} target="_blank" rel="noreferrer">{/astropix\.org/.test(m.pageUrl) ? 'AstroPix record' : /esawebb\.org/.test(m.pageUrl) ? 'ESA/Webb image page' : /esahubble\.org/.test(m.pageUrl) ? 'ESA/Hubble image page' : /science\.nasa\.gov/.test(m.pageUrl) ? 'NASA Science image page' : m.kind === 'image' ? 'STScI image page' : 'NASA first-images page'}</a>{sourcePage && <>, <a href={sourcePage} target="_blank" rel="noreferrer">release page</a></>}</dd></div>
      </dl>

      <div className="badges">
        {m.kind === 'marker' && <Badge kind="approximate" note="Released as a video with no astrometry, filter or date. Only the star’s catalog position and the coronagraph’s 7.2″ field are drawn; the video is not mapped." />}
        {m.kind === 'image' && m.tiles?.local && <Badge kind="simplified" note={`Placed with the astrometry published ${/astropix\.org/.test(m.pageUrl) ? 'in the picture’s AstroPix record' : m.license ? 'in ESA’s archive record' : 'in the image file'} (gnomonic projection). ${m.original && m.tiles.width < m.original.width ? `Shown at ${m.tiles.width.toLocaleString('en-US')} × ${m.tiles.height.toLocaleString('en-US')} pixels, reduced from the ${m.original.width.toLocaleString('en-US')} × ${m.original.height.toLocaleString('en-US')} original; the full-resolution file is on the source page.` : `Shown at full resolution, ${m.tiles.width.toLocaleString('en-US')} × ${m.tiles.height.toLocaleString('en-US')} pixels, re-encoded as JPEG tiles for this site.`}`} />}
        {check && <Badge kind="checked" note={check.confirmed === 'survey'
          ? `Checked independently: laid on the sky as placed here, this picture matches the ${check.survey} survey, and matches it far better than any flipped or turned version of itself.`
          : `Checked independently against a landmark: ${check.landmark}.`} />}
        {corrected && <Badge kind="approximate" note={`Corrected: ${corrected}`} />}
        {m.wcs?.approximate && <Badge kind="approximate" note={`The source says of this picture’s position: “${m.wcs.approximate}”`} />}
        {!isRoman && im.obs && <Badge kind="approximate" note={`Only whole observing days are published${im.obs.end - im.obs.start > 2 ? ', and this picture combines exposures from several dates' : ''}; ${tel.label} is placed at the middle of that span.`} />}
        {fromShownTime && <Badge kind="simplified" note={`“View it from ${tel.label}” puts you where ${tel.label} is at the shown time. Where it was when the picture was taken is not reconstructed, because the source record gives no dates.`} />}
        {im.telescope === 'Hubble' && <Badge kind="simplified" note="“View it from Hubble” puts you on Hubble’s orbit as it is now (the clock jumps to the present if it is far from it). Its place on that orbit when the picture was taken is not reconstructed." />}
        {m.kind === 'image' && !m.tiles?.local && <Badge kind="simplified" note={`Placed with the astrometry published in the image file (gnomonic projection). Tiles to level ${m.tiles?.mirroredMaxLevel} of ${top} are stored locally; deeper zoom loads from STScI through the dev server${import.meta.env.DEV ? '' : ' and is unavailable in this build'}.`} />}
        {m.observation && m.release.filters && m.observation.filters.join() !== [...m.release.filters].sort().join() && <Badge kind="approximate" note="The archive’s filters for this frame differ from the release’s list; both are shown as published." />}
        {m.observation && m.observation.exposures < 10 && <Badge kind="approximate" note={`Only ${m.observation.exposures} exposures of this field are public in the archive, so the times shown may cover just part of the observation.`} />}
        <Badge kind="simplified" note={`${im.telescope === 'Hubble' || !tel.craft || fromShownTime ? '“From the ground”' : `Line of sight and Sun angle use ${tel.label}’s position; “from the ground”`} ignores refraction, weather and daylight.`} />
        {layers.compare && <Badge kind="simplified" note="Camera fields of view: detector shapes, sizes and gaps are from STScI’s aperture files, but the roll is illustrative (each camera is drawn upright, not at the angle a telescope actually held), and the cameras of one telescope are drawn around one center although they look at slightly different patches of sky." />}
        {comparing && <Badge kind="simplified" note="Comparing: each picture is placed by its own published astrometry, so the two can be offset by a few arcseconds. Their colors stand for different filters and are not comparable." />}
      </div>
    </section>
  );
}
