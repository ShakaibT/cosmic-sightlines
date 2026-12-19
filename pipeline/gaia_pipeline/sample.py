"""
Which catalog rows make the 100 parsec sample. No files, no network: arrays in, a choice out.

The archive queries (query.py) fetch generously; the cuts that define the sample are made here, so
that the number of stars each cut removes can be counted and written into the manifest.
"""
import numpy as np

#: The sample's edge: 100 parsecs is a parallax of 10 mas, after the zero-point correction.
MIN_PARALLAX_MAS = 10.0
#: Parallax at least this many times its error, so the distance is good to 10% or better.
MIN_PARALLAX_SNR = 10.0
#: A radial velocity is used only when the spectrum behind it was expected to reach this signal to noise.
MIN_RV_SIGNAL_TO_NOISE = 6.0
#: A star moving faster than this relative to the Sun is marked as suspect: it is about the speed needed to leave the Galaxy.
SUSPECT_SPEED_KMS = 500.0


def suspect_speed(speed_kms):
    """True where a star's speed in space is too high to be believed without a second look. It is marked, not removed."""
    return np.asarray(speed_kms, dtype=np.float64) > SUSPECT_SPEED_KMS


def trusted_radial_velocity(rv, expected_sig_to_noise):
    """
    The radial velocity where it can be believed, NaN elsewhere.

    DR4 publishes radial velocities for much fainter stars than DR3 did, and among the faint ones
    are values that cannot be right: in the 100 pc sample as fetched on 2026-12-18, 1,239 stars had
    speeds along the line of sight above 300 km/s, and 1,178 of those came from spectra with an
    expected signal to noise (rv_expected_sig_to_noise) under 6. Above 6 about 60 remain among
    160,000, which is what real fast stars would give. A star that fails keeps its motion across
    the sky and is treated like one with no radial velocity. The few velocities that come from a
    binary's orbit solution carry no such number and are kept.
    """
    rv, sn = np.asarray(rv, dtype=np.float64), np.asarray(expected_sig_to_noise, dtype=np.float64)
    return np.where(np.isnan(sn) | (sn >= MIN_RV_SIGNAL_TO_NOISE), rv, np.nan)


def choose(parallax, parallax_error, bias, pmra, pmdec, g):
    """
    A keep-mask over the rows and the count that survives each cut, applied in order.
    `bias` is DR4's tentative_parallax_bias; where it is missing (NaN) the parallax is used as it is.
    """
    parallax, err = np.asarray(parallax, dtype=np.float64), np.asarray(parallax_error, dtype=np.float64)
    corrected = parallax - np.nan_to_num(np.asarray(bias, dtype=np.float64), nan=0.0)
    steps = [
        ("has a parallax, a proper motion and a G magnitude", np.isfinite(parallax) & np.isfinite(err) & np.isfinite(pmra) & np.isfinite(pmdec) & np.isfinite(g)),
        (f"parallax at least {MIN_PARALLAX_SNR:g} times its error", parallax >= MIN_PARALLAX_SNR * err),
        (f"corrected parallax at least {MIN_PARALLAX_MAS:g} mas (within 100 pc)", corrected >= MIN_PARALLAX_MAS),
    ]
    keep = np.ones(len(parallax), dtype=bool)
    counts = [("fetched, one row per source", int(keep.sum()))]
    for name, ok in steps:
        keep &= ok
        counts.append((name, int(keep.sum())))
    return keep, counts
