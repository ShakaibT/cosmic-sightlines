# Cosmic Sightlines roadmap

Phases 1 to 8 built the simulation and released it. This file plans what comes next. Written 2026-12-10.

Rules carried over from the original specification, applied to every phase:

- **Research first.** Each phase starts by checking its data sources, numbers and licences against a primary
  source (NASA, STScI, JPL, ESA, IAU, CDS). Everything under "To verify" below is from memory and is
  **not yet confirmed**; a phase does not start building until those items are checked.
- **Honesty.** Every simplification gets a visible "simplified" badge with a one-line note.
- **Tests.** New transforms, parsers and ephemerides get unit tests.
- **Credit.** Every new image, model and data set is added to the About panel and `NOTICE.md`.
- **Review.** Work stops after each phase for review. Pushing to GitHub redeploys the public site, so each
  phase is pushed only when approved.

Size is a rough guide: S is about a session, M two or three, L more.

| Phase | Feature | Size |
|---|---|---|
| 9 | Shareable links, preview image, custom domain | S |
| 10 | Phone layout, measured performance, accessibility basics | M |
| 11 | JWST and Hubble images | M |
| 12 | Compare telescopes, field-of-view footprints | M |
| 13 | Whole sky in other wavelengths | S |
| 14 | Screenshot, video capture, embed mode | M |
| 15 | More objects: moons, dwarf planets, comets, deep-space probes, exoplanet hosts | L |
| 16 | Real pointing history, Roman survey footprints | L |
| 17 | Light-travel time | M |
| 18 | More tours, captions, narration, kiosk mode | M |
| 19 | Night-sky mode from your location | M |
| 20 | Other languages (runs last, after every other phase) | M |
| 21 | Hardening and automated browser tests | M |
| 22 | Automatic data refresh | M |
| 23 | More telescopes' images (Euclid, Chandra, Spitzer, Rubin) | M |
| 24 | Identify and measure | M |
| 25 | Gaia stars in motion | L |
| 26 | Exoplanet systems close-up | M |
| 27 | Eclipses, shadows and phases | M |
| 28 | Mission timelines, past and future | L |
| 29 | Ground observatories properly | M |
| 30 | Roman science explainers | L |
| 31 | Filters and colour | L |
| 32 | Live sky | M |
| 33 | The sky beyond light | M |
| 34 | Cosmic web upgrade | L |
| 35 | Milky Way upgrade | L |
| 36 | Build your own tour | M |
| 37 | Classroom pack | M |
| 38 | Deeper accessibility | M |
| 39 | Offline and installable | S |
| 40 | Headset and dome output | L |
| 41 | Live survey alerts on the sky | M |
| 42 | Science-grade data workbench | L |
| 43 | Bring your own model | L |
| 44 | Vetting and reporting candidates | M |
| 45 | Shared candidate lists (needs a server) | L |

**Reassessed 2026-12-10, after Phase 14.** Order agreed with the author: 17, 16, 15, 18, 19, then the
proposed phases 21 onward; Phase 20 (other languages) runs last of all, after every other phase. Phase 17 is the smallest and feeds later tours. Phase 16 is the heart of the "sightlines"
idea and the site already reads Roman observation records from the archive. Phase 15 splits into 15a
(moons and deep-space probes, existing Horizons pipeline) and 15b (comets, asteroids, exoplanet hosts: new
orbit solver, new archive). Phase 18 can now use compare (12), wavelengths (13) and recording (14), and
kiosk mode can share the embed plumbing. Phase 20 goes to the very end, because every feature phase adds text to translate.
Phases 21 to 45 are proposals, written the same day; none is researched yet and every source named in
them is from memory. First picks: 21, 22, 23, 24, 36.

Phases 9 and 10 come first because the site is already public: links get shared and most are opened on
phones. After that the order follows what builds on what; 13, 14, 17, 18 and 20 are independent and can move.

---

## Phase 9: Shareable links, preview image, custom domain

**Status (2026-12-10).** Built on branch `phase-9-share-links`, awaiting review. One change from the plan
below: the address bar is not rewritten continuously. With the clock running the address would change
every frame, so instead "Copy link" writes a link on request, and a link that has been opened is removed
from the address bar once applied. The custom domain is still open.

**Goal.** A link reopens exactly the view it was copied from, and shows a picture when pasted into a chat
or social post.

**How.**
- New `src/state/permalink.ts`: `encodeView(state)` and `decodeView(hash)`. Fields: simulation time, focus id,
  zoom level, camera azimuth, elevation and distance, look direction and field of view when in look mode,
  selected image, sky survey, clear view. Kept in the address after `#`, so nothing is sent to a server.
- Write the address with `history.replaceState`, debounced, from a store subscription and the camera's
  settle event. Read it once at start-up in `src/main.tsx` before the first frame, then call the existing
  `focusOn`, `goToLevel`, `lookToward` and `zoomFromHere`.
