import { SURVEY_ORDER, SURVEYS, type Survey } from '../sky/surveys';

/** One table of data sources and one of simplifications. The About panel and the README are written from these. */
export interface Credit { what: string; source: string; url?: string; licence: string }

/** The project's name, shown in the top bar, the browser tab and the About panel. */
export const APP_NAME = 'Cosmic Sightlines';
export const APP_TAGLINE = 'Where our telescopes look, and from where: Earth orbit to the edge of the observable universe';

/** Who made this. Leave empty to show no byline. */
export const AUTHOR: string = 'Shakaib Tariq';
/** Public source repository; the About panel links to it when set. */
export const REPO_URL: string = 'https://github.com/ShakaibT/cosmic-sightlines';

export const CREDITS: Credit[] = [
  { what: 'Roman first images, tiles and astrometry', source: 'NASA, STScI, Caltech/IPAC (per-image credit lines are shown on each image panel)', url: 'https://science.nasa.gov/mission/roman-space-telescope/first-images/', licence: 'Public domain, credit requested (STScI content policy)' },
  { what: 'Webb images and their astrometry', source: 'NASA, ESA, CSA, STScI, from NASA Science image pages (per-image credit lines are shown on each image panel and below)', url: 'https://science.nasa.gov/mission/webb/multimedia/images/', licence: 'STScI content policy: free to use with credit; the Ring Nebula is ESA/Webb’s, CC BY 4.0' },
  { what: 'Hubble images and their astrometry', source: 'ESA/Hubble image archive (per-image credit lines are shown on each image panel and below)', url: 'https://esahubble.org/images/', licence: 'CC BY 4.0; re-encoded and cut into tiles for this site' },
  { what: 'Exposure times and detector outlines', source: 'Barbara A. Mikulski Archive for Space Telescopes (MAST), Roman observation records', url: 'https://mast.stsci.edu/', licence: 'Public archive' },
  { what: 'Where Roman, Webb and Hubble were pointed, and when', source: 'Barbara A. Mikulski Archive for Space Telescopes (MAST), observation records of each mission, merged into pointings for this site', url: 'https://mast.stsci.edu/', licence: 'Public archive' },
  { what: 'Planned survey regions', source: 'STScI roman_notebooks, simulated survey pointing lists', url: 'https://github.com/spacetelescope/roman_notebooks', licence: 'Open source' },
  { what: 'Roman pointing limits and instrument figures', source: 'Roman Documentation System (RDox), WFI Quick Reference; roman-technical-information', url: 'https://roman-docs.stsci.edu/', licence: 'Public' },
  { what: 'Camera detector layouts (Roman WFI; Webb NIRCam, MIRI; Hubble ACS, WFC3)', source: 'STScI Science Instrument Aperture Files, as distributed with pysiaf; published fields of view from the Roman, JWST and HST documentation', url: 'https://github.com/spacetelescope/pysiaf', licence: 'BSD 3-Clause (pysiaf); public documentation' },
  { what: 'Spacecraft trajectories (Roman, JWST, Euclid, TESS, Chandra, Gaia)', source: 'NASA/JPL Horizons', url: 'https://ssd.jpl.nasa.gov/horizons/', licence: 'Public' },
  { what: 'Hubble and ISS orbits', source: 'CelesTrak general perturbations element sets, propagated with satellite.js (SGP4)', url: 'https://celestrak.org/', licence: 'Public data; satellite.js MIT' },
  { what: 'Deep-zoom image viewer', source: 'OpenSeadragon', url: 'https://openseadragon.github.io/', licence: 'BSD 3-Clause' },
  { what: 'Cosmological parameters (expansion, lookback times)', source: 'Planck Collaboration 2018 results VI, A&A 641, A6', url: 'https://arxiv.org/abs/1807.06209', licence: 'Published values' },
  { what: 'Positions of Titan, Iapetus, Triton, Pluto, Charon, Ceres, Eris, Makemake, Haumea, the Voyagers, the Pioneers and New Horizons; radii of moons and dwarf planets', source: 'NASA/JPL Horizons', url: 'https://ssd.jpl.nasa.gov/horizons/', licence: 'Public' },
  { what: 'Orbits and sizes of comets, asteroids and the three interstellar visitors; the Apophis 2029 pass', source: 'NASA/JPL Horizons, Small-Body Database and close-approach data', url: 'https://ssd.jpl.nasa.gov/', licence: 'Public' },
  { what: 'Stars known to have planets', source: 'NASA Exoplanet Archive, Planetary Systems Composite Parameters table. This research has made use of the NASA Exoplanet Archive, which is operated by the California Institute of Technology, under contract with the National Aeronautics and Space Administration under the Exoplanet Exploration Program.', url: 'https://exoplanetarchive.ipac.caltech.edu/', licence: 'Public; acknowledgement requested' },
  { what: 'Positions of Io, Europa, Ganymede and Callisto', source: 'L1.2 theory of Lainey, Duriez and Vienne (IMCCE), as implemented in astronomy-engine by Don Cross', url: 'https://github.com/cosinekitty/astronomy', licence: 'MIT' },
  { what: 'MP4 files for video export', source: 'mp4-muxer by Vanilagy', url: 'https://github.com/Vanilagy/mp4-muxer', licence: 'MIT' },
  { what: 'Sun, Moon and planet positions', source: 'astronomy-engine by Don Cross', url: 'https://github.com/cosinekitty/astronomy', licence: 'MIT' },
  { what: 'Earth day, night, cloud and relief maps', source: 'NASA Blue Marble Next Generation, Black Marble 2016, NASA cloud composite, GEBCO-derived bathymetry', url: 'https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/', licence: 'Public domain' },
  { what: 'Moon map', source: 'NASA Scientific Visualization Studio, CGI Moon Kit', url: 'https://svs.gsfc.nasa.gov/4720/', licence: 'Public domain' },
  { what: 'Sun, planet and Saturn ring maps', source: 'Solar System Scope textures, largest size offered (some gaps filled artistically)', url: 'https://www.solarsystemscope.com/textures/', licence: 'CC BY 4.0' },
  { what: 'Maps of Io, Europa, Ganymede, Callisto, Iapetus, Triton, Charon and Ceres', source: 'USGS Astrogeology Science Center mosaics from Galileo, Voyager, Cassini, New Horizons and Dawn pictures (NASA/JPL/USGS; Triton by Paul Schenk, Lunar and Planetary Institute; Charon NASA/JHUAPL/SwRI/LPI; Ceres NASA/JPL-Caltech/UCLA/MPS/DLR/IDA)', url: 'https://astrogeology.usgs.gov/search', licence: 'Public domain' },
  { what: 'Map of Titan', source: 'NASA/JPL-Caltech/Space Science Institute (Cassini, 938 nm), via USGS', url: 'https://astrogeology.usgs.gov/search/map/titan_cassini_iss_global_mosaic_4005m', licence: 'Public domain, cite authors' },
  { what: 'Map of Pluto', source: 'NASA/Johns Hopkins University Applied Physics Laboratory/Southwest Research Institute (PIA11707)', url: 'https://science.nasa.gov/photojournal/pluto-color-map/', licence: 'NASA media guidelines' },
  { what: 'Milky Way panorama', source: 'NASA Scientific Visualization Studio, Deep Star Maps 2020', url: 'https://svs.gsfc.nasa.gov/4851/', licence: 'Public domain' },
  { what: 'Spacecraft models: Roman, Hubble, Euclid, TESS, ISS, Pioneer 10 and 11, New Horizons', source: "NASA/JPL-Caltech, NASA's Eyes on the Solar System", url: 'https://eyes.nasa.gov/', licence: 'NASA media guidelines (they cover 3D models); NASA’s Eyes itself states no separate terms' },
  { what: 'Spacecraft models: JWST, Chandra, Voyager 1 and 2', source: 'NASA 3D Resources (Christopher R. Meaney; Brian E. Kumanchik; Michael D. Carbajal)', url: 'https://science.nasa.gov/3d-resources/', licence: 'Public domain, credit NASA' },
  { what: 'Milky Way seen from above', source: "NASA/JPL-Caltech/ESO/R. Hurt, artist's concept (2013)", url: 'https://www.eso.org/public/images/eso1339g/', licence: 'CC BY 4.0' },
  { what: 'Andromeda and Triangulum pictures', source: 'ESA/Hubble, ESO and Digitized Sky Survey 2 (acknowledgment: Davide De Martin)', url: 'https://esahubble.org/images/heic1112f/', licence: 'CC BY 4.0' },
  { what: 'Magellanic Cloud pictures (near-infrared)', source: 'ESO/VISTA VMC Survey', url: 'https://www.eso.org/public/images/eso1914a/', licence: 'CC BY 4.0' },
  { what: 'Cosmic microwave background', source: 'ESA and the Planck Collaboration (2013 map)', url: 'https://sci.esa.int/web/planck/-/52886-cosmic-microwave-background-seen-by-planck-equirectangular-projection', licence: 'CC BY-SA 3.0 IGO' },
  { what: 'Cluster positions and redshifts', source: 'NASA/IPAC Extragalactic Database (NED); Mei et al. 2007 (Virgo), Blakeslee et al. 2009 (Fornax)', url: 'https://ned.ipac.caltech.edu/', licence: 'Public' },
  // One row per all-sky survey, from radio to gamma rays (fetched live from CDS, never stored here).
  ...SURVEY_ORDER.map((k): Credit => {
    const x: Survey = SURVEYS[k];
    return { what: `Sky in ${x.band.toLowerCase()} light: ${x.label}`, source: x.credit, url: x.terms, licence: k === 'dss' ? 'DSS data: CC BY-NC-SA 4.0 (non-commercial); tiles: ODbL 1.0' : 'Tiles: ODbL 1.0 (CDS); data credited as the survey asks' };
  }),
  { what: 'Stars', source: 'HYG database v4.4 (Hipparcos, Yale, Gliese), David Nash', url: 'https://codeberg.org/astronexus/hyg', licence: 'CC BY-SA 4.0' },
  { what: 'Constellation figures', source: 'd3-celestial by Olaf Frohn', url: 'https://github.com/ofrohn/d3-celestial', licence: 'BSD 3-Clause' },
  { what: 'Local Group galaxies', source: 'McConnachie 2012, AJ 144, 4; January 2021 update, Canadian Astronomy Data Centre', url: 'https://www.cadc-ccda.hia-iha.nrc-cnrc.gc.ca/en/community/nearby/', licence: 'Published catalogue, cite' },
  { what: 'Galaxy map', source: '2MASS Redshift Survey, Huchra et al. 2012, ApJS 199, 26 (catalogue v2.4)', url: 'http://tdc-www.harvard.edu/2mrs/', licence: 'Published catalogue, cite' },
  { what: 'Cosmology and the Sun’s motion', source: 'Planck 2018 results I and VI; GRAVITY Collaboration 2021; Reid et al. 2019; Bennett & Bovy 2019; Schönrich, Binney & Dehnen 2010; Konietzka et al. 2024; van der Marel et al. 2012', licence: 'Published values, cited in the source code' },
  { what: 'Frames, time and precession', source: 'IAU 2006/2012/2015 resolutions; IERS Conventions 2010; Vondrák, Capitaine & Wallace 2011; ESA 1997 (Hipparcos) galactic frame', licence: 'Standards' },
];

