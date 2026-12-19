"""
Catalog rows to the frame and units the viewer uses. No files, no network.

The viewer's star files hold, for each star, a position in parsecs from the Sun and a straight-line
velocity in parsecs per Julian year, both on ICRS axes (+x toward RA 0h Dec 0, +z toward the north
celestial pole), with the position given for epoch J2000.0. This module mirrors the arithmetic of
scripts/lib/stars.mjs, which builds the existing star files, so the two agree to rounding.

Gaia's epochs are Julian years in TCB and the viewer's clock is TT. Over the 17.5 years between
J2017.5 and J2000.0 the two drift apart by about 8 seconds, which moves the fastest star in the sky
by less than a millionth of an arcsecond, so the difference is ignored.
"""
import numpy as np

#: Radians per year for one milliarcsecond per year.
MAS_YR = np.pi / 180 / 3600 / 1000
#: Kilometers in a parsec: (648000/pi) au, with the au of IAU 2012 Resolution B2.
PC_KM = 3.0856775814913673e13
#: Parsecs per Julian year for one kilometer per second.
KMS_PC_YR = (86400 * 365.25) / PC_KM
#: Reference epoch of Gaia DR4 (Julian year, TCB), as its ref_epoch column gives it.
DR4_EPOCH = 2017.5
#: Epoch of the viewer's star files.
FILE_EPOCH = 2000.0


def basis(ra_rad, dec_rad):
    """Unit vectors at a sky position: outward, toward increasing right ascension, toward north."""
    ra, dec = np.asarray(ra_rad, dtype=np.float64), np.asarray(dec_rad, dtype=np.float64)
    cr, sr, cd, sd = np.cos(ra), np.sin(ra), np.cos(dec), np.sin(dec)
    p = np.stack([cd * cr, cd * sr, sd], axis=-1)
    e = np.stack([-sr, cr, np.zeros_like(ra)], axis=-1)
    n = np.stack([-sd * cr, -sd * sr, cd], axis=-1)
    return p, e, n


def distance_pc(parallax_mas, bias_mas=0.0):
    """
    Distance as the inverse of the parallax, after taking Gaia's zero-point bias off it.
    DR4's tentative_parallax_bias "is to be subtracted from parallax". Inverting a parallax is only
    fair when its error is small, which the pipeline's cuts make sure of (10% or better).
    """
    return 1000.0 / (np.asarray(parallax_mas, dtype=np.float64) - np.asarray(bias_mas, dtype=np.float64))


def space_velocity(ra_rad, dec_rad, dist_pc, pmra, pmdec, rv_kms):
    """
    Velocity in space, pc/yr. `pmra` is the proper motion in right ascension times cos(declination),
    as Gaia gives it, in mas/yr. A star with no radial velocity (NaN) is given none: it then moves
    across the sky correctly at first, but its distance does not change.
    """
    p, e, n = basis(ra_rad, dec_rad)
    d = np.asarray(dist_pc, dtype=np.float64)
    a = (d * np.asarray(pmra, dtype=np.float64) * MAS_YR)[..., None]
    b = (d * np.asarray(pmdec, dtype=np.float64) * MAS_YR)[..., None]
    r = (np.nan_to_num(np.asarray(rv_kms, dtype=np.float64), nan=0.0) * KMS_PC_YR)[..., None]
    return a * e + b * n + r * p


def to_viewer_frame(ra_deg, dec_deg, dist_pc, pmra, pmdec, rv_kms, epoch=DR4_EPOCH):
    """
    Position at J2000.0 (pc) and velocity (pc/yr) on ICRS axes, from a catalog row given at `epoch`.
    The star is run back along its own straight line from the catalog epoch to J2000.0.
    """
    ra, dec = np.radians(np.asarray(ra_deg, dtype=np.float64)), np.radians(np.asarray(dec_deg, dtype=np.float64))
    p, _, _ = basis(ra, dec)
    vel = space_velocity(ra, dec, dist_pc, pmra, pmdec, rv_kms)
    pos = p * np.asarray(dist_pc, dtype=np.float64)[..., None] + vel * (FILE_EPOCH - epoch)
    return pos, vel


def moved(pos, vel, years):
    """Where a star is some years from the file's epoch (negative for the past)."""
    return np.asarray(pos) + np.asarray(vel) * years


def to_sky(pos):
    """Right ascension in [0, 360), declination (degrees) and distance (pc) of a position."""
    pos = np.asarray(pos, dtype=np.float64)
    d = np.linalg.norm(pos, axis=-1)
    return np.degrees(np.arctan2(pos[..., 1], pos[..., 0])) % 360.0, np.degrees(np.arcsin(pos[..., 2] / d)), d


def absolute_magnitude(mag, dist_pc):
    """Absolute magnitude from apparent magnitude and distance. No correction for dust."""
    return np.asarray(mag, dtype=np.float64) - 5 * np.log10(np.asarray(dist_pc, dtype=np.float64) / 10)
