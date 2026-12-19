# Gaia DR4 pipeline

Builds the data files for the Gaia DR4 research layer of Cosmic Sightlines. This folder is the
science side: it asks the Gaia Archive for data, chooses and converts it, and writes files the
viewer reads. Nothing here draws anything, and the viewer does no science of its own on these files.

It builds four products:

- every star within 100 parsecs of the Sun that passes the quality cuts below, as
  `public/data/gaia/dr4-100pc.bin` with a manifest, `dr4-100pc.json`;
- orbit fits to Gaia's epoch astrometry for stars known to circle an unseen companion, set beside the
  published orbits, as `public/data/gaia/systems.json` (see "The wobble view" below);
- the same fit for any sources listed as candidates, as `public/data/gaia/candidates.json`. The list
  ships empty and so does the file: this project names no candidates (see "Candidates" below);
- a map of how often Gaia looked at each part of the sky, as `public/data/gaia/scan-coverage.json`,
  the background of the viewer's all-sky candidates map.

## Run it

```sh
./regenerate.sh
```

That makes a clean Python 3.13 environment at the pinned versions, runs the tests, downloads
everything again from the Gaia Archive and rebuilds every file. It needs
[uv](https://docs.astral.sh/uv/) and a network connection, and takes about 15 minutes, nearly all of
it waiting for the archive. `./regenerate.sh --cached` reuses the downloads in `.cache/gaia_dr4`
and `.cache/gaia_dr4_epoch` (at the top of the repository, not tracked by git).

No archive account is needed. The archive was unsteady on 2026-12-18: some requests failed with
"Error 500", and one answer came back cut short at 32,769 rows of 39,197 with no error. So before
each download the archive is asked how many rows the query has, and a download with any other number
is thrown away and asked for again, up to six times. If a query still fails the run stops and writes
nothing; started again, it carries on from the downloads already checked.

## What is in the files

Numbers are from the run of 2026-12-18; the manifest holds the numbers of whichever run made the
file beside it, with the exact queries sent.

| | |
|---|---|
| Stars | 305,867 |
| File size | 12,234,680 bytes (limit 15,000,000; the build refuses to write a larger file) |
| Nearest | 1.30 pc (Proxima Centauri) |
| Single-star solutions | 282,637 |
| Binary and multiple-star solutions | 23,230, of which 7,986 were recovered (see below) |
| Radial velocity used | 163,381 (another 26,609 measured but set aside, see below) |
| With a color (BP−RP) | 297,027 |
| Brighter than G = 9 | 19,117 |

Each star is one 40-byte record, little-endian, brightest first:

| Offset | Type | Field |
|---|---|---|
| 0 | uint64 | Gaia DR4 `source_id` |
| 8 | float32 × 3 | x, y, z: position at J2000.0, parsecs |
| 20 | float32 × 3 | vx, vy, vz: velocity, parsecs per Julian year |
| 32 | int16 | apparent G magnitude, thousandths |
| 34 | int16 | absolute G magnitude, thousandths |
| 36 | int16 | BP−RP color, thousandths; −32768 where Gaia gives none |
| 38 | uint8 | flags |
| 39 | uint8 | parallax divided by its error, rounded down, 255 for 255 or more |

Flags: 1 radial velocity used; 2 color measured; 4 binary or multiple-star solution; 8 recovered from
a non-single-star table; 16 brighter than G = 9 (so also in the viewer's base star catalog); 32 no
parallax zero-point correction (none in the current file); 64 suspect speed, above 500 km/s (15 stars).

**Source IDs are DR4's.** ESA says the DR4 source list is independent of DR3's and that a DR3
identifier must not be assumed to name the same star; `gaiadr4.dr3_neighbourhood` is the crossmatch.
In JavaScript read the ID with `DataView.getBigUint64`: it does not fit in an ordinary number.

### Frame and units

The same as the viewer's existing star files (`scripts/lib/stars.mjs`, `src/sky/starMotion.ts`):

- ICRS axes: +x toward right ascension 0h, declination 0; +z toward the north celestial pole.
- Origin at the Sun (strictly the solar-system barycenter, which is where Gaia's positions are given from).
- Positions in parsecs, for epoch J2000.0. DR4 gives positions for J2017.5, so each star is run back
  17.5 years along its own motion.
- Velocities in parsecs per Julian year, constant: each star moves in a straight line. The position
  some years from J2000 is `position + velocity × years`.
- Distance is 1 / (parallax − `tentative_parallax_bias`). Absolute magnitude is G − 5 log10(d / 10 pc),
  with no correction for dust.

## The cuts, and why

DR4 publishes no nearby-star catalog and no recommended cuts for one (checked 2026-12-18), so these
are this project's choices. A bare `parallax >= 9.5` returns 9,360,691 rows, about thirty times the
real population: most are faint sources in crowded fields whose parallaxes are spurious. A cut on
parallax over error does not remove them (1.4 million remain even at 20), because their quoted errors
are too small as well.

1. **Astrometry DPAC does not flag as unreliable.** Single-star solutions (`astrometry_origin =
   'all_source_astrometry'`) are kept only where `unreliable_astrometry` is false. This is the cut that
   matters: it takes 6.5 million such rows down to 332,934. All of these are six-parameter solutions
   (`astrometric_params` = 95). The DR4 documentation says to use this flag "with discretion"; here it
   is trusted as it stands, and some real stars are certainly lost with the false ones.
2. **Binary and multiple-star solutions are kept.** For 17,256 sources `gaia_source` takes its
   astrometry from a non-single-star solution (`nss_two_body_orbit`, `nss_multiple_orbits`,
   `nss_vim_fl`). The reliability flag is not set for them (it is null), and they are kept and flagged:
   the position and motion are those of the pair's center of mass, which is what a straight line should
   follow.
3. **Binaries with no parallax in `gaia_source` are recovered.** A DR4 known issue: about 3 million
   non-single-star sources have a null parallax and proper motion in `gaia_source`. A parallax cut on
   that table drops them without a word, and nearby binaries are over-represented among them. Their
   position, parallax and proper motion are taken from `nss_acceleration_astro` (7,746 rows fetched)
   and `nss_two_body_orbit` (2,739) instead. For an accelerating solution the proper motion is the one
   at the reference epoch, so over thousands of years these stars' paths are less sure than the rest.
4. **Parallax at least 10 times its error.** The distance is then good to 10% or better, and 1/parallax
   is a fair estimate of it. Removes 10,699.
5. **Corrected parallax at least 10 mas.** That is 100 pc. The correction is DR4's own
   `tentative_parallax_bias` (between −0.079 and −0.003 mas in this sample), which the documentation
   says is to be subtracted. Removes 42,832 of the rows fetched between 9.5 and 10 mas.

Not included: sources resolved only as neighbors of a brighter star (`astrometry_origin =
'gaia_source_environment'`, about 22,000 with parallax over error above 10). The documentation says
their formal errors "cannot be trusted", and they have no bias correction. Some are real companions
of nearby stars, so the sample is short of close pairs.

Stars too bright for Gaia (Sirius, Alpha Centauri A and B and others) are not in DR4 and so not here.

### Radial velocities

DR4 gives radial velocities for far fainter stars than DR3 did, and some of the faint ones cannot be
right: as fetched, 1,239 single stars in the sample had line-of-sight speeds above 300 km/s, 1,178 of
them from spectra with `rv_expected_sig_to_noise` under 6. A radial velocity is therefore used only
where that number is 6 or more. A star that fails, like a star with no radial velocity at all, keeps
its measured motion across the sky and is given no motion toward or away from the Sun. Velocities
that come from a binary's orbit solution carry no such number and are kept. This threshold is this
project's choice, made from the counts above; it is not an ESA recommendation.

What is left after that, and is not filtered: 335 stars move faster than 300 km/s in the file, 15 of
them faster than 500 km/s, which is about the speed needed to leave the Galaxy. Some of the 335 are
real (old halo stars passing through; a few hundred are expected within 100 pc). The fastest are
almost certainly wrong: the top five are G = 16 stars with radial velocities of 760 to 890 km/s from
spectra that pass the signal-to-noise test. They are left in because a cut on the value itself would
also remove any real fast star; instead every star above 500 km/s carries the "suspect speed"
flag, for the viewer to mark.

## Simplifications

- Straight lines only. No star curves round the Galaxy, and pairs do not orbit each other. Fair for
  some hundred thousand years, as for the viewer's existing stars.
- Light-travel time is ignored, as in the existing star files: the motion seen from here differs from
  the true motion by up to v/c (under 0.1% for these stars). A test holds the difference from astropy's
  rigorous treatment to that bound.
- Gaia's epochs are in TCB and the viewer's clock is TT; over 17.5 years they differ by seconds, and
  the difference is ignored.
- Positions are float32: about a millionth of a parsec (0.2 au) at 10 pc, ten times that at 100 pc.

## The wobble view: orbits from epoch astrometry

`python -m gaia_pipeline.systems` fetches Gaia DR4's epoch astrometry for Gaia BH1 and Gaia BH3,
fits an orbit to each, and writes the fit, the measurements and a comparison with published orbits to
`public/data/gaia/systems.json`. If a lookup fails for a system, that system is left out and the
failure is written into the file's `failed` list; nothing is filled in from elsewhere.

### Which sources

The discovery papers give Gaia DR3 source IDs. DR4's source list was built independently of DR3's, so
the DR4 ID is looked up in the archive's crossmatch table, `gaiadr4.dr3_neighbourhood`, and the run
stops for a system unless exactly one probable match comes back. For both systems the DR4 ID turned
out to be the same number as the DR3 one (checked 2026-12-18):

| System | DR3 source ID (from the paper) | DR4 source ID (from the crossmatch) |
|---|---|---|
| Gaia BH1 | 4373465352415301632 (El-Badry et al. 2023, section 2) | 4373465352415301632 |
| Gaia BH3 | 4318465066420528000 (Gaia Collaboration 2024, section 2.1) | 4318465066420528000 |

Both lie several times farther than 100 parsecs, so neither is in the star file. The viewer draws
them as separate named markers.

### The measurements are one-dimensional

Gaia does not record a star's position at each visit. Each time the star crosses the focal plane,
each CCD it crosses gives one number: where the image sat along the direction the telescope was
scanning, good to a fraction of a milliarcsecond. Across the scan it measures almost nothing useful.
So one measurement is one coordinate of the star's position, along a direction that is known and
that differs from visit to visit.

The archive gives that coordinate (`centroid_pos_al`, mas) on a plane touching the sky at a fixed
reference point (`ra0`, `dec0`), with the scan's position angle (`scan_pos_angle`, from north toward
east). For a star displaced `east` and `north` of the reference point (DR4 documentation, section
4.5.1):

    w = east * sin(angle) + north * cos(angle)

The fit never turns measurements into two-dimensional positions, because the data do not contain
them. It predicts `w` for each measurement from a model of the star's path and compares in that one
dimension. The viewer follows suit: on its sky plot each measurement is a short line the star must
lie on, not a dot.

What is read from the epoch table (`gaia_pipeline/epoch.py`):

- Each row is one crossing; per-CCD columns hold ten values, the sky mapper first, then the nine
  astrometric CCDs. The sky mapper's value is never used: the documentation says its errors are badly
  underestimated.
- Time is `obs_time_tcb` (nanoseconds from J2010.0, at Gaia) plus `obs_time_bary_corr`, the
  light-travel correction to the solar system's center of mass; it is turned into days from J2017.5.
- `parallax_factor_al` is Gaia's own value of how much one milliarcsecond of parallax moves the star
  along the scan at that moment. It is taken as given, so the pipeline needs no ephemeris of Gaia.
- Left out, and counted in the output: CCD slots with no measurement; values more than 100,000 mas
  from the reference point (the documentation warns that some values fall far outside any real
  window, a few beyond a billion mas; the threshold is this pipeline's own, and neither system has
  any); and measurements Gaia's own astrometric solution set aside (`used_by_agis_al` false).

### The model and the fit

With t in years from J2017.5 (the documentation's equation 4.144):

    w = sin(angle) * (d_east + pm_east * t) + cos(angle) * (d_north + pm_north * t)
        + parallax_factor * parallax
        + cos(angle) * (A * X + F * Y) + sin(angle) * (B * X + G * Y)

X and Y are the star's place on its orbit in the orbit's own plane (from the period, eccentricity
and time of periastron, through Kepler's equation). A, B, F and G are the Thiele-Innes constants,
which fold the orbit's size and three angles into four numbers that enter linearly. That makes
twelve parameters, nine of them linear.

`gaia_pipeline/orbit.py` fits them like this:

1. For each of 600 trial periods (30 days to 6,000 for BH1, 20,000 for BH3), try a grid of
   eccentricities and periastron times, solving the nine linear terms exactly each time.
2. Polish the five best separate dips in chi-squared with a least-squares solver over all twelve
   parameters, and keep the best.
3. Set aside measurements more than five standard errors from that fit and fit again.
4. If chi-squared is larger than the number of degrees of freedom, add noise in quadrature to every
   quoted error until the two are equal, and polish again, so that the uncertainties reflect the
   scatter actually seen.
5. Uncertainties come from the curvature of chi-squared at the best fit. For the orbit's size and
   angles, which are not linear in the fitted numbers, 20,000 parameter sets are drawn from that
   covariance and each is converted.

The companion's mass comes from Kepler's third law, taking the star's mass from the discovery paper
and assuming the companion gives no light, so that the star itself is what Gaia tracked.

### The comparison, and when it flags

For each quantity the output holds this fit, each published value, and how many combined standard
errors apart they are. More than 3 is flagged, in the file and in the viewer. Angles are compared
round the circle; the node modulo 180 degrees, since astrometry alone cannot tell an orbit from the
same orbit with node and periastron both turned half a circle; periastron times a whole number of
orbits apart, with the period's uncertainty carried across those orbits.

Published values, each read from the paper's own table (arXiv PDF) on 2026-12-18:

- **Gaia BH1**: El-Badry, K., et al. 2023, "A Sun-like star orbiting a black hole", MNRAS 518, 1057,
  [arXiv:2209.06833](https://arxiv.org/abs/2209.06833), Table 1: the Gaia DR3 astrometry-only
  constraints and the joint fit with radial velocities. Periastron times there count from JD 2457389.0.
- **Gaia BH3**: Gaia Collaboration, Panuzzo, P., et al. 2024, "Discovery of a dormant 33 solar-mass
  black hole in pre-release Gaia astrometry", A&A 686, L2,
  [arXiv:2404.10486](https://arxiv.org/abs/2404.10486), Table 2: the astrometric and the combined
  solution; black hole mass from its equation 5; star's mass from Table 3.
- **Gaia DR4's own solutions** for the same two sources are not written into the code: they are read
  from `gaiadr4.nss_two_body_orbit` and `gaiadr4.bh_two_body_orbit` on every run.

Result of the run on 2026-12-19 (the file has every number):

| System | DR4 source ID | CCD measurements, in crossings | Orbits covered | Period (d) | Eccentricity | a0 (mas) | Inclination (deg) | Companion (solar masses) | Scatter (mas) | Farthest published value |
|---|---|---|---|---|---|---|---|---|---|---|
| Gaia BH1 | 4373465352415301632 | 563 in 64 | 9.78 | 185.46 ± 0.13 | 0.471 ± 0.050 | 2.70 ± 0.10 | 126.1 ± 2.1 | 9.8 ± 0.9 | 0.140 | 1.6σ |
| Gaia BH3 | 4318465066420528000 | 554 in 63 | 0.45 | 4163 ± 99 | 0.727 ± 0.005 | 26.99 ± 0.51 | 110.5 ± 0.1 | 31.6 ± 0.6 | 0.116 | 2.4σ |

Nothing is flagged for either system.

### Simplifications and limits

- **Astrometry only.** No radial velocities are fitted, though both papers' best orbits use them.
  That is why this fit's eccentricity and periastron for BH1 are much looser than the joint values.
- **BH3's orbit is longer than the data.** DR4 covers 5.1 years of an orbit of 11 to 12 years, less
  than half. The fit still closes because the stretch observed includes periastron, where the path
  bends most, but the period, and the size and mass that follow from it, rest on an arc. The formal
  errors assume the best fit is the only good one and understate this; the output carries a
  `caution` saying so, and the viewer shows it. The four published periods it is compared with
  run from 4,143 to 4,400 days.
- **Which half of the orbit is nearer to us is not known** from astrometry. The node is reported in
  [0, 180) degrees; the viewer's 3D view takes that as given and says it is a convention.
- **One noise term for all measurements.** Gaia's own pipeline models excess noise in more detail.
- **No treatment of correlations** between the CCDs of one crossing, which share attitude errors.
- **The parallax zero-point** (`tentative_parallax_bias`) is applied only where a distance is
  needed (the companion's mass, the marker's place); the fitted parallax in the table is uncorrected,
  as are the published ones it is compared with.
- Times are barycentric (TCB). El-Badry et al. do not state the time scale of their periastron
  time; the difference between scales is about a minute, against uncertainties of hours to days.

## Candidates

A candidate is a source someone wants looked at: a fit, not a detection. The pipeline and the viewer
name none of their own. `candidates.in.json` ships with an empty list, and so
`public/data/gaia/candidates.json` ships with none.

To add some, list Gaia DR4 source IDs in `candidates.in.json` and run
`python -m gaia_pipeline.candidates`:

```json
{
  "candidates": [
    {
      "source_id": "<a Gaia DR4 source ID, as text>",
      "name": "optional short name",
      "notes": "free text",
      "search_periods": [30, 6000],
      "star_mass": { "value": 1.0, "error": 0.1, "source": "where this mass comes from" },
      "cross_check": {
        "status": "unchecked",
        "checks": [ { "what": "what was checked", "result": "pass", "note": "optional" } ]
      }
    }
  ]
}
```

Only `source_id` is required. `status` is one of `unchecked`, `in_review`, `supported`, `refuted`,
and a check's `result` one of `pass`, `fail`, `inconclusive`. Each source goes through exactly the
code that is checked against Gaia BH1 and BH3: its epoch astrometry is fetched, an orbit is fitted,
and the fit, its quality numbers and the per-crossing measurements are written out, together with
Gaia DR4's own orbit solution for the source if the archive has one.

What the step will not do:

- **It does not decide anything.** The status and the notes are a person's, copied through
  unchanged. A fit that converges says nothing by itself; twelve free parameters will fit noise.
- **It does not fill gaps.** A source that cannot be fetched or fitted goes into the file's `failed`
  list with the reason. Without `star_mass` no companion mass is given. With a parallax too small
  for a distance (corrected parallax of 0.05 mas or less), no distance, size in au or place in the
  3D scene is given.
- **It takes DR4 source IDs only.** A DR3 ID has to be looked up in `gaiadr4.dr3_neighbourhood`
  first; the two lists are independent.

### The file's schema

`public/data/gaia/candidates.schema.json` describes it (JSON Schema, schema number 1). An entry needs:

| Field | What |
|---|---|
| `sourceId` | Gaia DR4 source ID as text (the numbers are too long for JSON readers to keep exactly) |
| `ra`, `dec` | Degrees |
| `fit.parameters` | `period`, `eccentricity`, `t_periastron`, `a0`, `inclination`, `node`, `arg_periastron`, each as `{ value, error }`; optionally `parallax`, `pm_east`, `pm_north`, `companion_mass` |
| `fit.quality` | `measurements`, `transits`, `degreesOfFreedom`, `chi2`, `rmsMas`, `orbitsCovered`; the pipeline adds more |
| `notes` | Text, may be empty |
| `crossCheck` | `status`, and optionally a list of `checks` |

Everything else is optional, so a file written by hand or by other software works too. The viewer
checks every entry (`src/gaia/candidates.ts`), leaves out any that fail and says why on screen, and
works out nothing beyond what follows from an entry's own numbers. Without `transits` (the
per-crossing measurements) the panel shows the fitted orbit and says that the data cannot be shown.

### The scan-coverage map

`python -m gaia_pipeline.coverage` asks the archive for the mean of
`astrometric_matched_transits` (focal-plane crossings used in the astrometric solution) in 6 degree
cells of ecliptic longitude and latitude, over the 4,778,292 sources with `random_index` below
5,000,000 that have at least one crossing. Gaia's scanning law is simplest in ecliptic
coordinates: on 2026-12-19 the cells ran from 27 to 122 crossings, with about 105 in the bands near
latitude +-45 degrees against about 48 along the ecliptic.

The viewer draws candidates over this map, and lists for each the value in its cell. Spurious
orbits tend to follow the scanning pattern, so candidates that bunch along it deserve suspicion
before their orbits are looked at. With four or more candidates the viewer also counts how many lie
in the most-visited quarter of the sky. That count is by sky area only: it knows nothing of where
stars are, so it is a prompt to look, not a test.

## Layout

| File | What it does |
|---|---|
| `gaia_pipeline/convert.py` | Catalog row to position and velocity. Arithmetic only |
| `gaia_pipeline/sample.py` | The cuts. Arithmetic only |
| `gaia_pipeline/pack.py` | The binary format and its reader |
| `gaia_pipeline/query.py` | The ADQL queries and the downloading |
| `gaia_pipeline/build.py` | Runs the above and writes the star file and its manifest |
| `gaia_pipeline/epoch.py` | Fetches epoch astrometry and turns the archive's table into plain arrays |
| `gaia_pipeline/orbit.py` | The along-scan model, Kepler's equation, Thiele-Innes constants, the fit. Arithmetic only |
| `gaia_pipeline/systems.py` | Published values with their sources; fits each system and writes `systems.json` |
| `gaia_pipeline/candidates.py` | Reads `candidates.in.json`, fits each source the same way, writes `candidates.json` |
| `gaia_pipeline/coverage.py` | The scan-coverage map |
| `candidates.in.json` | The sources to fit as candidates. Ships empty |
| `tests/` | `pytest`: units, axes, agreement with the viewer's JavaScript and with astropy, the cuts, the file layout, the orbit model, and the fit on made-up orbits with known answers |
| `requirements.in`, `requirements.txt` | What is needed, and every package pinned |

Run the tests alone with `.venv/bin/python -m pytest`.

## Sources checked

Every table and column name was read from the DR4 archive's own metadata (`tap_schema`) on
2026-12-18. Nothing is carried over from DR3: for instance DR3's `astrometric_params_solved` does not
exist in DR4 (`astrometric_params` is a bit code in its place).

- Gaia DR4 overview and known issues: <https://www.cosmos.esa.int/web/gaia/dr4>,
  <https://www.cosmos.esa.int/web/gaia/dr4-known-issues>
- Data model of `gaia_source`:
  <https://gea.esac.esa.int/archive/documentation/GDR4/Gaia_archive/chap_datamodel/sec_dm_main_source_catalogue/ssec_dm_gaia_source.html>
- Epoch astrometry: data model of `epoch_astrometry`, and documentation section 4.5.1 (the
  along-scan model and its conventions):
  <https://gea.esac.esa.int/archive/documentation/GDR4/Data_processing/chap_cu3ast/sec_cu3ast_epoch_data/ssec_cu3ast_epoch_astrom.html>
- Gaia Archive: <https://gea.esac.esa.int/archive/>, queried with astroquery 0.4.12; epoch data come
  through its DataLink service

## Acknowledgment and license

This work has made use of data from the European Space Agency (ESA) mission Gaia
(<https://www.cosmos.esa.int/gaia>), processed by the Gaia Data Processing and Analysis Consortium
(DPAC, <https://www.cosmos.esa.int/web/gaia/dpac/consortium>). Funding for the DPAC has been provided
by national institutions, in particular the institutions participating in the Gaia Multilateral
Agreement.

Cite: Gaia Collaboration et al. (2016), "The Gaia mission", and Gaia Collaboration et al. (2026),
"Gaia Data Release 4: content and properties", as the DR4 credit page asks
(<https://gea.esac.esa.int/archive/documentation/GDR4/Miscellaneous/sec_credit_and_citation_instructions/>).

The code in this folder is MIT licensed, like the rest of the project. The data files it writes are
Gaia data: free to use provided credit is given to "ESA/Gaia/DPAC".
