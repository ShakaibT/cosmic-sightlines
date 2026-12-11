# Cosmic Sightlines (formerly Roman Sky) — progress

Resume here. Full research and plan: [PLAN.md](PLAN.md).

## Status

| Phase | State |
|---|---|
| 1. Research and plan | Done 2026-12-10. Approved. |
| 2. Core engine | Done 2026-12-10. Approved. |
| 3. Earth, Moon, Sun, planets, sky | Done 2026-12-10. Approved. |
| 4. Telescopes, field of regard | Done 2026-12-10. Approved. |
| 5. Roman image pipeline | Done 2026-12-10. Approved. |
| 6. Galactic and cosmological tiers | Done 2026-12-10. Approved. |
| 7. Tours, polish, README | Done 2026-12-10. **Awaiting user review.** |

All planned phases are built. Phase 8 (below) was requested by the user on 2026-12-10 and is built, awaiting review. Publishing publicly was discussed but NOT done: it needs the user's go-ahead and account.

## How to run
- `npm install`, then `npm run dev` (http://localhost:5173).
- `npm test` (183 tests), `npm run typecheck`, `npm run build`.
- `npm run fetch:horizons` refreshes spacecraft trajectories in `public/data/ephem/` (all six are already fetched).
- `npm run build:assets` downloads and converts textures, the Milky Way map, the star catalogue and constellations into `public/textures/` and `public/data/sky/` (already run; originals cached in `.cache/`). Groups: `textures`, `sky`, `stars`, `constellations`.
- `npm run fetch:tles` refreshes the Hubble/ISS element-set snapshot in `public/data/tle/` (the app also refreshes live from CelesTrak when the snapshot is over 3 days old, cached 6 h).
- Images: `npm run scaffold:image -- <STScI image page URL>` adds an image to `public/data/images/images.json` (preview, thumbnail, AVM astrometry, Deep Zoom info; keeps `curated` and `observation`). Then set `program` if the page did not give it, `npm run fetch:exposures -- <id>` (MAST archive: exposure times and detector outlines), `npm run mirror:tiles` (local tile copy up to ~8k px, in `public/tiles/`, git-ignored, 180 MB), and fill `curated` by hand (summary, literature distance + source). `npm run build:surveys` rebuilds the planned-survey cells.
- `npm run build:galaxies` rebuilds `public/data/sky/localgroup.json` (McConnachie 2012, Jan 2021 file from CADC, plus Andromeda from the paper) and `galaxies.bin/json` (2MRS v2.4); downloads cached in `.cache/galaxies/`.
- Full user guide and how to add an image: [README.md](README.md).
- Keys: / search, T tour, ← → tour step, F from Roman, G god view, L labels, ? About; M sky map, Esc leaves the sky map / look-out view / selection. 1–6 tiers, Space play/pause, R reverse, [ and ] slower/faster, N now. Drag to orbit, wheel to zoom, click a label to focus.

## What Phase 2 built
- `src/core`: `constants.ts` (cited), `vec.ts`, `frames.ts` (ICRS ↔ ecliptic, galactic, Earth-fixed, geodetic), `precession.ts` (Vondrák 2011 long-term model, ported from ERFA), `time.ts` (TT clock, leap-second table, rates), `nodes.ts` (float64 scene graph, relative positions through the common ancestor), `scale.ts` (six tiers, distance formatting, scale bar).
- `src/ephem`: `bodies.ts` (astronomy-engine, with a badged circular fallback beyond ±3,000 years), `horizons.ts` (Hermite interpolator), `system.ts` (node list, L2, per-instant update).
- `src/engine.ts`: per-frame state, camera model, focus glide, tier detection. Camera stays at the render origin; scene is scaled so the focus is one unit away; log depth buffer.
- `src/scene`: `Anchored.tsx` (camera-relative placement), placeholder Earth with rotating graticule, Moon, Sun, markers, Roman trail, outer-tier placeholders, custom label overlay (`labels.tsx`).
- `src/ui`: tier switcher, breadcrumb and scale bar, engine readout with badges, timeline.
- `scripts/fetch-horizons.mjs`; `tests/` (frames, precession, time, ephemerides, engine).

## What Phase 3 built
- `scripts/build-assets.mjs`: Blue Marble NG day (8k), Black Marble 2016 night (8k), NASA cloud map (2k), GEBCO bathymetry as ocean mask (4k), LROC Moon (4k), Solar System Scope planet/Sun/ring textures (2k, CC BY 4.0), NASA SVS Deep Star Maps 2020 Milky Way (8k, converted from EXR), HYG v4.4 stars to magnitude 8 (41,486; 24-byte records), d3-celestial constellation lines and names (89).
- `src/ephem/orientation.ts`: body-fixed → ICRS rotation from the IAU pole/prime-meridian model (astronomy-engine `RotationAxis`); Earth uses the project's own transform. `engine.orient[id]` per frame.
- `src/ephem/system.ts`: all planet radii (NSSDC), texture names, Saturn ring radii.
- `src/scene`: `shaders.ts` (Earth day/night/clouds/ocean glint, ray-marched atmosphere, lit bodies, Sun, rings with planet shadow, sky panorama, stars), `Bodies.tsx`, `Sky.tsx` (Milky Way, stars at true 3D positions with magnitude recomputed from camera distance, equator/ecliptic/galactic circles, RA/Dec grid, constellation figures), `Orbits.tsx` (one real revolution per planet and the Moon, ecliptic plane grid), `geometry.ts`, bloom via postprocessing.
- `src/sky/data.ts` (catalogue loader), `src/ui/Layers.tsx` (left panel, 15 toggles, badges), sky labels in `labels.tsx`.
- `tests/orientation.test.ts`: Moon near side faces Earth within libration; Saturn 26.7°, Mars 25.2°, Sun 7.25°, Earth 23.44° tilts.

## Release preparation (2026-12-10) — NOT yet published
- User said "get it ready for public release". Prepared, nothing pushed, no accounts touched. Name set (Shakaib Tariq) in `AUTHOR` and `LICENSE`. Still needed from the user: the repo address (`REPO_URL`). The folder is not a git repository yet; commit only when asked.
- `npm run build:hosted` (`VITE_HOSTED=1`): no tile mirror shipped, every Roman tile through `/stsci-tiles`; `functions/stsci-tiles/[[path]].ts` is the Cloudflare Pages Function for that route (strict path check, 30-day edge cache). `VITE_TILE_PROXY=off` is for hosts without the route. Checked with `vite preview` (launch config `release-preview`, port 4174): 36/36 tiles came through the route, none from the mirror. The Cloudflare function itself has only been unit-tested, never run on Cloudflare.
- Files: `LICENSE` (MIT, code only), `NOTICE.md`, `METHODOLOGY.md`, `DEPLOY.md`, `public/_headers`, `public/favicon.svg`, meta tags in `index.html`.
- Licence review (subagent read the pages 2026-12-10): NASA media guidelines explicitly cover 3D models; NASA 3D Resources "free and without copyright"; NASA's Eyes states no terms of its own (kept, flagged to user); ESA general terms do not grant redistribution, so **`public/models/gaia.glb` is git-ignored and stripped from the hosted build** (app falls back to its sketch); Planck used under CC BY-SA 3.0 IGO; DSS data is CC BY-NC-SA (site must stay non-commercial). 2MASS terms and STScI's policy on tile proxying were not read in full.
- Also added: two-finger pinch zoom (untested on a real touch screen), "Go to" menu (Sun, Moon, planets; telescopes folded), `engine.resetView()` (top bar, key 0, clear view).
- No social preview image yet (`og:image`).

## What Phase 8 built (user request, 2026-12-10)
- **Image viewer** `ui/ImageViewer.tsx` (OpenSeadragon, canvas drawer; the WebGL drawer drew nothing here): full-screen flat view of an image's tile pyramid, zoom to 4× native, minimap, scale bar, RA/Dec under the pointer. Opened by store `viewer`, key V, the card button, or double-click on a thumbnail. `images/wcs.ts tileUrl()` is shared with the 3D sky; `images/format.ts` formats coordinates. The tile proxy is now in both `server` and `preview` in `vite.config.ts`.
- **Earth no longer hides a selected image:** `images/actions.ts clearOfFocus()` aims the outside view up to 20° to one side.
- **Spacecraft models:** `scripts/fetch-models.mjs` (written by a subagent) → `public/models/*.glb` + `models.json`; `scene/craftModels.ts` loads them (meshopt, procedural environment map) and turns them into the app's axes (`ORIENT` table: boresight, Sun-facing axis, metres per unit). The old sketches remain as the loading fallback.
- **Textures:** Moon 8k (SVS); Mercury, Mars 8k; Sun, Jupiter, Saturn, Venus 4k (the largest Solar System Scope has; its "8k" Sun/Jupiter/Saturn files are 4k); Uranus, Neptune still 2k (nothing larger found).
- **Outer tiers** (`build:assets deep`): face-on Milky Way picture (R. Hurt 2013) in the galactic plane, scaled so the Sun is at R0 (`Galaxy.tsx milkyWayPicture`); photo cards for Andromeda, Triangulum, LMC, SMC (`sky/structures.ts GALAXY_CARDS`); Planck CMB on the horizon sphere, fading in beyond 150 Mpc camera distance; ten cluster labels from NED (`STRUCTURES`, placed by CMB-frame redshift like the 2MRS map).
- **Zoom in place** (user request): `engine.lookFromHere(dir, fov)` pins a graph node `eye` at the camera's current position under the focused body and switches to look mode there, so nothing moves and only the view turns and zooms; `exitLook` returns to the previous focus, distance and side. Triggered by double-click on an image in space (`Controls.tsx` unprojects the pointer, `actions.imageAt`), on its label or thumbnail, or the card's "Here" button (`actions.zoomFromHere`). Only at tiers 1–3. The tier is held at its previous value while at `eye`. Stars and panorama now stay visible to narrower fields of view.
- **Renamed** to "Cosmic Sightlines" (`APP_NAME`/`APP_TAGLINE` in `ui/credits.ts`; package name and the `window.romanSky` dev handle unchanged). The name was my pick; the user asked for a broader name without choosing one.
- **Zoom levels:** `core/scale.ts ZOOM_LEVELS` (8 stops; the last tier is split into Local Group, Superclusters, Observable universe at 42 Gpc), `engine.goToLevel`, store `level`; top bar is a dropdown; keys 1–8. Tiers (6) are unchanged underneath.
- **Zoom on select:** `engine.focusOn(id)` frames a body (radius × 6.3, craft size × 2.4, arriving on the sunlit side). Used by the telescope list, search, labels (spacecraft) and the focus selector.
- **Model lighting:** `Telescopes.tsx CraftLight` now casts shadows: the shadow camera is fitted round the focused craft each frame (2048 px, PCF soft). Fill light cut (`envMapIntensity 0.2 + 0.45·metalness`, ambient 0.07) so shaded sides are dark. Only the craft in focus casts shadows.
- **Tiled survey sky** (user asked for a background as sharp as the images): `sky/healpix.ts` (nested HEALPix tile geometry, cone search, HiPS addresses), `sky/surveys.ts` (DSS2 colour and 2MASS colour at alasky.cds.unistra.fr, order 9, 512 px tiles, CORS open), `scene/SurveySky.tsx` (tiles for the 5 finest needed orders, blended in the opaque pass at renderOrder -9 so Roman images and planets stay in front; fades in between 32° and 16° field of view; LRU of 260 tiles). Layer `survey`, store `survey`. Tile orientation (u = HEALPix y, v = 1 − x) was confirmed by eye: M42 in DSS sits under Roman's Orion image and stars continue across its edge. No all-sky survey reaches Roman's 0.11″ pixels; ~1″ is the limit.
- **Clear view:** store `clearView`/`setClearView` switches off `CLEAR_VIEW_OFF` layers and hides panels (key C, top-bar button).
- Dev-only console handle `window.romanSky` (`engine`, `useApp`, `setFocus`, `goToTier`).
- Not done: 16k sky panorama (434 MB source; 8k kept), Laniakea outline (no confirmed extents), exposure fetch for other telescopes.
- Licence flags before publishing: NASA's Eyes model files state no terms; ESA Scifleet terms not read; Planck image is share-alike (CC BY-SA 3.0 IGO); HYG is CC BY-SA.

## What Phase 7 built
- `src/tours.ts`: tours as lists of steps (`title`, live `text()`, `run()`): Powers of ten (six tiers), Seven motions (reuses `MOTIONS`/`showMotion` from `ui/Motions.tsx`), and one six-step tour per image that has astrometry, a date and a distance (where, when and where Roman was, through Roman's eyes, detectors and comparisons, from Rubin, distance in 3D). `ui/Tour.tsx` is the step card; state `tour {id, step}` in the store.
- `ui/Search.tsx`: one index over images, bodies, Local Group galaxies, constellations and named stars. Bodies and images focus/select; sky objects set a dashed `pin` label and, at tiers 1–3, look out from Earth toward it.
- `ui/TopBar.tsx`: Tours menu, Sky map, Layers/Details toggles (`leftOpen`/`rightOpen`, start hidden under 1150 px), Quality menu with a live frame-rate readout (`engine.fps`, counted in `Scene.tsx`), About.
- Quality (`store.quality`): low = pixel ratio 1, no bloom, no multisampling, half the image-tile budget; medium = 1.5, bloom, 2×; high = 2, bloom, 4×.
- `ui/credits.ts` holds `CREDITS`, `CAVEATS`, `SHORTCUTS`; `ui/About.tsx` renders them plus per-image credit lines from the manifest.
- `styles.css`: panel offsets through `--left/--right/--top`; breakpoints at 1280, 1150 and 820 px.
- `README.md`; `tests/tours.test.ts`. `scripts/mirror-tiles.mjs`: fixed the image-id filter (the first id was dropped when `--max-px` was absent).
- `LineOfSight` now ends at the target's own graph node.

## What Phase 6 built
- `src/core/galactic.ts`: Sun's galactic orbit (circle at R0 and 236 km/s, galactic year ~215 Myr derived; vertical bob of period 95 Myr through today's height 20.8 pc and W = 7.25 km/s, amplitude ~114 pc derived), flat matter + dark-energy scale factor (H0 67.4, Ωm 0.315; age 13.79 Gyr derived), comoving distance, schematic Andromeda approach (109.3 km/s, straight line).
- `src/ephem/system.ts`: `ssb` now moves round `galcenter`; `MotionKey`/`MotionClock` so each of the seven motions can be evaluated at its own (frozen) time; image targets as nodes `target:<id>` (fixed to the Galaxy, or scaled by the expansion beyond 3 Mpc); `expansion`, `labelOf`. `NodeGraph.add`.
- `src/sky/galaxies.ts` + `scripts/build-galaxies.mjs`: Local Group (145 galaxies) and 2MRS (43,439 galaxies; CMB-frame Hubble-law distances, 94 below 500 km/s dropped).
- `src/scene/Galaxy.tsx` (replaces the placeholders): illustrative Milky Way particle model (disc, bar, four arms), 5/10/15 kpc rings, the Sun's path for one circuit, Local Group markers, 2MRS point map and observable-universe shell (both scaled by the expansion), each image as a flat card at its target's distance.
- UI: `Motions.tsx` in the left panel (seven motions: freeze checkbox, explainer, "Show me" preset, badge); "Show its distance in 3D" on the image card; "Galaxy and beyond" layer group; Local Group labels; 100 Myr/s clock rate; tiers 5–6 open looking down on the disc.
- `tests/galactic.test.ts` (17 tests): orbit speed/direction/closure, bob amplitude, age and Hubble rate from the scale factor, comoving distances, catalogue landmarks, Virgo overdensity in the 2MRS map, target nodes and expansion, motion freezing, Roman's halo period measured from its trajectory.

## Decisions made in Phase 6
- Verified this phase from primary sources: Planck 2018 solar dipole (369.82 km/s toward l 264.021°, b 48.253°), Schönrich+ 2010 (U,V,W), van der Marel+ 2012 M31 velocity, Planck 2018 Ωm/H0/age, McConnachie 2012 Andromeda distance modulus 24.47 and velocity −300 km/s. Andromeda's V magnitude could not be confirmed, so it has none (fixed marker size).
- The Milky Way picture is illustrative and static (it does not rotate; arm parameters are a sketch). Badged schematic.
- Simulation time is still limited to ±5 Gyr; the expansion factor is held before cosmic time 0.3 Gyr.
- Freezing the L2 motion holds spacecraft fixed relative to Earth in ICRS axes (they drift off the L2 line); stated in the explainer.

## What Phase 5 built
- Data: six images + Beta Carinae marker in `public/data/images/images.json`; per-image exposure lists in `public/data/images/exposures/`; `public/data/sky/surveys.json` (simulated survey plans binned to 0.5° cells).
- `src/images/wcs.ts` (AVM gnomonic astrometry, Deep Zoom arithmetic), `catalog.ts` (manifest, exposures, surveys, selection store `useImages`), `observing.ts` (alt/az, rise/set, Roman→Sun vector), `actions.ts` (select, go to observation, view from Roman / from a site / god view).
- `src/engine.ts`: `cam.mode` 'orbit' | 'look'. In look mode the camera sits 1 m from a node (Roman or a ground site), drag pans the sky, wheel changes field of view (100° down to 0.01°); `enterLook`, `exitLook`, `lookToward`.
- `src/scene/ImageSky.tsx`: tile renderer on a shell at render radius 4.0e8 (each tile an 8×8 grid placed through the WCS, positions relative to image centre for float32 precision; level picked from screen pixel scale; level 9 always loaded; max 96 tiles in view, 320 cached), image outlines, real per-exposure detector outlines, Hubble/JWST/Moon comparison shapes, line of sight from Roman to the target's literature distance.
- UI: `Gallery.tsx` (thumbnail strip), `ImageCard.tsx` (facts, when/where, Sun angle at observation, one-year visibility strip, exposure slider, ground-site altitude and rise/set, Hubble occultation, release details, badges), `SkyMap.tsx` (Aitoff + equirectangular, survey cells, field of regard now, click to select), timeline observation markers, angular scale bar in look mode.
- `tests/images.test.ts` (11 tests): WCS round trip, archive detector outlines land on each image and span it, release coordinates, Deep Zoom arithmetic, MJD conversion, every observation inside Roman's 54–126° band using the Horizons trajectory, alt/az and rise/set.

## Decisions made in Phase 5
- Observation times and the detector overlay come from the MAST archive (CAOM), not the SIAF: real outlines per exposure. A programme can hold other fields (Orion's has one >90° away), so exposures are kept only if most detectors fall in the image frame.
- AVM rotation is applied as FITS CROTA2; confirmed by the archive outlines matching each frame to ~100 px.
- Tiles above the mirrored level come through the Vite dev proxy `/stsci-tiles` (STScI sends no CORS headers). A production build only has the mirrored levels.
- Beta Carinae is a marker only (no astrometry, filter or date published).
- Targets are not scene-graph nodes yet; labels and the line of sight use Sun + direction × distance. Focusable targets belong to Phase 6.

## What Phase 4 built
- `src/ephem/system.ts`: spacecraft (Roman, JWST, Euclid, TESS, Chandra from Horizons; Gaia heliocentric; Hubble, ISS from element sets) and ground sites (Rubin, Keck, VLT, ALMA, riding the rotating Earth) as scene-graph nodes; `tracks`, `tles`, `craftPosition`, per-craft availability; `sunEarthFrame` (rotating frame).
- `src/ephem/tle.ts` + `scripts/fetch-tles.mjs`: SGP4 via satellite.js, TEME → ICRS by precession only; nominal within 14 days of epoch, drag-free "frozen" orbit to 5 years (badged), hidden beyond.
- `src/telescopes/pointing.ts`: Sun-angle field of regard (Roman 54–126°, JWST 85–135°), visibility windows, Earth-blocked disc, occulted fraction of an orbit. `registry.ts`: info-card facts with source URLs.
- `src/scene/Telescopes.tsx`: halo trails (rotating frame by default, inertial as a toggle), one-revolution orbits for TESS/Chandra/Hubble/ISS/Gaia, schematic Sun-facing models, sky-zone shader for the field of regard (hatched keep-out caps, continuous-viewing circles) and for the sky Earth hides from Hubble.
- UI: telescope list with show/hide and focus (left), telescope card with live numbers, "Zoom to spacecraft", badges and sources (right).
- `tests/telescopes.test.ts` (18 tests): Hubble/ISS vs Horizons (<5 km at epoch, <25 km after 1.5 d), halo geometry, sites, field of regard, occultation. Fixture `tests/fixtures/tle-2026-12-09.json`.

## Decisions made in Phase 4
- satellite.js is imported by file (`dist/io.js`, `dist/propagation.js`); its package root pulls in a WebAssembly build that breaks the production bundle.
- Info-card figures come only from pages fetched on 2026-12-10; disagreements between primary sources are shown as such (TESS launch day, Hubble altitude, Chandra orbit, Rubin survey start). Hubble Sun avoidance is 62.5° (Cycle 34 primer), not 50°.
- Hubble's Earth-limb avoidance angles are not in the current primer, so the blocked-sky disc has no margin (badged).

## Decisions made in Phase 3
- Sky textures: equirectangular, longitude 0 on +x; sky maps mirrored (`latLonSphere(..., true)`) because RA increases to the left.
- Milky Way panorama and constellation figures are the view from the Sun, so they fade/hide when the camera leaves the Sun's neighbourhood.
- Camera easing now uses real elapsed time, not the simulation step.
- All custom shaders include Three's log-depth chunks; keep that for any new material.

## Decisions made in Phase 2
- TypeScript 7.0.2 works with Vite 8 and Vitest 4; kept.
- Precession: Vondrák, Capitaine & Wallace 2011 (valid ±200,000 years), verified against ERFA test vectors.
- Earth-fixed transform is CIO-based (Earth Rotation Angle), no nutation or polar motion, UT1 = UTC.
- drei's `<Html>` labels threw unmount errors under React 19; replaced with a custom overlay. Do not reintroduce `<Html>`.
- Archive header ephemeris is in km, barycentric, timestamp in UTC (agrees with Horizons to ~120 km).
- astronomy-engine's barycentric Earth is ~1,000 km off Horizons (about 1.5″ from the Sun). Fine for this app; noted in tests.

## Known limits to carry forward
- Frame rate not measured: the in-app preview throttles animation. Measure in a normal browser window.
- Planets other than Earth are drawn as spheres (no flattening). No eclipses, no ring shadow on Saturn, no shadows between bodies.
- Saturn ring texture radial scale is an eye-fit to NSSDC ring radii (badged approximate).
- Clouds are a single static 2k composite; atmosphere is single scattering (badged).
- 1,630 catalogue stars have no measured distance (badged). Star sizes/brightness are a display mapping, not photometric.
- Spacecraft model shapes and overall sizes (`sizeKm`) are sketches from memory, not from a cited source; attitude is not real (badged schematic).
- Hubble occultation for a chosen target (shading the blocked part of the orbit) and the per-target yearly visibility strip need targets: functions and tests exist, UI comes with Phase 5.
- Roman outside its Horizons span is hidden (no fitted quasi-halo fallback).
- Ground-site labels overlap for the three Chilean sites at tier 1 until zoomed in.
- After a jump from a far tier, the readout shows the target distance while the camera is still gliding in.
- The UI is laid out for wide windows; panels overlap in a narrow window (Phase 7).
- Camera "up" is always ICRS north; per-tier up vectors (ecliptic, galactic) would read better in tiers 3 and 5.
- Auto clock rate jumps when a tier boundary is crossed; at tier 5–6 the date runs millions of years away quickly ("Now" resets).

### From Phase 7
- Frame rate was not measured: the preview pane ran the page in the background (about 1 frame per second, timers throttled). The 60 fps target is unverified; the Quality menu shows the live number in a real browser.
- Browser checks done: Tours menu, Orion tour steps 1–5, search (ranking, Andromeda pin, look-out view), About contents, quality switching (canvas 1500/2250/3000 px wide), layout at 1000 and 700 px. Not checked by eye: tour step 6, Powers of ten and Seven motions tours, the other five image tours, keyboard shortcuts T/F/G/L, tour card at narrow widths.
- Quality choice and panel visibility are not remembered between visits.
- Still open from earlier phases: labels show through Earth; ground view has no horizon; sidereal-vs-solar-day markers (PLAN §3.5 item 1) not built; "Show me" presets 1–5 and freeze toggles only test-covered.

### From Phase 6
- No named clusters or superclusters are labelled in the galaxy map (only Roman's targets); 2MRS has redshift-space distortions, the zone of avoidance and a brightness limit (badged).
- Catalogue stars and the sky panorama are carried with the Sun in deep time and the sky is not re-drawn for the Sun's new position; image patches stay where they were in 2026.
- From inside the disc (about 0.3–3 kpc from the Sun) the Milky Way particles show as soft blobs.
- Line of sight still ends at Sun + direction × distance, which equals the target node only near the present.
- Motion presets were checked for the Galaxy and expansion; the five others were not each viewed in the browser.

### From Phase 5
- Abell 3128 has only 3 public exposures (one filter) in the archive; its times may cover part of the observation (badged).
- Archive filter lists differ from the release's lists for some images; both are shown (badged).
- JWST NIRCam module gap is not sourced; comparison shapes are north-up, not at any real roll angle.
- Ground view: no ground/horizon is drawn and no refraction; the bluish tint is the Earth atmosphere shell seen from inside, not a daylight model.
- In god view the image label can show through the Earth (labels are not occluded).
- Patches are hidden beyond tier 3 (they are the sky as seen from near the Sun).
- Frame rate still unmeasured (preview pane throttles animation).

## Decisions pending with the user
- Review Phase 14 (built, not committed or pushed) and approve Phase 15.

## Key facts to keep in mind
- Roman = Horizons **-211**; tracking to 2026-12-06, prediction to 2028-12-06. Horizons has no CORS: pre-fetch.
- Release is "first images" (NASA 26-101, 2026-12-07): six mapped images + Beta Carinae video with no astrometry or date.
- Use **uncropped** renditions only; cropped ones have broken AVM.
- Official Deep Zoom tiles at `stsci-opo.org/STScI-<ID>/manifest_files/<level>/<col>_<row>.<fmt>`; no CORS; Fornax A tiles are PNG, the rest JPG.
- Field of regard: Sun angle 54°–126°, roll ±15°, no published Earth/Moon avoidance.
- Focal plane from pysiaf `PRDOPSRSOC-016/roman_siaf.xml`.
- Old NASA Earth-imagery hosts are dead; HYG lives on Codeberg (use `/media/`, not `/raw/`).

## To verify during later phases
- L2 insertion burn outcome (re-run Horizons fetch).
- AVM rotation convention against a known star per image (Phase 5).
- Beta Carinae observation date, if published.

## Log
- 2026-12-10: Three parallel research passes (data sources and constants; Roman pointing and instrument; first-images release). Spot-checked Horizons -211, the Sun-angle code, a Deep Zoom manifest, AVM tags in the Fornax A JPG, and tile CORS directly. Wrote PLAN.md.
- 2026-12-10: Phase 2 built and tested (42 tests pass, type-check and production build clean). Verified in the browser across all six tiers.
- 2026-12-10: Phase 3 built (47 tests pass, type-check and production build clean). Verified in the browser: Earth, Moon, Saturn with rings, Sun bloom, stars, Milky Way, constellations, grids, orbit lines, tiers 1–5.
- 2026-12-10: Phase 4 built (65 tests pass, type-check and production build clean). Verified in the browser: halo orbits at L2, Roman field of regard, Roman and Hubble models, Hubble blocked sky, Gaia orbit, telescope cards.
- 2026-12-10: Phase 5 built (76 tests pass, type-check and production build clean). Verified in the browser: gallery, Orion and Carina placed on the sky with detector outlines, view from Roman at observation time, zoom to full resolution through the tile proxy, view from Rubin, both sky-map projections, line of sight at tier 2, timeline markers.
- 2026-12-10: Phase 6 built (93 tests pass, type-check and production build clean). Verified in the browser: Milky Way model with the Sun's path and targets, Local Group at tier 6, 2MRS map with Fornax A and Abell 3128, expansion preset running backward, Orion and Fornax A shown at their distances.
- 2026-12-10: Phase 7 built (tours, search, quality, About, narrow layout, README). 95 tests pass, type-check clean, build succeeds. Awaiting review.
- 2026-12-10: Phase 8 built (viewer, real models, higher-res maps, outer-tier pictures, clear view). 100 tests pass, type-check clean, build succeeds. Seen in the browser: viewer to full resolution, Orion beside Earth, Roman/JWST/Hubble/ISS/Gaia/Euclid models, Saturn, Milky Way picture, LMC/SMC cards, CMB sphere, cluster labels, clear view. Not seen: TESS and Chandra models, Andromeda and Triangulum cards, the other planets, frame rate.
- 2026-12-10: Zoom in place added. Seen in the browser: double-click on Orion in space keeps the camera position (eye offset equal to the previous camera offset), turns and zooms; scroll zooms the field of view. Esc returns to the outside view of Earth at the previous distance (seen). Not seen: double-click on a label, tiers 2–3.
- 2026-12-10: Rename, zoom-level menu, observable-universe level, zoom on select, shadowed model lighting. Seen in the browser: JWST (shield shades the mirror), Roman, Hubble, the menu, level 8 showing the whole CMB sphere from 42 Gpc. Not seen: other craft under the new lighting, keys 1–8 by keyboard.
- 2026-12-10: Tiled survey sky added and checked in the browser on Orion at 9°, 3° and 0.5° fields of view, both surveys. Not checked: the poles, panning speed on a slow connection, frame rate.
- 2026-12-10: Release preparation, Go-to menu, reset view. 106 tests pass; hosted build 107 MB, 74 files; checked in the browser from the release build.
- 2026-12-10: Site deployed on Cloudflare Workers (`wrangler.jsonc`, `worker/index.ts`) at cosmic-sightlines.shakaibtariq.workers.dev; tile route confirmed live for all six images. Project moved to `~/cosmic-sightlines`; GitHub repo ShakaibT/cosmic-sightlines; every push to `main` redeploys. `ROADMAP.md` holds phases 9 to 20.
- 2026-12-10: Phase 9 built on branch `phase-9-share-links` (not merged, not pushed): share links (`src/state/permalink.ts` text format, `src/state/share.ts` capture/apply, Copy link button, opened after data loads, also on hashchange, then removed from the address bar), preview image `public/og.jpg` with absolute og/twitter tags pointing at the workers.dev address (change if a custom domain is added). Fixed duplicate label key for Serpens. 118 tests pass. Seen in the browser: Saturn link, in-place Orion zoom link, Roman close-up link, clipboard-refused fallback. Not checked: real clipboard copy in a normal browser, how the preview renders on any social site, tour-step links by eye.
- 2026-12-10: Phase 9 merged and live (45a4392). First-visit welcome built on branch `welcome-intro`: title screen over a quiet Earth, then seven steps that reveal labels, L2 orbits, images (in-place zoom on Orion), timeline, top bar, panels (`src/welcome.ts`, `src/ui/Welcome.tsx`, store `welcome`). Remembered in localStorage (`cosmic-sightlines:welcomed`); `?welcome` forces it; skipped for share links. 125 tests pass. Seen in the browser: every step at 1500×900, title and step 1 at phone width. Not checked: a real phone, keyboard arrows, replay from the Tours menu by eye.
- 2026-12-10: Welcome merged and live (2a60de0). Opening view changed (not yet pushed): `openingLook()` in `engine.ts` faces the Milky Way core, 16° off centre on the side away from the Sun; used by start-up, Reset view and the welcome. Lit side shows around June, night side around December (real geometry, not faked). 126 tests pass. Warning: Cloudflare currently deploys non-main branches to production; do not push branches until the build setting is changed.
- 2026-12-10: Opening view live (c3104aa). Loading-time pass (not yet pushed): measured 91 MB at start-up in the release build, now 8.8 MB first plus 18 MB that sharpens Earth and the Milky Way in the background. `scripts/build-lowres.mjs` (small copies in `public/textures/lo/`, list in `src/scene/lowres.generated.ts`, preview pictures recompressed 22 MB -> 4.6 MB), `loadTexture`/`sharpen` in `scene/geometry.ts`, models and target cards lazy, ImageViewer lazy, three in its own chunk, preload hints. 128 tests. Seen in the release build: title screen, Saturn sharpening on approach, Roman model loading on focus, far level loading cmb/galaxies/previews. Not measured: real load time over a network, phones. Left as is: ephemeris files (4.3 MB, Chandra 2 MB) and stars.bin (1 MB).
- 2026-12-10: Loading-time pass live (b85a799). Cloudflare account subdomain renamed by the user: the site is now cosmic-sightlines.shakaibtariq.workers.dev and the old shakaibt2019 address no longer works; preview tags in index.html updated.
- 2026-12-10: Cloudflare Web Analytics beacon added to index.html at the user's request (token is public by design); disclosed in the About panel and METHODOLOGY.md.
- 2026-12-10: Phase 11 built (not yet pushed). Verified: webbtelescope.org/hubblesite.org image pages redirect to science.nasa.gov and expose no DZI (stsci-opo.org manifest 403); AVM present in Webb renditions (13 of 14 tried), absent from most Hubble ones (4 of 21), so Hubble uses esahubble.org `/api/json/` (CC BY 4.0, terms read at esahubble.org/copyright; esawebb.org/copyright same; stsci.edu/copyright read). `scripts/scaffold-nasa-image.mjs` (`npm run scaffold:nasa`), `public/pyramids/` (20 images, 50 MB, 5,472 files; Cloudflare's per-deploy file limit should be checked on push), JWST Horizons track extended back to 2022-01-26. Gallery telescope filter, image card generalised, viewer strip filtered. 135 tests. Seen in dev: Hubble Orion over Roman Orion (aligned to about an arcminute by eye at 1.3 degree field), Webb Pillars card and view from Webb on 2022-08-14, viewer on a local pyramid, Hubble card. Not done: constellation test, 3D distance for new images, phone layout (Phase 10), exact Hubble/Roman Orion offset.
- 2026-12-10: Phase 11 live (91e84d9; Cloudflare took the 5,500 extra files). Phase 10 built (not yet pushed). Phone layout at `(max-width: 768px), (max-height: 500px) and (pointer: coarse)`: folded top bar, bottom sheets, compact clock, telescope picker, 44 px targets (checked by script at 375x812: none smaller, no sideways overflow). Double tap, arrow keys and + / - for the view, focus rings, Esc closes menus, reduced motion makes fly-to a jump, quality chooser with automatic step-down (`src/quality.ts`, 6 tests; 141 total). Frame rate, measured with the new `?fps` readout in the app's browser pane while displayed (development build, 1500x900 at 2x = 3000x1800 drawn pixels, high quality, 120 Hz MacBook): levels 1, 2, 4, 5, 6 at 120 fps (8.3 ms); level 3 at 99 fps (10 ms, worst 17); levels 7 and 8 at 49 and 44 fps before, 120 after skipping the Milky Way particle model beyond 1.5 Mpc (it drew every particle onto a few pixels, 14 ms a frame); zoomed into a Roman image at 0.4 degrees: 120 fps. Phone size on low: 120 fps (same MacBook, so not a phone measurement). Text contrast: dim text #7d8aa3 on the panel colour is about 5.6:1. Not tested: real touch screen (pinch, double tap, iOS field zoom, safe areas), screen reader, focus ring by eye, release build frame rates, any other computer.
- 2026-12-10: Phase 10 live (74623a6, 603a361). Webb and Hubble images rebuilt at full published resolution at the user's request (not yet pushed): 13 of 20 had been stored 1.4x to 7.4x below the original. Sources: NASA's largest download (TIFF or PNG) for Webb, ESA's full-size 'large' JPG for Hubble. 512-pixel tiles at quality 82: 252 MB, 11,384 files (dist 11,519 files; Cloudflare's limit is 20,000 per version and 25 MiB a file, read on its limits page). Seen in dev: Cosmic Cliffs on the sky at the 0.01 degree zoom limit loads level 14 (its deepest) at 120 fps; Hubble Carina in the viewer at 100% loads level 15 with no failed tiles. Not checked: each of the 20 by eye, the live site.
- 2026-12-10: Full-resolution images live (92f64ca). The user then saw doubled, misplaced copies of images. Cause: the re-cut pyramids kept the old tile addresses (old 257-px tile and new 513-px tile at the same URL, confirmed from git history) under a 7-day browser cache. Fix (not yet pushed): `tiles.rev` in every tile address, images.json fetched with revalidation. Accuracy pass: `tests/sky-survey.test.ts` (`npm run check:sky`) compares every image as placed with DSS2/2MASS cut-outs from CDS hips2fits against the 7 flipped/turned alternatives; all 27 also viewed side by side with the surveys by eye. Found: jwst-stephans-quintet upside down (NASA file rotation 118.05; ESA/Webb record weic2208a -62.02; ESA records for the other nine Webb images agree with NASA's files to within 0.1 degree and half a pixel). Corrected from ESA's record. 21 images confirmed by survey, 6 by landmark (Eta Carinae, Trapezium, R136, Sgr C stars vs 2MASS K, UDF stars vs DESI Legacy DR10). A blind rotation solver was tried and abandoned (it never reproduced known-good placements). Not measured: arcsecond offsets for most images. 144 tests.
- 2026-12-10: Phase 12 built (not committed, not pushed). Research: published fields of view read from roman-docs (WFI 0.281 sq deg active, 18 detectors, 0.11 arcsec/px), hst-docs (ACS/WFC 202 x 202 arcsec; WFC3 UVIS 162 x 162, IR 136 x 123, UVIS chip gap 1.2 arcsec; the ACS chip gap was not found on the pages read) and jwst-docs (NIRCam 9.7 sq arcmin, two 2.2 arcmin modules, module gap 42-48 arcsec, 4-5 arcsec detector gaps; MIRI 74 x 113 arcsec). Detector polygons come from STScI's aperture files in pysiaf (BSD 3-Clause): Roman PRDOPSRSOC-016, JWST PRDOPSSOC-075, HST siaf.dat-Latest, by `scripts/build-footprints.mjs` (`npm run build:footprints`, cache in `.cache/siaf/`) into `src/telescopes/footprints.generated.ts`; `src/telescopes/footprints.ts` holds the published figures and tolerances. Areas from the files: WFI 0.268 sq deg (4.7% under the published figure, which uses the nominal pixel), ACS 11.34, UVIS 7.33, IR 4.68, NIRCam short-wave 9.00, MIRI 2.31 sq arcmin. Roman's layout fits the archive's detector outlines of a real Orion exposure with a turn and a shift only (test; a mirrored layout fails by more than 10x). Footprints: the `compare` layer (label now "Camera fields of view, with the Moon") draws all six cameras and the Moon around the selected image, or the middle of the view when none is selected. Compare: `src/images/compare.ts` (overlap test, per-image screen cut), `startCompare`/`endCompare` in actions, a `uClip` uniform injected into every tile material in `ImageSky.tsx`, `src/ui/Compare.tsx` (draggable divider, arrow keys, Divider / one / other / Blink, Swap, Done, Esc), "Compare with ..." buttons on the image card, `cmp=` in share links. Six overlapping pairs. 156 tests. Seen in dev at 1500x900: Roman/Hubble Orion across the divider with the cut exactly on the line, dragging, arrow keys, Webb/Hubble Pillars at a 0.03 degree field, blink alternating, closing the card ends the comparison, footprints around Orion (Roman's dwarfs the Moon and Hubble's) and following the view with nothing selected; at 375x812: Crab pair, controls wrap, all targets 44 px. Not checked: a real touch drag, the share link by eye (round-trip is unit-tested), Swap by eye, the other three pairs, footprints near the celestial poles, release build. `.claude/launch.json` gained `roman-sky-second` (port 5174) because another session held 5173.
- 2026-12-10: Phase 12 committed (ab67f691), pushed at the user's request and confirmed live. Phase 13 built (not committed, not pushed). Research: the CDS registry (MocServer) was searched for all-sky image surveys, then each chosen survey's own `properties` file was read for address, frame, deepest level, tile width, format, credit and licence, and its Norder0-3 tiles and cross-origin header were requested; what was read is kept in `tests/fixtures/hips-properties.json`. All ten are on alasky.cds.unistra.fr, all have levels 0 to 3, all send `access-control-allow-origin: *`, all tiles are ODbL-1.0. Galactic frame: Haslam 408 MHz (order 3, 256 px), Planck LFI 30-44-70 GHz colour (3, 128), IRIS colour (3, 256), Finkbeiner H-alpha (3, 128). Equatorial: AllWISE colour (8, 512), 2MASS colour (9, 512), DSS2 colour (9, 512), GALEX GR6/7 colour (9, 512, PNG only, 79% of the sky), RASS (4, 512), Fermi colour (3, 512). `src/sky/surveys.ts` (table with captions, `SURVEY_ORDER`, `nextSurvey`), `SurveySky.tsx` (whole-sky surveys show at any field of view, galactic tiles turned by `GAL_TO_ICRS`, tile choice in the survey's frame, black backdrop, star dots dimmed only over surveys that show starlight), `setSurvey` in the store, wavelength strip and caption in `Layers.tsx`, W / Shift+W, a line in the scale readout, credits generated from the table. 166 tests (`tests/surveys.test.ts`). Seen in dev at 1500x900: far-infrared, hydrogen-alpha (both galactic), mid-infrared and X-ray on Orion with the bright nebula under the Orion and Horsehead labels; radio, microwave and gamma rays in the wide view with the band along the galactic plane line; W stepping radio to microwave; GALEX wide (patchy red and blue fields on black) and at 1.2 degrees on the Whirlpool Galaxy. At 375x812 the strip's ten buttons are 44 px tall with no sideways overflow and choosing X-ray shows its caption (checked by script, not by eye). Not checked: 2MASS in the wide view, each survey at its deepest level, loading on a slow connection, frame rate with a whole-sky survey, the release build.
- 2026-12-10: Phase 13 committed (151f134e), pushed at the user's request and confirmed live (bundle fetched, not used in a browser). Phase 14 built (not committed, not pushed). Research: MDN pages for captureStream, MediaRecorder, isTypeSupported, toBlob, X-Frame-Options and frame-ancestors, the WebKit MediaRecorder post and Cloudflare's static-assets headers page were read; per-browser version tables did not come through and the Chrome Status page for MP4 recording did not load, so the format is chosen at run time with `MediaRecorder.isTypeSupported` and nothing is assumed per browser. MDN: with no X-Frame-Options and no frame-ancestors a document may be embedded by other sites; `curl -I` of the live site shows neither header. Cloudflare: `_headers` is honoured for static assets, not for Worker responses. Code: `src/capture/credits.ts` (pure: `sceneCredits`, strip wrapping, `pickVideoType`, file names, embed addresses and snippet), `src/capture/capture.ts` (after-render hook copies the 3D canvas in the tick it was drawn; picture = canvas + labels + strip; video = 2D canvas at 30 frames a second into MediaRecorder), `src/embed.ts`, `src/ui/Capture.tsx` (recording status, embed credit), Capture menu in `TopBar.tsx`, P / Shift+P, wheel gating in `Controls.tsx`, `public/embed-example.html`. 183 tests (`tests/capture.test.ts`). Seen in dev (Chromium pane, 1500x900): Carina zoom picture 3000 x 1992 with "Cosmic Sightlines · Shakaib Tariq" and "Carina Nebula Complex (Roman): NASA, STScI, Caltech/IPAC" in the strip; P key and the menu both save (the download was intercepted in the page, no file written to disk); a 4.5 s recording came out as MP4 1920 x 1330, loaded back into a video element and its frame showed the view and strip; the embed on a page served from another origin (127.0.0.1:5199 framing localhost:5174) and on `/embed-example.html`, panels hidden, credit link opening the full view's address, wheel ignored until a press and again after the pointer leaves; the Capture menu at 375x812 (four items, 44 px tall, no sideways overflow). Not checked: a file actually landing in Downloads; Safari, Firefox or any phone (so WebM and Safari's MP4 are untested); 30 s and tour-step recordings; recording at low quality or while the window is resized; the embed on the live site; the release build in a browser.

