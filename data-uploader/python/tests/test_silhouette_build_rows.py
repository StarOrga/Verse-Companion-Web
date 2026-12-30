"""The silhouette build does its per-mesh work exactly once.

`build_rows` is driven with fake exporters/P4Ks — the converter and the
raster/trace are covered elsewhere; this is about what runs how often.
"""

from __future__ import annotations

import json
import threading
from pathlib import Path

import pytest

from sc_extract import silhouette_export
from sc_extract.silhouette_build import build_rows, cache_dir_for
from sc_extract.silhouette_export import MeshSource, SilhouetteExportConfig, SilhouetteExporter

SIL = {"path": "M0 0L10 0L10 20L0 20Z", "viewBox": "0 0 1000 1000", "bbox": [0, 0, 10, 20],
       "_transform": {"minX": 0, "minY": 0, "scale": 1, "offX": 0, "offY": 0}}


class FakeExporter:
    def __init__(self, cached=()):
        self.sources: list = []
        self.computes: list = []
        self.cached_keys = set(cached)
        self.lock = threading.Lock()

    def source(self, mesh, tolerance_m, item=False):
        self.sources.append(mesh)
        if mesh.endswith("missing.cgf"):
            raise FileNotFoundError(mesh)
        return MeshSource(mesh, b"x", None, mesh)

    def cached(self, src):
        return dict(SIL) if src.key in self.cached_keys else None

    def compute(self, src, mesh_id, tolerance_m):
        with self.lock:
            self.computes.append(src.path)
        return None if src.path.endswith("empty.cgf") else dict(SIL)

    def row(self, **kw):
        exp = SilhouetteExporter.__new__(SilhouetteExporter)
        exp.cfg = SilhouetteExportConfig(cgf_converter=Path("c"), work_dir=Path("w"), cache_dir=Path("k"),
                                         tool_version="t")
        return SilhouetteExporter.row(exp, **kw)


def entities():
    return [
        {"kind": "ship", "class_name": "AEGS_Gladius", "mesh": "ships/gladius.cga", "ground": False},
        {"kind": "ship", "class_name": "AEGS_Gladius_Valiant", "mesh": "ships/gladius.cga"},
        {"kind": "weapon", "class_name": "GUN_A", "mesh": "w/gun.cgf"},
        {"kind": "weapon", "class_name": "GUN_B", "mesh": "w/gun.cgf"},
        {"kind": "component", "class_name": "SHLD", "mesh": "c/shield.cgf"},
        {"kind": "item", "class_name": "GONE", "mesh": "i/missing.cgf"},
        {"kind": "item", "class_name": "EMPTY", "mesh": "i/empty.cgf"},
    ]


def test_each_distinct_mesh_is_read_and_converted_once(tmp_path):
    exp = FakeExporter(cached={"c/shield.cgf"})
    stats = build_rows(exp, entities(), out_dir=tmp_path, build={}, workers=3)
    assert sorted(exp.sources) == sorted(set(e["mesh"] for e in entities()))
    # Shield came from the cache; the missing mesh never reached the converter.
    assert sorted(exp.computes) == ["i/empty.cgf", "ships/gladius.cga", "w/gun.cgf"]
    assert stats["written"] == 5
    assert stats["cached"] == 1
    assert stats["skipped"] == 2
    rows = sorted(p.name for p in (tmp_path / "silhouettes" / "rows").iterdir())
    assert "ship__AEGS_Gladius.json" in rows and "weapon__GUN_B.json" in rows


def test_ship_rows_carry_constellation_ground_and_no_private_transform(tmp_path):
    build_rows(FakeExporter(), entities()[:2], out_dir=tmp_path, build={"channel": "LIVE"})
    row = json.loads((tmp_path / "silhouettes" / "rows" / "ship__AEGS_Gladius.json").read_text())
    assert row["ground"] is False
    assert "_transform" not in row["silhouette"]
    assert "anchors" in row
    # Shared blob was copied, not mutated, so the second edition still projects.
    row2 = json.loads((tmp_path / "silhouettes" / "rows" / "ship__AEGS_Gladius_Valiant.json").read_text())
    assert row2["silhouette"]["path"] == SIL["path"]


def test_progress_reaches_every_entity(tmp_path):
    seen = []
    build_rows(FakeExporter(), entities(), out_dir=tmp_path, build={}, workers=2,
               on_progress=lambda c, t, d: seen.append((c, t)))
    assert seen[-1] == (7, 7)
    assert [c for c, _ in seen] == list(range(1, 8))


def test_cache_lives_outside_the_purged_extract_dir(tmp_path):
    out = tmp_path / ".sc-companion-extracts" / "LIVE-4.3"
    assert cache_dir_for(out) == (tmp_path / ".sc-companion-extracts" / "silhouette-cache").resolve()
    assert cache_dir_for(tmp_path / "x") == tmp_path / "x" / "silhouette_cache"


