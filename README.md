# Cosmic Sightlines

*Where our telescopes look, and from where: Earth orbit to the edge of the observable universe.*
The project began as "Roman Sky", built around the Roman Space Telescope's first images; the name is set in one place, `APP_NAME` in `src/ui/credits.ts`.

A browser-based 3D model of where the Nancy Grace Roman Space Telescope was, and where on the sky
it was looking, when it took its first released images (7 December 2026). Earth is the default
focus. Each released image is mapped to its true position on the sky, and time runs forward and
backward through every layer of motion, from Earth's spin to the expansion of space.

Independent educational project. Not affiliated with or endorsed by NASA, STScI or any data provider.


Methods and accuracy: [METHODOLOGY.md](METHODOLOGY.md). Credits and licences for every image, model and data set: [NOTICE.md](NOTICE.md). Putting it online: [DEPLOY.md](DEPLOY.md). Code: MIT ([LICENSE](LICENSE)).

Independent, non-commercial educational project; not affiliated with or endorsed by NASA, ESA, STScI or any data provider.

## Run it

Requires Node 20.19 or newer (or 22.12 or newer).

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run dev` | Development server. Needed for full-resolution zoom (see "Deep zoom" below). |
| `npm test` | Unit tests (frames, time, ephemerides, pointing, image astrometry, galactic motion). |
| `npm run test:e2e` | Browser tests: builds the release, then drives it in Chromium, Firefox and WebKit (Safari's engine) and at two phone sizes. First run `npx playwright install chromium firefox webkit` (about 1.2 GB, kept outside the project). `npm run test:e2e:quick` runs Chromium only against the last build. |
| `npm run typecheck` | TypeScript check. |
| `npm run build` | Type-check and production build into `dist/`. |
| `npm run preview` | Serve the production build. |

All data the app needs is already in `public/`, except the image tiles (`public/tiles/`, 180 MB),
which are not kept in version control. Recreate them with `npm run mirror:tiles`.

## Using it

- **Go to** (left panel): the Sun, Moon and every planet, and a fold-out list of the telescopes.
  Click a name to fly there and stop with it filling the view.
- **Reset view** (top bar, key 0, also shown in clear view): back to the opening view of Earth.
- **Welcome** (first visit, or Tours → Welcome, or add `?welcome` to the address): the site opens on Earth alone with a title, then a seven-step walk-through brings in the telescopes, Roman's orbit, the images, the clock, the top bar and the side panels one at a time. Skipped when arriving through a shared view link. Steps in `src/welcome.ts`.
- **Fast start**: the opening view downloads about 9 MB (it was 91 MB). The two things you see first open sharp: Earth starts from a 4096-pixel copy (`public/textures/mid/`), and the Milky Way is cut into 512-pixel tiles (`public/textures/tiles/`) so the part of the sky in view loads first at full resolution and the rest follows. Other heavy textures start as a 2048-pixel copy from `public/textures/lo/` and the full picture replaces it when needed: a planet when you fly to it, far-out pictures when you zoom out. On a slow connection (judged from how fast the script arrived) or with the browser's data-saver on, the small copies show first. Spacecraft models load when first drawn, and the full-screen image viewer when first opened. After adding or changing a texture or image, run `npm run build:lowres`.
- **Copy link** (top bar): copies an address that reopens the exact view: time, place, zoom, direction, selected image, sky survey, layer switches, clear view, or a tour step. The view is written after `#` in the address, so it is never sent to a server. Format in `src/state/permalink.ts`.
- **Zoom level** (menu at top left, keys 1–8): Earth, Earth–Moon–L2, solar system, solar neighbourhood,
  Milky Way, Local Group, superclusters, and the observable universe out to the microwave background.
  Clicking a telescope's name flies to it and zooms in on its model from the sunlit side.
- **Scale tiers** (the six regimes behind those levels): Earth, Earth–Moon–L2, solar system, solar neighbourhood, Milky
  Way, universe. The bottom-left readout always shows a scale bar and where you are.
- **Zoom in on an image where it is:** double-click an image in space (or its label, or its
  thumbnail). The camera stays exactly where it was, turns to the image and narrows its field of
  view, so you see the image among the surrounding stars and Milky Way. Scroll to zoom in to single
  pixels or back out to the wide sky; drag to look around; Esc returns to the outside view.
- **Sharp sky at any zoom:** once the field of view narrows below about 30°, the background switches
  from the single panorama to an all-sky survey loaded in tiles that get finer as you zoom, down to
  about 1 arcsecond. The tiles come live from CDS, Strasbourg, so this needs a network connection;
  nothing is mirrored.
- **Light-travel time** (Layers → Interface → "Light-travel times", on by default): looking far is
  looking back.
  - The scale readout says how long light takes to cross the scale bar, from thousandths of a second
    at Earth to billions of years.
  - A selected image says when the light now arriving left it (Carina: about 7,700 years ago).
  - Focus the Sun, the Moon or a planet and the details panel gives the light-time to Earth and how
    far the body has moved since; zoomed in close, a dashed ring marks where Earth sees it now.
  - A telescope's card gives the signal time to Earth.
  - Galaxy clusters and the larger Local Group galaxies carry the age of their light, and the
    outermost zoom level reads 13.8 billion years for the microwave background, with the cosmology
    named (flat ΛCDM, Planck 2018: H₀ 67.4 km/s/Mpc, Ωm 0.315).
