/**
 * Sizes for the line-up that the rest of the site does not already hold. Every figure was read in the
 * paper or page named beside it on 2026-12-16 (the abstract or the paper's text), unless the note says
 * otherwise. Radii of giant stars are not settled numbers: the stars swell and shrink, their edges are
 * not sharp, and the size in kilometres depends on a distance that is itself uncertain. So the largest
 * carry a range.
 */
export interface StarSize {
  id: string;
  label: string;
  /** Radius in Suns: the paper's value. */
  radiusSuns: number;
  /** Smallest and largest radius the source's own error allows (or that published values span), in Suns. */
  rangeSuns?: [number, number];
  /** Surface temperature, K, from the same paper. */
  teffK: number;
  source: string;
}

export const STARS: StarSize[] = [
  // VLTI/PIONIER angular diameter 1.154 ± 0.026 mas with the parallax: 0.162 ± 0.004.
  { id: 'proxima', label: 'Proxima Centauri', radiusSuns: 0.162, teffK: 2833, source: 'Anugu and others 2026 (arXiv:2610.33373), measured by interferometry' },
  // Angular diameter 6.041 ± 0.017 mas (SUSI and VLTI) with the parallax: 1.7144 ± 0.0090.
  { id: 'sirius', label: 'Sirius', radiusSuns: 1.7144, teffK: 9845, source: 'Bond and others 2017 (ApJ 840, 70), measured by interferometry' },
  // NPOI angular diameter 8.060 ± 0.007 mas with the Hipparcos parallax: 8.97 ± 0.03.
  { id: 'pollux', label: 'Pollux', radiusSuns: 8.97, teffK: 4796, source: 'Baines and others 2025 (AJ 169, 293), measured by interferometry' },
  // 25.4 ± 0.2.
  { id: 'arcturus', label: 'Arcturus', radiusSuns: 25.4, teffK: 4286, source: 'Ramírez and Allende Prieto 2011 (ApJ 743, 135)' },
  // 45.1 ± 0.1 from the interferometric diameter; the same paper's evolutionary tracks give 36.7 ± 2.5.
  { id: 'aldebaran', label: 'Aldebaran', radiusSuns: 45.1, teffK: 4055, source: 'Hatzes and others 2015 (A&A 580, A31), from an interferometric diameter' },
  // NPOI angular diameter 2.606 ± 0.009 mas with the Hipparcos parallax: 74.1 +6.1 −7.3.
  { id: 'rigel', label: 'Rigel', radiusSuns: 74.1, rangeSuns: [66.8, 80.2], teffK: 10556, source: 'Baines and others 2018 (AJ 155, 16), measured by interferometry' },
  // VLTI/AMBER angular diameter 37.38 ± 0.06 mas; the paper gives 680 with no error. The range here is ours, from the
  // parallax it used (5.89 ± 1.00 mas, about 17 per cent either way).
  { id: 'antares', label: 'Antares', radiusSuns: 680, rangeSuns: [565, 795], teffK: 3660, source: 'Ohnaka and others 2013 (A&A 555, A24); the range is from the error of its distance' },
  // 764 +116 −62 at 168 +27 −15 pc. Other papers give from about 640 to about 890 (those two were read on Wikipedia's
  // summary, not in the papers). The temperature is a round figure inside the published 3,250 to 3,800 K.
  { id: 'betelgeuse', label: 'Betelgeuse', radiusSuns: 764, rangeSuns: [702, 880], teffK: 3600, source: 'Joyce and others 2020 (ApJ 902, 63)' },
  // VLTI/AMBER diameter 11.3 ± 0.3 mas with a distance from radio parallax: 1,420 ± 120. The largest star here whose
  // width and distance were both measured directly.
  { id: 'vycma', label: 'VY Canis Majoris', radiusSuns: 1420, rangeSuns: [1300, 1540], teffK: 3490, source: 'Wittkowski and others 2012 (A&A 540, L12), measured by interferometry' },
  // VLTI/AMBER diameter 5.48 ± 0.10 mas at an assumed 2,900 ± 317 pc: 1,708 ± 192. Nearer distances from Gaia bring
  // it down to roughly 750 to 900 (read on Wikipedia's summary of Healy and others 2024 and Messineo and Brown 2019).
  { id: 'uysct', label: 'UY Scuti', radiusSuns: 1708, rangeSuns: [755, 1900], teffK: 3365, source: 'Arroyo-Torres and others 2013 (A&A 554, A76); far smaller if it is nearer, as Gaia suggests' },
];

/**
 * Small bodies the site shows as points. Widths are mean diameters from JPL's Small-Body Database (read
 * 2026-12-16), which names the paper each came from. `rough` marks a body that is far from round.
 */
export const SMALL: { id: string; label: string; widthKm: number; colour: string; rough?: boolean; source: string }[] = [
  { id: 'bennu', label: 'Bennu', widthKm: 0.48444, colour: '#8d8a84', rough: true, source: 'JPL Small-Body Database (Daly and others 2020): mean diameter' },
  { id: 'chury', label: 'Comet 67P', widthKm: 3.4, colour: '#8a8580', rough: true, source: 'JPL Small-Body Database (Sierks and others 2015): mean diameter; it is 4.3 km at its longest' },
  { id: 'halley', label: 'Halley’s Comet', widthKm: 11, colour: '#8a8580', rough: true, source: 'JPL Small-Body Database (Lamy and others 2004): mean diameter of the nucleus; it is about 15 by 8 km' },
  { id: 'eros', label: 'Eros', widthKm: 16.84, colour: '#b0a48f', rough: true, source: 'JPL Small-Body Database (Yeomans and others 2000): diameter of a ball of the same volume; it is 34 km long' },
  { id: 'vesta', label: 'Vesta', widthKm: 522.77, colour: '#c2b8a3', rough: true, source: 'JPL Small-Body Database (Park and others 2025): mean diameter; it is 569 by 554 by 453 km' },
  { id: 'makemake', label: 'Makemake', widthKm: 1430, colour: '#d6a38a', source: 'Brown 2013 (ApJ 767, L7): 1,434 by 1,420 km, from a star passing behind it' },
];