- "Copy link" button in `TopBar.tsx`; tours get a link per step.
- Preview image: a 1200 x 630 capture of the opening view in `public/og.jpg`, with `og:image` and
  `twitter:card` tags in `index.html`. These need the absolute site address, so settle the domain first.
- Custom domain (optional): attach in Cloudflare; also removes the email fragment from the current address.

**Tests.** Round trip encode/decode for every field; malformed or hostile hashes fall back to the default
view; unknown ids are ignored.

**Done when.** Copying a link mid-zoom on the Orion image and opening it in a fresh window lands on the
same view at the same simulated time, and a pasted link shows the picture.

**Needs from you.** Whether to buy a domain, and which.

---

## Phase 10: Phone layout, measured performance, accessibility basics

**Status: built 2026-12-10, waiting on a check with a real phone.** Not done: a test on a real touch screen, a screen-reader pass, and frame rates on anything but the development MacBook.

**Goal.** The public site is usable on a phone, and the 60 fps target is measured rather than assumed.

**How.**
- Layout: below about 768 px the left panel, image card and telescope card become bottom sheets; the top
  bar collapses to a menu; touch targets at least 44 px. All in `src/styles.css` plus small changes to
  `Layers.tsx`, `TopBar.tsx`, `ImageCard.tsx`, `TelescopeCard.tsx`.
- Touch: test the existing pinch zoom on a real device; add double-tap as the touch form of double-click.
- Performance: measure frame time in a real foreground browser tab (the in-app preview pane cannot).
  Add a development-only frame-time readout. Likely wins: cap device pixel ratio, lazy-load the
  OpenSeadragon viewer and spacecraft models (the main script is 1.9 MB), a "low power" quality preset
  that is chosen automatically on phones.
- Accessibility basics: every control reachable by keyboard with a visible focus ring; `aria` labels on
  icon buttons; panels announce themselves; honour `prefers-reduced-motion` by cutting fly-to animations
  to a jump; check text contrast.

**Tests.** Unit tests for the quality-preset chooser. Manual checklist on one iPhone and one Android phone.

**Done when.** Frame rate on the MacBook is recorded in `PROGRESS.md` for each zoom level; the site can be
driven end to end on a phone; a keyboard-only pass reaches every control.

**Needs from you.** A few minutes with your own phone, since I cannot test a real touch screen.

---

## Phase 11: JWST and Hubble images

**Status: built 2026-12-10.** What differed from the plan below: the Webb and Hubble pages no longer offer STScI's tiles, so the site cuts and stores its own (at full resolution since the follow-up on the same day); Hubble pictures and positions come from ESA/Hubble's archive; Hubble has no exposure dates and is viewed from its present orbit only; the constellation test was not written (there is no constellation-boundary lookup yet).

**Goal.** The gallery holds images from three telescopes, each placed on the sky and viewable from where
that telescope actually was.

**How.**
- `scripts/scaffold-image.mjs` already builds a catalogue entry from an STScI image page; generalise it to
  take a telescope name and read the sky-position metadata the same way. The Cloudflare tile route already
  accepts any STScI tile address.
- `src/images/catalog.ts` has a `telescope` field; make it required and use it in `ImageCard.tsx` so
  "View it from" offers that telescope's position (JWST's path and Hubble's orbit are already in the app).
- `Gallery.tsx`: filter chips per telescope, and a count.
- Start with about ten well-known targets per telescope, favouring ones that overlap Roman's (Orion,
  Carina) to set up Phase 12.

**To verify.** That webbtelescope.org and hubblesite.org images expose the same tiled format and
sky-position metadata as Roman's; the exact credit line each image requires (many are joint NASA, ESA,
CSA, STScI credits; some ESA-hosted versions are CC BY 4.0); exposure dates for each image.

**Simplified badges.** Composite images combine exposures from many dates; the card shows a date range,
and the "view it from" position uses the midpoint.

**Tests.** Extend `tests/images.test.ts`: every catalogue entry has a telescope, a valid sky position, a
credit, and a centre that lands inside the named constellation.

**Done when.** Double-clicking a JWST image zooms in place exactly as Roman images do, on the live site.

---

## Phase 12: Compare telescopes, field-of-view footprints

