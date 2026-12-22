/** Find anything by name: telescopes, planets, Roman's images, galaxies, named stars, constellations. */
import { useMemo, useRef, useState } from 'react';
import { useImages } from '../images/catalog';
import { useSky } from '../sky/data';
import { useGalaxies } from '../sky/galaxies';
import { useHosts } from '../sky/hosts';
import { buildIndex, findHits, type Hit } from './find';
import { runIdea, showing, suggest, today, useDiscover } from '../discover';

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

  const index = useMemo(() => buildIndex(images, stars, constellations, galaxies, hosts), [images, stars, constellations, galaxies, hosts]);
  const typed = useMemo(() => findHits(q, index), [q, index]);
  const suggesting = useDiscover((s) => s.on);
  // With nothing typed, the box offers three things to try that suit what is on screen.
  const ideas = useMemo<Hit[]>(() => (open && !q.trim() && suggesting ? suggest(showing(), today()).slice(0, 3).map((i) => ({ label: i.title, kind: i.kind.toLowerCase(), go: () => runIdea(i.id) })) : []), [open, q, suggesting]);
  const hits = q.trim() ? typed : ideas;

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
          {!q.trim() && <li className="hint" role="presentation">Try one of these</li>}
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