class FakeInfo:
    def __init__(self, filename):
        self.filename = filename


class FakeP4K:
    def __init__(self, files):
        self.files = files
        self.opens: list = []

    def infolist(self):
        return [FakeInfo(n) for n in self.files]

    def open(self, info):
        self.opens.append(info.filename)
        data = self.files[info.filename]

        class R:
            def read(self_inner):
                return data
        return R()


def _exporter(tmp_path, files):
    p4k = FakeP4K(files)
    cfg = SilhouetteExportConfig(cgf_converter=tmp_path / "c.exe", work_dir=tmp_path / "w",
                                 cache_dir=tmp_path / "cache", tool_version="0.0.0")
    return SilhouetteExporter(p4k, cfg), p4k


def test_source_reads_mesh_and_cgam_once_case_insensitively(tmp_path):
    exp, p4k = _exporter(tmp_path, {"Data/Ships/Hull.cga": b"mesh", "Data/Ships/Hull.cgam": b"payload"})
    src = exp.source("data/ships/hull.cga", 0.15)
    assert src.mesh == b"mesh" and src.cgam == b"payload"
    assert p4k.opens == ["Data/Ships/Hull.cga", "Data/Ships/Hull.cgam"]


def test_cache_key_covers_cgam_and_is_reused_across_code_versions_only_when_equal(tmp_path, monkeypatch):
    exp, _ = _exporter(tmp_path, {"a.cga": b"mesh", "a.cgam": b"1", "b.cga": b"mesh"})
    a, b = exp.source("a.cga", 0.15), exp.source("b.cga", 0.15)
    assert a.key != b.key
    monkeypatch.setattr(exp, "_triangles", lambda src, mesh_id: [((0, 0, 0), (1, 0, 0), (0, 1, 0))])
    monkeypatch.setattr(silhouette_export, "_noop", lambda *a: None)
    first = exp.compute(a, "a", 0.15)
    assert first is not None
    assert exp.cached(a) == first
    # A different silhouette code version cannot hit — and prune drops its leftovers.
    exp.algo = "other"
    assert exp.cached(a) is None
    assert exp.prune_cache() == 1


def test_every_skipped_entity_is_recorded_with_its_reason(tmp_path):
    class Failing(FakeExporter):
        def compute(self, src, mesh_id, tolerance_m):
            if "broken" in src.path:  # its LOD1 breaks too
                raise silhouette_export.SilhouetteSkip("convert_failed", "RuntimeError: no glb")
            return super().compute(src, mesh_id, tolerance_m)

    ents = entities() + [{"kind": "ship", "class_name": "BROKEN", "mesh": "s/broken.cgf"}]
    manifest_skips = [{"kind": "ship", "className": "NOMESH", "reason": "no_mesh", "detail": "x"}]
    stats = build_rows(Failing(), ents, out_dir=tmp_path, build={}, manifest_skips=manifest_skips)
    skips = json.loads((tmp_path / "silhouettes" / "skips.json").read_text())["skips"]
    by_class = {s["className"]: s["reason"] for s in skips}
    assert by_class == {"NOMESH": "no_mesh", "GONE": "no_mesh", "EMPTY": "empty", "BROKEN": "convert_failed"}
    assert stats["skipReasons"] == {"no_mesh": 2, "empty": 1, "convert_failed": 1}


def test_a_clean_build_still_writes_an_empty_skip_list(tmp_path):
    build_rows(FakeExporter(), entities()[:2], out_dir=tmp_path, build={})
    assert json.loads((tmp_path / "silhouettes" / "skips.json").read_text()) == {"skips": []}


def test_compute_names_a_converter_failure_and_an_empty_mesh(tmp_path, monkeypatch):
    exp, _ = _exporter(tmp_path, {"a.cga": b"mesh"})
    src = exp.source("a.cga", 0.15)

    def boom(*_a, **_k):
        raise RuntimeError("cgf-converter produced no usable glb")
    monkeypatch.setattr(exp, "_cgf_to_glb", boom)
    try:
        exp.compute(src, "a", 0.15)
        raise AssertionError("expected SilhouetteSkip")
    except silhouette_export.SilhouetteSkip as skip:
        assert skip.reason == "convert_failed" and "no usable glb" in skip.detail

    monkeypatch.setattr(exp, "_triangles", lambda s, m: [])
    try:
        exp.compute(src, "a", 0.15)
        raise AssertionError("expected SilhouetteSkip")
    except silhouette_export.SilhouetteSkip as skip:
        assert skip.reason == "empty"