**Status: built 2026-12-10, awaiting review (not pushed).** What differed from the plan below: detector layouts come from STScI's aperture files (the SIAF, via pysiaf) rather than being typed in from handbooks, and the handbooks' published fields of view are what the tests compare them with; the footprint layer reuses the existing "for scale" layer switch instead of adding one; while two images are compared every other image is hidden, so each side of the divider shows exactly one picture; both a divider and a blink are offered. Six pairs overlap today (Roman's Large Magellanic Cloud frame stops short of the Tarantula Nebula).

**Goal.** Show what Roman adds: the same target through different telescopes, and how much sky each one
takes in at once.

**How.**
- Compare: when two images overlap on the sky, the image card offers "Compare with ...". `ImageSky.tsx`
  draws both; a draggable divider or a blink toggle sets which shows on each side. Implemented as a
  screen-space clip uniform on the image tile material.
- Footprints: new `src/telescopes/footprints.ts` holding each instrument's detector layout as sky-angle
  polygons, drawn as outlines at the current look direction or at an image's centre, with the full Moon's
  disc for scale. A layer toggle in `Layers.tsx`.

**To verify.** Detector layouts and sizes from instrument handbooks: Roman's Wide Field Instrument,
Hubble's WFC3 and ACS, JWST's NIRCam and MIRI.

**Simplified badges.** Footprint roll angle is illustrative unless Phase 16 supplies the real one.

**Tests.** Each footprint's area matches the published field of view within a stated tolerance.

**Done when.** Roman's footprint visibly dwarfs Hubble's over the Orion image, and the divider works at
every zoom depth.

---

## Phase 13: Whole sky in other wavelengths

**Status: built 2026-12-10, awaiting review (not committed, not pushed).** What differed from the plan below: ten surveys rather than six (radio, microwave, far-, mid- and near-infrared, visible, hydrogen-alpha, ultraviolet, X-ray, gamma rays), all served by CDS; Planck's 30 to 70 GHz map is used for "microwave"; visible light keeps the Milky Way panorama in the wide view and only the other nine replace the whole background; a black backdrop sits behind them so gaps (GALEX covers 79% of the sky) do not show visible light. The key is W.

**Goal.** Switch the entire background between visible, infrared, X-ray, gamma-ray, radio and microwave.

**How.**
- The sky layer (`SurveySky.tsx`, `src/sky/healpix.ts`) already loads any survey in the standard tiled
  format. Add entries to `src/sky/surveys.ts` with address, deepest level, tile format, sky frame, credit
  and licence. Some surveys are stored in galactic coordinates; reuse the rotation in `src/core/galactic.ts`.
- Replace the two-item select with a wavelength strip ordered from radio to gamma rays; one key cycles it.
- A short caption per survey: what is glowing and why.

**To verify.** Per survey, from its own properties file: address, frame, format, deepest level, and
licence. Candidates: AllWISE, Planck, GALEX, hydrogen-alpha, an X-ray survey, Fermi.

**Tests.** Frame rotation for galactic-frame surveys puts the galactic centre at its catalogue position.

**Done when.** Each survey lines up with the star layer and with Roman's Orion image, checked by eye.

---

## Phase 14: Screenshot, video capture, embed mode

**Status: built 2026-12-10, awaiting review (not committed, not pushed).** What differed from the plan below: the name labels are drawn into pictures and videos (they are page text, not part of the canvas); video is recorded from a 2D canvas that carries the credit strip, not from the 3D canvas directly, capped at 1920 px wide and one minute; the format is MP4 where the browser can record it, else WebM; no header was added to `public/_headers`, because the site already sends nothing that forbids framing (a test keeps it so); inside a frame the wheel only zooms after the visitor presses on the view. The full-screen image viewer is not captured.

**Goal.** People can take the view with them, with credit attached, and other sites can host it.

**How.**
- Screenshot: render one frame and read the canvas in the same tick, composite onto a 2D canvas with a
  credit strip (site name, your name, the credits of whatever is on screen), save as PNG.
- Video: `canvas.captureStream()` into `MediaRecorder`; record a tour step or a fixed number of seconds.
  Output format depends on the browser.
- Embed: `?embed=1` hides panels and shows a small credit with a link back. Confirm the site may be
  framed (headers in `public/_headers`), and publish a copy-paste snippet in the README.

**Tests.** The credit strip lists the right sources for a given scene state.

**Done when.** A saved screenshot of the Carina zoom carries the Roman credit and yours; the embed snippet
works on a plain test page.

---

## Phase 15: More objects

**Status: part one (15a) live.** Built: Io, Europa, Ganymede, Callisto (the astronomy library's L1.2 theory), Titan, Iapetus, Triton, Charon, Pluto, Ceres, Eris, Makemake, Haumea, Voyager 1 and 2, Pioneer 10 and 11, New Horizons (JPL Horizons tables), with Go-to entries, info cards, search, and labels that appear once a moon is clear of its planet. What differed from the plan: Pluto needed its swing round the Pluto-Charon centre of mass stored separately; moons and dwarf planets a spacecraft has mapped carry real surface maps (added 2026-12-11, with NASA models for the five probes); Eris, Makemake and Haumea stay dots because no pictures of them exist; fast small moons (Phobos, Deimos, Enceladus, Rhea) were left out because their tables would be megabytes each. **Part two (15b) built 2026-12-11, awaiting review (not committed, not pushed).** Built: five comets, the three interstellar visitors and seven asteroids on two-body orbits (`src/ephem/kepler.ts`) from 76 Horizons element sets each; orbit lines for the eight far moons and for the focused comet or asteroid; a ring on each of 4,840 stars with confirmed planets (NASA Exoplanet Archive). What differed from the plan: one element set drifts too far over decades (the Horizons elements show 67P's closest distance to the Sun halving between 1950 and 1986), so many sets are stored and the nearest used; comets and asteroids are points with no shapes or tails; orbit lines for the dwarf planets were not added.

**Goal.** Major moons, dwarf planets, comets, notable asteroids, the Voyagers and New Horizons, and stars
known to have planets.

**How.**
- Moons: Jupiter's four large moons come from the astronomy library already in use. Others (Titan, Triton,
  Charon and so on) are pre-computed with the existing `scripts/fetch-horizons.mjs` or from published
  orbital elements. Register them in `src/ephem/bodies.ts`; add to the "Go to" menu under each planet.
