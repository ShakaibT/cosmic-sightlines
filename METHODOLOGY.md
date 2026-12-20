# How Cosmic Sightlines works, and how far to trust it

Short version: positions, times and directions are computed from published data with cited
sources; pictures are placed on the sky by their own published astrometry; and anything that is
simplified says so on screen. The full research record, with every constant and its source, is
[PLAN.md](PLAN.md). The build log is [PROGRESS.md](PROGRESS.md).

## What is real

- **Where the telescopes are.** Roman, Webb, Euclid, Gaia, TESS and Chandra follow trajectories
  from NASA/JPL Horizons (Roman is object -211; tracking-based to 6 December 2026 and predicted
  after). Hubble and the ISS are propagated from CelesTrak orbital elements with SGP4.
- **Sun, Moon and planets.** Positions from the `astronomy-engine` library (VSOP87/ELP-class
  theory), checked in tests against Horizons.
- **Earth's rotation and tilt.** IAU sidereal time with precession; nutation and polar motion are
  left out (about 17 arcseconds), which the app states.
- **Where each Roman image is on the sky.** Every image carries astrometry (AVM tags: reference
  pixel, scale, rotation, tangent-plane projection) published in the image file by STScI. The app
  uses exactly that, so each picture sits where Roman pointed. The detector outline comes from
  Roman's in-flight instrument geometry file.
- **When each image was taken, and from where.** Exposure start times, filters and pointing come
  from the public archive records of the observations; Roman's position at those times comes from
  its trajectory.
- **Where Roman can point.** The 54° to 126° Sun-angle band is the mission's published field of
  regard.
- **The survey sky.** When you zoom in, and at any zoom once another wavelength is chosen, the
  background is real survey data laid out with the standard HEALPix sky tiling: ten all-sky surveys
  from radio to gamma rays, each described from its own properties file at CDS (address, sky frame,
  depth, format; a test holds the app to what those files say). Four of them are stored in galactic
  coordinates and are turned into place; tests check that turn against the catalogue positions of the
  galactic centre, the north galactic pole and the Crab Nebula. Alignment was confirmed by eye against
  Orion and the galactic plane for nine of the ten (not near-infrared at the wide view).
