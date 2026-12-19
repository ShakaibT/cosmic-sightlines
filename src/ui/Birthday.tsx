/** The panel of Your birthday sky: a date box, what each telescope was looking at, the birthday star, the light bubble and the share card. */
import { useState } from 'react';
import { useCapture } from '../capture/capture';
import { CRAFT_NAMES, CRAFTS, FIRST_YEAR, dayWords, galleryMatch, highestAltitude, lyWords, minutesWords, starFit, tidyTarget, type Craft, type Pick, type YearPick } from '../sky/birthday';
import { constellationName, saveBirthdayCard } from '../sky/birthdayCard';
import { closeBirthday, galleryPlaces, setBirthDate, setWithYear, showBubble, showObservation, showStar, useBirthday } from '../sky/birthdaySky';
import { useApp } from '../state/store';
import { Badge } from './Badge';

/** How many other years are listed before "Show more". */
const FEW = 4;

function Seen({ craft, year, name, ra, dec, minutes, instrument }: { craft: Craft; year: number; name: string; ra: number; dec: number; minutes: number; instrument: string }) {
  const picture = galleryMatch(ra, dec, galleryPlaces());
  return (
    <li>
      <button onClick={() => showObservation(craft, year, name, ra, dec)} title="Turn the view to this place on the sky and mark it">
        <b>{tidyTarget(name)}</b>
        <small>{[String(year), instrument, minutesWords(minutes), picture ? `in the gallery: ${picture.title}` : ''].filter(Boolean).join(' · ')}</small>
      </button>
    </li>
  );
}

function CraftPart({ craft }: { craft: Craft }) {
  const date = useBirthday((s) => s.date)!, onDay = useBirthday((s) => s.onDay[craft]), others = useBirthday((s) => s.otherYears[craft]) ?? [];
  const [all, setAll] = useState(false);
  const flew = date.y >= FIRST_YEAR[craft];
  return (
    <section className="birth-craft">
      <h4>{CRAFT_NAMES[craft]}</h4>
      {flew && onDay && onDay.length > 0 && <ul className="birth-list">{onDay.map((p: Pick) => <Seen key={`${p[0]}${p[3]}`} craft={craft} year={date.y} name={p[0]} ra={p[1]} dec={p[2]} minutes={p[4]} instrument={p[5]} />)}</ul>}
      {flew && (!onDay || onDay.length === 0) && <p className="dim">Nothing in the log for that day: the telescope was between targets, in calibration, or not yet at work.</p>}
      {!flew && <p className="dim">{CRAFT_NAMES[craft]} had not flown yet. On the same day in later years:</p>}
      {flew && others.length > 0 && <p className="dim">The same day in other years:</p>}
      {others.length > 0 && <ul className="birth-list">{(all ? others : others.slice(0, FEW)).map((p: YearPick) => <Seen key={p[0]} craft={craft} year={p[0]} name={p[1]} ra={p[2]} dec={p[3]} minutes={p[4]} instrument={p[5]} />)}</ul>}
      {others.length > FEW && !all && <button className="birth-more" onClick={() => setAll(true)}>Show all {others.length} years</button>}
      {!flew && others.length === 0 && <p className="dim">Nothing yet for this day of the year.</p>}
    </section>
  );
}

export function BirthdayPanel() {
  const b = useBirthday();
  const place = useApp((s) => s.nightPlace);
  const busy = useCapture((c) => c.busy || c.recording !== null);
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  if (!b.open) return null;
  const today = new Date(), max = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const go = async (value: string) => { setText(value); setBad(value.length === 10 && !(await setBirthDate(value))); if (value.length !== 10) void setBirthDate(''); };
  const s = b.star?.star;
  const high = s && place ? highestAltitude(place.lat, s[2]) : null;
  return (
    <section className="panel nightbox birthbox" role="group" aria-label="Your birthday sky">
      <div className="bar"><span>Your birthday sky</span><button onClick={closeBirthday} aria-label="Leave your birthday sky" title="Leave">×</button></div>
      <label className="birth-date">Your date of birth
        <input type="date" value={text} min="1900-01-01" max={max} onChange={(e) => void go(e.target.value)} />
      </label>
      <small>The date stays in this page. It is not stored and is never put in a link.</small>
      {bad && <p role="alert">That is not a date this can use: it must be a real day, not in the future.</p>}
      {b.error && <p role="alert">Could not load the observing log ({b.error}).</p>}
      {b.loading && <p className="dim" role="status">Reading the observing log…</p>}
      {b.date && !b.loading && !b.error && (
        <>
          <h3 className="birth-day">{dayWords(b.date, true)}</h3>
          <div className="birth-part">
            <h4>Your birthday star</h4>
            {s && b.star ? (
              <>
                <button className="birth-star" onClick={showStar} title="Turn the view to this star and mark it"><b>{s[0]}</b><small>{lyWords(s[4], s[5])} away, in {constellationName(s[6])}, magnitude {s[3].toFixed(1)}</small></button>
                <p>{starFit(b.star)} Next year it will be a different star.</p>
                {high !== null && <p className="dim">{high > 0 ? `From ${place!.name} it climbs to ${Math.round(Math.min(90, high))}° above the horizon at its highest.` : `It never rises at ${place!.name}.`}</p>}
              </>
            ) : <p>Light that left the Sun’s neighborhood on the day you were born has not reached another star yet. The nearest, Alpha Centauri, is 4.3 light-years away.</p>}
            <button onClick={showBubble} disabled={b.age <= 0} title="Step out to the Sun's neighborhood and draw a sphere as many light-years out as your age">Show your light bubble</button>
            <p className="dim">{b.age.toFixed(1)} light-years in every direction{b.inBubble !== null ? `: ${b.inBubble.toLocaleString('en-US')} stars of this site’s catalog are inside it` : ''}.</p>
          </div>
          {CRAFTS.map((c) => <CraftPart key={c} craft={c} />)}
          <div className="birth-part">
            <h4>Share card</h4>
            <label className="check"><input type="checkbox" checked={b.withYear} onChange={(e) => setWithYear(e.target.checked)} /> Show the year on the card</label>
            <div className="row">
              <button disabled={busy} onClick={() => void saveBirthdayCard('portrait')}>Save 4:5</button>
              <button disabled={busy} onClick={() => void saveBirthdayCard('wide')}>Save wide</button>
            </div>
            <small>The card is the view as it stands, with {b.seen ? `${b.seen.target}, ` : ''}your star and the credits. Pick an observation above to name it on the card.</small>
          </div>
          <Badge kind="simplified" note="Target names are as the observers typed them, tidied only in spacing and capitals. Positions are whole pointings, not single exposures; Roman's are one detector's, about 0.1° from the camera's center. Days are counted in UTC. “Light left when you were born” holds to within the star's distance uncertainty, which is shown; distances are from Hipparcos. The count inside the bubble is of this site's catalog, which is complete only for stars the eye or binoculars can see." />
        </>
      )}
    </section>
  );
}