- Small bodies: orbital elements from JPL's small-body database, propagated as two-body orbits in a new
  `src/ephem/kepler.ts`.
- Deep-space probes: coarse position tables from JPL Horizons, same pipeline as Roman's and JWST's.
- Exoplanet hosts: join NASA's Exoplanet Archive to the star catalogue; mark hosts in the solar
  neighbourhood level with a count of known planets.
- Surface maps for moons from NASA or USGS where licences allow.

**To verify.** Every orbital element and radius; map licences; the archive's query interface.

**Simplified badges.** Two-body orbits ignore planetary pulls and drift over decades; say so on comets and
asteroids, with the epoch of the elements.

**Tests.** Kepler solver against Horizons positions at several dates; moon positions against published
ephemerides.

**Done when.** "Go to Titan" frames Titan with Saturn behind it, and Voyager 1 sits in the right
direction at the right distance.

---

## Phase 16: Real pointing history, Roman survey footprints

**Status: built 2026-12-10, awaiting review (not committed, not pushed).** Roman's observation log is public in MAST. Built: `scripts/fetch-pointing.mjs` and `public/data/pointing/` for Roman, Webb and Hubble; `src/telescopes/history.ts` reads them (the plan named `pointing.ts`, which stays the field-of-regard maths); models face their real target, a sightline is drawn, the card names the target; the all-sky map shows every real Roman pointing up to the clock's date and brightens planned survey cells Roman has reached. What differed: slews are not interpolated (the model jumps); survey regions fill in on the all-sky map only, not as outlines on the 3D sky; Hubble's log starts 1 Aug 2026; Webb and Hubble use short combined products as well as single exposures. Found on the way: the archive's pages have no fixed order, which silently drops rows from multi-page requests; `scripts/fetch-exposures.mjs` (phase 5) pages the same way and should be re-checked.

**Goal.** Replace the simplified spacecraft attitude with where each telescope was really pointed, and
show Roman's surveys filling in.

**How.**
- A new script queries the public observation archive for each telescope's observations (start time, end
  time, sky position, target name) and bakes them into a compact binary per telescope under
  `public/data/pointing/`.
- `src/telescopes/pointing.ts` reads it: at a given time the telescope model turns to face its real
  target and a sightline is drawn to the sky; the telescope card names what it was observing.
- Roman's survey regions drawn as outlines on the sky, shading in as observations accumulate over time.

**To verify.** The archive's query interface and columns; whether Roman's observation log is public yet;
the official survey region definitions.

**Simplified badges.** Roll about the line of sight is usually not in the public log, so it stays
simplified; slews between targets are interpolated.

**Tests.** Pointing lookup returns the right observation for known dates (for example the dates of the
images already in the gallery).

**Done when.** Setting the clock to an image's exposure date shows that telescope pointed at that image.

---

## Phase 17: Light-travel time

**Status: built 2026-12-10, awaiting review (not committed, not pushed).** What differed from the plan below: the readout times light across the scale bar, not the whole view; "where you see it" is a dashed marker beside the body (the body stays where it is), because the gap is smaller than a planet's width and moving the body would show nothing; the cosmology was already in `src/core/galactic.ts`, so `src/core/cosmology.ts` adds lookback times on top of it; only the age of the universe is checked against a published number.

**Goal.** Make it felt that looking far is looking back in time.

**How.**
- Readout in `ScaleHud.tsx`: at the current zoom, how long light takes to cross the view, and on any
  selected object, when the light now arriving left it.
- Toggle between "where it is now" and "where you see it" for solar-system bodies, using the astronomy
  library's light-time correction.
- At cosmological scales, convert distance to lookback time with a small cosmology module
  (`src/core/cosmology.ts`), and label galaxies and the microwave background with it.

**To verify.** Cosmological parameters from the Planck 2018 results.

**Simplified badges.** Distances beyond the Local Group depend on the chosen cosmology; name it.

**Tests.** Lookback time and distance against published values at several redshifts; Sun light-time
about 8.3 minutes.

