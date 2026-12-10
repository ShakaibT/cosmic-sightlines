# Roman Sky — Phase 1: research report and plan

Researched 2026-12-09/10. Every value below was fetched live from the cited source in this
session unless marked **derived** (our arithmetic on fetched data) or **unverified**.
Nothing has been built yet. This document is awaiting approval.

---

## 1. What the research changed

These findings differ from the brief or from common assumptions, and they shape the design.

| # | Finding | Consequence |
|---|---|---|
| 1 | Roman is in JPL Horizons as **-211**. Launched 2026-08-30 11:26:04 UTC. Trajectory is tracking-based to 2026-12-06, predicted to 2028-12-06. | Use the real trajectory. No modelled halo needed inside that span. |
| 2 | Horizons sends **no CORS headers**. | Pre-fetch ephemerides with a script into static JSON; the browser never calls Horizons. |
| 3 | The 7 Dec release is officially "**first images**" (NASA release 26-101), taken during commissioning, not "first light". Six Wide Field Instrument images plus one coronagraph **video**. | Name it "First images" in the UI. Beta Carinae is handled as a video with a sky marker, not a mapped image. |
| 4 | All six images carry **AVM astrometry** (ICRS, TAN projection, full quality) in their uncropped JPGs. Cropped versions have broken or partial astrometry. | Use uncropped renditions only. No plate solving needed. |
| 5 | STScI hosts official **Deep Zoom tile pyramids** for all six at full resolution. Tile pixel grid equals the AVM reference grid. The Milky Way Core at full resolution (97,501 × 107,819 px) exists *only* as tiles. | We do not need to tile gigabytes ourselves for these six. |
| 6 | Those tiles are served **without CORS headers**. | WebGL cannot texture them cross-origin. Tiles go through a local mirror script plus a Vite dev proxy (section 5.3). |
| 7 | The science archive is public (MAST and AWS `stpubdata/roman/public/<program>/`). Level-2 file headers hold exposure times, pointing, position angle, and Roman's barycentric position. | Exact observation times per image, and an independent check on Horizons. |
| 8 | Roman's in-flight **SIAF** (detector corner geometry, last updated 2026-10-21) is in `spacetelescope/pysiaf`. | The 18-detector overlay is drawn from real calibrated geometry. |
| 9 | Field of regard: Sun angle **54°–126°**, 360° yaw, roll ±15°. **No Earth or Moon avoidance angle is published**; the mission's own visibility code applies only the Sun limit. | We draw the Sun band only and say so. |
| 10 | NASA's old Earth-imagery hosts (Visible Earth, eoimages, NEO) are retired. HYG moved from GitHub to Codeberg (v4.4). The IAU site was rebuilt. | Old tutorial URLs fail; use the verified URLs in section 4. |
| 11 | TESS has no CelesTrak element set. Hubble and ISS Horizons spans end early 2027. | TESS and Chandra from Horizons; Hubble and ISS from CelesTrak TLEs as the brief asked. |
| 12 | Official pages disagree with each other in places (Orion 1,400 vs 1,500 ly; Carina 7,500 vs 7,600 ly; Fornax A 60 vs 65 million ly; Abell 3128 size). | The manifest stores the release value *and* a cited literature distance; the 3D placement uses the literature value. |

---

## 2. Architecture

### 2.1 Stack (versions from `npm view`, 2026-12-10)

| Package | Version | Note |
|---|---|---|
| vite | 8.4.2 | needs Node ≥ 20.19 or ≥ 22.12 |
| react, react-dom | 19.3.1 | React Three Fiber caps React below 19.4; pin `~19.3` |
| three | 0.187.0 | |
| @react-three/fiber | 9.8.2 | |
| @react-three/drei | 10.7.9 | |
| @react-three/postprocessing | 3.2.2 | with postprocessing 6.39.6 |
| zustand | 5.1.0 | |
| astronomy-engine | 2.1.19 | Sun, Moon, planets |
| satellite.js | 7.2.0 | SGP4/SDP4 |
| typescript | 7.0.2 is current | a new major; we pin whichever version Vite and Vitest accept cleanly at install and record it |

Tests: Vitest. Data-prep scripts: Node in `/scripts` (plus `sharp` for image conversion).
No backend. A Vite dev-server proxy handles the two non-CORS hosts during `npm run dev`.

