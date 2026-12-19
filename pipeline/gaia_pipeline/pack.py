"""
The packed star file the viewer reads, and its reader (used by the tests and by anyone checking it).

One record per star, 40 bytes, little-endian, brightest first:

    offset  type     field
    0       uint64   Gaia DR4 source_id
    8       float32  x, y, z      position at J2000.0, parsecs from the Sun, ICRS axes
    20      float32  vx, vy, vz   velocity, parsecs per Julian year
    32      int16    G            apparent magnitude, thousandths
    34      int16    M_G          absolute magnitude, thousandths
    36      int16    BP-RP        color index, thousandths; -32768 where Gaia gives none
    38      uint8    flags        see FLAGS
    39      uint8    parallax divided by its error, rounded down, 255 for 255 or more
"""
import numpy as np

RECORD = 40
NO_COLOR = -32768
FLAGS = {
    "radial_velocity": 1,   # radial velocity measured; without it the star keeps its distance
    "color": 2,             # BP-RP measured
    "binary_solution": 4,   # astrometry comes from a non-single-star solution (motion of the pair's center)
    "recovered": 8,         # parallax and motion are null in gaia_source and were taken from the non-single-star table
    "bright": 16,           # G < 9: also in the viewer's base star catalog
    "no_bias": 32,          # no parallax zero-point correction was available
    "suspect_speed": 64,    # faster than 500 km/s relative to the Sun: most likely a wrong measurement
}
DTYPE = np.dtype([
    ("source_id", "<u8"), ("pos", "<f4", 3), ("vel", "<f4", 3),
    ("g", "<i2"), ("abs_g", "<i2"), ("bp_rp", "<i2"), ("flags", "u1"), ("plx_snr", "u1"),
])
assert DTYPE.itemsize == RECORD


def _milli(x):
    return np.clip(np.round(np.asarray(x, dtype=np.float64) * 1000), -32767, 32767).astype("<i2")


def pack(source_id, pos, vel, g, abs_g, bp_rp, flags, plx_snr):
    """Records sorted brightest first (ties by source_id, so the file is the same on every run)."""
    n = len(source_id)
    out = np.zeros(n, dtype=DTYPE)
    out["source_id"] = source_id
    out["pos"], out["vel"] = pos, vel
    out["g"], out["abs_g"] = _milli(g), _milli(abs_g)
    color = np.asarray(bp_rp, dtype=np.float64)
    out["bp_rp"] = np.where(np.isfinite(color), _milli(np.nan_to_num(color)), NO_COLOR)
    out["flags"] = flags
    out["plx_snr"] = np.clip(np.floor(np.asarray(plx_snr, dtype=np.float64)), 0, 255).astype("u1")
    return out[np.lexsort((out["source_id"], np.asarray(g, dtype=np.float64)))]


def unpack(data):
    """Records from the bytes of a packed file."""
    if len(data) % RECORD:
        raise ValueError(f"{len(data)} bytes is not a whole number of {RECORD}-byte records")
    return np.frombuffer(data, dtype=DTYPE)