**Done when.** The microwave background level reads about 13.8 billion years with the cosmology named.

---

## Phase 18: More tours, captions, narration, kiosk mode

**Status: built 2026-12-11, revised the same day after review, awaiting approval (not committed, not pushed).** Built: five tours (`src/moreTours.ts`) whose numbers come from the live data; kiosk mode (`src/kiosk.ts`, `?kiosk=1`, option `idle`). After review: narration was removed at the owner's request (captions only); tours now run in a clean scene where each step lists the guide lines (`show`) and spacecraft paths (`trails`) it needs, and steps are animated (the clock plays a stretch of time and stops, the camera follows or drifts). What differed from the plan: “a day in Roman's orbit” follows the busiest day in the real pointing log; “one telescope, three wavelengths” became one patch of sky (Orion) in four surveys.

**Goal.** The site can teach on its own, in a classroom or on a museum screen.

**How.**
- New tours in `src/tours.ts`: Roman's journey to L2, why L2, a day in Roman's orbit, the scale of the
  universe, one telescope three wavelengths (after Phase 13).
- Captions are already text; add optional narration. Start with the browser's built-in speech, with the
  option to replace it by recorded audio files.
- Kiosk: `?kiosk=1` hides controls, loops tours, and resets after a period with no input.

**Tests.** Extend `tests/tours.test.ts`: every step's target exists and every step is reachable.

**Done when.** A kiosk link runs unattended through every tour and loops.

**Needs from you.** Whether narration should be your voice, a synthetic one, or captions only.

---

## Phase 18b: A closer Earth, and music (requested 2026-12-11, next)

**Status: built 2026-12-11, awaiting review (not committed, not pushed).** Music: generated in the browser (`src/music.ts`), three moods with Wonder the default, Music menu with on/off and volume, off until turned on. Earth: zoom to 2 km altitude with ground-speed drag and a view that turns with Earth (`src/engine.ts`); map tiles over the globe (`src/earth/tiles.ts`, `src/earth/sources.ts`, `src/scene/EarthTiles.tsx`) from NASA GIBS (VIIRS NOAA-20 daily, levels 2 to 9, real clouds for the date) and EOX Sentinel-2 cloudless 2016 (CC BY 4.0, levels 6 to 14); credit on screen and in exports. Verified sources and licences on 2026-12-11 from the providers' pages. Left out: terrain height, camera tilt, a dedicated cloud layer over the cloud-free map, sky colour seen from the ground (the existing atmosphere shader is used, with its haze turned down over satellite pictures).

**Asked for by the owner:** an Earth that can be zoomed like Google Earth, from orbit down through the atmosphere to the ground at the telescope sites, with atmosphere and weather; and background music that suits the project, easy to switch off or adjust in a settings menu.

**Research first (nothing here is verified yet):**
- Imagery that can be zoomed far in, with a licence that allows it: NASA GIBS (Blue Marble, VIIRS/MODIS daily true colour, served as tiles) is the first candidate; check tile scheme, deepest level, CORS and attribution. Sentinel-2 cloudless (EOX) for the closer levels: check its licence terms. No commercial map tiles.
- Weather: real cloud cover for the date on the clock from GIBS daily imagery (available only for past dates, about a day behind); say plainly what is shown for future dates.
- Atmosphere: a scattering shader (limb glow from orbit, blue sky and twilight from the ground). Terrain height near the sites: check an open elevation source and its licence.
- Music: only tracks whose licence allows redistribution on a public site (CC0 or CC BY with credit), or sound generated in the browser so nothing has to be licensed. Decide with the owner which.

**Build:** tiled Earth surface that sharpens as the camera closes in; camera limits and near-plane handling down to ground level; atmosphere; dated cloud layer; a Settings entry for music (on/off, volume, remembered; off until the visitor starts it, since browsers block sound before a click); music never plays in embed mode unless asked.

**Honesty:** imagery dates shown; clouds labelled as that day's satellite view or as not available; terrain and atmosphere labelled as models.

**Tests:** tile addressing (latitude/longitude to tile and back), level choice from camera height, date-to-layer choice, settings persistence.

**Done when:** zooming from the Moon's distance to a telescope site is continuous with no popping to blank tiles, frame rate holds on a mid-range laptop, and music can be turned off in one click and stays off.

**Needs from you:** generated ambient sound or licensed tracks; whether music is on by default after the first click or strictly opt-in.

Added later the same day, all from free sources: camera tilt from straight down to straight up, terrain at true height (Mapzen Terrain Tiles on AWS), USGS aerial imagery over the United States, night lights blended over faint ground, sharper NASA Black Marble night lights, seamless fades between levels. Awaiting review; not pushed.

## Phase 19: Night-sky mode

**Goal.** Stand on Earth at your own location and see where these images sit in tonight's sky.

**How.**
- Location from the browser (with permission, used only on the device and never sent anywhere) or typed
  as a city or coordinates.
