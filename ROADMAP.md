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
| 46 | Daily "Where in the sky?" game | S to M |
| 47 | Vertical clips and cinematic shots | S to M |
| 48 | Size line-up | S to M |
| 49 | Your birthday sky | M |
| 50 | Camera sky overlay and "see Hubble tonight" | M |
| 51 | Fly into a deep field | L |
| 52 | Be the telescope | M to L |
| 53 | Black hole close-up | M |

**Reassessed 2026-12-10, after Phase 14.** Order agreed with the author: 17, 16, 15, 18, 19, then the
proposed phases 21 onward; Phase 20 (other languages) runs last of all, after every other phase. Phase 17 is the smallest and feeds later tours. Phase 16 is the heart of the "sightlines"
idea and the site already reads Roman observation records from the archive. Phase 15 splits into 15a
(moons and deep-space probes, existing Horizons pipeline) and 15b (comets, asteroids, exoplanet hosts: new
orbit solver, new archive). Phase 18 can now use compare (12), wavelengths (13) and recording (14), and
kiosk mode can share the embed plumbing. Phase 20 goes to the very end, because every feature phase adds text to translate.
Phases 21 to 45 are proposals, written the same day; none is researched yet and every source named in
them is from memory. First picks: 21, 22, 23, 24, 36.

**Added 2026-12-15.** Phases 46 to 53 are eight features the owner chose to make the site more
eye-catching, more hands-on and more shared. They have full write-ups near the end of this file, none
researched yet. Where they run among phases 28 to 45 is not decided; Phase 20 still runs last of all.
Phases 47 and 46 were built first, on 2026-12-15, in that order, at the owner's request; Phase 48 followed on 2026-12-16.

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
  **Status (2026-12-13).** Built and pushed.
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
  orbiting the central black hole (those stars are built in Phase 53 if it runs first).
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

**Status (2026-12-13).** Built and pushed. The seven eclipses listed above, and two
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

## Proposed phases 46 to 53: reasons to come, stay and share (requested 2026-12-15, not yet researched)

Eight features chosen by the owner on 2026-12-15 to make the site more eye-catching, more hands-on and
more often shared. Written from the code as it stands and from memory: **every number, source and browser
behaviour under "To verify" is unchecked**, and each phase starts with that check, as the rules at the top
say. Numbered in the suggested build order: the two small ones first, 47 early because later phases end in
a clip or a card, the two that need a real phone or a large new data set later.

Shared rules for all eight: nothing a visitor types (a date, a place, a guess) leaves the browser or goes
into a link unless they choose to share it; nothing new takes a server; each phase keeps to the memory
ceilings in `src/memory.ts` and adds no frame buffers on phones.

## Phase 46: Daily "Where in the sky?" game (S to M)

**Status (2026-12-15).** Built and pushed the same day at the owner's word; not yet reviewed by eye on the live site. Rules in `src/game/daily.ts`,
the game itself in `src/game/game.ts`, panel in `src/ui/Game.tsx`, schedule written by
`npm run build:game` into `src/game/schedule.generated.ts` (730 days from the 48 pictures that have a
frame on the sky and a preview; no picture returns within a week). Entry from the top bar, the welcome
panel and `?game=1`. Decided here, open to change: one picture a day; five guesses; a click places a mark
and a button makes it a guess; the visitor sits 3 million km north of Earth so nothing hides any sky;
past days are not playable, practice with a random other picture is. What differed from the plan: the
picture strip is taken off the page altogether during a game (a browser test found its names and file
addresses still in the page when it was only hidden), and the picture is shown from memory, since its
file name is its id. The hint names the constellation from the release page where it gives one (17 of
48), otherwise the nearest constellation figure. Checked: unit tests for the day, the schedule, scoring,
the result and the saved run; a browser test in all five targets that plays a day through and reads
every attribute on the page for the title and id before the reveal. Not checked: a real phone (at phone
size the panel covers about two thirds of the screen until folded), a second person in another time zone,
how hard the pictures are in practice, and the observatories' use policies were not read again for this use.