export interface Caveat { area: string; kind: 'simplified' | 'schematic' | 'approximate' | 'prediction'; note: string }
export const CAVEATS: Caveat[] = [
  { area: 'Earth’s orientation', kind: 'simplified', note: 'No nutation (up to 17″) or polar motion; UT1 is taken equal to UTC. Beyond about ±200,000 years the pole is frozen.' },
  { area: 'Sun, Moon, planets', kind: 'schematic', note: 'Published theory within ±3,000 years; outside that they move on matched circular orbits.' },
  { area: 'Roman’s trajectory', kind: 'prediction', note: 'JPL Horizons trajectory; after the last tracking update it is a prediction, and outside the published span Roman is hidden.' },
  { area: 'Hubble and ISS', kind: 'approximate', note: 'Reliable within about two weeks of the orbit data; a drag-free copy of the orbit is shown out to five years, and nothing beyond.' },
  { area: 'Earth’s look', kind: 'simplified', note: 'Single-scattering atmosphere, one static cloud map, no eclipses or shadows between bodies. Other planets are drawn as spheres.' },
  { area: 'Spacecraft models', kind: 'simplified', note: 'Real NASA and ESA models at true size. Roman, Webb and Hubble turn to the direction the archive records while an exposure is under way and hold it for up to six hours after; the turn between targets is not shown, and the roll about the line of sight is not recorded, so one side is simply kept toward the Sun. The other spacecraft just face the Sun. Which end of each model is the telescope\u2019s opening is my reading of the file.' },
  { area: 'Field of regard', kind: 'simplified', note: 'Only the Sun-angle limits are drawn (Roman 54°–126°, JWST 85°–135°). Roll limits, Earth and Moon avoidance and scheduling are not.' },
  { area: 'Image placement', kind: 'simplified', note: 'Each image is placed by the astrometry published in its own file (gnomonic projection), checked against the archive’s detector outlines to about 100 pixels.' },
  { area: 'Webb and Hubble images', kind: 'simplified', note: 'Shown at the full published resolution, re-encoded as JPEG tiles (the source page has the original file). Webb is placed from whole observing days, not exact times. Hubble’s place on its orbit when a picture was taken is not reconstructed, and its exposure dates are not listed. ESA marks three Hubble positions (Orion, Whirlpool, Sombrero) as good to about 5 arcseconds.' },
  { area: 'Beta Carinae', kind: 'approximate', note: 'Released as a video with no astrometry or date: a marker at the star’s catalogue position only.' },
  { area: 'Camera fields of view', kind: 'simplified', note: 'Detector shapes, sizes and gaps come from STScI’s aperture files (Roman’s layout is checked against the archive’s outlines of a real exposure). The roll is illustrative, and one telescope’s cameras are drawn around one centre. Roman’s detectors add up to 0.268 square degrees here against the published 0.281, which uses the nominal pixel size.' },
  { area: 'Comparing two images', kind: 'simplified', note: 'Each picture sits where its own published astrometry puts it, so a pair can be offset by a few arcseconds. Colours stand for different filters in each picture.' },
  { area: 'Ground view', kind: 'simplified', note: 'No horizon, refraction, daylight or weather; altitude and rise and set times are geometric.' },
  { area: 'Moons and dwarf planets', kind: 'simplified', note: 'Surfaces are real spacecraft maps; ground no spacecraft has photographed is black (Triton\u2019s north, the far south of Pluto and Charon, the poles of Europa, Ganymede and Callisto), and five maps are black and white because no colour map exists. Titan shows its surface in infrared, not the orange haze the eye would see. Each moon, and Pluto and Charon, is drawn with one face always to its partner and its pole square to its orbit (within 1\u00b0 of the published poles); the real slight rocking is left out. Eris, Makemake and Haumea are dots: no spacecraft has visited them. No orbit lines. Titan, Iapetus, Triton, Charon and Pluto\u2019s own wobble are tabled for 2020 to 2035 only; outside that the moons are hidden and Pluto sits at the centre of mass it shares with Charon (up to about 2,100 km off). Jupiter\u2019s moons differ from JPL\u2019s positions by a few hundred km.' },
  { area: 'Tours', kind: 'simplified', note: 'Distances, dates and counts in tour text are worked out from the data on screen at that moment; a sentence whose data has not loaded is left out. Tours run the clock far faster than real time (the rate is shown on the tour card) and hide everything a step is not about. \u201cA day in Roman\u2019s orbit\u201d follows the day with the most pointings in the public log, which is a calibration day.' },
  { area: 'Deep-space probes', kind: 'prediction', note: 'Real NASA models at true size on JPL Horizons trajectories; the two Voyagers share one model and the two Pioneers another. They are lit as if sunlight were as strong as at Earth, the dish is kept on Earth, and they do not spin. The Voyagers\u2019 positions after 1992 and the Pioneers\u2019 after contact was lost are predictions from old tracking, and Horizons calls the Voyagers\u2019 early paths rough reconstructions.' },
  { area: 'Comets and asteroids', kind: 'simplified', note: 'Fifteen bodies, each a point on a Sun-only orbit from JPL Horizons orbital elements, using the nearest of 76 sets two years apart from 1950 to 2100. A year from a set the position was within 0.4% of the distance from the Sun at every date checked; before 1950 and after 2100 it drifts further. No shapes, glows or tails are drawn. Apophis switches orbit on the day of its 2029 pass by Earth, so its distance from Earth near the pass can be wrong by tens of thousands of km.' },
  { area: 'Stars with planets', kind: 'simplified', note: 'A ring marks each star with a confirmed planet in NASA\u2019s Exoplanet Archive. The planets are not drawn. Stars with no measured distance are left out, and the rings crowd where telescopes have searched, not where planets are commonest.' },
  { area: 'Orbit lines of moons', kind: 'simplified', note: 'One trip round the planet, centred on the date shown, from the same table or theory that places the moon; drawn only while that planet or one of its moons is in focus. The orbit line of a comet or asteroid is the single Sun-only orbit in use, not its real path over many trips.' },
  { area: 'Survey regions', kind: 'approximate', note: 'Simulated plans binned to half-degree cells, not executed observations. On the sky map a cell brightens once any real Roman pointing lies within 0.45\u00b0 of it, whatever programme or filter that exposure was.' },
  { area: 'Pointing history', kind: 'approximate', note: 'Built from the public archive on the date shown on each telescope\u2019s card. Exposures within 0.1\u00b0 (Roman) or 0.2\u00b0 (Webb, Hubble) of each other count as one pointing at their mean position. The archive lists exposures that produced data; time spent slewing, guiding or idle appears as a gap. Hubble\u2019s position along its orbit is only reliable near the date of its orbit data, so for older dates the direction is right and the place it was looked from is not.' },
  { area: 'Targets in 3D', kind: 'simplified', note: 'Flat pictures at one literature distance each; real scenes have depth. Abell 3128’s distance is derived from its redshift.' },
  { area: 'Milky Way from outside', kind: 'schematic', note: 'An artist\u2019s concept (R. Hurt) laid in the galactic plane and stretched 4% so the Sun sits at its measured distance. It does not rotate.' },
  { area: 'Survey sky', kind: 'approximate', note: 'Fetched live from CDS. In visible light: about 1 arcsecond of detail, ten times coarser than Roman, with plate seams and burnt-out bright stars. Other wavelengths are far coarser (from a few arcseconds to about a degree), their colours are chosen by the map makers and stand for wavelengths no eye sees, and each map is stretched in brightness its own way, so brightness cannot be compared between them.' },
  { area: 'Local Group pictures', kind: 'simplified', note: 'Andromeda, Triangulum and the Magellanic Clouds are photographs on flat cards facing the Sun, so they look right only from our side. The Clouds are shown in near-infrared.' },
  { area: 'Microwave background', kind: 'simplified', note: 'Painted on the edge of the observable universe; it really comes from just inside that edge. Colours show temperature differences of a few parts in 100,000.' },
  { area: 'Cluster labels', kind: 'approximate', note: 'Placed by redshift like the galaxy map (Virgo and Fornax by measured distance).' },
  { area: 'Sun’s galactic orbit', kind: 'simplified', note: 'A circle at constant speed with a sine-wave bob. Nearby stars and the sky panorama travel with the Sun and are not redrawn.' },
  { area: 'Light-travel times', kind: 'approximate', note: 'Beyond a megaparsec the age of the light depends on the cosmology: flat ΛCDM with Planck 2018 values (H₀ 67.4 km/s/Mpc, Ωm 0.315), radiation left out. "Light crosses the bar" ignores the expansion of space. Where Earth sees a planet is for Earth’s centre and leaves out aberration (about 20 arcseconds).' },
  { area: 'Saved pictures and videos', kind: 'approximate', note: 'The credit strip lists sources by rule (the images in the field of view, the sky background, the star catalogue, and the maps for the current zoom level), not by inspecting the picture. Name labels are drawn in; panels and the compare handle are not. Video format depends on the browser (MP4 or WebM); the full-screen image viewer is not captured.' },
  { area: 'Galaxy map', kind: 'approximate', note: 'Distances from redshift: clusters are stretched along the line of sight, the strip behind the Milky Way is empty, and faint galaxies are missing at large distances.' },
  { area: 'Expansion and the Local Group', kind: 'schematic', note: 'The whole map is scaled by the standard expansion history; nothing forms or clusters. Andromeda approaches in a straight line at today’s speed.' },
];