- Camera placed on Earth's surface at that spot in look mode, with a horizon, compass points and the
  ground masked. Image outlines and telescope positions stay on, so "Roman's Orion image is there, and
  Roman itself is there" is visible.
- On phones, optionally steer by pointing the device, using its orientation sensors.

**Simplified badges.** No atmospheric refraction, no daylight scattering or light pollution.

**Tests.** Altitude and azimuth of the Sun and bright stars for known places and times against the
astronomy library.

**Done when.** The view for your location tonight matches a planetarium app for the Moon and three
bright stars.

**Status (2026-12-11).** Built, awaiting review; not pushed. Checked against JPL Horizons observer tables (Moon, Sun, Jupiter from two places) and the astronomy library (four stars, three places) rather than a planetarium app. Device-orientation steering is written and unit-tested but not tried on a real phone.

---

## Phase 20: Other languages

**Runs last of all, after every other phase including the proposed ones (decided 2026-12-10).** The number is kept so earlier notes still point at it.

**Goal.** The interface, captions and tours in more than English.

**How.** Move every visible string into per-language tables (`src/i18n/`), with a language menu and the
browser's language as the default. Object names follow IAU conventions. Start with one additional
language to prove the structure.

**Tests.** Every key exists in every language; no visible string remains hard-coded.

**Needs from you.** Which language first, and who reviews the translation.

---

## Proposed phases 21 to 40 (not yet researched)

Each gets a full write-up (how, to verify, badges, tests, done when) when it is chosen.

- **21. Hardening and automated browser tests.** Work through the "not checked" lists in `PROGRESS.md`
  on Safari, Firefox and real phones (touch drag on the compare divider, video capture formats, the
  release build), and add scripted browser tests so they stay checked.
  **Status (2026-12-12).** Built, awaiting review; not pushed. Browser tests (`e2e/`, Playwright) drive the
  release build in Chromium, Firefox, WebKit and at two phone sizes; a GitHub workflow runs them on each
  push. Added at the user's request in the same stretch: music on by default, one Settings menu, a security
  review (content security policy and headers, tile forwarder hardened) and a start-up speed pass. Still
  not done: real Safari and real phones (WebKit and phone-size emulation only), slow-connection behaviour.
- **22. Automatic data refresh.** Scheduled jobs that update trajectories and element sets, detect new
  Roman image releases, and open a pull request for review. Nothing deploys without approval.
  **Status (2026-12-12).** Built, awaiting review; not pushed. `npm run refresh:data` runs the fetch
  scripts, puts back files that changed only in their date stamp, lists STScI image pages the app does
  not have, and writes a report. A weekly GitHub job runs it, tests the result and puts it up for review.
  One change from the plan: because Cloudflare currently deploys every pushed branch, the job starts by
  opening an issue with the report and a patch file instead of a pull request; the pull-request mode is
  built and is switched on with one repository variable once the Cloudflare setting is changed. New
  pictures are reported, not added, so their text and distances stay hand-checked. Not done: the job has
  never run on GitHub.
- **23. More telescopes' images.** Euclid, Chandra, Spitzer and Rubin pictures through the Phase 11
  pipeline, so the compare divider can show one object in X-ray, visible and infrared. Licences first.
  **Status (2026-12-12).** Built, awaiting review; not pushed. Nine pictures: Chandra (Carina, Tarantula,
  Whirlpool, Crab in X-rays), Spitzer (Helix, Sombrero, Sword of Orion in infrared), Euclid (Horsehead),
  Rubin (Seagull Nebula). All come through AstroPix records, which give position, colours, credit and use
  policy in one form for every observatory; each policy was read first. The Crab can now be compared in
  X-ray (Chandra), visible (Hubble) and infrared (Webb). Differences from the plan: none of the nine has
  exposure dates in its record, so none is placed at its observation; Spitzer and Rubin have no "view it
  from" position; Euclid's picture of Abell 3128 (which would overlap Roman's) has no sky position in its
  record and was left out. Three Chandra records had the east-west scale sign missing (mirrored);
  restored, with the evidence on each panel.
- **24. Identify and measure.** Click the sky to name what is there (a CDS lookup); an angular ruler,
  physical size at the object's distance, cursor coordinates, go to coordinates.
  **Status (2026-12-12).** Built, awaiting review; not pushed. A "Measure" button opens a panel: Identify
  (a click asks SIMBAD what is within about 14 pixels), Ruler (two clicks: angle, position angle, and the
  width that angle spans at a distance, filled in from the identified object or the selected picture),
  coordinates under the pointer, and go to typed coordinates (also from the search box). SIMBAD's main
  site was offline when this was built (CDS reports a security incident), so the lookup falls back to
  its Harvard mirror, and that fallback is the only path that has been seen working.