**Goal.** One puzzle a day: a telescope picture with its name hidden, and the visitor finds where on the
sky it sits. A result that can be copied and posted without giving the answer away.

**How.**
- The puzzle for a day is picked from the picture list by the UTC date, the same for everyone, with no
  server: a fixed shuffled order kept in the repo, so adding pictures never changes a past or current day.
- The picture is shown small with its title, target name and outline hidden; its credit stays (the
  telescope's name is a fair clue). The visitor turns the sky and clicks. The miss is the angle from the
  click to the picture's centre, from `src/sky/measure.ts`; a click inside the picture's outline is a hit.
- Up to five guesses. After each: the miss in degrees and which way to go. Then the reveal: the camera
  flies to the picture and it opens as usual, so the game ends inside the real site.
- Result text to copy: day number, one mark per guess by how close it was, the final miss, and a link to
  the game (not to the answer). The Web Share sheet on phones.
- Kept on the device only: today's guesses, streak, best miss. A practice mode with a random picture.
- Harder setting: constellation lines and names off. Easier: a hint naming the constellation.
- A link `?game=1` opens straight into today's puzzle, and the welcome panel offers it.

**To verify.**
- That nothing gives the answer away before the reveal: the preview's file name, the address bar, the
  page title, labels on the sky, the gallery order.
- That 49 pictures are enough to start (a seven-week cycle), and which further pictures or crops of the
  all-sky surveys could widen the pool.
- Each observatory's use policy as it applies to a game (the same display with credit; read them again
  with this use in mind).

**Simplified badges.** None expected. The reveal says how the miss was measured (to the centre; inside the
outline counts as a hit).

**Tests.** Date to puzzle, the same in every time zone and across the UTC midnight; adding a picture
leaves earlier days unchanged; scoring, including a hit inside a large picture and a click across the
0h/24h line; result text; streak over consecutive and skipped days. One browser test: play a day through
and check the title appears nowhere on the page before the reveal.

**Done when.** Two people in different time zones get the same puzzle, the copied result pastes cleanly
into a message, and a first-time visitor can finish a round on a phone without instructions.

**Needs from you.** One picture a day or a round of three; whether past days stay playable.

## Phase 47: Vertical clips and cinematic shots (S to M)

**Status (2026-12-15).** Built and pushed the same day at the owner's word; not yet reviewed by eye on the live site. Sizes 9:16, 4:5 and square;
on the 9:16 frame the view fills the frame, its centre is moved up to the middle of the clear area, and
the credits are written over the view where that area ends. Shots: push in and pull back (both ways of
looking), beside the existing turns; a Clock setting that runs the clip through a set stretch of time
and writes the speed on it; a title at the start and the site's address at the end; the site's music,
made all at once for the clip's length; a share sheet on phones. "Make a clip" in the Capture menu, on
every picture's card, in the Eclipses menu and on a planetary system's panel.
Read 2026-12-15: Meta's ads guide for Instagram Reels ("at least 14% of the top, 35% of the bottom, and
6% on each side"; file types MP4 and MOV); TikTok's in-feed ad specifications (9:16 recommended; .mp4,
.mov and others, no WebM; no safe-area numbers, only template files); YouTube's help pages (a square or
vertical upload of up to three minutes is a Short; MP4 and WebM both accepted). Instagram's own Reels
help page and TikTok's upload help would not load, so nothing is claimed from them, and the safe area is
Meta's figures applied to all three.
What differed from the plan: no separate "along the sightline" or "from Earth out" shot (a push in from
the outside view does that job); a tour step is still recorded as the window, in real time; time-lapses
are a Clock setting, not shots. Checked: all five browser targets make a 1080 x 1920 H.264 MP4 from one
click, with AAC sound in all but Firefox (it has no AAC encoder; its clips are silent); frames looked at
by eye for framing, title, speed label and credits. Not checked: an upload to any of the three apps, a
real phone, the share sheet (no emulator has one), how the music sounds, the real-time path with sound.

