"""The packed file: its layout, its order, and what survives the trip."""
import struct

import numpy as np

from gaia_pipeline.pack import FLAGS, NO_COLOR, RECORD, pack, unpack


def sample():
    ids = np.array([4064904147312116480, 7, 2**63 + 5], dtype=np.uint64)
    pos = np.array([[1.5, -2.5, 3.5], [10, 20, 30], [-99.5, 0.25, 4]], dtype=np.float64)
    vel = pos * 1e-6
    return pack(ids, pos, vel, g=[12.345, 3.2, 12.345], abs_g=[9.1, -0.5, 15.25], bp_rp=[1.234, np.nan, -0.3],
                flags=[FLAGS["color"], FLAGS["radial_velocity"] | FLAGS["bright"], FLAGS["color"]], plx_snr=[12.9, 4000.0, 10.0])


def test_brightest_first_then_by_source_id():
    r = sample()
    assert list(r["source_id"]) == [7, 4064904147312116480, 2**63 + 5]


def test_round_trip_through_bytes():
    data = sample().tobytes()
    assert len(data) == 3 * RECORD
    r = unpack(data)
    # 64-bit source IDs survive whole, including ones above 2^63.
    assert int(r["source_id"][2]) == 2**63 + 5
    assert np.allclose(r["pos"][2], [-99.5, 0.25, 4])
    assert list(r["g"]) == [3200, 12345, 12345] and list(r["abs_g"]) == [-500, 9100, 15250]
    assert list(r["bp_rp"]) == [NO_COLOR, 1234, -300]
    assert list(r["plx_snr"]) == [255, 12, 10]
    assert r["flags"][0] == FLAGS["radial_velocity"] | FLAGS["bright"]


def test_layout_is_the_documented_one():
    # Read the second record by hand, with the offsets written in pack.py and the README.
    rec = sample().tobytes()[RECORD:2 * RECORD]
    sid, x, y, z, vx, vy, vz, g, abs_g, color, flags, snr = struct.unpack("<Q3f3f3hBB", rec)
    assert sid == 4064904147312116480 and (x, y, z) == (1.5, -2.5, 3.5)
    assert abs(vx - 1.5e-6) < 1e-12 and (g, abs_g, color, flags, snr) == (12345, 9100, 1234, FLAGS["color"], 12)


def test_refuses_a_cut_off_file():
    try:
        unpack(b"\0" * (RECORD + 1))
    except ValueError:
        return
    raise AssertionError("a file that is not a whole number of records was accepted")