- **25. Gaia stars in motion.** Many more stars with measured motions; run the clock 100,000 years and
  watch the constellations deform. Badge: straight-line motion only.
  **Status (2026-12-12).** Built and pushed. 133,542 stars to V = 9 (was 41,486 to
  V = 8), 131,424 of them with Gaia DR3 positions, distances and motions; the brightest, which Gaia
  lacks, from HYG. A new motion, "Stars' own motions", runs the clock at 10,000 years a second: stars,
  constellation lines and star names all move. The fainter stars load after start-up and show when the
  view is zoomed in.
- **26. Exoplanet systems close-up.** Fly into TRAPPIST-1 and others: orbits to scale, habitable zone,
  comparison with our solar system. Builds on 15b.
  **Status (2026-12-13).** Built. Any of the 4,840 stars with known planets
  can be flown to from search; twelve are listed by name in the left menu. Orbits to scale, the star at
  true size, the habitable zone (Kopparapu et al. 2014), our planets' orbits at the same scale on request,
  and a panel of plain facts with estimates marked.
- **27. Eclipses, shadows and phases.** Solar and lunar eclipses, Earth's shadow on Hubble, Roman's
  sunshade. Removes the "no eclipses or shadows" caveat. Full write-up below, under "Phase 27".
  **Status (2026-12-13).** Built, awaiting review; not pushed.
- **28. Mission timelines, past and future.** Roman's and Webb's launch and cruise to L2; retired
  telescopes (Spitzer, Kepler, Herschel, Planck); planned ones (Habitable Worlds Observatory, LISA),
  clearly marked as plans.
- **29. Ground observatories properly.** Rubin, ELT, Keck, VLT, ALMA: what sky each can reach tonight,
  and Rubin's survey filling in beside Roman's. Builds on 16 and 19.
- **30. Roman science explainers.** Interactive pieces on microlensing, weak lensing, the supernova
  survey and the coronagraph, anchored to the real survey fields.
- **31. Filters and colour.** Each camera's filters against the spectrum; rebuild an image's colour from
  its separate filter layers. Needs per-filter data, not the released colour picture.
- **32. Live sky.** Current comets, recent supernovae and public alerts placed on the sky with dates.
  The foundation for 41.
- **33. The sky beyond light.** Gravitational-wave localisations, neutrino events, pulsars and fast radio
  bursts as layers.
- **34. Cosmic web upgrade.** SDSS and DESI galaxies; the volumes Roman and Euclid will map, at true scale.
- **35. Milky Way upgrade.** Gaia-based dust and spiral arms, clusters, stellar streams, and the stars
  orbiting the central black hole.
- **36. Build your own tour.** Visitors assemble steps from saved views with their own captions and
  share the tour as a link. Builds on share links and tours; no server needed if the tour fits in a link.
- **37. Classroom pack.** Lesson plans, worksheets, a quiz mode in tours, a teacher's link builder.
- **38. Deeper accessibility.** Spoken descriptions of the sky for screen readers, sonification of
  images, high-contrast and colour-blind palettes.
- **39. Offline and installable.** Install as an app; core views work without a connection (survey
  tiles still need one).
- **40. Headset and dome output.** VR headset mode and fisheye output for planetarium domes.

---

## Phase 27: Eclipses, shadows and phases

**Goal.** One body's shadow falls on another where and when it really does: the Moon's on Earth, Earth's
on the Moon, Earth's on Hubble and the ISS. The phase of the Moon and planets is said in words.

**How.**
- Shadow maths in its own module, `src/sky/eclipses.ts`, with no rendering in it: the share of the Sun's
  disc left showing from a point when a round body is in the way (two overlapping discs), where the line
  from the Sun through the Moon meets the ground, what kind of eclipse this instant is, the phase of a
  body seen from another, and a search for the next or previous eclipse.
- No shadow maps and no extra textures or frame buffers (memory on phones). Each body's shader gets the
  Sun's and one shadow-caster's position and size as a few uniforms and works out the share of the Sun
  showing at every pixel; the uniforms are switched off unless a shadow is near. Earth's surface, its
  satellite pictures and its air all use the same function.
- Shadow-caster per body: the Moon for Earth, Earth for the Moon, the planet for each of its moons, and
  for a planet whichever of its moons' shadows is nearest.