- **Capture** (top bar): take the view with you, with credit attached.
  - *Make a clip of this view*: one click for a 12-second tall video (9:16, 1080 × 1920) made for
    Reels, Shorts and TikTok, with a title, the credits, the site's music if it is on, and a camera
    move chosen to suit: a push in when looking out at the sky, half a turn when circling a body.
    The same button is on every picture's card, in the Eclipses menu (four hours round the time
    shown, with the clock's speed on screen) and on a planetary system's panel. On a phone the
    finished clip can go straight to the share sheet.
  - *Reel* and *Make this reel*: recordings that direct themselves. The site plays a piece of a
    little over a minute (66 seconds or more) with captions, and then puts the view back as it was.
    *4K at 60 frames a second* (ticked by default away from phones) draws it at 4K scale and 60
    frames a second in the shape chosen under *Size*: tall is 2160 × 3840, 4:5 is 2160 × 2700,
    square is 2160 × 2160, and this window or any wide size is 3840 × 2160. That is about 4,000
    frames and a file near 500 MB: about a minute to draw on a fast graphics card, far longer
    without one. Unticked, a reel uses the size and rate chosen below as they are.
    The reels, each ten or more short shots with the camera moving in every one:
    *One sky, many telescopes* (low over Earth, out, across to a picture, into it, the same patch
    from two or three telescopes with the divider sweeping and the two flipping, then across the
    sky to a second set); *From Earth to the edge* (the Moon, L2, the Sun, Jupiter, Saturn, the
    neighbouring stars, the Milky Way, the Local Group, superclusters, the microwave background);
    *Where the telescopes are* (Hubble, the space station, Chandra, TESS, then Webb, Roman and
    Euclid at L2 and six months of their loops); *Where in the sky?* (the daily game played through
    twice, never with the day's own picture, and never counted as a day played); *The Moon's shadow*
    (the next solar eclipse from three viewpoints, the next lunar eclipse, a month of phases); *The
    sky in other light* (once round the Milky Way through eight kinds of light, then the same view
    in each); *Into a picture* (out from Earth, across to a picture, down into three parts of it,
    then across the sky into another); *A day on Earth* (a day, the night side, the space station,
    a year from above the pole, a month of the Moon); *Worlds next door* (twelve close passes from
    the Moon to Pluto); *Stars on the move* (the Plough, Cassiopeia, Orion and the Southern Cross
    over up to a million years); *Another sun's planets* (four planetary systems, each beside our
    own); *How big is big?* (the size ladder below, in one pull-back). Nothing is drawn specially for the recording but the words. A reel is never made longer
    by playing it slowly. *Stop and save*
    keeps what has been drawn.
  - *Size*: this window; tall 9:16, portrait 4:5 or square, each 1080 wide; or a fixed frame of
    1080p, 1440p or 4K (3840 × 2160). A fixed size is the whole file, credit strip included; the
    view is re-drawn at that size and shape, not enlarged from the screen. The tall frame has no
    strip: the view fills it, and the subject, title and credits are kept out of the top 14%, the
    bottom 35% and the outer 6% of each side, where those apps draw their own buttons and captions
    (the figures are from Meta's ads guide for Reels, the strictest any of the three publishes).
  - *Camera*: move to the sunlit side, the night side, straight above or below the plane of the
    planets, closer or farther. These move the live view, so what you see is what is saved.
  - *Save picture* (or press P): a PNG with the name labels drawn in and a strip underneath naming
    the site, its author, what is shown and the sources of what is on screen (the image's own
    credit line first).
  - *Record* (Shift+P starts, or stops): a video of 5 seconds to 5 minutes at 30 or 60 frames a
    second, optionally with the camera pushing in to the view as framed, pulling back from it, or
    making a quarter, half or full turn round its subject. *Clock* runs the clip through a set
    stretch of time (a Hubble orbit, a day, a month, half a year, a year) whatever its length, and
    writes the speed on the clip ("1 second = 20 minutes"). *Title* puts the subject's name, and a
    line of your own, over the first second and a half and the site's address over the last. *Music*
    puts the site's generated music in the clip (not in Firefox, which cannot encode it). In
    browsers that can encode video themselves (WebCodecs: current Chrome, Edge, Safari and Firefox)
    the clip is drawn one frame at a time and written as an H.264 MP4, so 4K at 60 frames a second
    plays smoothly however long it took to draw; the simulation's clock advances by exactly one
    frame per frame. Keep the tab in front while it works. A clip is built in memory, so it is
    capped at about 1.5 GB (two minutes at 4K and 60 frames a second). Elsewhere the window is
    recorded in real time (MP4 or WebM). During a tour, *Record this tour step* plays the step again
    and records it in real time.
  - *Embed this view*: HTML to paste into another page (see "Embedding" below).
- **The sky in other light** (Layers → Sky, or press W to step along the spectrum, Shift+W to step
  back): switch the whole background between radio (Haslam 408 MHz), microwave (Planck), far-infrared
  (IRAS), mid-infrared (WISE), near-infrared (2MASS), visible, hydrogen-alpha, ultraviolet (GALEX),
  X-ray (ROSAT) and gamma rays (Fermi). Each comes with a short note on what is glowing and why, and
  its credit. Visible light keeps the Milky Way panorama in the wide view; every other choice replaces
  the background at any zoom. "Copy link" keeps the choice.
- **Explore the full image:** select an image and press V or use the button on its panel. The image opens flat and full-screen with nothing in front of it:
  drag to pan, scroll to zoom to single pixels and beyond, with a minimap, a scale bar and the sky
  coordinates under the pointer.
- **Keyboard**: arrow keys turn the view and + / − zoom, so the scene can be driven without a mouse; Tab reaches every control, with a white focus ring.
- **Phones** (screens up to 768 px wide): the top bar folds into zoom level, search and one Menu; the two side panels become sheets that rise from the bottom; the clock shows play, the time and Now, with the rest behind ⋯. Pinch zooms, and a double tap on an image zooms into it. Phones start on low quality.
- **Quality** is chosen for the device (`src/quality.ts`) and steps down one level if drawing stays under 28 frames a second for six seconds; a quality you pick yourself is remembered and left alone. Add `?fps` to the address for a frame-time readout.
- **Reduced motion**: if the system asks for less motion, fly-to animations become jumps.
- **Clear view** (C): hides every panel and the guide lines (orbits, trails, grids, zones), leaving
  only the simulation. C or Esc brings them back. Under **Clear view** in the left menu you choose
  what it keeps: the timeline, scale bar, image strip or details panel, and any of the guide layers
  or the body labels. The choices are remembered on your device; they are not part of a copied link.
- **Layout** (since 2026-12-17): the page opens on the view with a title over it and the side panels shut.
  The top bar reads Explore (places to go), Pictures (the tray of telescope pictures), Tours, Views (sky
  map, night sky, size line-up, measure, daily game) and Capture, then icons for Layers, Copy link,
  Details, Settings and About. A rail down the left edge marks the eight zoom levels, with "Keep going"
  for the next one out, and a title fades over the view on arriving at each. Zoom in, zoom out, reset and
  clear view sit at the bottom right. The layout before this one is still at `?ui=1`.
- **Explore and Layers** (left sheet): each section folds away. Explore lists places; Layers holds the
  motions, what is drawn, the clear view and notes.
- **Compare two telescopes.** When two pictures cover the same sky (Orion from Roman and Hubble; the Pillars of Creation, the Crab and the Tarantula from Hubble and Webb; Webb's Cosmic Cliffs and Sagittarius C inside Roman's frames), the image panel offers "Compare with ...". A divider appears over the sky: one telescope's picture on its left, the other's on its right. Drag it, or focus it and use the arrow keys. "Blink" shows the two in turn, "Swap" changes sides, Esc or "Done" ends it. It works at every zoom, and "Copy link" keeps the pair and the divider's place.
- **Camera fields of view** (Layers → Telescope images, or Overlays on an image panel): the detector layout of Roman's Wide Field Instrument, Hubble's ACS and WFC3 and Webb's NIRCam and MIRI, drawn to scale with the full Moon's disc, around the selected image or the middle of the view. Shapes and sizes are from STScI's aperture files; the roll is illustrative.
- **Telescope filter** (left of the image strip): All, Roman, Webb or Hubble. Choosing one telescope limits both the strip and what is drawn on the sky, so overlapping pictures (Hubble's Orion inside Roman's, for example) can be seen one at a time.
- **Images** (Pictures in the top bar opens the tray): click one to select it. The panel on the right then
  offers three viewpoints: **From Roman** (at the observation time; drag to pan, scroll to zoom to
  single detector pixels), **From Earth** (a ground observatory, with altitude and rise/set), and
  **God view** (outside, with the line of sight). **Show its distance in 3D** steps back until the
  Sun and the target are both in view.
- **Timeline** (bottom): play, reverse, change rate, jump to a date. Coloured dots mark when each
  image was taken.
- **Other planetary systems** (left, or search for any star with planets): fly to TRAPPIST-1 and others.
  Orbits to scale, the habitable zone, each planet's year, width and mass, and our own planets' orbits
  at the same scale for comparison.
- **Eclipses** (left, under Go to): jump to the next or previous solar or lunar eclipse. The Moon's
  shadow crosses Earth, Earth's shadow darkens and reddens the Moon, and Hubble and the ISS go dark
  behind Earth; their cards say when they next enter or leave the shadow. The Details panel gives the
  Moon's phase and each planet's lit share as seen from Earth.
- **Motions** (left): eight layers of motion, from Earth's spin to the expansion of space. The sixth,
  *Stars' own motions*, runs the clock at 10,000 years a second so the constellations change shape
  (133,542 stars with measured motions, each carried in a straight line). Untick one to freeze it, open it for an
  explanation, press "Show me" to see it on its own.
- **Tours** (top right): Powers of ten, Roman's journey to L2, Why L2?, A day in Roman's orbit, How far is far?
  (distances by light), One patch of sky in four kinds of light, Seven motions; nine more in `src/worldTours.ts`
  (Grand tour of the planets, Moons and small worlds, The farthest things we have sent, Two black holes up close,
  Planets of other stars, the next eclipses, The life of a star in pictures, One nebula in four telescopes, Meet
  the telescopes); and one tour for every picture that has a place on the sky (`imageTour` in `src/tours.ts`),
  started from the picture's card ("Take the guided tour"). The Tours sheet lists the main tours and a few picture
  tours that change each day. The last step of a tour offers one or two things to do next. Numbers in
  the tour text are worked out from the data on screen at that moment. A tour takes over the screen: the menus
  and panels step aside, every guide line is switched off, and each step brings in only the lines it needs (and
  only the paths of the spacecraft it is about). Steps are animated: the clock runs, the camera follows, and a
  step that plays a set stretch of time stops at its end. *Replay* plays a step again. Ending the tour puts your
  layers, survey and clock setting back as they were.
- **Measure**: a panel for the sky. *Identify*: click or tap and SIMBAD (CDS) is asked what is within
  about 14 screen pixels; the best-known object is named with its type and, where SIMBAD has a good
  parallax or a modest redshift, a distance. *Ruler*: two clicks give the angle between them, the
  direction from one to the other, and the width that angle spans at a distance you enter (filled in
  from the identified object or the selected picture). It also shows the coordinates under the pointer
  and goes to coordinates you type (`05:34:32 +22:00:52`, or degrees `83.63 22.01`); the search box
  takes coordinates too. Needs a network connection for Identify only.
- **Sky map** (M): all-sky Aitoff or equirectangular map with image positions, planned survey
  regions and Roman's current field of regard.
- **Search** (/): telescopes, planets, images, Local Group galaxies, named stars, constellations. Also the tours and
  the other things to do (the daily game, the sky map, the size line-up, the black holes...), found by a word
  about them ("exoplanet", "eclipse", "game") as well as by name. An empty search box offers three to try.
- **Suggestions**: one quiet line under the distance rail ("Try: ...") names one thing to do that suits what is in
  view (a picture's own tour, the size line-up beside a planet) and otherwise one not yet tried, a different one
  each day. "Another" turns to the next; Settings → Suggestions switches them off. The list is `src/discover.ts`,
  shared by the website and the iPhone and Mac app (a single pill on the app's opening view, "Things to try" in
  its search, "Next" at the end of a tour, "Guided tour" on every picture card). Cover pictures for the tours
  are made from the site itself by `node scripts/tour-art.mjs`.
- **Settings** (top right): music, and picture quality (low, medium or high) with a live frame-rate readout.
- **About** (?): shortcuts, every simplification, and credits.

### Keyboard

| Key | Action |
|---|---|
| 1 – 6 | Jump to a scale tier |
| Space | Play or pause |
| R | Reverse time |
| [ ] | Slower, faster |
| N | Jump to now |
| / | Search |
| M | All-sky map |
| T | Start or end the Powers of ten tour |
| ← → | Previous or next tour step |
| V | Selected image: explore the full image |
| C | Clear view |
| P / Shift+P | Save a picture with credits / record a video with the Capture menu's settings (or stop recording) |
| W / Shift+W | Sky in the next / previous wavelength, radio to gamma rays |
| F | Selected image: view from Roman |
| G | Back to the outside view |
| L | Show or hide labels |
| ? | About panel |
| Esc | Close a panel, end a tour, leave the look-out view, clear the selection |


## Zooming in on Earth

With Earth in focus, keep zooming: the camera goes from the Moon's distance down to 2 km above the ground, and
drag moves the ground under the pointer. Sharper pictures are fetched as you approach and are named, with their
credit, at the bottom right (and in the credits of any picture or video you export).

- **Day side, from as far away as Earth shows a disc** (well beyond the Moon), with *Earth clouds* on: NASA's
  satellite view of the day on the clock, clouds as they were. It exists from 2018-01-05; for today, yesterday's
  complete view is used. It is a mosaic of early-afternoon passes, not the weather at the exact hour.
- **Day side, close in** (it starts to show at roughly 100 km up, depending on the window's size): the Sentinel-2
  cloud-free map (2016, 10 m per pixel) fades in through the clouds. The same map is used from much higher for
  future dates, with clouds off, or with the clock running faster than an hour a second.
- **Night side**: NASA's Black Marble city lights (2016), down to about 600 m per pixel.
- Nothing switches abruptly: the pictures fade in while Earth is a small disc, a coarse copy of the whole globe is
  always underneath, tiles cross-fade as they arrive, and the tiles one level coarser and those for the height
  the zoom is heading to are fetched ahead of need.
- **Over the United States, below roughly 10 km**: USGS aerial pictures (about 2 m per pixel) fade in over the
  10 m map. Elsewhere detail stops at 10 m.
- **Terrain**: close in, the ground is raised to its real height, at true scale, from open height data.
- **Night, close in**: the city lights are dimmed and the daytime ground shows faintly under them, so the land
  can still be made out. That is a drawing aid, not a night photograph, and the scene says so.
- **Camera box** (appears below about 6,000 km): *Tilt* runs from 0° (straight down) through 90° (the horizon)
  to 180° (straight up at the sky, from just above the ground); *Facing* turns the camera. Shift-drag or
  right-drag on the view does the same. Drag the box by its title to move it, fold it with the – button; both
  are remembered, and it stays on screen in the clear view.
- Below 3,000 km the view turns with Earth so the ground holds still.
- *Layers → Earth → Earth close-up imagery* switches all of this off; nothing is then fetched from other sites.

Not modelled: buildings and trees, land below sea level (drawn at sea level), live weather for the present hour,
sub-metre imagery (none is openly licensed worldwide).

## Size line-up

*Views → Size line-up* stands bodies side by side at one true scale, away from everything else. It
opens on the ladder: Hubble, the space station, the asteroid Bennu, Halley's Comet, Ceres, the Moon,
Earth, Jupiter, the Sun, then Pollux, Arcturus, Rigel, Betelgeuse and VY Canis Majoris. *Larger* and
*Smaller* walk along the row, each newcomer shown beside the one before it while the view pulls back;
*Play* does the whole walk; *All* stands back to show the row. A sentence says the comparison in
figures ("The Sun is 109 times as wide as Earth, and 1.3 million times its volume"). Anything with a
size can be added or taken out, there are ready-made rows (Earth and the Sun, the planets, moons and
dwarf planets, the stars), and *Compare sizes* on a body's card opens it beside something familiar.
In another star's planetary system, *Compare its star with the Sun* does the same for that star.
*Copy link* gives an address that reopens the row.

What is true and what is not: every width is true and all are at one scale. The gaps are not (the
bodies are nowhere near each other). All stand upright and are lit from one side; Saturn alone is
tipped, by its real 26.7 degrees, so its rings show. Spacecraft are the agencies' models; planets and
moons carry their real maps; the Sun has its picture. Other stars are plain discs coloured by
temperature and darkened toward the edge, because no pictures of their surfaces are used. Bennu,
Halley's Comet, 67P, Eros and Vesta are drawn as balls of their mean width though none is round. A dot
marks anything too small to see at the scale in view.

Sizes of giant stars are not settled: they swell and shrink, have no sharp edge, and their width in
kilometres rests on an uncertain distance. Rigel, Antares, Betelgeuse, VY Canis Majoris and UY Scuti
are drawn at the published width with faint circles at the smallest and largest the published errors
allow, and their figures are given as ranges. VY Canis Majoris ends the ladder because it is the
largest star here whose width and distance were both measured directly; Stephenson 2-18 and WOH G64,
often called larger, are left out because the first has no measured width and the second's present
size is disputed. Sources are named beside each body in the panel and in `src/sky/sizes.data.ts`.

## Daily game: Where in the sky?

*Views → Daily game* (or the address with `?game=1`) shows one telescope picture a day with its
name hidden. Turn the sky, click where you think the picture sits, and press *Guess here*; you have
five guesses. A click inside the picture's own outline is a hit; a miss is measured from your mark to
the middle of the picture, and you are told how far off you were and which way to go. At the end the
picture appears where it belongs, and *Copy result* gives a few lines to post that name neither the
picture nor its place:

```
Cosmic Sightlines: Where in the sky? #12
⬛🟥🟧🟩
Found in 4 of 5
https://…/?game=1
```

- The puzzle is the same for everyone and changes at midnight UTC. No server is involved: the day
  number is counted from 15 December 2026 and looked up in a list kept in the repository
  (`src/game/schedule.generated.ts`).
- While you play, the picture strip, the side panels, search and every label that would name a
  picture are put away, and the picture itself is shown from memory so that its file name is not on
  the page.
- *Hint* names the constellation, and *Harder* removes the constellation lines and names; the result
  says when either was used. *Mark the centre* places the mark without a click.
- Your guesses, and how many days in a row you have found the picture, are kept on your device only.
- *Practise with another* plays any other picture; practice is not counted or saved.
- After adding pictures, `npm run build:game` plans them into the days that have not come yet. Days
  already played, today and tomorrow are never changed.

## Your birthday sky

*Views → Your birthday sky* takes a date and shows what Hubble, Webb and Roman were looking at that day,
from the public observing log, and the same day of the year in other years. Click an entry to turn the
view to that place; if it is one of the gallery's pictures, the picture opens. 29 February is looked up on
28 February in years that have none. Days are counted in UTC.

It also names a birthday star: the brightest star you could see without a telescope whose distance in
light-years equals your age, to within the uncertainty of the distance. When none fits, the nearest in
distance is shown and the panel says how far off it is. Under about 4.3 years there is none, since no
other star is that close. "Show your light bubble" steps out to the Sun's neighborhood and draws a sphere
as many light-years out as your age.

The share card (4:5 or wide) is the view as it stands with the day, the observation, the star and the
credits. The year is left off unless you tick the box. The date is kept only in the page: it is not
stored on your device, is never put in a link, and no request names the day (the site fetches one file
for the year).

Sources: the observing log is from MAST at STScI (`npm run fetch:birthday`, one file per telescope per
year in `public/data/birthday/`); star distances and their errors are from the Hipparcos new reduction,
names and magnitudes from HYG (`npm run build:birthday-stars`). Nothing is taken from NASA's "What did
Hubble see on your birthday" page. Target names are as the observers typed them, tidied in spacing and
capitals only.

## Night sky

*Views → Night sky* stands the camera on the ground at a place of your choosing and shows where the
images, and the telescopes that took them, are in that sky.

- **Place**: *Use my location* (the browser asks first), a city from a list of about 1,250 kept inside the app,
  or coordinates such as `51.5, -0.13` or `30°14'S 70°44'W`. The place is used only in your browser: it is not
  sent anywhere and is left out of shared links. The last place is remembered on the device until you press
  *Forget*.
- **View**: a level horizon with compass points, the ground masked. Drag to look around, scroll to zoom; N, E, S,
  W and Up turn the view; *Now* sets the clock to this moment. Run the clock to watch the sky turn.
- The Sun, Moon and naked-eye planets are named; anything below the horizon is hidden. The box says how high the
  Moon is and whether the real sky would be dark.
- **On a phone**: *Steer by pointing this device* uses its orientation sensors. This is approximate, depends on
  the phone's compass, and has not been tried on real devices.

Simplified: no bending of light by the air, no daylight or city glow, no hills. Directions agree with JPL
Horizons (Sun, Moon, Jupiter) and the astronomy library (four bright stars) to better than a tenth of a degree;
see `tests/nightsky.test.ts`.

## Music

*Settings* in the top bar holds the music controls: on/off, volume, and three moods (Wonder, In orbit, Deep
space). It is generated in the browser as it plays, so nothing is downloaded. It is on unless you switch it off,
and starts with your first click or key press (browsers do not let a page make sound before that). The choice
is remembered on your device, it rests while the tab is hidden, it never plays in an embedded view, and a kiosk
screen stays silent unless `music=1` is added to its address.

## Detail and data

*Settings → Detail and data* sets how much the site downloads and keeps. Automatic judges by the device.
Data saver, Balanced, High detail and Everything are presets; "Fine tune" sets the memory for pictures,
how many downloads run at once, whether full-size maps are fetched ahead, and whether extras are skipped.
Memory and download changes take effect after a reload. Phones and tablets are held to Medium memory
whatever is chosen. There is no cap in megabits a second: the number of downloads at once is the nearest
control. The choice is kept on your device.

## Kiosk mode (classroom or museum screen)

Add `?kiosk=1` to the address (or Tours → *Run all tours unattended*). The controls are hidden, the caption is
enlarged, and every tour runs in turn and loops. Each step stays up for 12 to 45 seconds depending on how much
there is to read, and at least until its own animation has finished. Touching the screen or pressing a key pauses the tours so a visitor can explore; one minute after
the last touch the view resets and the next tour starts. `idle=<seconds>` changes that minute (5 to 3600).

## Embedding

Add `?embed=1` to the address and the page shows the simulation alone: no panels, no welcome, and a
small credit in the corner that opens the same view on the full site. Put it in a frame:

```html
<iframe src="https://cosmic-sightlines.shakaibtariq.workers.dev/?embed=1" title="Cosmic Sightlines: interactive view" width="800" height="500" style="border:0;max-width:100%" loading="lazy" allowfullscreen></iframe>
```

"Capture → Embed this view" writes this for the view on screen (the view goes after `#`, as in a
shared link). Inside a frame the scroll wheel scrolls the host page until the visitor presses on the
view, and goes back to scrolling the page when the pointer leaves. The site sends no
`X-Frame-Options` header and no `frame-ancestors` rule, so any page may frame it; a test fails if one
is added to `public/_headers`. A plain example page is at `/embed-example.html`.

## How to add an image

Each image is one entry in `public/data/images/images.json`. Four commands and one hand edit add
a new one. The example uses a made-up page ID.

1. **Scaffold the entry from its STScI image page.**

   ```bash
   npm run scaffold:image -- https://www.stsci.edu/contents/media/images/<page-id>
   ```

   This reads the page's facts and credit line, downloads the smallest *uncropped* JPG that carries
   complete astrometry (AVM tags) into `public/images/<id>.jpg`, makes a thumbnail, reads the Deep
   Zoom tile description, and writes the entry. It prints the entry's `id` and warns about anything
   it could not find. Cropped renditions are skipped on purpose: their astrometry is wrong.

2. **Check `program`.** The Roman programme number links the image to its exposures in the
   archive. If the page did not state it, set `"program": "<number>"` in the entry by hand (look
   the target up in the MAST portal under mission "Roman").

3. **Fetch the real exposures.**

   ```bash
   npm run fetch:exposures -- <id>
   ```

   This queries MAST for the programme's level-2 exposures, keeps those whose detectors fall inside
   the image frame, writes `public/data/images/exposures/<id>.json`, and fills the entry's
   `observation` block (start, end, exposure count, filters). That block drives the timeline
   marker, the "From Roman" time, and the Sun-angle check.

4. **Mirror the tiles for offline use.**

   ```bash
   npm run mirror:tiles -- <id>
   ```

   Copies tile levels up to about 8,000 pixels on the long side into `public/tiles/<id>/`. Pass
   `--max-px 16384` for more (each doubling is roughly four times the disk space).

5. **Fill in `curated` by hand.** The scripts never overwrite this block:

   ```json
   "curated": {
     "title": "Optional shorter title",
     "summary": "One or two sentences in your own words.",
     "distancePc": 414,
     "distanceSource": "Author year (value ± error)",
     "tier": 4,
     "order": 8
   }
   ```

   `distancePc` places the target in 3D; cite a measurement, not the release text. `order` sets
   the position in the gallery.

6. **Run the tests.** `npm test` checks every image in the manifest: the astrometry round-trips,
   the archive's detector outlines land on the frame, and Roman was inside its 54°–126° Sun-angle
   band at the observation time. A failure here usually means a cropped rendition or the wrong
   programme number.

An image with no published astrometry can still be listed as a marker: copy the `beta-carinae`
entry (`"kind": "marker"`, a `position`, and `fieldArcsec`).

### Deep zoom

STScI serves image tiles without cross-origin headers, so a browser cannot load them directly.
Levels in `public/tiles/` load locally. Finer levels are fetched through the development server
(`/stsci-tiles`, configured in `vite.config.ts`), so full-resolution zoom works under
`npm run dev` and `npm run preview`. A plain static host has no such route: there, zoom stops at the
mirrored levels unless you mirror more or put the same proxy rule in front of the site.

### Images from other telescopes

Ten Webb and ten Hubble images are in the catalogue. Their pages no longer offer STScI's Deep Zoom
tiles (webbtelescope.org and hubblesite.org now redirect to science.nasa.gov), so a second script
fetches each picture, reads its published astrometry, and cuts this site's own tile pyramid:

```
npm run scaffold:nasa -- JWST   <id>=https://science.nasa.gov/asset/webb/<page>/
npm run scaffold:nasa -- Hubble <id>=https://esahubble.org/images/<heic-id>/
npm run scaffold:nasa -- Chandra <id>=https://www.astropix.org/image/<provider>/<id>   # also Spitzer, Euclid, Rubin
npm run scaffold:nasa -- JWST   <id>=https://esawebb.org/images/<weic-id>/
npm run scaffold:nasa -- Hubble <id>=https://www.astropix.org/image/esahubble/<heic-id>   # esahubble.org turns automated readers away (2026-12-19)
npm run scaffold:nasa -- --probe JWST <id>=<url>     # report only, write nothing
```

- **Webb**: NASA Science asset pages. Astrometry comes from the AVM tags in the page's smallest
  uncropped download and is checked against the page's own R.A./Dec.; observing dates come from
  the page's "Exposure Dates" (whole days).
- **Hubble**: ESA/Hubble's archive (`/api/json/` on each image page), because most classic Hubble
  pictures on NASA's site carry no astrometry (4 of 21 tried did). ESA's records are CC BY 4.0 and
  list no exposure dates.
- The picture is stored at full resolution under `public/pyramids/<id>/` (about 0.2 bytes per
  pixel). Pictures added from 2026-12-19 are cut into 1024-pixel tiles, a quarter as many files as
  the 512-pixel tiles of the 42 before them (a re-run keeps a picture's own tile size; `TILE=512`
  or `TILE=1024` in the environment overrides it). Levels 0 to 6 of every pyramid are not stored
  (`tiles.minLevel`): nothing reads a whole picture at 64 pixels or less. Both keep the site under
  the host's 20,000-file limit. On 2026-12-21 the three largest 512-pixel pyramids (Hubble's Carina,
  Orion and Tarantula) were re-cut at 1024 pixels with `TILE=1024`, which freed about 4,200 files; with
  137 pictures `public/` (without `public/tiles/`) then held 18,322 files. Re-cutting more of the older
  pyramids the same way frees more. `MAX_SIDE=4096` in the environment makes a
  small trial copy, and the astrometry is then rescaled to that grid; the published values are kept
  under `wcs.published`. A page with no usable astrometry is reported and skipped.
- Then add `curated.title` and `curated.summary` by hand, as for Roman images.
- Then run `npm run check:sky` (needs the network). It compares every picture, as placed, with a sky-survey
  photograph of the same patch and fails if a picture matches no better than a flipped or turned copy of
  itself, unless a landmark check for it is recorded in `tests/sky-survey.test.ts`. The result goes to
  `public/data/images/sky-check.json`, which the image panels show, and the ordinary tests fail if an image
  has no entry. If a file's astrometry is wrong, set `curated.astrometryFrom` to the picture's ESA archive
  page and re-run the scaffold.
- Tile addresses carry `tiles.rev`, which the scaffold stamps: browsers keep tiles for a week, and a re-cut
  pyramid must not be pieced together with tiles from the one before.

Roman-only for now: the archive exposure list, detector outlines, the yearly visibility strip, and
the 3D distance view. "View it from" works for Webb (placed on its JPL Horizons trajectory, which
now runs from January 2022) and for Hubble (on its present orbit only).

## Refreshing other data

| Command | Refreshes |
|---|---|
| `npm run fetch:horizons` | Spacecraft trajectories, and the positions of moons, dwarf planets and deep-space probes, from JPL Horizons (`public/data/ephem/`). Re-run after new Roman tracking data. |
| `npm run fetch:smallbodies` | Orbital elements of comets and asteroids from JPL Horizons, every two years from 1950 to 2100 (`public/data/ephem/smallbodies.json`), and the positions the tests compare against. |
| `npm run fetch:exoplanets` | Stars known to have planets from NASA's Exoplanet Archive, joined to the star catalogue (`public/data/sky/planethosts.json`), and each star's planets for the close-up view (`public/data/sky/systems.json`). Re-run to pick up new discoveries. |
| `npm run fetch:tles` | Hubble and ISS orbit data from CelesTrak (`public/data/tle/`). The app also refreshes these itself when its copy is more than three days old. |
| `npm run build:assets` | Sun, Moon and planet maps, the outer-tier pictures (group `deep`: face-on Milky Way, galaxy pictures, microwave background), Milky Way panorama, star catalogue, constellation figures. The microwave-background file has to be downloaded by hand first; the script says from where. |
| `npm run build:hosted` | The build for the public site: no local tile mirror, every image tile through the `/stsci-tiles` route (see DEPLOY.md). |
| `npm run fetch:models` | Spacecraft 3D models from NASA and ESA into `public/models/` (needs network access for a converter the first time). |
| `npm run build:surveys` | Planned survey regions from STScI's simulated pointing lists. |
| `npm run fetch:pointing` | Where Roman, Webb and Hubble were pointed, from MAST, into `public/data/pointing/`. Re-run to bring the logs up to date. |
| `npm run build:galaxies` | Local Group catalogue and the 2MASS Redshift Survey galaxy map. |
| `npm run build:footprints` | Camera detector layouts from STScI's aperture files into `src/telescopes/footprints.generated.ts`. |

Downloads are cached in `.cache/`.

### Automatic refresh

`npm run refresh:data` runs the fetch scripts in one go and keeps only real changes: every script stamps
its output with the time it ran, and a file that differs from the committed one only in that stamp is put
back. With no arguments it refreshes the weekly set (orbit elements, trajectories, pointing logs);
`npm run refresh:data -- all` adds the monthly set (exposures, comet and asteroid orbits, exoplanet
hosts); source names (`tles`, `horizons`, `pointing`, `exposures`, `smallbodies`, `exoplanets`) pick
single ones. A script that fails has its files put back and is reported; the others still run. It also
looks at STScI's gallery and Roman first-images pages for image pages the app does not have, and lists
them. It does not add them: a new picture's text and distance are checked by a person
(`npm run scaffold:image`). It writes a report to `.cache/refresh/report.md` and never commits or pushes.

A scheduled job (`.github/workflows/data-refresh.yml`) runs this every Monday at 06:17 UTC, with the
monthly set on the first Monday of the month, and can be started by hand from the Actions tab. It runs
the type check and unit tests on the refreshed data and then puts the result up for review. It never
changes `main`, so nothing reaches the site until a person commits it.

- **By default** the result is an issue, "Data refresh waiting for review", holding the report; the
  changes are attached to the run as a patch file (`git apply --binary data-refresh.patch`).
- **As a pull request** from the branch `data-refresh`, once the repository variable `DATA_REFRESH_PR`
  is `true`. Before setting it: tell Cloudflare not to deploy other branches (see DEPLOY.md, "Keeping it
  current"), and allow Actions to create pull requests (GitHub: Settings → Actions → General). A pull
  request opened by the job does not start the browser tests by itself; close and reopen it to run them.

GitHub switches scheduled jobs off in a repository with no activity for 60 days; the Actions tab then
offers a button to switch it back on.

## How it is built

- **Stack:** Vite, TypeScript, React, Three.js through React Three Fiber, postprocessing (bloom),
  Zustand, astronomy-engine (Sun, Moon, planets), satellite.js (Hubble, ISS). No backend.
- **One coordinate frame:** everything is ICRS, in kilometres, float64. Conversions to ecliptic,
  galactic and Earth-fixed frames are in `src/core/frames.ts` and are unit-tested.
- **Scale:** a float64 scene graph (`src/core/nodes.ts`) with camera-relative float32 rendering
  and a logarithmic depth buffer, so the same scene holds a 13-metre spacecraft and a
  14-gigaparsec horizon.
- **Layout:**

  | Folder | Contents |
  |---|---|
  | `src/core/` | Vectors, constants (each with its source), time, frames, precession, galactic and cosmic motion, scale tiers |
  | `src/ephem/` | Bodies, Horizons trajectories, orbit elements, the system model |
  | `src/telescopes/` | Field of regard, visibility, telescope facts |
  | `src/images/` | Image astrometry, tile arithmetic, catalogue, observing geometry |
  | `src/sky/` | Stars, constellations, galaxies |
  | `src/scene/` | Everything drawn in 3D |
  | `src/ui/` | Panels, timeline, search, tours, About |
  | `scripts/` | Data preparation (Node) |
  | `tests/` | Unit tests |
  | `e2e/` | Browser tests (Playwright) |

- **Start-up:** a loading note in `index.html` shows before any script runs; the panels are drawn first and
  the 3D view fades in a moment later. The scene is mounted in stages (sky, stars and Earth first) so the
  shaders are not all compiled in one frame. Textures are decoded off the main thread. The fade-in waits
  (up to 1.8 s) for the Milky Way tiles in view and Earth's 4096-pixel maps, so the first picture is the
  sharp one; the rest of the sky's tiles and the 8192-pixel Earth maps follow in the background, the
  Earth maps a strip per frame and then swapped in whole (`src/scene/geometry.ts`). On a 2026 laptop
  the sharp picture is up about 0.75 s after the page starts loading, with about 0.2 to 0.3 s of that frozen.
- **Security:** `public/_headers` sets a content security policy listing the only hosts the site may load
  code, pictures and data from, plus the usual hardening headers. `npm run preview` sends the same headers,
  so the browser tests run under the policy and fail if it blocks something: add a host there when adding a
  live data source. The only server-side code is the STScI tile forwarder
  (`functions/stsci-tiles/[[path]].ts`): it accepts only STScI tile addresses, passes on only JPEG and PNG,
  and caches each tile under its bare address. There are no accounts, cookies or forms; a visitor's place
  for the night sky stays in their browser.

`PLAN.md` holds the research behind the data sources and constants. `PROGRESS.md` records what
each phase built, the decisions made, and the known limits.

## Accuracy

Positions of the Sun, Moon, planets and spacecraft, image placement, observation times, target
distances and the galaxy catalogues are real data. Everything simplified is marked in the app
with a badge (simplified, schematic, approximate or prediction) and listed in the About panel.
The main ones:

- Earth's orientation leaves out nutation and polar motion (under 20 arcseconds).
- Planet positions are published theory within ±3,000 years and schematic beyond.
- Roman's trajectory after its last tracking update is a prediction; outside the published span
  Roman is hidden.
- Hubble and ISS positions are reliable for about two weeks around their orbit data.
- The field of regard shows Sun-angle limits only.
- The Milky Way seen from outside is an illustration; the Sun's orbit is a circle with a
  sine-wave bob.
- The galaxy map uses redshift distances; the expansion scales the whole map and nothing else
  evolves.
- Spacecraft are real NASA and ESA models at true size. Roman, Webb and Hubble face their real targets during exposures (direction from the archive; roll and slews are not real); the others simply face the Sun.
- Andromeda, Triangulum and the Magellanic Clouds are photographs on flat cards; the microwave
  background is painted on the edge of the observable universe.

## Credits

Roman images: NASA, STScI, Caltech/IPAC; each image's own credit line is shown on its panel.

| Data | Source | Licence |
|---|---|---|
| Exposure records | MAST, STScI | Public archive |
| Pointing history (Roman, Webb, Hubble) | MAST, STScI | Public archive |
| Survey plans | STScI `roman_notebooks` | Open source |
| Spacecraft trajectories; moons, dwarf planets, deep-space probes | NASA/JPL Horizons | Public |
| Orbits of comets and asteroids | NASA/JPL Horizons and Small-Body Database | Public |
| Stars known to have planets, and their planets | NASA Exoplanet Archive (Caltech/IPAC) | Public |
| Habitable-zone formula | Kopparapu et al. 2014, ApJ Letters 787, L29, table 1 | Published formula |
| Hubble, ISS orbits | CelesTrak; satellite.js | Public; MIT |
| MP4 files for video export | mp4-muxer (Vanilagy) | MIT |
| Sun, Moon, planets | astronomy-engine (Don Cross) | MIT |
| Earth close-up, daily satellite view (loaded live) | NASA GIBS / ESDIS, VIIRS NOAA-20 | NASA open data |
| Earth close-up, night lights (loaded live) | NASA Black Marble 2016 via NASA GIBS / ESDIS | NASA open data |
| Earth close-up, aerial imagery over the US (loaded live) | U.S. Geological Survey, National Geospatial Program | Public domain |
| City list for night-sky mode | Natural Earth 1:50m populated places | Public domain |
| Earth close-up, terrain height (loaded live) | Mapzen Terrain Tiles on AWS (USGS, NOAA, Copernicus EU-DEM and others; full list in `NOTICE.md`) | Open data, credits required |
| Earth close-up, ground detail (loaded live) | EOxCloudless by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017) | CC BY 4.0 |
| Earth maps | NASA Blue Marble, Black Marble, cloud composite, GEBCO-derived relief | Public domain |
| Moon map | NASA SVS CGI Moon Kit | Public domain |
| Sun, planet and ring maps | Solar System Scope | CC BY 4.0 |
| Maps of ten moons and dwarf planets | USGS Astrogeology, NASA/JPL, NASA/JHUAPL/SwRI (see NOTICE.md) | Public domain |
| Spacecraft models | NASA's Eyes (Roman, Hubble, Euclid, TESS, ISS); NASA 3D Resources (JWST, Chandra); ESA Scifleet (Gaia) | NASA media guidelines; ESA terms. NASA's Eyes states no terms for these files |
| Milky Way from above | NASA/JPL-Caltech/ESO/R. Hurt | CC BY 4.0 |
| Andromeda, Triangulum | ESA/Hubble, ESO, Digitized Sky Survey 2 (Davide De Martin) | CC BY 4.0 |
| Magellanic Clouds | ESO/VISTA VMC Survey | CC BY 4.0 |
| Microwave background | ESA and the Planck Collaboration | CC BY-SA 3.0 IGO |
| Cluster positions | NASA/IPAC Extragalactic Database | Public |
| Image viewer | OpenSeadragon | BSD 3-Clause |
| Milky Way panorama | NASA SVS Deep Star Maps 2020 | Public domain |
| Stars: positions, distances and motions | Gaia DR3 (ESA/Gaia/DPAC), for stars brighter than G = 9 | Free to use with credit to ESA/Gaia/DPAC |
| Black holes: masses, distances, ring sizes, and the orbits of 39 stars round Sagittarius A* | GRAVITY Collaboration 2022 (A&A 657, L12) and 2020 (A&A 636, L5); Event Horizon Telescope Collaboration 2019 (ApJ 875, L1) and 2022 (ApJ 930, L12); Gillessen et al. 2017 (ApJ 837, 30) from VizieR | Published measurements |
| Black holes: the two pictures | EHT Collaboration, from ESO's copies | CC BY 4.0; cropped and resized |
| Research layer: every star within 100 parsecs (source IDs, positions, motions, magnitudes, colors) | Gaia DR4 (ESA/Gaia/DPAC), built by [pipeline/](pipeline/README.md) | Free to use with credit to ESA/Gaia/DPAC |
| Wobble view: epoch astrometry of Gaia BH1 and Gaia BH3, with orbits fitted by [pipeline/](pipeline/README.md) and compared with El-Badry et al. 2023 (MNRAS 518, 1057) and Gaia Collaboration, Panuzzo et al. 2024 (A&A 686, L2) | Gaia DR4 (ESA/Gaia/DPAC) | Free to use with credit to ESA/Gaia/DPAC |
| Candidates map: how often Gaia looked at each part of the sky (mean focal-plane crossings per source, in ecliptic cells). The candidates file itself ships empty | Gaia DR4 (ESA/Gaia/DPAC), built by [pipeline/](pipeline/README.md) | Free to use with credit to ESA/Gaia/DPAC |
| Stars Gaia lacks, V magnitudes, colours, names | HYG v4.4 (David Nash) | CC BY-SA 4.0 |
| Constellation figures | d3-celestial (Olaf Frohn) | BSD 3-Clause |
| Local Group | McConnachie 2012, AJ 144, 4 (Jan 2021 update, CADC) | Cite |
| Galaxy map | 2MASS Redshift Survey, Huchra et al. 2012, ApJS 199, 26 | Cite |

Gaia acknowledgment, as ESA asks for it: This work has made use of data from the European Space Agency (ESA) mission Gaia (<https://www.cosmos.esa.int/gaia>), processed by the Gaia Data Processing and Analysis Consortium (DPAC, <https://www.cosmos.esa.int/web/gaia/dpac/consortium>). Funding for the DPAC has been provided by national institutions, in particular the institutions participating in the Gaia Multilateral Agreement.

Published constants (Planck 2018, GRAVITY 2021, Reid et al. 2019, and others) are cited next to
each value in `src/core/constants.ts` and `src/core/galactic.ts`.
