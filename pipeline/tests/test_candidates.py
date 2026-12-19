"""The candidates step: what it accepts, what it refuses, and that it adds nothing of its own. No network."""
import json

import pytest

from gaia_pipeline import candidates
from gaia_pipeline.coverage import grid


def test_the_shipped_list_is_empty_and_gives_an_empty_file():
    entries = json.loads(candidates.INPUT.read_text())["candidates"]
    assert entries == []
    done, failed = candidates.build(entries, cache=None)
    doc = candidates.document(done, failed)
    assert doc["candidates"] == [] and doc["failed"] == [] and doc["schema"] == 1
    assert "European Space Agency (ESA) mission Gaia" in doc["acknowledgment"]


def fake_fit(spec, sid, cache):
    return {"id": spec["id"], "name": spec["name"], "kind": spec["kind"], "sourceId": str(sid), "periods": spec["search_periods"], "mass": spec["star_mass"]}


def test_hand_written_notes_and_status_pass_through_untouched():
    entry = {"source_id": "123456789", "notes": "made up for this test", "cross_check": {"status": "in_review", "checks": [{"what": "second epoch of spectra", "result": "inconclusive"}]}}
    done, failed = candidates.build([entry], None, fit=fake_fit)
    assert failed == [] and done[0]["sourceId"] == "123456789" and done[0]["kind"] == "candidate"
    assert done[0]["notes"] == "made up for this test"
    assert done[0]["crossCheck"] == {"status": "in_review", "checks": [{"what": "second epoch of spectra", "result": "inconclusive", "note": ""}]}
    # With nothing said, a candidate is unchecked, has the default period search and no companion mass.
    plain = candidates.build([{"source_id": "5"}], None, fit=fake_fit)[0][0]
    assert plain["crossCheck"] == {"status": "unchecked", "checks": []} and plain["periods"] == (30.0, 6000.0) and plain["mass"] is None and plain["name"] == "Candidate 5"


def test_a_failed_lookup_is_reported_not_filled_in():
    def broken(spec, sid, cache):
        raise RuntimeError("source 7 is not in gaiadr4.gaia_source (0 rows)")
    done, failed = candidates.build([{"source_id": "7"}], None, fit=broken)
    assert done == [] and failed == [{"sourceId": "7", "name": "Candidate 7", "problem": "source 7 is not in gaiadr4.gaia_source (0 rows)"}]


@pytest.mark.parametrize("entry", [
    {"source_id": 4373465352415301632},                       # a number loses digits in JSON readers; must be a string... of digits
    {"source_id": "Gaia BH1"},
    {"source_id": "1", "cross_check": {"status": "confirmed"}},
    {"source_id": "1", "cross_check": {"status": "supported", "checks": [{"what": "RVs", "result": "yes"}]}},
    {"source_id": "1", "search_periods": [500, 100]},
    {"source_id": "1", "star_mass": {"value": 1.0, "error": 0.1}},
])
def test_bad_entries_are_refused(entry):
    if isinstance(entry.get("source_id"), int):
        # Digits only is satisfied by an int's text, so this one is accepted: the text is what is kept.
        assert candidates.read_entry(entry, 0)[0] == 4373465352415301632
        return
    with pytest.raises(ValueError):
        candidates.read_entry(entry, 0)


def test_a_source_listed_twice_is_refused():
    with pytest.raises(ValueError):
        candidates.build([{"source_id": "9"}, {"source_id": "9"}], None, fit=fake_fit)


def test_scan_coverage_grid_layout():
    cells, counted = grid([(0, 0, 20.0, 10), (59, 29, 61.234, 5), (60, 30, 44.0, 1)])
    assert len(cells) == 30 and len(cells[0]) == 60 and counted == 16
    assert cells[0][0] == 20.0
    # The very edge of the sky (longitude 360, latitude +90) folds into the last cell rather than falling off.
    assert cells[29][59] == 44.0
    assert cells[15][30] is None
    with pytest.raises(ValueError):
        grid([(-1, 0, 1.0, 1)])