- **Distances.** Stars from the HYG catalogue; Roman's targets at one cited literature distance
  each; Local Group galaxies from McConnachie (2012); 43,500 galaxies from the 2MASS Redshift
  Survey placed at the comoving distance of their redshift with H0 = 67.4 km/s/Mpc (velocities in the Local Group's
  frame below 3,000 km/s, where the microwave-background frame puts nearby galaxies up to three times too far, in the
  background's frame above 6,000 km/s, and a mix between; M87 lands at 17.8 Mpc against a measured 16.5); the edge
  of the observable universe at the Planck 2018 comoving distance.

### Webb and Hubble images

- Ten Webb images come from NASA Science image pages; their sky positions are the AVM tags in the files, each checked against the position printed on its page.
- Ten Hubble images come from ESA/Hubble's archive, which records a position for each. ESA notes that three of them (Orion, Whirlpool, Sombrero) are placed from catalogue coordinates and may be off by about 5 arcseconds.
- Independent checks: the same object from two sources lands in the same place (Pillars of Creation within 1 arcminute between Hubble and Webb frame centres, Crab Nebula within 0.1), close-ups fall inside Roman's wide frames of the same regions, and on every listed date Webb's Sun angle for its target is inside its 85 to 135 degree limit.
- Pictures are stored at the full published resolution (up to 29,566 × 14,321 pixels for Hubble's Carina), cut into JPEG tiles at quality 82 (512 pixels for the first 42 pictures, 1024 for those added since, which are counted as four tiles each against the memory ceilings). Webb's come from NASA's lossless TIFF or PNG where one is offered; Hubble's from ESA's full-size JPG. Each panel links to the original file.

### Independent check of every image's place on the sky

- `npm run check:sky` lays each picture on a north-up grid with the site's own placement code and compares it with a photograph of the same sky from the Digitized Sky Survey or 2MASS (CDS hips2fits). The picture must match better as placed than in any of the seven flipped or turned alternatives. 21 of the 27 images are confirmed this way.
- The other six show too little that the surveys also show (a deep field, saturated nebulae, crowded star fields). Each was checked by eye against a landmark with a catalogue position: Eta Carinae, the Trapezium, the cluster R136, field stars in deeper surveys. These are listed in `tests/sky-survey.test.ts`.
- This check found one error in a source: NASA's file for Webb's Stephan's Quintet gives a rotation 180 degrees out, which laid the picture upside down. ESA/Webb's record for the same picture gives the right value, and the site now uses it. ESA's records agree with NASA's files for the other Webb pictures.
- The check decides which way up a picture is and roughly where it is. It does not measure arcsecond offsets; the landmark checks put those at about 1 to 3 arcseconds where they could be read.
- Each image panel shows how that image was confirmed.

### Where the telescopes were pointed

`npm run fetch:pointing` asks the public archive (MAST, CAOM observation table) for the records of
Roman, Webb and Hubble: start, end, sky position, target name. Roman uses single exposures only. For
Webb and Hubble the table's single-exposure rows covered only about a fifth of the time, so combined
products are used too when they span half a day or less (a longer one mixes separate visits); a
Webb or Hubble pointing can therefore include pauses, such as Earth passing in front of Hubble. Runs of exposures on the same patch of sky
(within 0.1° for Roman, 0.2° for Webb and Hubble, and no more than 20 minutes apart) are merged into
one pointing at their mean position. As fetched on 2026-12-10: Roman 37,320 rows into 3,519
pointings (12 Sep to 2 Dec 2026); Webb 303,471 rows into 13,188 pointings (28 Jan 2022 to 8 Dec
2026, about 220 days of each year); Hubble 11,735 rows into 1,525 pointings, from 1 Aug 2026 only
(its full history since 1990 is a longer download: `npm run fetch:pointing -- hubble --from=48000`).

- Roman's archive rows are per detector. Detectors 02 and 10 sit opposite each other about the
  centre of the array (their midpoint is 61 arcseconds from it, from the same aperture file as the
  camera outlines), so an exposure's pointing is the midpoint of those two.
- Roman targets are mostly named "FIELD" in the archive, so the programme title is shown instead.
- Check: at the midpoint of each of the 1,598 Roman exposures behind the gallery images, the log
  gives a pointing within 0.25° of that exposure's own detectors (a unit test).
- Check: Webb's log holds at least one pointing within 0.15° of each of the ten Webb images in the
  gallery, on dates and target names that match their releases (a unit test checks the positions).
- The archive answers long requests in pages whose order is not fixed, so a second page can repeat
  rows and skip others. The script therefore splits a time span until it fits on one page.
- Not in the log: roll angle, slews, guide-star acquisition, and anything that produced no archived
  exposure. Those show as gaps ("No exposure in the archive at this moment").
- On the all-sky map a planned survey cell brightens from the date any real Roman pointing lies
  within 0.45° of its centre. That is "Roman has looked here", not "the survey has finished here".

### Moons, dwarf planets and deep-space probes

- Io, Europa, Ganymede and Callisto come from the L1.2 theory (Lainey, Duriez, Vienne; IMCCE) built
  into astronomy-engine. Against JPL Horizons on one date they agree to within about 500 km.
- Titan, Iapetus, Triton, Charon, Pluto, Ceres, Eris, Makemake, Haumea, Voyager 1 and 2, Pioneer 10
  and 11 and New Horizons are tables from JPL Horizons (`npm run fetch:horizons`), joined by a smooth
  curve. Moon tables use about 24 points per orbit, which a unit test holds to within 12 km of
  Horizons at an instant between points; the others are held to a millionth of their distance.
- Pluto swings about 2,100 km round the centre of mass it shares with Charon every 6.4 days. Its
  slow path round the Sun is stored for that centre of mass (1950 to 2100) and its own swing
  separately (2015 to 2035, which takes in the New Horizons flyby).
- Radii are the mean radii on each body's Horizons data sheet. Eris, Makemake and Haumea have none
  there, so they are dots; no spacecraft has visited them, so no surface is drawn or invented.
- Surfaces (`npm run build:assets -- moons`): global mosaics from USGS Astrogeology (Io, Europa,
  Ganymede, Callisto, Titan, Iapetus, Triton, Charon, Ceres) and NASA's Photojournal (Pluto),
  resized to 4096 pixels and rolled so longitude 0 is in the middle with east to the right; the
  centre longitude of each source comes from its own file header. Ground never photographed stays
  black. Europa, Callisto, Titan, Iapetus, Charon and Ceres are black and white because no global
  colour map exists. Titan's map is 938 nm infrared, which sees through the haze.
- Facing: every moon here, and Pluto and Charon, keeps one face to its partner. Longitude 0 is
  pointed at the partner and the pole is set square to the orbit; libration is left out. A unit
  test holds the resulting poles within 1° of the IAU 2015 poles for Io, Europa, Ganymede,
  Callisto, Titan, Iapetus, Pluto and Charon. Triton orbits backwards; its north pole is kept on
  the north side of the solar system, as the IAU defines it. Ceres uses the IAU 2015 pole and
  rotation (W = 170.650° + 952.1532° per day); the face it turns to Earth agrees with JPL Horizons
  to about 1°.
- Probe models are NASA's (Voyager from 3D Resources; Pioneer and New Horizons from NASA's Eyes),
  at true size. The dish is kept on Earth; the turn about that line and any spin are not modelled.
  They are lit at Earth-strength sunlight so they can be seen; real sunlight at Voyager 1 is about
  30,000 times fainter.
- Flybys. The site's giant planets (astronomy-engine) sit 20,000 km (Jupiter) to 110,000 km (Neptune) from JPL's,
  and the probes are JPL's. Within 5 days of each of the ten giant-planet flybys a probe is therefore placed at the
  site's planet plus JPL's planet-centred position of the probe, fading back to JPL's Sun-centred path over 40 days.
  The tables step every 5 minutes through closest approach. A unit test holds four closest approaches to within
  5 km of JPL's planet-centred vectors.
- Horizons describes the Voyagers' paths before 1981 (Voyager 1) and before August 1989 (Voyager 2)
  as rough mission-design reconstructions, and everything after 1992 as a prediction from a 2022
  refit of tracking that ended that year.


### Comets and asteroids

Fifteen small bodies (five comets, the three known interstellar visitors and seven asteroids) are moved along
two-body orbits round the Sun (`src/ephem/kepler.ts`). Kepler's equation is solved in its universal form, which
covers closed, parabolic and open orbits with one routine. A two-body orbit ignores the planets, so instead of one
set of orbital elements each body has 76 (JPL Horizons' own full integration, sampled every two years from 1950 to
2100) and the set nearest in time is used. Checked against Horizons positions a year from the nearest set, the
worst error was 0.35% of the distance from the Sun (Apophis); most were under 0.1%. Where one set hands over to the
next the position steps by that drift. Before 1950 and after 2100 only the end sets are available and the drift grows.

Apophis has two extra sets, ten days either side of its pass by Earth on 13 April 2029, so its orbit changes on
that day as the real one does. The pass itself cannot be right in a Sun-only model: the site shows about 61,000 km
from Earth's centre at the moment JPL gives 38,011 km.

The bodies are points. No shape, coma or tail is drawn. Sizes on the cards are JPL Small-Body Database values.

### Orbit lines for moons, comets and asteroids

A moon's line is one trip round its planet centred on the date shown, sampled from the same table or theory that
places the moon, and is drawn only while that planet or one of its moons is in focus. A comet's or asteroid's line
is the single two-body orbit in use (an open path is drawn out to 120 AU), shown while that body is in focus.

### Stars with planets

`scripts/fetch-exoplanets.mjs` reads NASA's Exoplanet Archive (the Planetary Systems Composite Parameters table,
one row per confirmed planet) and gathers the rows by host star. A host that is in the star layer (HYG, magnitude 8
and brighter, with a distance) is joined by Hipparcos number and its ring is put on that star. Other hosts are too
faint for the star layer and are placed from the archive's own right ascension, declination and distance. Hosts
with no distance are left out and counted in the menu's notes. The rings show where planets have been found, which
follows where surveys looked (the Kepler field stands out); it is not a map of where planets are.