### 2.2 Layout

```
src/
  core/       frames.ts  time.ts  constants.ts  scale.ts  floatingOrigin.ts
  ephem/      planets.ts (astronomy-engine)  horizons.ts (interpolator)  sgp4.ts
              galactic.ts (Sun's galactic orbit, schematic)  precession.ts
  sky/        stars  milkyway  grids  constellations
  bodies/     Earth (shaders)  Moon  Sun  planets
  telescopes/ registry.ts  models  trails  fieldOfRegard  occultation
  images/     manifest loader  wcs.ts (AVM→TAN)  tilePyramid  footprints  focalPlane
  tiers/      near-earth  l2  solar  neighborhood  galaxy  cosmic
  ui/         panels  timeline  search  tours  about  badges
  state/      zustand stores (time, camera, layers, selection, quality)
public/data/  ephem/*.json  stars.bin  images.json  siaf.json  surveys/*.json ...
scripts/      fetch-horizons  fetch-tles  build-stars  build-textures
              mirror-tiles  scaffold-image  build-surveys  build-lss
tests/        frames  time  ephemerides  wcs  fieldOfRegard
```

### 2.3 Frames and precision

- **Canonical frame:** ICRS equatorial, right-handed, positions as float64 on the CPU.
  Internal unit is the kilometre for tiers 1–3; each higher tier has its own unit
  (pc, kpc, Mpc) and its own origin, with explicit conversion at tier boundaries.
- **Transforms (tested):** ICRS ↔ ecliptic J2000 (obliquity 84381.406″), ICRS ↔ galactic
  (Hipparcos matrix, section 4.6), ICRS ↔ Earth-fixed (Earth Rotation Angle, IERS 2010
  eq. 5.14, plus precession). Nutation and polar motion are omitted (under 20″) and
  listed as a simplification.
- **Floating origin:** each frame, object positions are subtracted from the camera
  position in float64, then sent to the GPU as float32. The camera sits at the scene origin.
- **Depth:** logarithmic depth buffer, plus per-tier scene groups so that no single
  draw spans more than the log buffer handles well.
- **Sky layers** (stars, Milky Way panorama, grids, image patches) render on a
  direction-only sphere at infinity in tiers 1–3, so they are always correctly placed
  regardless of where the camera is in the solar system.

### 2.4 Scale tiers

| Tier | Unit | Content | Fidelity |
|---|---|---|---|
| 1 Near-Earth | km | Earth, atmosphere, low-orbit craft, Moon | real |
| 2 Earth–Moon–L2 | km | L1/L2, halo orbits of Roman, JWST, Euclid | real (Horizons) |
| 3 Solar system | AU | planets, orbit lines, ecliptic, Gaia's retirement orbit | real |
| 4 Solar neighbourhood | pc | HYG stars at catalogue distances | real, distance errors grow with range |
| 5 Milky Way | kpc | galaxy model, Sun's orbit, targets in the disc, LMC | **simplified** |
| 6 Local Group → observable universe | Mpc–Gpc | Local Group galaxies, 2MRS galaxy points, comoving boundary shell | **schematic** |

Transitions are driven by camera distance from the focus on a log scale, with cross-fades.
A scale bar and a breadcrumb ("Earth › Sun–Earth L2 › Solar system › …") stay on screen.

### 2.5 Time

- Internal time is TT as a Julian date in float64, with UTC↔TT conversion for display.
  At speeds beyond centuries per second the clock switches to a "deep time" mode in years.
- Speeds from real time to millions of years per second, with a default per tier.
- **Validity ranges are enforced and shown.** Each ephemeris source reports its span;
  outside it, the object switches to a labelled fallback rather than silently extrapolating:
  - Horizons craft: outside the fetched span, L2 craft follow a fitted periodic quasi-halo
    (badge: "approximate orbit"); others hide with a note.
  - TLE craft: SGP4 is only trustworthy for weeks around the element epoch. Beyond that the
    orbit plane and period stay right but the position along the orbit does not (badge).
  - Planets: astronomy-engine inside its accurate range; at deep-time speeds, mean
    Keplerian elements (badge).

---

## 3. How each feature will work

### 3.1 Roman image mapping (core feature)