**Added the same day at the owner's request, before anything was pushed: reels.** Eleven recordings that
direct themselves, chosen in the Capture menu (`src/capture/reels.ts`): the telescopes compared (Earth
close, Earth far, across to a picture, into it, two or three telescopes side by side), Earth to the edge,
where the telescopes are, the daily game played through, the next solar eclipse, the sky in other
light, into a picture, a day on Earth, the Moon and three planets, the Plough over 100,000 years, and
another star's planets. A reel is a list of scenes that call the same functions the buttons call, with a caption each;
frame-by-frame recording waits a few seconds of real time at the start of a scene for its pictures to
arrive. The game reel never uses the day's own picture and is not counted as a day played. Afterwards the
layers, survey, clock and panels are put back and the view returns to the opening one. Checked: each reel
recorded once in headless Chromium at 1080 x 1920 and its frames looked at; unit tests for scene timing,
captions and the choice of pictures to compare; a browser test that starts the game reel, stops it and
checks the site is handed back. Not checked: any reel on a real graphics card or a phone (headless
drawing took two to four minutes a reel; the other-light reel was changed after its last recording and
not recorded again), the X-ray sky (left out of that reel: toward the Galaxy's centre it is nearly black), the real-time path, how well pictures have loaded at the moment
each scene begins on a slow connection, and reels in Firefox or Safari beyond starting and stopping one.

**Changed later the same day at the owner's request: every reel over a minute, at 4K and 60 frames a
second.** Each reel's scenes are lengthened in proportion to at least 66 seconds; a caption leaves after
nine seconds so the rest of a long scene is the picture alone; camera turns are set from how far through
the scene the clip is, not added per frame, so they are the same at 30 and 60 frames a second. The reel
picker has a "4K at 60 frames a second" box, ticked by default away from phones. Checked: all eleven
recorded in Chromium on this Mac's own graphics card (Apple M5 Max) and measured with ffprobe: H.264,
3840 x 2160, 60 frames a second, 66 or 67 seconds, AAC sound, 400 to 500 MB each, 37 to 64 seconds to
draw; frames from each looked at. Found on the way: the telescopes reel refused to start when asked
within a few seconds of the page opening, because Hubble's orbit had not arrived; it now waits up to ten
seconds and goes on without Hubble if need be. Not checked: 4K at 60 on any other computer or browser
(a machine without a fast graphics card will be far slower, and one short of memory may fail: the clip
is held in memory, about 500 MB), whether Safari's and Firefox's encoders accept 4K at 60, the look of
labels at 4K (they are small), and the Plough reel after its view was narrowed from 50 to 34 degrees.

**Rebuilt on 2026-12-16 after the owner's review.** The owner's verdict on the above: the reels had only
been slowed down to pass a minute, and almost nothing moved. That was right: `stretched` multiplied every
scene's length. All eleven were rewritten so that the length comes from material: ten to twenty-odd shots
of five to ten seconds, the camera moving in every one (`flyTo`, `turn`, `panTo`, `zoomTo`), most opening
low over Earth and flying out. `stretched` remains only as a last resort when something a reel shows is
missing on the day. Natural lengths as recorded: 68 to 80 seconds. Checked: all eleven recorded at
3840 x 2160 and 60 frames a second on this Mac's graphics card, and a frame every three seconds of each
looked at; "Into a picture" also at 2160 x 3840. Changed after looking: Earth no longer drifts through
the look-out reels (the camera stands 4 million km off first), the Milky Way shot starts outside the
disc's glow, a moon inside its planet's shadow is left out, and the planetary systems are framed from
farther back. Not checked: the videos played at speed (only still frames were looked at, so the pace and
smoothness of the moves are unjudged), any other computer, Firefox or Safari, and the tall shape for ten
of the eleven.

**Goal.** A clip made in two clicks that suits Reels, Shorts and TikTok: tall, well framed, with a title
and credits that stay readable under those apps' own buttons.

**How.**
- New sizes beside the four in `EXPORT_SIZES` (`src/capture/credits.ts`): 1080 x 1920 (9:16),
  1080 x 1350 (4:5) and 1080 x 1080. The scene is drawn at that shape, not cropped from the wide one.
- A safe area for each shape: the subject, the title and the credit strip are kept clear of the bands
  where the apps draw their own captions and buttons.
- Shots beyond today's turns round the subject (`CAMERA_MOVES`): push in, pull back to the whole sky,
  along the sightline from the telescope to its picture, from Earth out to the picture, and a time-lapse
  with the clock running (a Hubble orbit, an eclipse shadow crossing, Roman's loop round L2). Each is a
  camera path that depends only on time, so the frame-by-frame recorder gives the same clip every time.
- A title card (object name and one line the visitor types) for the first second and a half, and an end
  card with the site's address. Time-lapse clips carry the clock speed on screen.
- "Make a clip" on the picture card, the eclipse panel, a planetary system and a tour step: it chooses
  the shot and a length of 10 to 15 seconds; the Save menu keeps every option for those who want them.
- The site's own generated music in the clip when it is switched on (nothing to license). On phones the
  finished file goes to the share sheet.

**To verify.**
- Each platform's current size, length and safe-area guidance.
- Which browsers record MP4 (H.264) and which only WebM, and whether the platforms accept WebM; whether a
  sound track can be recorded in both the live and the frame-by-frame paths.
- Sharing a file through the Web Share sheet on iOS and Android.

**Simplified badges.** Time-lapses state their speed. Otherwise as the scene shown.

**Tests.** The framing box for each shape; credits and title wrapped inside the safe area; camera position
at a given time for each shot; file name. A browser test that a five-second 9:16 clip is saved in every
engine.

**Done when.** A 12-second vertical push-in on Carina is made in two clicks on a phone, its credits are
readable, and it uploads to one of the three platforms without being re-encoded.

**Needs from you.** The address or handle for the end card; whether music is in clips by default.

## Phase 48: Size line-up (S to M)

**Status (2026-12-16).** Built and pushed the same day at the owner's word; not yet reviewed by eye on the live site. Rules and sizes in
`src/sky/sizes.ts` and `src/sky/sizes.data.ts`, the stage in `src/sky/lineup.ts` and
`src/scene/Lineup.tsx`, the panel in `src/ui/Lineup.tsx`. What differed from the plan below: the stage
and the ladder are one thing (any row can be walked step by step, and the ladder is a ready-made row);
"compare with Earth" became "Compare sizes", which picks the companion by kind (a spacecraft stands
beside Hubble and the station, a star beside the Sun); the ladder's stars were chosen without the
owner (Pollux, Arcturus, Rigel, Betelgeuse, VY Canis Majoris) and can be changed in one line; a twelfth
reel, "How big is big?", records the ladder. Star radii were read in the papers on 2026-12-16 (list in
`sizes.data.ts`); the low ends quoted for Betelgeuse and UY Scuti were read on Wikipedia's summaries
only. Not done: shapes for bodies that are not round (they are balls, marked), the planets of other
systems (only their stars), a link that keeps a turned view.

**Goal.** Any two or more bodies side by side at one true scale, from Hubble to the largest known stars,
with the numbers said plainly.

**How.**
- A plain stage: the chosen bodies in a row, at one scale, with their real maps and models, a scale bar,
  and a line in words ("109 Earths across", "1.3 million Earths by volume").
- A ladder: one continuous pull-back through a fixed list (a spacecraft, Ceres, the Moon, Earth, Jupiter,
  the Sun, then larger and larger stars), each new body arriving as the last shrinks. This is the part
  made to be recorded with Phase 47.
- "Compare with Earth" on every body's card, and the stars of other planetary systems from
  `systems.json`, which already holds their widths.
- Stars are drawn as discs coloured by temperature and darker toward the edge; only the Sun has a picture.
- The choice of bodies goes in the share link.

**To verify.**
- A radius and a source for each body: the IAU values for planets and moons, mission pages for
  spacecraft, a measured (interferometric) radius with its uncertainty for each star.
- Which stars to call "largest": the published sizes of the biggest red supergiants disagree by tens of
  per cent and those stars swell and shrink. Each needs a range, not one number.

**Simplified badges.** The gaps between bodies are not to scale (they are side by side). Stars other than
the Sun are plain discs. The largest stars carry their size range. Bodies that are not round keep their
real shape where a model exists and are marked where it does not.

**Tests.** Scale and spacing so every chosen body fits the screen at phone and desktop sizes; the ratio
and volume wording; the ladder's order; link round trip.

**Done when.** Earth beside the Sun, the Sun beside the largest star and Hubble beside the ISS each read
correctly at a glance on a phone, with every size traceable to a named source.

**Needs from you.** Which stars go in the ladder.

## Phase 49: Your birthday sky (M)

**Status (2026-12-18).** Built, and pushed at the owner's word without a clean full browser run (see PROGRESS.md); not yet reviewed by eye on the live site. Rules in
`src/sky/birthday.ts`, state and camera moves in `src/sky/birthdaySky.ts`, the card in
`src/sky/birthdayCard.ts`, the panel in `src/ui/Birthday.tsx`, the light bubble in
`src/scene/BirthdayMarks.tsx`; data from `scripts/fetch-birthday.mjs` and
`scripts/build-birthday-stars.mjs`. It opens from Views. What differed from the plan below:
- The log is a new set of files (`public/data/birthday/`, 46 files, 3.9 MB), not an extension of the
  pointing logs: science observations only, each day's five longest pointings, plus one file per telescope
  holding each year's best pick for every day of the year. Hubble's whole log came to 1,122,944 rows and
  Webb's to 269,561; a year fits in one request of about ten seconds.
- No sightline is drawn. The view turns to the place and a mark is put on the sky; a place that is one of
  the gallery's pictures opens that picture.
- The birthday star is chosen from 698 stars to magnitude 6.5 within 112 light-years, with distances and
  errors from the Hipparcos new reduction, not from the site's 133,542-star catalog, which keeps no errors.
  When no star fits within its own uncertainty, the nearest in distance is shown and said to be so.
- "Can it be seen tonight" became "how high it climbs at your place", from latitude alone.
- Decided without the owner, to be confirmed: the card may show the year only when a box is ticked (off
  to begin with), and the feature is not on the welcome panel.

**Goal.** Type a date and see what Hubble, Webb and Roman were looking at that day, and meet your
"birthday star": the one whose light left it about when you were born.

**How.**
- What the telescopes saw. The pointing logs in `public/data/pointing/` are short today: Roman from
  September 2026, Webb from February 2022, Hubble only from 1 August 2026. This phase extends
  `scripts/fetch-pointing.mjs` back to Hubble's launch in 1990, written as one file per year and fetched
  only for the year asked about.
- A date gives two answers: the day itself, when a telescope was flying then, and the same day of the
  year in other years. Calibration exposures are left out; a target that is one of the gallery's pictures
  or a named object comes first. Each answer flies to the place with the sightline drawn.
- The birthday star: from the 133,542-star catalogue, the brightest star whose distance in light-years
  matches the visitor's age within the distance's own uncertainty. It is shown on the sky with its
  constellation, and whether it can be seen from the visitor's place tonight if Phase 19 has one. It
  changes every year, which is a reason to come back.
- The light bubble: a sphere of that radius round the Sun and the count of stars inside it (the
  light-travel work of Phase 17).
- A share card (4:5 and wide) with the day, the target, the star and the credits. The year is left off
  the card unless the visitor ticks it, and the date is never put in a link.

**To verify.**
- Whether the archive can give Hubble's whole log (the row count, the paging fault found in Phase 16,
  fair-use limits), and how large the yearly files come out.
- How to turn observers' target names ("DARK", catalogue numbers) into something readable, and how many
  days have nothing worth showing.
- Distance uncertainties in the star catalogue for nearby bright stars, which come from HYG, not Gaia.
- NASA's own "What did Hubble see on your birthday" page: this phase uses the observation log, not their
  list of pictures; confirm nothing is taken from it.

**Simplified badges.** Target names are as the observers typed them. "Light left when you were born" is
true to within the star's distance uncertainty, which is shown. Telescope positions are whole pointings,
not single exposures.

**Tests.** Date to day of year, including 29 February and both sides of midnight; the right observations
for dates already known from the gallery's exposure records; the star choice for a set of ages, with the
uncertainty rule; the card's credits; the date absent from every link.

**Done when.** Three known dates (one in each telescope's era) give the observation the archive lists, the
birthday star for three ages matches a hand check against the catalogue, and the card saves on a phone.

**Needs from you.** Whether the card may show the year at all; whether to open with this on the welcome panel.

## Phase 50: Camera sky overlay and "see Hubble tonight" (M)

**Goal.** Hold up a phone and see, over the real sky, where the pictures and telescopes are. Know when
Hubble or the ISS will cross your own sky tonight.

**How.**
- Passes. From the place given in night-sky mode and the orbit elements already loaded
  (`src/ephem/tle.ts`): the next passes that can really be seen, meaning the craft in sunlight
  (`src/telescopes/sunlight.ts`), the sky dark at the visitor's place, and the craft well above the
  horizon. Each pass lists start time, direction, greatest height, length and a rough brightness, is
  drawn as a path on the night sky, and can be saved to a calendar as a file.
- Said plainly where it applies: Hubble's orbit keeps it over the tropics, so from higher latitudes it
  never rises, and the ISS is the one to look for.
- Camera overlay. The rear camera's view behind the night-sky scene, steered by the phone's orientation
  sensors (`deviceLook` in `src/sky/horizon.ts`, written in Phase 19 and never tried on a real phone).
  Picture outlines, telescope directions (including "Webb is that way, below your feet"), planets and
  bright star names. A picture's thumbnail opens when it is held in the centre.
- Lining up: a phone's compass can be many degrees out and its camera's field of view is not reported,
  so the visitor drags the overlay onto the Moon or a bright star once, and pinches to match the scale.
- Camera frames stay on the device and are not recorded.

**To verify.**
- Orientation and camera permissions on iOS Safari and Android Chrome, and the changes they need in
  `public/_headers` (the content security policy and permissions policy set in Phase 21).
- Pass times against a published predictor for three places at different latitudes; how many days ahead
  the orbit elements stay good enough.
- A brightness model for Hubble and the ISS, or leave brightness out.

**Simplified badges.** No bending of light by the air. Brightness is a rough estimate. The overlay is as
good as the phone's compass until it is lined up by hand.

**Tests.** The pass finder against published passes; the sunlit and dark-sky conditions; a latitude where
Hubble never rises; orientation to direction; the calendar file.

**Done when.** On a real iPhone and a real Android phone the overlay, once lined up, keeps the Moon's
label on the Moon as the phone turns, and a predicted ISS pass is seen in the sky at the stated time.

**Needs from you.** A real iPhone and Android phone for the check; nothing in this phase can be signed
off in an emulator.

## Phase 51: Fly into a deep field (L)

**Goal.** A deep-field picture stops being flat: its galaxies sit at their measured distances and the
visitor flies down the sightline through them, back through time.

**How.**
- One field to start, chosen for its catalogue: the JADES field in GOODS-South (which holds the Hubble
  Ultra Deep Field) is the first candidate; the gallery's `jwst-deep-field` is the second. The field's
  picture joins the gallery if it is not there.
- A build script turns the public catalogue into a compact file: for each galaxy its place on the sky,
  its redshift and whether that was measured from a spectrum or estimated from colours, its size, and
  its cutout from the real picture.
- Each galaxy is drawn as its own cutout, placed at its distance along the sightline (distances from
  `src/core/cosmology.ts`). Seen from the telescope, the 3D galaxies fall exactly on the flat picture;
  that is both the opening shot and the test.
- The flight: out from the telescope, the Milky Way's foreground stars fall behind first, then galaxy
  after galaxy, with a read-out of when the light now passing left ("9.2 billion years ago; the universe
  was 4.6 billion years old") and the galaxy's name where it has one. It ends at the farthest galaxy
  with a measured distance, with the microwave background as the wall beyond.
- The true shape is shown first: a needle a few millionths as wide as it is long. A "widen" control then
  spreads it sideways by a stated factor so the galaxies can be told apart.
- Galaxies in an atlas of small pictures, fewer on phones, within the memory ceilings.

**To verify.**
- The JADES public release: what it contains (positions, redshifts of both kinds, outlines of each
  galaxy), where it is hosted, and its terms and requested citation.
- That the catalogue's positions line up with the released colour picture's own sky position.
- The farthest galaxy with a spectroscopic distance in the field, and its published redshift.
- Typical error of the colour-based redshifts, to state on screen.

**Simplified badges.** Distances estimated from colours are marked and their typical error given.
Galaxies are flat pictures facing the telescope, each as it looked when its light left, so the scene is
not one moment in time. Sideways widening, when on, is stated. Distances depend on the cosmology named.

**Tests.** Redshift to distance and to light-travel time against published values; the catalogue reader;
cutout bounds; every placed galaxy projecting back onto its own pixel of the picture from the
telescope's position.

**Done when.** From the telescope the 3D galaxies match the flat picture to within a pixel, the flight
holds its frame rate on a mid-range laptop and a phone, and the read-out at three well-known galaxies
matches their published redshifts.

**Needs from you.** Which field first; whether the flight also becomes a tour.

## Phase 52: Be the telescope (M to L)

**Goal.** The visitor operates Roman, Webb or Hubble: chooses a target, finds out whether it can be
observed now, turns to it, and watches the exposure build from noise into the real picture.

**How.**
- The seat: the camera rides the spacecraft and looks down its sightline, with the instrument's real
  field of view as the frame (the footprints of Phase 12).
- The target comes from the gallery or the search box. The checks are the real ones already in
  `src/telescopes/pointing.ts`: the allowed angles from the Sun for Roman and Webb, and Earth in the way
  for Hubble, orbit by orbit. A target that fails is told why and when its next window opens, with a
  button that moves the clock there.
- The turn: the model swings to the target at its real turning rate, with the time it would take stated
  and then shortened.
- The exposure: the released picture is the end point. Frames are drawn from it with the grain of too
  few photons, cosmic-ray streaks included, and add up; the picture clears as the square root of the
  time. For Hubble the exposure stops each time Earth blocks the view. The clock on screen is the real
  total exposure time where the archive records it (`public/data/images/exposures/`).
- Afterwards: what the real telescope did, from the pointing log (when it observed this, for how long).
- The whole run can be saved as a clip (Phase 47).

**To verify.**
- Turning rates and settling times for the three telescopes.
- Hubble's avoidance angles for the Sun, the Moon and the bright edge of Earth, and whether passes
  through the South Atlantic Anomaly are worth showing.
- Which gallery pictures have their exposure times on record.

**Simplified badges.** The grain is an illustration, not a model of the detector. Colour arrives in
stages for show; rebuilding it from real filter layers is Phase 31. Guide stars, roll and schedules
planned weeks ahead are left out.

**Tests.** Every gallery picture with a known exposure date passes the checks on that date; a target
known to be forbidden fails with the right reason; turn time for a given angle; the grain's statistics
(signal to noise rising as the square root of time).

**Done when.** A visitor can take Hubble's picture of a chosen target end to end on a phone, a forbidden
target is refused with a true reason and a true next date, and the stated exposure time matches the archive.

**Needs from you.** Whether to open with all three telescopes or Hubble alone.

## Phase 53: Black hole close-up (M)

**Status (2026-12-19).** Built before Phases 50 to 52 at the owner's word; awaiting review, not committed,
not pushed. (The commit named "Phase 50" is the Gaia DR4 research layer, which is not in this file; this
file's Phase 50, the camera sky overlay, is not built.) The bending is in `src/sky/lensing.ts` (no
drawing in it) and `src/scene/lens.ts`, the measurements and the stars' orbits in `src/sky/blackholes.ts`,
the scene in `src/scene/BlackHole.tsx`, the panel in `src/ui/BlackHole.tsx`. What differed from the plan
below:
- The bending is exact for a viewer hanging still at the camera's own distance, not only for one far
  away: the table is worked out again whenever the camera's distance changes.
- The sky that is bent is Earth's sky standing in (the Milky Way panorama and the catalog stars as seen
  from here), because nobody has mapped the sky from either hole. The panel says so.
- The Event Horizon Telescope's pictures did not go through the Phase 11 pipeline: they are a ten-millionth
  of the narrowest field that pipeline can show. Each is a card at the hole, facing Earth, north up. No
  scale is published for the press pictures, so each is sized by matching its ring to the measured
  diameter; the measured ring is drawn in yellow, and that, not the picture, is what the drawn shadow
  is to be compared with.
- S2 is on GRAVITY's orbit (2022), not the 2017 table's row, so that its closest approach falls on 19 May
  2018; the other 38 stars are from the 2017 table. S111 is left out (its orbit is open).
- No glowing gas was built: that waits on the owner's answer below.
- Not checked: frame rate on a real phone (see PROGRESS.md).

**Goal.** Fly to the black hole at the centre of the Milky Way and to the one in M87, and see the sky
behind each bent round it, with the stars that orbit ours moving on their real paths.

**How.**
- Two places, reached from search and the Go to menu: Sagittarius A* and M87*, each with its mass,
  distance and size from the published measurements.
- Light bending in the sky's own shaders: for each pixel, the direction looked up is turned by the angle
  a non-rotating black hole gives it, from a small table worked out once. This gives the dark shadow, the
  bright ring and the doubled sky round it. The Milky Way picture is bent exactly; stars drawn as points
  are moved to their main bent position only. No extra frame buffers.
- The Event Horizon Telescope's two pictures placed where they belong at true size, through the Phase 11
  pipeline, so the shadow drawn can be compared with the shadow observed.
- The stars round Sagittarius A*: S2 and the others with published orbits, moved by the existing orbit
  solver (`src/ephem/kepler.ts`), with speed read out at closest approach. (These were listed under
  Phase 35; they are built here and Phase 35 reuses them.)
- "Our solar system at the same scale", as the planetary systems of Phase 26 have.
- Glowing gas round the hole is off at first and, when switched on, is labelled as a model.

**To verify.**
- Mass and distance of both black holes and the measured ring sizes, from the Event Horizon Telescope
  and GRAVITY papers.
- Orbits of the S stars: the source, the elements, and the dates of S2's closest approaches.
- The use terms of the Event Horizon Telescope's pictures.
- That the bending holds frame rate on phones.

**Simplified badges.** The black holes are treated as not spinning; real ones spin. Only the main bent
image of each star is drawn. Effects of the visitor's own speed and of slowed time near the hole are left
out. Glowing gas is a model.

**Tests.** The bending table against the two textbook limits (the small-angle formula far out, and the
critical distance at which light is captured); the shadow's size as seen from Earth against the published
ring sizes; S2's position at published dates.

**Done when.** The drawn shadow of each black hole matches the size of the observed ring, S2 passes
closest approach on the published date, and the view holds its frame rate on a phone.

**Needs from you.** Whether a modelled glowing disc is wanted at all, given that it is the one part not
drawn from data.

---

## Carried over from the release

- Send a courtesy note to JPL about the spacecraft models taken from NASA's Eyes, which state no terms of
  their own.
- Read the 2MASS survey terms, and STScI's policy as it applies to forwarding their tiles.
- Confirm Cloudflare is caching forwarded tiles.
- ESA's Gaia model stays out of the public copy unless ESA grants permission.