## What is simplified

Each of these carries a badge in the app (About → "What is simplified" lists them all):

- Spacecraft are real NASA models at true size. Roman, Webb and Hubble **face their real targets**
  while an exposure is under way (see "Where the telescopes were pointed"), but the roll about the
  line of sight, the turn between targets and everything between exposures are not real. The other
  spacecraft simply face the Sun.
- The Milky Way seen from outside is an **artist's concept** (R. Hurt), scaled so the Sun sits at
  its measured distance. The Sun's orbit is a circle.
- Nearby galaxies are **photographs on flat cards**. The microwave background is painted on the
  edge of the observable universe; it really comes from just inside it.
- Galaxy distances from redshift stretch clusters along the line of sight; cosmic expansion scales
  the whole map and nothing else evolves.
- Camera fields of view have true detector shapes, sizes and gaps (STScI's aperture files; Roman's
  layout is tested against the archive's outlines of a real exposure, and every camera's area against
  its published field of view), but the **roll is illustrative** and one telescope's cameras are drawn
  around one centre. Roman's eighteen detectors add up to 0.268 square degrees against the published
  0.281, which is computed from the nominal pixel size.
- When two images are compared across the divider, each sits where its own published astrometry puts
  it, so a pair can be offset by a few arcseconds; their colours stand for different filters.