1. `images.json` holds one entry per image. For the six mapped images the astrometry
   comes straight from the AVM tags: reference pixel, reference RA/Dec, scale, rotation,
   full pixel dimensions, TAN projection.
2. `wcs.ts` converts pixel ↔ sky with the gnomonic projection. Each tile becomes a small
   subdivided mesh whose vertices are placed on the celestial sphere through the WCS, so
   the patch has true angular size, orientation and projection, including across the
   3.4° Milky Way Core mosaic where flat-quad placement would visibly distort.
3. Tiles are chosen by on-screen size (standard Deep Zoom level selection) with an
   LRU cache, so zooming from all-sky to 0.11″ pixels loads only what is visible.
4. Per image: fly-to, line-of-sight ray from Roman's position at the observation
   midpoint, footprint outline, the 18-detector overlay from the SIAF at the archive's
   position angle, comparison outlines (Hubble WFC3 and ACS, JWST NIRCam, full Moon),
   3D target at literature distance in the right tier, and a context panel.
5. "Why observable then": computed, not written by hand. Sun angle at the observation
   date, plus the target's visibility windows through the year from the 54°–126° rule.
6. View modes: from Roman; from a chosen ground location (altitude/azimuth, above
   horizon tonight, rise and set); external view.
7. All-sky mode: equirectangular and Aitoff maps with image footprints and survey regions.

**Beta Carinae:** the release has only a 1080×1080 video, with no astrometry, band, or
date published. It appears as a sky marker at the star's catalogue position with the
coronagraph's 7.2″ field drawn to scale, the video in the detail panel, and an
"observation date not published" badge. It is not on the timeline until a date is known.

### 3.2 Roman's position at each observation

Horizons -211 gives the position. As a test, we compare it with the barycentric position
stored in the archive header of the first Carina exposure
(2026-10-23T05:14:14.8, (130894931.7, 66475491.1, 28728826.0) km). The header's units are
inferred as km from the magnitude; the test will confirm or refute that.

### 3.3 Field of regard

A translucent band on the sky between 54° and 126° from the Sun as seen from Roman, with
the two keep-out caps shaded, and the continuous viewing zones within 36° of the ecliptic
poles. A per-target yearly visibility strip sits in the context panel. JWST's 85°–135°
band is available for comparison.

### 3.4 Telescopes

| Object | Position source | Notes |
|---|---|---|
| Roman | Horizons -211 | 2026-08-30 → 2028-12-06 |
| JWST | Horizons -170 | → 2031-12 |
| Euclid | Horizons -680 | → 2031-10 |
| Gaia | Horizons -139479 | passivated 2025-03-27; heliocentric retirement orbit, predicted to 2125 |
| TESS | Horizons -95 | → 2028-06; no TLE exists |
| Chandra | Horizons -151 | → 2027-06; more accurate than TLE for its eccentric orbit |
| Hubble | CelesTrak 20580 + satellite.js | live fetch (CORS allowed), bundled snapshot as fallback |
| ISS | CelesTrak 25544 + satellite.js | same |
| Rubin, Keck, VLT, ALMA | geodetic coordinates, Earth-fixed | rotate with Earth |

Hubble occultation: for the selected target, test whether the line of sight from Hubble
intersects Earth (plus an atmosphere margin), and shade the blocked part of each orbit.

### 3.5 Motions (each with toggle and explainer)

1. Earth rotation: Earth Rotation Angle; sidereal vs solar day shown with a fixed-star marker and a Sun marker.
2. Earth orbiters: SGP4 for Hubble and ISS, astronomy-engine for the Moon.
3. L2 halo orbits: Horizons, drawn in the rotating Sun–Earth frame so the halo shape is visible.
4. Heliocentric motion: astronomy-engine; the field-of-regard band sweeps the sky over a year.
5. Axial precession: IAU 2006 rate (5028.796″ per century, period about 25,770 years, **derived**). A long-term precession model is needed for multi-millennium runs; choosing and verifying one is a Phase 2 task.
6. Sun's galactic orbit: **simplified** circular orbit at 8.275 kpc and 236 km/s (period about 215 Myr, derived), with a sinusoidal vertical oscillation of period about 95 Myr and the Sun currently about 21 pc above the plane. The 60.2° tilt between ecliptic and galactic planes comes from the real frame matrices.
7. Beyond the galaxy: **schematic** Local Group motion and Hubble expansion.

