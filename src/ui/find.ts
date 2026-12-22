/** Everything that can be found by name, and how to go to it. Shared by the search box and the iPhone and Mac apps. */
import { raDecToVec } from '../core/frames';
import { DEG, type Vec3 } from '../core/vec';
import { engine, enterLook, exitLook, goToTier, lookToward, focusOn, setFocus } from '../engine';
import { BODIES, type BodyInfo } from '../ephem/system';
import { selectImage } from '../images/actions';
import { telescopeInfo, useImages } from '../images/catalog';
import { formatDec, formatRa } from '../images/format';
import { HOLES } from '../sky/blackholes';
import { useSky } from '../sky/data';
import { useGalaxies } from '../sky/galaxies';
import { visitHole } from '../sky/holeVisit';
import { hostDistancePc, planetCount, useHosts } from '../sky/hosts';
import { parseSkyPosition } from '../sky/measure';
import { FEATURED_SYSTEMS } from '../sky/systems';
import { visitSystem } from '../sky/visit';
import { useApp } from '../state/store';
import { ideas, runIdea } from '../discover';

export interface Hit { label: string; kind: string; go: () => void; /** The picture this is, if it is one. */ image?: string; /** The idea from discover.ts this is, if it is one. */ idea?: string; /** Other words it is found by. */ words?: string }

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

type Images = ReturnType<typeof useImages.getState>['images'];
type Sky = ReturnType<typeof useSky.getState>;
type Galaxies = ReturnType<typeof useGalaxies.getState>['local'];
type Hosts = ReturnType<typeof useHosts.getState>['hosts'];

export function buildIndex(images: Images, stars: Sky['namedStars'], constellations: Sky['constellations'], galaxies: Galaxies, hosts: Hosts): Hit[] {
  return [
    ...images.map((im) => ({ label: im.title, kind: `${telescopeInfo(im.telescope).label} image`, go: () => selectImage(im.id), image: im.id })),
    ...BODIES.map((b) => ({ label: b.label, kind: b.kind === 'spacecraft' ? 'telescope' : b.kind === 'site' ? 'observatory' : b.kind === 'galactic' || b.kind === 'point' ? 'place' : b.kind, go: () => focusBody(b) })),
    ...galaxies.map((g) => ({ label: g.label, kind: 'galaxy', go: () => { const d = Math.hypot(...g.pos); pinSky(g.label, [g.pos[0] / d, g.pos[1] / d, g.pos[2] / d]); } })),
    ...constellations.map((c) => ({ label: c.name, kind: 'constellation', go: () => pinSky(c.name, raDecToVec(c.label[0] * DEG, c.label[1] * DEG)) })),
    ...hosts.map((h) => ({ label: h[0], kind: `star with ${planetCount(h[4])} · fly to its system`, go: () => { void visitSystem(h[0]).then((ok) => { if (!ok) { const d = hostDistancePc(h); pinSky(h[0], [h[1] / d, h[2] / d, h[3] / d]); } }); } })),
    ...HOLES.flatMap((h) => [h.label, ...(h.id === 'sgra' ? ['Sgr A*', 'Milky Way’s black hole'] : ['Messier 87’s black hole'])].map((label) => ({ label, kind: 'black hole · fly to it', go: () => { visitHole(h.id); } }))),
    // The better-known names of a few systems the archive lists under another name.
    ...FEATURED_SYSTEMS.filter((f) => f.label).map((f) => ({ label: f.label!, kind: `planetary system · ${f.why}`, go: () => { void visitSystem(f.host); } })),
    ...stars.map((s) => ({ label: s.name, kind: `star in ${s.con}`, go: () => pinSky(s.name, raDecToVec(s.ra * DEG, s.dec * DEG)) })),
    // Tours, ways of looking and notable places: found by what they are about as well as by name.
    ...ideas().map((i) => ({ label: i.title, kind: i.kind.toLowerCase(), go: () => runIdea(i.id), idea: i.id, words: i.words })),
  ];
}

/** The best `most` matches: names that start with the words first, shortest first. */
export function findHits(q: string, index: Hit[], most = 8): Hit[] {
  const t = q.trim().toLowerCase();
  if (!t) return [];
  // A typed sky position goes first: "5h 34m 32s +22 00 52" or "83.63 22.01".
  const pos = parseSkyPosition(q);
  const spot: Hit[] = pos ? [{ label: `RA ${formatRa(pos.ra)}, Dec ${formatDec(pos.dec)}`, kind: 'sky position', go: () => pinSky(`${formatRa(pos.ra)} ${formatDec(pos.dec)}`, raDecToVec(pos.ra, pos.dec)) }] : [];
  const starts = index.filter((h) => h.label.toLowerCase().startsWith(t));
  const contains = index.filter((h) => !h.label.toLowerCase().startsWith(t) && h.label.toLowerCase().includes(t));
  // A tour or a way of looking is also found by what it is about ("birthday", "eclipse"), from three letters on.
  const about = t.length < 3 ? [] : index.filter((h) => h.words && !h.label.toLowerCase().includes(t) && h.words.split(' ').some((w) => w.startsWith(t)));
  starts.sort((x, y) => x.label.length - y.label.length);
  // Room is kept for up to two of those, so a planet's tour is offered beside the planet.
  const named = [...spot, ...starts, ...contains], keep = Math.min(about.length, 2);
  return [...named.slice(0, most - keep), ...about, ...named.slice(most - keep)].slice(0, most);
}