- Lunar eclipses: Earth's shadow is enlarged for the atmosphere by Danjon's rule as NASA's catalogue
  applies it (Earth's radius times 1.01). Inside the umbra the Moon takes a fixed copper colour.
- Spacecraft: the sunlight on the model in view is scaled by the share of the Sun showing from where it
  is, with Earth and the Moon as the bodies in the way. Hubble's and the ISS's cards say whether they
  are in sunlight or shadow and when that next changes.
- Roman: confirm on screen that the solar-array sunshade is the side kept to the Sun, and say on its
  card how far off square-on the Sun strikes it.
- Read-outs: phase and lit share of the Moon and planets as seen from Earth; an "Eclipses" entry in the
  left menu that jumps to the next or previous solar or lunar eclipse and says what is happening now.

**To verify.**
- Times of greatest eclipse, and where the Moon's shadow falls, against NASA's eclipse pages (Espenak):
  solar 2023-10-14, 2024-04-08, 2026-08-12, 2027-08-02; lunar 2025-03-14, 2025-09-07, 2026-03-03.
  Read 2026-12-13: catalogue rows and the decade tables.
- The shadow enlargement rule (NASA, "Enlargement of Earth's Shadows"): Danjon, factor 1.01. Read 2026-12-13.
- That nothing Earth draws passes full white with the new shading (it only darkens).

**Simplified badges.** The Sun is a disc of even brightness (the real one is dimmer at its edge). The
eclipsed Moon's colour and brightness are fixed by hand and shown far brighter, next to the full Moon,
than the real thing. Positions are for the same instant, with no light-travel delay, so times can differ
from published ones by up to about a minute. Mountains on the Moon's edge and Earth's flattening are
left out of the shadow's outline. One shadow per body at a time; Saturn's rings cast none on Saturn.
All craft in view share one sunlight level. Spacecraft dots and labels do not dim.

**Tests.** Unit tests for the disc overlap, the kinds and times of the published eclipses above, where
the shadow meets the ground, phases at known dates, and a satellite behind Earth. One browser test.

**Done when.** The seven published eclipses come out at the right time and kind, the Moon's shadow sits
where NASA's table puts it, Hubble goes dark behind Earth, and the "no eclipses or shadows" caveat is gone.

**Status (2026-12-13).** Built, awaiting review; not pushed. The seven eclipses listed above, and two
more of each kind, come out within 90 seconds of NASA's times, of the right kind, with the Moon's shadow
within a degree of NASA's place; every eclipse from 2000 to 2030 agrees with the astronomy library's own
search. Seen on screen: the 2027 and 2026 solar eclipses, the March 2026 lunar eclipse (partial and total
stages), Io's shadow on Jupiter, Hubble dark behind Earth, Roman's sunshade toward the Sun. Not checked:
a real phone, and the look of the shadow's edge against photographs.

---

## Proposed phases 41 to 45: a discovery workbench (idea of 2026-12-10, not yet researched)

**The idea.** People use the site on live sky-survey data and run their own AI models on it to look for
new things.

**What changes.** Today the site shows released colour pictures, which are made for looking at, not for
measuring. Finding something new needs the surveys' measured data, a way to run a model on it, and a way
to tell "new" from "already known". Each phase below is useful by itself.

- **41. Live survey alerts on the sky.** Nightly alerts from public surveys (Rubin and ZTF through their
  public brokers, Gaia alerts, the Transient Name Server) drawn where they are, filterable by age, type
  and brightness, each with its light curve and discovery cutouts. Builds on 32.
- **42. Science-grade data workbench.** For any patch of sky, fetch calibrated cutouts (FITS) from the
  archives instead of the colour picture: Roman and Webb from MAST, surveys through CDS. Show them with
  adjustable stretch, blink epochs, and keep the numbers intact for a model to read.
- **43. Bring your own model.** Two ways in. (a) Load a model file that runs in the visitor's own
  browser on the cutouts or alerts in view; nothing leaves their machine. (b) Give the address of the
  visitor's own service, which receives cutouts and returns detections. The site draws what comes back
  as an overlay with scores. A documented input and output format, and one small example model.
- **44. Vetting and reporting candidates.** Cross-match every candidate against known objects (SIMBAD,
  the Transient Name Server, the Minor Planet Center), keep a shortlist with notes, export it, and link
  to the official reporting routes. Everything is labelled "candidate", never "discovery".
- **45. Shared candidate lists.** People publish shortlists, others confirm or reject. This is the first
  phase that needs a server, accounts and moderation, which the site does not have today.

**To verify before any of it.** Which alert streams are open to a public web page without a key and
under what terms; whether archives allow cutout requests straight from a browser (cross-origin rules)
or need forwarding; Roman's data-release schedule and whether its data are public at once; in-browser
model runtimes and their size limits; the reporting rules of the Transient Name Server and the Minor
Planet Center.

**Honesty.** A model's output is a list of things to check. Most candidates from any model are
artefacts or known objects; the site says so next to every result and shows what it was matched against.

**Needs from you.** Who it is for (curious visitors, students, amateur astronomers, researchers);
whether a server with accounts is acceptable (cost, moderation, privacy); whether visitors' own services
may be called from the page.

---

## Carried over from the release

- Send a courtesy note to JPL about the spacecraft models taken from NASA's Eyes, which state no terms of
  their own.
- Read the 2MASS survey terms, and STScI's policy as it applies to forwarding their tiles.
- Confirm Cloudflare is caching forwarded tiles.
- ESA's Gaia model stays out of the public copy unless ESA grants permission.