export const SHORTCUTS: [string, string][] = [
  ['1 – 6', 'Jump to a scale tier'],
  ['Space', 'Play or pause'],
  ['R', 'Reverse time'],
  ['[  ]', 'Slower, faster'],
  ['N', 'Jump to now'],
  ['/', 'Search'],
  ['M', 'All-sky map'],
  ['T', 'Start or end the Powers of ten tour'],
  ['←  →', 'Previous or next tour step'],
  ['Double-click an image', 'In space, on its label or on its thumbnail: stay where you are, turn to it and zoom in; scroll to zoom, Esc to go back'],
  ['0', 'Reset view: back to the opening view of Earth'],
  ['Arrow keys', 'Turn the view (the keyboard form of dragging)'],
  ['+ and −', 'Zoom in and out'],
  ['V', 'Selected image: explore the full image flat'],
  ['F', 'Selected image: view from Roman'],
  ['G', 'Back to the outside (god) view'],
  ['C', 'Clear view: hide the panels and guide lines'],
  ['P', 'Save a picture of the view with its credits (Shift+P records a video with the Capture menu\u2019s settings, or stops a recording)'],
  ['W', 'Sky in the next wavelength, radio to gamma rays (Shift+W goes back)'],
  ['L', 'Show or hide labels'],
  ['?', 'This panel'],
  ['Esc', 'Close a panel, end a tour, leave the look-out view, clear the selection'],
  ['Drag', 'Orbit the focus, or pan the sky in a look-out view'],
  ['Scroll', 'Zoom (changes the field of view in a look-out view)'],
  ['Click a label', 'Focus that object or select that image'],
];
