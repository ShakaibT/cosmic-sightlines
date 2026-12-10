/**
 * Named clusters and superclusters for labelling the galaxy map.
 * Positions and heliocentric redshifts: NASA/IPAC Extragalactic Database (NED) object lookup,
 * fetched 2026-12-10. Distances: measured where a redshift-independent value exists (Virgo: Mei et
 * al. 2007, 16.5 Mpc; Fornax: Blakeslee et al. 2009, 20.0 Mpc); otherwise the redshift, moved to
 * the microwave-background frame, divided by the Hubble constant, exactly as the galaxy map itself
 * is built, so a label sits on its own galaxies.
 */
import { H0_KM_S_MPC } from '../core/constants';
import { raDecToVec } from '../core/frames';
import { cmbFrameVelocity } from '../core/galactic';
import { DEG, type Vec3 } from '../core/vec';

export interface Structure { name: string; ra: number; dec: number; czHelio: number; distMpc?: number; nedName: string }

export const STRUCTURES: Structure[] = [
  { name: 'Virgo Cluster', ra: 187.697, dec: 12.339, czHelio: 1307, distMpc: 16.5, nedName: 'Virgo cluster' },
  { name: 'Fornax Cluster', ra: 54.621, dec: -35.450, czHelio: 1425, distMpc: 20.0, nedName: 'NGC 1399 Group' },
  { name: 'Centaurus Cluster', ra: 192.204, dec: -41.312, czHelio: 3121, nedName: 'Centaurus cluster' },
  { name: 'Hydra Cluster', ra: 159.178, dec: -27.529, czHelio: 3714, nedName: 'NGC 3311 Group' },
  { name: 'Norma Cluster (Great Attractor region)', ra: 243.603, dec: -60.867, czHelio: 4871, nedName: 'Norma cluster' },
  { name: 'Perseus Cluster', ra: 49.953, dec: 41.512, czHelio: 5155, nedName: 'NGC 1275 Cluster' },
  { name: 'Abell 262 (Pisces–Perseus chain)', ra: 28.194, dec: 36.152, czHelio: 4860, nedName: 'Abell 0262' },
  { name: 'Coma Cluster', ra: 194.953, dec: 27.981, czHelio: 7194, nedName: 'Coma cluster' },
  { name: 'Hercules Cluster', ra: 241.312, dec: 17.743, czHelio: 10937, nedName: 'Hercules Cluster' },
  { name: 'Shapley Supercluster', ra: 201.990, dec: -31.503, czHelio: 14500, nedName: 'Abell 3558' },
];

/** Distance used to place a structure, megaparsecs. */
export function structureDistanceMpc(s: Structure): number {
  return s.distMpc ?? cmbFrameVelocity(s.czHelio, raDecToVec(s.ra * DEG, s.dec * DEG)) / H0_KM_S_MPC;
}
/** Position today relative to the Sun, megaparsecs, ICRS axes. */
export function structurePosMpc(s: Structure): Vec3 {
  const d = structureDistanceMpc(s), v = raDecToVec(s.ra * DEG, s.dec * DEG);
  return [v[0] * d, v[1] * d, v[2] * d];
}

/**
 * Pictures of the four largest Local Group galaxies, drawn as flat cards facing the Sun.
 * `name` matches the catalogue; the centre, field and orientation are those stated on each image's
 * source page. `upPa` is the position angle (degrees east of north) of the picture's "up".
 */
export interface GalaxyCard { name: string; file: string; ra: number; dec: number; fieldArcmin: [number, number]; upPa: number; credit: string; band: string }
export const GALAXY_CARDS: GalaxyCard[] = [
  { name: 'Andromeda', file: 'galaxy_m31.jpg', ra: 10.7525, dec: 41.2597, fieldArcmin: [361.9, 234.1], upPa: -1.9, credit: 'ESA/Hubble & Digitized Sky Survey 2 (acknowledgment: Davide De Martin)', band: 'visible light' },
  { name: 'Triangulum', file: 'galaxy_m33.jpg', ra: 23.4617, dec: 30.6644, fieldArcmin: [175.5, 174.8], upPa: -90.2, credit: 'ESO/Digitized Sky Survey 2 (acknowledgement: Davide De Martin)', band: 'visible light' },
  { name: 'LMC', file: 'galaxy_lmc.jpg', ra: 81.2942, dec: -70.0731, fieldArcmin: [461.9, 515.9], upPa: 2.4, credit: 'ESO/VMC Survey', band: 'near-infrared' },
  { name: 'SMC', file: 'galaxy_smc.jpg', ra: 13.7633, dec: -72.9642, fieldArcmin: [354.4, 313.5], upPa: -1.2, credit: 'ESO/VISTA VMC', band: 'near-infrared' },
];
