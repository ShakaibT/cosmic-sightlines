/**
 * Info-card content for each telescope. Every figure was read from the cited primary-source page on
 * 2026-12-10; where two primary sources disagree, both are given. Figures that could not be found on
 * a primary page are left out rather than filled in from memory.
 */
export interface TelescopeInfo {
  name: string;
  what: string;
  facts: [string, string][];
  /** How the position shown in the app is obtained. */
  position: string;
  sources: string[];
}

const SN = 'https://science.nasa.gov';
const HORIZONS = 'https://ssd.jpl.nasa.gov/horizons/';

export const TELESCOPE_INFO: Record<string, TelescopeInfo> = {
  roman: {
    name: 'Nancy Grace Roman Space Telescope',
    what: 'Wide-field infrared survey telescope studying dark energy, dark matter and exoplanets.',
    facts: [
      ['Launched', '30 Aug 2026, Falcon Heavy'],
      ['Mirror', '2.4 m'],
      ['Wide Field Instrument', '0.281 sq deg, 0.5–2.3 µm, 18 detectors of 4096 × 4096 px, 0.11″/px'],
      ['Orbit', 'Quasi-halo around Sun–Earth L2'],
      ['Pointing', '54°–126° from the Sun'],
      ['Run by', 'NASA Goddard, with JPL, Caltech/IPAC and STScI'],
    ],
    position: 'JPL Horizons object −211 (tracking, then prediction).',
    sources: [
      'https://www.nasa.gov/news-release/nasas-dark-universe-seeking-nancy-grace-roman-space-telescope-launches/',
      `${SN}/mission/roman-space-telescope/frequently-asked-questions/`,
      'https://roman-docs.stsci.edu/roman-instruments-home/wfi-imaging-mode-user-guide/introduction-to-the-wfi/wfi-quick-reference',
      HORIZONS,
    ],
  },
  jwst: {
    name: 'James Webb Space Telescope',
    what: 'Large infrared observatory for the early universe, galaxies, stars and planets.',
    facts: [
      ['Launched', '25 Dec 2021, Ariane 5'],
      ['Mirror', 'About 6.5 m, segmented'],
      ['Wavelengths', '0.6–28.5 µm'],
      ['Orbit', 'Around Sun–Earth L2, about 1.5 million km from Earth'],
      ['Pointing', '85°–135° from the Sun (about 39% of the sky on any day)'],
      ['Run by', 'NASA, ESA and CSA'],
    ],
    position: 'JPL Horizons object −170.',
    sources: [`${SN}/mission/webb/`, `${SN}/mission/webb/fact-sheet/`, 'https://jwst-docs.stsci.edu/jwst-observatory-characteristics/jwst-target-viewing-constraints/jwst-field-of-regard-for', HORIZONS],
  },
  euclid: {
    name: 'Euclid',
    what: 'Maps the shapes and distances of galaxies over more than a third of the sky to study dark matter and dark energy.',
    facts: [
      ['Launched', '1 Jul 2023'],
      ['Mirror', '1.2 m'],
      ['Visible camera (VIS)', '550–900 nm, 0.787° × 0.709°'],
      ['Infrared instrument (NISP)', '920–2000 nm, 0.763° × 0.722°'],
      ['Orbit', 'Around Sun–Earth L2, 1.5 million km from Earth'],
      ['Run by', 'ESA'],
    ],
    position: 'JPL Horizons object −680.',
    sources: ['https://www.esa.int/missions/about-us/directorates/science/euclid', 'https://sci.esa.int/web/euclid/-/payload-module', 'https://sci.esa.int/web/euclid/-/euclid-vis-instrument', 'https://sci.esa.int/web/euclid/-/euclid-nisp-instrument', HORIZONS],
  },
  hubble: {
    name: 'Hubble Space Telescope',
    what: 'Ultraviolet, visible and near-infrared observatory in low Earth orbit. Earth hides a large part of its sky on every orbit.',
    facts: [
      ['Launched', '24 Apr 1990'],
      ['Mirror', '2.4 m'],
      ['Wavelengths', '115–2500 nm'],
      ['Orbit', 'About 483 km up, 95 minutes (NASA); 500 km, 96 minutes, 28.5° inclination (STScI primer)'],
      ['Sun avoidance', 'Target must be more than 62.5° from the Sun (Cycle 34 primer)'],
      ['Never-blocked zone', 'Within less than 24° of the orbit poles'],
    ],
    position: 'CelesTrak element set 20580, propagated with SGP4.',
    sources: [
      `${SN}/mission/hubble/`, `${SN}/mission/hubble/overview/hubble-by-the-numbers/`, `${SN}/mission/hubble/overview/about-hubble/`,
      'https://hst-docs.stsci.edu/hsp/the-hubble-space-telescope-primer-for-cycle-34/hst-primer-orbital-constraints',
      'https://hst-docs.stsci.edu/hsp/the-hubble-space-telescope-primer-for-cycle-34/hst-primer-pointing-orientation-and-roll-constraints',
      'https://celestrak.org/',
    ],
  },
  iss: {
    name: 'International Space Station',
    what: 'Not a telescope: a familiar low-Earth-orbit reference for judging Hubble’s orbit and scale.',
    facts: [
      ['Assembly began', '1998; occupied since November 2000'],
      ['Orbit', '370–460 km up, 51.6° inclination, about 90 minutes'],
      ['Run by', 'NASA, Roscosmos, ESA, JAXA and CSA'],
    ],
    position: 'CelesTrak element set 25544, propagated with SGP4.',
    sources: ['https://www.nasa.gov/reference/international-space-station/', 'https://www.nasa.gov/international-space-station/space-station-facts-and-figures/', 'https://celestrak.org/'],
  },
  gaia: {
    name: 'Gaia (retired)',
    what: 'Measured positions, distances and motions of about two billion stars from L2. Now switched off and drifting round the Sun.',
    facts: [
      ['Launched', '19 Dec 2013'],
      ['Science ended', '15 Jan 2025'],
      ['Switched off', '27 Mar 2025'],
      ['Orbit now', 'Retirement orbit round the Sun, designed to stay at least 10 million km from Earth for a century'],
      ['Run by', 'ESA'],
    ],
    position: 'JPL Horizons object −139479 (prediction; the spacecraft is no longer tracked).',
    sources: ['https://www.esa.int/Science_Exploration/Space_Science/Gaia/Last_starlight_for_ground-breaking_Gaia', 'https://www.esa.int/Science_Exploration/Space_Science/Gaia/Farewell_Gaia!_Spacecraft_operations_come_to_an_end', HORIZONS],
  },
  tess: {
    name: 'Transiting Exoplanet Survey Satellite',
    what: 'Watches wide strips of sky for the dips in starlight caused by planets crossing their stars.',
    facts: [
      ['Launched', 'April 2018 (18 Apr per NASA; 20 Apr per MIT)'],
      ['Cameras', 'Four, each 24° × 24°; 24° × 96° together; 600–1000 nm'],
      ['Aperture', '10.5 cm entrance pupil per camera'],
      ['Orbit', '13.7 days, in 2:1 resonance with the Moon'],
      ['Run by', 'MIT for NASA'],
    ],
    position: 'JPL Horizons object −95.',
    sources: ['https://tess.mit.edu/science/', 'https://heasarc.gsfc.nasa.gov/docs/tess/telescope_information.html', `${SN}/mission/tess`, HORIZONS],
  },
  chandra: {
    name: 'Chandra X-ray Observatory',
    what: 'X-ray telescope on a long elliptical orbit that carries it far above Earth’s radiation belts.',
    facts: [
      ['Launched', '23 Jul 1999, Space Shuttle'],
      ['Mirror', '1.2 m outer diameter (nested X-ray mirrors)'],
      ['Energies', '0.09–10 keV'],
      ['Orbit', 'About 64 h 18 min; 16,000 km to 133,000 km (tracking page; the specifications page lists 10,000 × 140,161 km)'],
      ['Run by', 'Smithsonian Astrophysical Observatory for NASA'],
    ],
    position: 'JPL Horizons object −151.',
    sources: ['https://chandra.harvard.edu/about/specs.html', 'https://chandra.harvard.edu/about/tracking.html', HORIZONS],
  },
  rubin: {
    name: 'Vera C. Rubin Observatory',
    what: 'Images the whole southern sky every few nights for the ten-year Legacy Survey of Space and Time.',
    facts: [
      ['Mirror', '8.4 m'],
      ['Field of view', '3.5° across (9.6 sq deg)'],
      ['Filters', 'u, g, r, i, z, y'],
      ['Site', 'Cerro Pachón, Chile, 2647 m'],
      ['First Look', '23 Jun 2025'],
      ['Survey start', 'Mid-2026 (June per one Rubin page, July per another)'],
      ['Run by', 'NSF NOIRLab and SLAC'],
    ],
    position: 'Fixed to Earth at its surveyed latitude, longitude and height.',
    sources: ['https://rubinobservatory.org/for-scientists/rubin-101/key-numbers', 'https://rubinobservatory.org/about', 'https://rubinobservatory.org/explore/how-rubin-works/lsst'],
  },
  keck: {
    name: 'W. M. Keck Observatory',
    what: 'Twin optical and infrared telescopes on Maunakea, each with a mirror of 36 hexagonal segments.',
    facts: [
      ['Mirrors', 'Two of 10 m'],
      ['Wavelengths', '0.3–5 µm'],
      ['First light', 'Keck I, 24 Nov 1990'],
      ['Site', 'Maunakea, Hawaiʻi'],
      ['Run by', 'Caltech, University of California and NASA'],
    ],
    position: 'Fixed to Earth at Keck I’s surveyed position.',
    sources: ['https://keckobservatory.org/impossible-telescope/', 'https://keckobservatory.org/about/telescopes-instrumentation/'],
  },
  vlt: {
    name: 'ESO Very Large Telescope',
    what: 'Four large telescopes that work alone or combined as an interferometer.',
    facts: [
      ['Mirrors', 'Four of 8.2 m, plus four movable 1.8 m'],
      ['Wavelengths', '300 nm to 24 µm'],
      ['First light', 'UT1, 25 May 1998'],
      ['Site', 'Cerro Paranal, Chile, 2635 m'],
      ['Run by', 'ESO'],
    ],
    position: 'Fixed to Earth at UT1’s position.',
    sources: ['https://www.eso.org/public/teles-instr/paranal-observatory/vlt/'],
  },
  alma: {
    name: 'Atacama Large Millimeter/submillimeter Array',
    what: 'Radio dishes spread over a high desert plateau, combined to image cold gas and dust.',
    facts: [
      ['Antennas', '66 (54 of 12 m, 12 of 7 m)'],
      ['Wavelengths', '0.32–3.6 mm'],
      ['Baselines', '150 m to 16 km'],
      ['First light', '30 Sep 2011'],
      ['Site', 'Chajnantor plateau, Chile, about 5000 m'],
      ['Run by', 'ESO, NSF and NINS (Japan), with Chile'],
    ],
    position: 'Fixed to Earth at a surveyed point on the site (not the array centre).',
    sources: ['https://www.eso.org/public/teles-instr/alma/'],
  },
};
