/** Find anything by name: telescopes, planets, Roman's images, galaxies, named stars, constellations. */
import { useMemo, useRef, useState } from 'react';
import { raDecToVec } from '../core/frames';
import { DEG, type Vec3 } from '../core/vec';
import { engine, enterLook, exitLook, goToTier, lookToward, focusOn, setFocus } from '../engine';
import { BODIES, type BodyInfo } from '../ephem/system';
import { selectImage } from '../images/actions';
import { telescopeInfo, useImages } from '../images/catalog';
import { hostDistancePc, planetCount, useHosts } from '../sky/hosts';
import { FEATURED_SYSTEMS } from '../sky/systems';
import { visitSystem } from '../sky/visit';
import { useSky } from '../sky/data';
import { parseSkyPosition } from '../sky/measure';
import { formatDec, formatRa } from '../images/format';
import { useGalaxies } from '../sky/galaxies';
import { useApp } from '../state/store';

interface Hit { label: string; kind: string; go: () => void }

function focusBody(b: BodyInfo): void {
  exitLook();
  if (b.id === 'galcenter') return goToTier(5);
  if (b.id === 'ssb') return goToTier(4);
  if (b.kind === 'spacecraft' || b.kind === 'comet' || b.kind === 'asteroid') return focusOn(b.id);
  setFocus(b.id);
  // Close enough to see the thing, far enough to see where it is.
  engine.cam.targetDist = b.radiusKm ? b.radiusKm * 7 : b.kind === 'site' ? 20_000 : b.parent === 'earth' && engine.system.distance(b.id, 'earth') < 1e5 ? 40_000 : 5e5;
}
/** Swing the view to a direction on the sky and mark it. */
function pinSky(label: string, dir: Vec3): void {
  useApp.getState().set({ pin: { label, dir } });
  // Near a planet the focus would sit in front of the spot, so look out at the sky from Earth instead.
  if (engine.cam.mode === 'look' || useApp.getState().tier > 3) lookToward(dir);
  else enterLook('earth', dir, 60);
}

export function Search() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const images = useImages((s) => s.images);
  const stars = useSky((s) => s.namedStars);
  const constellations = useSky((s) => s.constellations);
  const galaxies = useGalaxies((s) => s.local);
  const hosts = useHosts((s) => s.hosts);

  const index = useMemo<Hit[]>(() => [
    ...images.map((im) => ({ label: im.title, kind: `${telescopeInfo(im.telescope).label} image`, go: () => selectImage(im.id) })),
    ...BODIES.map((b) => ({ label: b.label, kind: b.kind === 'spacecraft' ? 'telescope' : b.kind === 'site' ? 'observatory' : b.kind === 'galactic' || b.kind === 'point' ? 'place' : b.kind, go: () => focusBody(b) })),
    ...galaxies.map((g) => ({ label: g.label, kind: 'galaxy', go: () => { const d = Math.hypot(...g.pos); pinSky(g.label, [g.pos[0] / d, g.pos[1] / d, g.pos[2] / d]); } })),
    ...constellations.map((c) => ({ label: c.name, kind: 'constellation', go: () => pinSky(c.name, raDecToVec(c.label[0] * DEG, c.label[1] * DEG)) })),
    ...hosts.map((h) => ({ label: h[0], kind: `star with ${planetCount(h[4])} · fly to its system`, go: () => { void visitSystem(h[0]).then((ok) => { if (!ok) { const d = hostDistancePc(h); pinSky(h[0], [h[1] / d, h[2] / d, h[3] / d]); } }); } })),
    // The better-known names of a few systems the archive lists under another name.
    ...FEATURED_SYSTEMS.filter((f) => f.label).map((f) => ({ label: f.label!, kind: `planetary system · ${f.why}`, go: () => { void visitSystem(f.host); } })),
    ...stars.map((s) => ({ label: s.name, kind: `star in ${s.con}`, go: () => pinSky(s.name, raDecToVec(s.ra * DEG, s.dec * DEG)) })),
  ], [images, stars, constellations, galaxies, hosts]);

  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    // A typed sky position goes first: "5h 34m 32s +22 00 52" or "83.63 22.01".
    const pos = parseSkyPosition(q);
    const spot: Hit[] = pos ? [{ label: `RA ${formatRa(pos.ra)}, Dec ${formatDec(pos.dec)}`, kind: 'sky position', go: () => pinSky(`${formatRa(pos.ra)} ${formatDec(pos.dec)}`, raDecToVec(pos.ra, pos.dec)) }] : [];
    const starts = index.filter((h) => h.label.toLowerCase().startsWith(t));
    const contains = index.filter((h) => !h.label.toLowerCase().startsWith(t) && h.label.toLowerCase().includes(t));
    starts.sort((x, y) => x.label.length - y.label.length);
    return [...spot, ...starts, ...contains].slice(0, 8);
  }, [q, index]);

  const choose = (h: Hit | undefined) => {
    if (!h) return;
    h.go();
    setQ(''); setOpen(false);
    input.current?.blur();
  };
  return (
    <div className="search">
      <input
        ref={input} id="search" type="search" placeholder="Search  /" value={q} aria-label="Search for a telescope, image, planet, star or galaxy" autoComplete="off"
        onChange={(e) => { setQ(e.target.value); setOpen(true); setSel(0); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(hits.length - 1, s + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
          else if (e.key === 'Enter') choose(hits[sel]);
          else if (e.key === 'Escape') { setQ(''); input.current?.blur(); }
        }}
      />
      {open && hits.length > 0 && (
        <ul role="listbox">
          {hits.map((h, i) => (
            <li key={`${h.kind}:${h.label}:${i}`} role="option" aria-selected={i === sel} className={i === sel ? 'sel' : ''} onMouseDown={(e) => { e.preventDefault(); choose(h); }} onMouseEnter={() => setSel(i)}>
              <span>{h.label}</span><small>{h.kind}</small>
            </li>
          ))}
        </ul>
      )}
      {open && q.trim() && hits.length === 0 && <ul><li className="none">Nothing by that name</li></ul>}
    </div>
  );
}