def test_a_hull_whose_lod0_fails_to_convert_falls_back_to_its_lod1(tmp_path):
    class Lod0Breaks(FakeExporter):
        def source(self, mesh, tolerance_m, item=False):
            if mesh == "s/gone.cga" or mesh == "s/gone_lod1.cga":
                if mesh.endswith("_lod1.cga"):
                    raise FileNotFoundError(mesh)
            return super().source(mesh, tolerance_m)

        def compute(self, src, mesh_id, tolerance_m):
            if src.path in ("s/big.cga", "s/gone.cga"):
                raise silhouette_export.SilhouetteSkip("convert_failed", "OverflowException")
            return super().compute(src, mesh_id, tolerance_m)

    ents = [{"kind": "ship", "class_name": "BIG", "mesh": "s/big.cga"},
            {"kind": "ship", "class_name": "GONE", "mesh": "s/gone.cga"}]
    stats = build_rows(Lod0Breaks(), ents, out_dir=tmp_path, build={}, workers=2)
    row = json.loads((tmp_path / "silhouettes" / "rows" / "ship__BIG.json").read_text())
    assert row["source"]["hullCga"] == "s/big_lod1.cga"
    assert row["source"]["lodFallback"] == 1
    skips = json.loads((tmp_path / "silhouettes" / "skips.json").read_text())["skips"]
    assert [(s["className"], s["reason"]) for s in skips] == [("GONE", "convert_failed")]
    assert "no _lod1 sibling" in skips[0]["detail"]
    assert stats["written"] == 1


def test_lod1_sibling_naming():
    from sc_extract.silhouette_build import lod1_sibling
    assert lod1_sibling("Data/Ships/RSI_Polaris.cga") == "Data/Ships/RSI_Polaris_lod1.cga"
    assert lod1_sibling("x/gun.cgf") == "x/gun_lod1.cgf"
    assert lod1_sibling("x/hull_lod1.cga") is None
    assert lod1_sibling("x/hull.skin") is None


def test_a_known_bad_lod0_is_not_converted_again_and_goes_straight_to_lod1(tmp_path):
    class Remembers(FakeExporter):
        def __init__(self):
            super().__init__()
            self.converted = []

        def known_bad(self, src):
            return src.path == "s/big.cga"

        def compute(self, src, mesh_id, tolerance_m):
            self.converted.append(src.path)
            return super().compute(src, mesh_id, tolerance_m)

    exp = Remembers()
    ents = [{"kind": "ship", "class_name": "BIG", "mesh": "s/big.cga"}]
    stats = build_rows(exp, ents, out_dir=tmp_path, build={}, workers=1)
    row = json.loads((tmp_path / "silhouettes" / "rows" / "ship__BIG.json").read_text())
    assert exp.converted == ["s/big_lod1.cga"]  # LOD0 never attempted
    assert row["source"]["hullCga"] == "s/big_lod1.cga" and row["source"]["lodFallback"] == 1
    assert stats["written"] == 1


NO_GLB = "RuntimeError: cgf-converter produced no usable glb for x.cga (rc=1)"
TOO_SLOW = "time budget exceeded (1800s)"


@pytest.mark.parametrize("known, lod0, lod1, final", [
    (False, NO_GLB, None, True),     # the converter cannot, and there is no LOD1
    (True, None, None, True),        # remembered from an earlier run
    (True, None, NO_GLB, True),      # nor can it do the LOD1
    (False, TOO_SLOW, None, False),  # may work on a calmer PC
    (True, None, TOO_SLOW, False),
])
def test_a_mesh_the_converter_cannot_do_is_final(tmp_path, known, lod0, lod1, final):
    class Fails(FakeExporter):
        def source(self, mesh, tolerance_m, item=False):
            if mesh.endswith("_lod1.cga") and lod1 is None:
                raise FileNotFoundError(mesh)
            return super().source(mesh, tolerance_m)

        def known_bad(self, src):
            return known

        def compute(self, src, mesh_id, tolerance_m):
            raise silhouette_export.SilhouetteSkip(
                "convert_failed", lod1 if src.path.endswith("_lod1.cga") else lod0)

    build_rows(Fails(), [{"kind": "ship", "class_name": "BIG", "mesh": "s/big.cga"}],
               out_dir=tmp_path, build={}, workers=1)
    [skip] = json.loads((tmp_path / "silhouettes" / "skips.json").read_text())["skips"]
    assert skip["reason"] == "convert_failed" and skip.get("final", False) is final


def test_a_known_empty_mesh_is_skipped_without_converting_and_builds_are_reported(tmp_path):
    computed = []

    class Known(FakeExporter):
        def known_empty(self, src):
            return "converted mesh has no triangles" if "empty" in src.path.lower() else None

        def compute(self, src, mesh_id, tolerance_m):
            computed.append(src.path)
            return super().compute(src, mesh_id, tolerance_m)

    items = []
    stats = build_rows(Known(), entities(), out_dir=tmp_path, build={},
                       on_item=lambda kind, name, seconds, steps: items.append((kind, name)))
    assert not any("empty" in p.lower() for p in computed)
    assert stats["knownEmpty"] == 1 and stats["skipReasons"]["empty"] == 1
    assert len(items) == len(computed) and all(k.startswith("silhouette_") for k, _n in items)
