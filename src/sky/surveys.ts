/**
 * The whole sky at different wavelengths: all-sky surveys available as HiPS tiles from CDS, Strasbourg.
 *
 * Address, sky frame, deepest level, tile size and tile format of every entry were read from the
 * survey's own `properties` file on 2026-12-10 (tests/fixtures/hips-properties.json keeps what was
 * read, and a test holds this table to it). Credits are the ones those files give.
 *
 * Listed from the longest wavelength to the shortest, which is the order the interface shows them in.
 */
export interface Survey {
  /** Short name of the part of the spectrum, for the strip of buttons. */
  band: string;
  /** The survey's name. */
  label: string;
  /** Wavelength, frequency or energy observed, in words. */
  range: string;
  url: string;
  ext: 'jpg' | 'png';
  /** Frame the tiles are laid out in. Galactic-frame tiles are turned into place when drawn. */
  frame: 'equatorial' | 'galactic';
  maxOrder: number;
  tileWidth: number;
  gain: number;
  /**
   * Whether it replaces the whole background at every field of view. Visible light does not: the wide
   * view keeps the Milky Way panorama and this survey only fills in detail when zoomed in.
   */
  wholeSky: boolean;
  /** Whether the survey shows starlight itself, so the catalogue's star dots are dimmed over it. */
  stars: boolean;
  /** Finest detail in the survey, in words. */
  detail: string;
  /** What is glowing, and why. */
  caption: string;
  /** Anything missing or misleading in the picture. */
  caveat?: string;
  credit: string;
  /** Where the survey's own terms or home page are, as its properties file gives it. */
  terms: string;
}

const CDS = 'https://alasky.cds.unistra.fr';