### 3.6 Honesty rules

A shared `<SimplifiedBadge note="…">` component; every simplified object registers its
note in one table that also feeds the About panel. Credits are generated from the same
data-source registry that the loaders use, so a dataset cannot be loaded without a credit.

---

## 4. Verified data sources

### 4.1 Ephemerides

- Horizons API: `https://ssd.jpl.nasa.gov/api/horizons.api` (v1.2). Use numeric IDs only;
  name lookups collide with asteroids. Working query form:
  `?format=json&COMMAND='-211'&OBJ_DATA=NO&MAKE_EPHEM=YES&EPHEM_TYPE=VECTORS&CENTER='500@399'&REF_PLANE=FRAME&REF_SYSTEM=ICRF&OUT_UNITS=KM-S&VEC_TABLE=2&CSV_FORMAT=YES&START_TIME=…&STOP_TIME=…&STEP_SIZE=…`
- CelesTrak: `https://celestrak.org/NORAD/elements/gp.php?CATNR=20580&FORMAT=JSON` (and 25544).
  CORS `*`. Data refreshes every 2 hours; we cache and never poll faster. `NAME=ROMAN`
  returns an unrelated satellite and must not be used.

### 4.2 Roman pointing and instrument

- Sun angle 54°–126°, yaw 360°: <https://roman-docs.stsci.edu/roman-instruments/the-wide-field-instrument/observing-with-the-wfi/wfi-quick-reference>;
  confirmed in code (`90 ± 36`): `RomanSpaceTelescope/roman-technical-information`, `data/Observatory/Visibility/test_tgt_vis2.py`.
- Roll ±15°: same repo, `data/Observatory/MissionandObservatoryTechnicalOverview/MissionandObservatory.yaml`.
- SIAF: <https://raw.githubusercontent.com/spacetelescope/pysiaf/main/pysiaf/prd_data/Roman/PRDOPSRSOC-016/roman_siaf.xml>
  (22 apertures: WFI01–18, boresight, WFI centre, coronagraph centre, tile).
- Wide Field Instrument: 18 detectors of 4096² px, 0.11″/px nominal, 0.281 deg² active, 0.48–2.3 µm,
  2.4 m primary (2.36 m effective). Filters from `filter_parameters.ecsv` in the technical repo.
- Coronagraph: 7.2″ field, four bands centred 574–826 nm.
- Comparison fields: Hubble WFC3/UVIS 162″×162″, WFC3/IR 136″×123″, ACS/WFC 202″×202″;
  JWST NIRCam two 2.2′×2.2′ modules; Moon 1896″ (NSSDC fact sheet).
- Survey footprints: `spacetelescope/roman_notebooks`, `notebooks/footprint_visualization/aux_data/`
  (`roman_hlwas.sim.ecsv`, `roman_hltds.sim.ecsv`, `roman_gbtds.sim.ecsv`, `roman_gps.sim.ecsv`).
  A script reduces these several-hundred-thousand-row pointing lists to outlines.

### 4.3 First-images release

Hub: <https://science.nasa.gov/mission/roman-space-telescope/first-images/> ·
STScI gallery: <https://www.stsci.edu/roman/news-and-events/roman-first-images>

| Image | Programme | Observed (UT, archive) | Full size (px) | Field | AVM rotation | Tile set ID (`stsci-opo.org/STScI-<ID>/manifest.dzi`) |
|---|---|---|---|---|---|---|
| Orion Nebula | 1083 | 2026-10-08 07:16 → ~19h | 55320 × 57844 | 101′ × 106′ | −29.957° | 01M8PTVR3M16AVNEX6S6D1HV45 |
| Milky Way Core | 1054 | 2026-10-07/08, 10-12, 10-19/20 | 97501 × 107819 | 179′ × 198′ | −119.564° | 01M8S7KHFSSGZG3Y26GBBRKDS8 |
| Carina Nebula Complex | 1059 | 2026-10-23 05:14 → ~17h | 45680 × 28406 | 84′ × 52′ | −79.874° | 01M8T3MQVVB82KNJ2RBHKEM0ND |
| Abell 3128 | 1061 | 2026-10-26 19:33 → 10-27 | 31000 × 21000 | 56′ × 38′ | +75.481° | 01M8G3A09A2C9YBP30DJNDAQNK |
| LMC Core | 1006 | 2026-11-09 11:02 → 11-10 | 52205 × 31171 | 96′ × 57′ | −82.345° | 01M84PD57MCHYM3B4JF4878WPS |
| Fornax A | 1060 | 2026-11-10 15:15 → ~24h | 30237 × 19976 | 55′ × 37′ | +57.006° | 01M89HW1PJ88FH3T7X9EATNR95 |
| Beta Carinae (video) | — | not published | 1080 × 1080 | — | — | — |

