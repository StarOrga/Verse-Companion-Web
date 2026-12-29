"""One record of an unexpected shape costs itself — never the run, never silently."""
import json
import sys
from types import SimpleNamespace

import pytest

from sc_extract import dataforge_extract as dx


def _rec(type_name, cls, value, filename="libs/foundry/records/x.xml"):
    return SimpleNamespace(name=f"{type_name}.{cls}", type=type_name, guid=f"g-{cls}", tag=None,
                           value=value, filename=filename)


class _Df:
    def __init__(self, recs):
        self.recs, self.records = recs, recs

    def records_by_type_name(self, t):
        return [r for r in self.recs if r.name.startswith(t + ".")]

    def record_by_id(self, _gid):
        return None

    def record_to_dict(self, r, max_depth=0):
        if isinstance(r.value, Exception):
            raise r.value
        return {"_RecordValue_": r.value}


def _extractor(tmp_path, recs):
    logs = []
    ex = dx.CodexExtractor(_Df(recs), SimpleNamespace(localized_text=lambda k: {"en": "Hello", "de": "", "key": k}),
                           tmp_path, {}, on_log=lambda lvl, m: logs.append((lvl, m)),
                           extract_assets=False)
    return ex, logs


def _names(d):
    return sorted(p.stem for p in d.glob("*.json"))


@pytest.mark.parametrize("type_name, sub, method, good", [
    ("SCItemManufacturer", "manufacturers", "extract_manufacturers", {"Code": "AEG"}),
    ("AmmoParams", "ammunition", "extract_ammunition", {"speed": 1.0}),
    ("CraftingBlueprintRecord", "blueprints", "extract_blueprints", {}),
    ("EntityClassDefinition", "items", "extract_entities",
     {"Components": [{"_Type_": "SAttachableComponentParams", "AttachDef": {"Type": "Food", "Size": 1}}]}),
])
def test_the_rest_of_the_kind_survives(tmp_path, type_name, sub, method, good):
    ex, logs = _extractor(tmp_path, [
        _rec(type_name, "First", good),
        _rec(type_name, "Odd", KeyError("surprise")),
        _rec(type_name, "Last", good),
    ])
    getattr(ex, method)()
    assert _names(tmp_path / sub) == ["First", "Last"]
    assert ex.counts[sub] == 2
    assert len(ex.failed_records) == 1 and "Odd" in ex.failed_records[0]
    assert ("warn", ex.failed_records[0]) in logs


def test_an_odd_mission_costs_itself(tmp_path):
    folder = "libs/foundry/records/missionbroker/pu_missions/a/x.xml"
    ex, _ = _extractor(tmp_path, [
        _rec("MissionBrokerEntry", "Odd", {"title": "@t", "missionBuyInAmount": float("inf")}, folder),
        _rec("MissionBrokerEntry", "Good", {"title": "@t"}, folder),
    ])
    ex.extract_missions()
    assert _names(tmp_path / "missions") == ["Good"]
    assert len(ex.failed_records) == 1


def test_a_layout_change_still_stops_the_run(tmp_path):
    ex, _ = _extractor(tmp_path, [_rec("AmmoParams", f"R{i}", KeyError("x")) for i in range(30)])
    with pytest.raises(RuntimeError, match="layout"):
        ex.extract_ammunition()


def test_a_full_disk_is_not_the_records_fault(tmp_path):
    ex, _ = _extractor(tmp_path, [_rec("AmmoParams", "R", OSError(28, "No space left"))])
    with pytest.raises(OSError):
        ex.extract_ammunition()


def test_class_names_that_share_a_windows_file_name_both_survive(tmp_path):
    ex, _ = _extractor(tmp_path, [_rec("AmmoParams", c, {"speed": 1.0})
                                  for c in ("Round_A", "ROUND_a", "Round#A", "Round_A")])
    ex.extract_ammunition()
    files = list((tmp_path / "ammunition").glob("*.json"))
    assert len({f.name.lower() for f in files}) == 3
    assert (tmp_path / "ammunition" / "Round_A.json").exists()  # the first keeps the plain name
    assert sorted(json.loads(f.read_text("utf-8"))["className"] for f in files) == [
        "ROUND_a", "Round#A", "Round_A"]


def test_the_result_and_the_manifest_carry_the_count(tmp_path, monkeypatch, capsys):
    from sc_extract import extract

    p4k = tmp_path / "Data.p4k"
    p4k.write_bytes(b"")
    for name in ("scdatatools", "scdatatools.p4k"):
        monkeypatch.setitem(sys.modules, name, SimpleNamespace(P4KFile=object))
    monkeypatch.setattr(extract, "_real_extract", lambda cfg: extract.ExtractResult(
        channel=cfg.channel, patch_version=cfg.patch_version, build_number=cfg.build_number,
        entity_counts={}, warnings=["items: Odd skipped: KeyError"], skipped_records=1))
    monkeypatch.setattr(sys, "argv", ["x", "--p4k", str(p4k), "--out", str(tmp_path / "out"),
                                      "--channel", "LIVE", "--patch", "4", "--build", "1"])
    extract.main()
    events = [json.loads(ln) for ln in capsys.readouterr().out.splitlines() if ln.startswith("{")]
    assert next(e["result"] for e in events if e["type"] == "done")["skipped_records"] == 1
    assert json.loads((tmp_path / "out" / "manifest.json").read_text())["skipped_records"] == 1


@pytest.mark.parametrize("type_name, sub, method, value", [
    ("AmmoParams", "ammunition", "extract_ammunition", {"speed": 1.0}),
    ("EntityClassDefinition", "items", "extract_entities",
     {"Components": [{"_Type_": "SAttachableComponentParams", "AttachDef": {"Type": "Food", "Size": 1}}]}),
])
def test_two_records_of_one_class_count_as_the_one_file_they_leave(tmp_path, type_name, sub, method, value):
    first, second = _rec(type_name, "Twice", value), _rec(type_name, "Twice", value)
    first.guid, second.guid = "guid-1", "guid-2"
    ex, logs = _extractor(tmp_path, [first, _rec(type_name, "Once", value), second])
    getattr(ex, method)()
    assert _names(tmp_path / sub) == ["Once", "Twice"]
    assert ex.counts[sub] == 2
    [pair] = [m for lvl, m in logs if lvl == "warn" and "Twice" in m]
    assert "guid-1" in pair and "guid-2" in pair