export const SURVEYS = {
  haslam: {
    band: 'Radio', label: 'Haslam 408 MHz', range: '73 cm radio waves (408 MHz)',
    url: `${CDS}/Haslam408_2014`, ext: 'jpg', frame: 'galactic', maxOrder: 3, tileWidth: 256, gain: 1, wholeSky: true, stars: false,
    detail: 'about 1°',
    caption: 'Electrons moving at nearly the speed of light spiral around the Galaxy’s magnetic field and give off radio waves. The great arcs rising from the plane are the shells of old supernova explosions near the Sun.',
    caveat: 'Bright point sources were removed from this version of the map.',
    credit: 'Haslam et al. 1982, reprocessed by Remazeilles et al. 2015; from NASA LAMBDA; tiled by CDS',
    terms: 'http://lambda.gsfc.nasa.gov/product/foreground/2014_haslam_408_info.cfm',
  },
  planck: {
    band: 'Microwave', label: 'Planck 30–70 GHz', range: '4 to 10 mm microwaves (30, 44 and 70 GHz)',
    url: `${CDS}/PLANCK/R2/LFI_Color_30_44_70`, ext: 'jpg', frame: 'galactic', maxOrder: 3, tileWidth: 128, gain: 1, wholeSky: true, stars: false,
    detail: 'about 0.5°',
    caption: 'Away from the Milky Way, the faint mottling is the afterglow of the Big Bang, light released when the universe was about 380,000 years old. The bright band is our own Galaxy’s hot gas and fast electrons in front of it.',
    credit: 'ESA and the Planck Collaboration, Planck Legacy Archive; tiled by CDS',
    terms: 'http://pla.esac.esa.int/pla',
  },
  iris: {
    band: 'Far-infrared', label: 'IRAS (IRIS)', range: '12 to 100 µm infrared',
    url: `${CDS}/IRISColor`, ext: 'jpg', frame: 'galactic', maxOrder: 3, tileWidth: 256, gain: 1, wholeSky: true, stars: false,
    detail: 'about 4′',
    caption: 'Cold dust between the stars, warmed a few tens of degrees above absolute zero by starlight, glows in the far-infrared. The wisps far from the plane are thin dust clouds close to the Sun.',
    caveat: 'Two narrow strips of sky that IRAS never scanned are filled in from another survey.',
    credit: 'IRAS, reprocessed as IRIS by Miville-Deschênes & Lagache 2005; NASA/IPAC Infrared Science Archive; tiled by CDS',
    terms: 'http://irsa.ipac.caltech.edu/data/IRIS/',
  },
  wise: {
    band: 'Mid-infrared', label: 'AllWISE', range: '3.4, 4.6 and 22 µm infrared',
    url: `${CDS}/AllWISE/RGB-W4-W2-W1`, ext: 'jpg', frame: 'equatorial', maxOrder: 8, tileWidth: 512, gain: 1, wholeSky: true, stars: true,
    detail: '6″ to 12″',
    caption: 'Blue and green are stars, seen through dust that hides them in visible light. Red is warm dust heated by young stars, which picks out the places where stars are forming.',
    credit: 'Wide-field Infrared Survey Explorer – UCLA, JPL/Caltech, NASA (IPAC); tiled by CDS',
    terms: 'http://wise2.ipac.caltech.edu/docs/release/allsky/',
  },
  twomass: {
    band: 'Near-infrared', label: '2MASS', range: '1.2 to 2.2 µm infrared (J, H, K)',
    url: `${CDS}/2MASS/Color`, ext: 'jpg', frame: 'equatorial', maxOrder: 9, tileWidth: 512, gain: 1, wholeSky: true, stars: true,
    detail: 'about 2″',
    caption: 'Starlight just beyond red. Dust blocks far less of it than visible light, so the crowded centre of the Galaxy shows through. This is the kind of light Roman sees.',
    credit: 'Two Micron All Sky Survey – University of Massachusetts and IPAC/Caltech, NASA/NSF; tiled by CDS',
    terms: 'http://www.ipac.caltech.edu/2mass/',
  },
  dss: {
    band: 'Visible', label: 'Digitized Sky Survey', range: '0.4 to 0.7 µm visible light',
    url: `${CDS}/DSS/DSSColor`, ext: 'jpg', frame: 'equatorial', maxOrder: 9, tileWidth: 512, gain: 1, wholeSky: false, stars: true,
    detail: 'about 1″',
    caption: 'The sky as eyes and photographic plates see it: stars, and the dark lanes where dust blocks their light. The wide view is NASA’s Milky Way panorama; zooming in fills in photographic plates from Palomar and Siding Spring.',
    credit: 'Digitized Sky Survey – STScI/NASA; coloured and tiled by CDS',
    terms: 'http://archive.stsci.edu/dss/copyright.html',
  },
  halpha: {
    band: 'Hydrogen', label: 'H-alpha composite', range: '656 nm, the red light of hydrogen',
    url: `${CDS}/FinkbeinerHalpha`, ext: 'jpg', frame: 'galactic', maxOrder: 3, tileWidth: 128, gain: 1, wholeSky: true, stars: false,
    detail: '6′ to 1°',
    caption: 'One exact shade of red, given off by hydrogen gas when hot young stars strip its electrons and they fall back. It traces the gas clouds that stars are forming from and lighting up.',
    caveat: 'Stitched from three surveys of different sharpness, so detail changes across the sky.',
    credit: 'Finkbeiner 2003, from the WHAM, VTSS and SHASSA surveys; tiled by CDS',
    terms: 'https://ui.adsabs.harvard.edu/abs/2003ApJS..146..407F',
  },
  galex: {
    band: 'Ultraviolet', label: 'GALEX', range: '135 to 283 nm ultraviolet',
    url: `${CDS}/GALEX/GALEXGR6_7_color`, ext: 'png', frame: 'equatorial', maxOrder: 9, tileWidth: 512, gain: 1, wholeSky: true, stars: true,
    detail: 'about 5″',
    caption: 'The hottest stars: massive young ones and the bared cores of dying ones. Galaxies that are forming stars stand out; old, quiet ones fade.',
    caveat: 'Covers 79% of the sky, in separate round fields: the Milky Way’s plane and the brightest stars are missing because they would have damaged the detectors, and from far out the map looks patchy. Zoom in to a few degrees to see it properly.',
    credit: 'Galaxy Evolution Explorer – NASA, Caltech; STScI (Bianchi et al. 2017); tiled by CDS',
    terms: 'https://www.stsci.edu/copyright',
  },
  rass: {
    band: 'X-ray', label: 'ROSAT all-sky survey', range: '0.1 to 2.4 keV X-rays',
    url: `${CDS}/RASS`, ext: 'jpg', frame: 'equatorial', maxOrder: 4, tileWidth: 512, gain: 1, wholeSky: true, stars: false,
    detail: 'about 1′',
    caption: 'Gas at millions of degrees: bubbles blown by supernovae around the Sun, the remains of exploded stars, and matter falling onto neutron stars and black holes.',
    caveat: 'The stripes follow the way the satellite scanned the sky in 1990 and 1991; they are not real.',
    credit: 'ROSAT – Max Planck Institute for Extraterrestrial Physics (Voges et al. 1999), via NASA/HEASARC; tiled by CDS',
    terms: 'http://www.mpe.mpg.de/xray/home.php',
  },
  fermi: {
    band: 'Gamma-ray', label: 'Fermi', range: '0.3 to 300 GeV gamma rays',
    url: `${CDS}/Fermi/Color`, ext: 'jpg', frame: 'equatorial', maxOrder: 3, tileWidth: 512, gain: 1, wholeSky: true, stars: false,
    detail: 'about 1°',
    caption: 'The most energetic light there is. The band is cosmic rays striking the Galaxy’s gas; the points are pulsars and, far beyond the Milky Way, jets from giant black holes.',
    credit: 'Fermi Large Area Telescope – NASA/DOE and the Fermi LAT Collaboration, via SkyView/HEASARC; tiled by CDS',
    terms: 'http://skyview.gsfc.nasa.gov/current/cgi/survey.pl',
  },
} satisfies Record<string, Survey>;
export type SurveyId = keyof typeof SURVEYS;
/** Survey ids from radio to gamma rays. */
export const SURVEY_ORDER = Object.keys(SURVEYS) as SurveyId[];
export const DEFAULT_SURVEY: SurveyId = 'dss';

/** The next survey along the spectrum (or the previous one), wrapping round at the ends. */
export function nextSurvey(id: SurveyId, step: 1 | -1 = 1): SurveyId {
  const i = SURVEY_ORDER.indexOf(id);
  return SURVEY_ORDER[(i + step + SURVEY_ORDER.length) % SURVEY_ORDER.length];
}