Rotation convention (from the CD matrices): image "up" points at position angle
−(Spatial.Rotation) east of north; parity is normal. This gets a unit test against a
known star position in at least one image before we trust it.

Usage: STScI content policy (<https://www.stsci.edu/copyright>) treats these as public
domain with requested credit; per-image credit lines are stored in the manifest.

### 4.4 Textures and sky

| Asset | Source | Licence |
|---|---|---|
| Earth day | Blue Marble Next Generation, `assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/…/world.topo.bathy.200412.3x21600x10800.jpg` | NASA, public domain |
| Earth night | Black Marble 2016, `…/imagerecords/144000/144898/BlackMarble_2016_3km.jpg` | NASA, public domain |
| Earth clouds | NASA `cloud_combined_2048.jpg` (only 2048 px is live) | NASA, public domain |
| Ocean mask, relief | derived from NASA GEBCO bathymetry/elevation maps | NASA, public domain |
| Moon | NASA SVS CGI Moon Kit, <https://svs.gsfc.nasa.gov/4720/> | public domain |
| Planets, Saturn ring | Solar System Scope, <https://www.solarsystemscope.com/textures/> | **CC BY 4.0**, third party, some gaps filled artistically |
| Milky Way panorama | NASA SVS Deep Star Maps 2020, <https://svs.gsfc.nasa.gov/4851/>, `milkyway_2020_8k.exr` (bright stars removed, so our own star points go on top) | public domain |
| Stars | HYG v4.4, `https://codeberg.org/astronexus/hyg/media/branch/main/data/hyg/CURRENT/hyg_v44.csv.gz` (119,614 rows) | **CC BY-SA 4.0** |
| Constellation lines and boundaries | d3-celestial `constellations.lines.json`, `constellations.bounds.json` | BSD 3-Clause |
| Local Group | McConnachie 2012 catalogue (CADC, Jan 2021 update) | cite |
| Large-scale structure | 2MASS Redshift Survey, 43,533 galaxies, <http://tdc-www.harvard.edu/2mrs/> | cite |

All textures are downloaded by script, converted to web formats, and self-hosted in
`public/`, because most source hosts do not send CORS headers.

### 4.5 Ground observatories

| Site | Latitude | Longitude | Elevation | Source |
|---|---|---|---|---|
| Rubin | −30.244633 | −70.749417 | 2647 m | rubinobservatory.org key numbers |
| Keck I | +19.825947 | −155.474719 | 4160 m | IfA/IRTF survey (no Keck-hosted page gives coordinates) |
| VLT UT1 | −24.627622 | −70.405075 | 2635 m | ESO Paranal site page |
| ALMA | −23.022894 | −67.754928 | 5059 m | NRAO site survey point (not the array centre) |

### 4.6 Constants

| Quantity | Value | Source |
|---|---|---|
| Astronomical unit | 149 597 870 700 m | IAU 2012 B2 |
| Parsec | 648 000/π au | IAU 2015 B2 |
| Solar / Earth equatorial radius | 6.957×10⁸ m / 6.3781×10⁶ m | IAU 2015 B3 |
| Obliquity at J2000 | 84381.406″ | IERS Conventions 2010 |
| Earth Rotation Angle | 2π(0.7790572732640 + 1.00273781191135448·Tu) | IERS 2010 eq. 5.14 |
| Sidereal day | 86164.0905 s | IERS |
| Galactic pole and node | α 192.85948°, δ +27.12825°, l 32.93192° | ESA 1997, Hipparcos Vol. 1 §1.5.3 |
| Sun to Galactic centre | 8275 ± 9 ± 33 pc | GRAVITY 2021 |
| Sun above plane | 20.8 ± 0.3 pc | Bennett & Bovy 2019 |
| Circular speed | 236 ± 7 km/s | Reid et al. 2019 |
| Vertical oscillation period | ~95 Myr | Konietzka et al. 2024 |
| Hubble constant | 67.4 ± 0.5 km/s/Mpc | Planck 2018 |
| Observable-universe comoving radius | ~14.15 Gpc (**derived** from Planck 2018 parameters) | — |

Target distances for 3D placement:

| Target | Distance | Source |
|---|---|---|
| Orion Nebula | 414 ± 7 pc (also 388 ± 5 pc) | Menten 2007; Kounkel 2017 |
| Carina Nebula | 2.35 ± 0.08 kpc | Shull et al. 2021 |
| Galactic centre | 8.275 kpc | GRAVITY 2021 |
| LMC | 49.59 kpc | Pietrzyński et al. 2019 |
| NGC 1316 | 20.8 Mpc (from modulus 31.59) | Cantiello et al. 2013 |
| Abell 3128 | z = 0.060141, ~265 Mpc Hubble-law (derived) | NED |
| Beta Carinae | 113 ly per the release; catalogue position and parallax to be taken from HYG in Phase 5 | — |

---

## 5. Open points and recommended choices

### 5.1 Still unverified
- Whether the L2 insertion burn planned for 2026-12-08 executed (no NASA confirmation yet). Horizons after Dec 6 is a prediction; `fetch-horizons` is re-runnable and the UI shows the fetch date.
- Beta Carinae observation date, band and orientation.
- Black Marble's exact credit wording; a NASA cloud map above 2048 px.
- Mirror sizes and a few info-card figures (Keck, VLT, Hubble's wavelength range) came from search snippets, not fetched pages. They get re-checked in Phase 4 before they appear on a card.
- The Deep Zoom tile set may not be the uncropped frame in every case; dimensions match the AVM grid for all six, which is strong evidence, and Phase 5 tests a known star per image.

### 5.2 Licences
HYG (CC BY-SA 4.0) and Solar System Scope planet textures (CC BY 4.0) are not NASA
public domain. Both are fine for a local tool with credit in the About panel.
Recommendation: use them. All-NASA alternatives exist only for Earth, Moon and the sky panorama.

### 5.3 Image tiles
The official tiles cannot be textured cross-origin. Recommendation:
- `scripts/mirror-tiles` downloads each pyramid up to a chosen level into `public/tiles/`
  (default: levels up to roughly 8k px on the long side, a few hundred MB in total).
- Deeper levels are fetched on demand through the Vite dev proxy and cached on disk, so
  full resolution works without downloading tens of GB up front.
- For future releases without an official pyramid, `scripts/tile-image` builds one locally
  from the release JPG or TIFF with the same layout.

---

## 6. Phases (stop for review after each)

1. **Research and plan** — this document. *Done, awaiting approval.*
2. **Core engine** — project scaffold; constants; frames and time with tests (galactic
   conversion of Sgr A* and the galactic pole, Earth Rotation Angle, a Horizons spot check
   for Earth and Moon); floating origin and log depth; tier manager with placeholder
   content; timeline shell; scale bar and breadcrumb; `fetch-horizons` and the interpolator.
3. **Earth, Moon, Sun, planets, sky** — Earth shaders (day/night, clouds, specular,
   atmosphere), Moon, planets, Sun with bloom, HYG stars, Milky Way panorama, reference
   grids and planes, constellations.
4. **Telescopes** — all craft and ground sites, trails, info cards, field of regard,
   Hubble occultation, halo orbits in the rotating frame.
5. **Roman images** — manifest, WCS, tile renderer, mirror and scaffold scripts,
   footprints and focal-plane overlay, fly-to and view modes, context panel, all-sky maps,
   survey regions, timeline markers.
6. **Galactic and cosmological tiers** — galaxy model, Sun's orbit, targets in depth,
   Local Group, large-scale structure, boundary shell, deep-time motions.
7. **Tours and polish** — per-image tours, "Powers of ten", shortcuts, quality settings,
   performance pass, About panel, README including how to add an image.
