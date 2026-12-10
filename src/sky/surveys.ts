/** All-sky surveys available as HiPS tiles (properties files read 2026-12-10). */
export interface Survey { label: string; band: string; url: string; ext: string; maxOrder: number; tileWidth: number; gain: number; credit: string }
export const SURVEYS = {
  dss: {
    label: 'DSS2 colour', band: 'visible light', url: 'https://alasky.cds.unistra.fr/DSS/DSSColor', ext: 'jpg', maxOrder: 9, tileWidth: 512, gain: 1,
    credit: 'Digitized Sky Survey – STScI/NASA; coloured and tiled by CDS',
  },
  twomass: {
    label: '2MASS colour', band: 'near-infrared (J, H, K)', url: 'https://alasky.cds.unistra.fr/2MASS/Color', ext: 'jpg', maxOrder: 9, tileWidth: 512, gain: 1,
    credit: 'Two Micron All Sky Survey – University of Massachusetts and IPAC/Caltech, NASA/NSF; tiled by CDS',
  },
} satisfies Record<string, Survey>;
export type SurveyId = keyof typeof SURVEYS;