- The sky at other wavelengths is **false colour**: the colours were chosen by each map's makers for
  light no eye sees, each map is stretched in brightness its own way, and detail ranges from a few
  arcseconds (WISE, GALEX) to about a degree (radio, gamma rays). GALEX covers 79% of the sky.
- **Light-travel times.** Up to a megaparsec: distance divided by the speed of light. Beyond: the
  lookback time at the redshift that present-day distance corresponds to, in the same flat matter +
  dark-energy model the galaxy map uses (Planck 2018: H₀ 67.4, Ωm 0.315; radiation left out, which
  matters only in the first few hundred thousand years). The microwave background is taken at
  redshift 1089.92 (Planck 2018 VI, Table 2). The model's age, 13.79 billion years, is within
  Planck's 13.797 ± 0.023; other redshifts are tested against a direct numerical integral, not
  against a published table. "Light crosses the bar" ignores expansion and says so at the largest
  scales. Where Earth sees a planet is solved from the same ephemeris and agrees with the
  astronomy library's own light-time correction to under an arcsecond; aberration (the tilt from
  Earth's own motion, about 20 arcseconds) is not included, and the observer is Earth's centre.
- **Saved pictures and videos** credit sources by rule, not by looking at the pixels: the images inside
  the field of view (three by name, the rest counted), the sky survey or panorama, the star catalogue,
  and the maps and data for the current zoom level. Looking out at the sky from one spot, planet maps
  and spacecraft models are not credited even if a planet's dot is in view. Guide lines and names are
  in the picture; the compare divider's handle and the panels are not.
- No eclipses or shadows between bodies. Clouds are one static composite.

## How it was checked

`npm test` runs about 310 unit tests: coordinate transforms against worked textbook values, ephemerides
against Horizons, image astrometry against known star positions, sky tiling, and the data files.
Visual behaviour was checked by hand in a browser; frame rate has not been formally measured.

## How it was built

Written with Claude (Anthropic's AI model) under the author's direction, in phases, each
reviewed before the next. The research phase fetched every constant from a primary source before
any code was written; nothing numeric was taken from memory.

## Privacy

- The public site counts visits with Cloudflare Web Analytics (a script from `static.cloudflareinsights.com`). It sets no cookies and does not identify or follow individual visitors.
- A shared view link keeps the view after `#` in the address, which browsers do not send to a server.
- The browser stores one item locally: a flag that the welcome has been shown.
- Sky-survey tiles come straight from CDS in Strasbourg and deep-zoom tiles from STScI through the site's own forwarding route, so those servers see ordinary image requests.
