"""A part converted once is not converted again.

Field log 2026-12-30: after a restart every ship was cached, and the weapon,
item and armor pass converted parts that were already in the store.
"""
from __future__ import annotations

import json
import os

import pytest

from sc_extract import skin_export_app
from sc_extract.assets3d import parts as parts_mod
from sc_extract.assets3d.parts import PartRef, PartStore
from sc_extract.hull3d import Hull3DExporter

FILES = {"Data/a.cgf": b"mesh a", "Data/b.cgf": b"mesh b",
         "Data/red.mtl": b"red", "Data/blue.mtl": b"blue"}


def _store(tmp_path, built, index_name="index.json", files=FILES, pipeline="p1"):
    store = PartStore(tmp_path / "store", files.__getitem__, files.__contains__,
                      tmp_path / "cgf-converter.exe", lambda *a, **k: None, tmp_path / "work",
                      index_name=index_name, pipeline=pipeline)

    def build(geometry_path, material_path):
        built.append((geometry_path, material_path))
        sha = f"{geometry_path}-{material_path}".replace("/", "_")
        store.path_of(sha).write_bytes(b"glb")
        return PartRef(sha256=sha, bytes=3, geometry_path=geometry_path)

    store._build = build
    return store


def test_two_materials_of_one_mesh_do_not_displace_each_other(tmp_path):
    built: list = []
    store = _store(tmp_path, built)
    red = store.export("Data/a.cgf", "Data/red.mtl")
    blue = store.export("Data/a.cgf", "Data/blue.mtl")
    assert red.sha256 != blue.sha256
    store.flush()
    again = _store(tmp_path, built)
    assert again.export("Data/a.cgf", "Data/red.mtl").sha256 == red.sha256
    assert again.export("Data/a.cgf", "Data/blue.mtl").sha256 == blue.sha256
    assert len(built) == 2 and again.misses == 0


@pytest.mark.parametrize("newer", ["index.json", "index.w1.json"])
def test_a_row_is_found_whichever_index_file_wins_its_path(tmp_path, newer):
    """Index files of older uploaders hold one row per path and no ``src:`` row."""
    built: list = []
    store = _store(tmp_path, built)
    store.export("Data/a.cgf", "Data/red.mtl")
    row = store.index["data/a.cgf"]
    other = {**row, "src": "key of an older mesh"}
    for name, r in (("index.json", row), ("index.w1.json", other)):
        path = store.dir / name
        path.write_text(json.dumps({"_format": parts_mod.PART_FORMAT, "data/a.cgf": r}), encoding="utf-8")
        os.utime(path, (2000, 2000) if name == newer else (1000, 1000))
    again = _store(tmp_path, built)
    assert again.index["data/a.cgf"] == (row if newer == "index.json" else other)
    assert again.export("Data/a.cgf", "Data/red.mtl").cached
    assert len(built) == 1


def test_a_changed_mesh_or_pipeline_is_converted_again(tmp_path):
    built: list = []
    store = _store(tmp_path, built)
    store.export("Data/a.cgf")
    store.flush()
    _store(tmp_path, built, files={**FILES, "Data/a.cgf": b"mesh a v2"}).export("Data/a.cgf")
    _store(tmp_path, built, pipeline="p2").export("Data/a.cgf")
    assert len(built) == 3


def test_node_trees_are_found_by_content(tmp_path, monkeypatch):
    store = _store(tmp_path, [])
    store.set_helpers("Data/a.cgf", {"gun": {"position": [0, 0, 0]}})
    store.flush()
    stale = store.dir / "index.w1.json"
    stale.write_text(json.dumps({"_format": parts_mod.PART_FORMAT, "helpers:data/a.cgf": {},
                                 "helpers-src:data/a.cgf": "old"}), encoding="utf-8")
    os.utime(store.index_path, (1000, 1000))
    again = _store(tmp_path, [])
    monkeypatch.setattr(again, "convert_raw", lambda *a: pytest.fail("converted again"))
    assert "gun" in again.helpers("Data/a.cgf")


def test_interiors_of_two_paints_are_both_kept(tmp_path):
    store = _store(tmp_path, [])
    red, blue = tmp_path / "red.glb", tmp_path / "blue.glb"
    red.write_bytes(b"r")
    blue.write_bytes(b"b")
    store.remember_blob("interior:h.cga", "s-red", red)
    store.remember_blob("interior:h.cga", "s-blue", blue)
    assert store.cached_blob("interior:h.cga", "s-red", tmp_path) == (True, red)
    assert store.cached_blob("interior:h.cga", "s-blue", tmp_path) == (True, blue)
    assert store.cached_blob("interior:h.cga", "s-new", tmp_path) == (False, None)


def test_refresh_takes_in_what_the_workers_built(tmp_path):
    built: list = []
    main = _store(tmp_path, built)
    worker = _store(tmp_path, built, index_name="index.w0.json")
    worker.export("Data/b.cgf")
    worker.flush()
    main.refresh()
    assert main.index.dirty is False
    assert main.export("Data/b.cgf").cached and len(built) == 1


@pytest.mark.parametrize("cached", [True, False])
def test_the_cache_key_does_not_depend_on_ships_left_to_build(tmp_path, monkeypatch, cached):
    seen: list = []

    def run(args, **_kw):
        seen.append((args.pipeline_tag, args.stamp["pipeline"]))
        raise RuntimeError("far enough")

    monkeypatch.setattr(skin_export_app, "_ShipRun", run)
    monkeypatch.setattr(skin_export_app, "_fully_cached",
                        lambda args, ref: {"ship_id": ref.ship_id, "skins": []} if cached else None)
    (tmp_path / "Data.p4k").write_bytes(b"")
    (tmp_path / "conv.exe").write_bytes(b"conv")
    monkeypatch.setattr("sys.argv", [
        "x", "--p4k", str(tmp_path / "Data.p4k"), "--out", str(tmp_path / "skins-1"),
        "--converter", str(tmp_path / "conv.exe"), "--ship", "S:AEGS:Avenger:Avenger",
        "--fps", "--workers", "1", "--max-workers", "1"])
    try:
        skin_export_app.main()
    except RuntimeError:
        pass
    assert len(seen) == 1 and seen[0][0] == seen[0][1] != ""


def test_a_rebuilt_ship_with_the_same_files_stays_uploaded(tmp_path):
    """The package is written after the comparison and has a marker of its own."""
    prev, out = tmp_path / "_prev" / "S", tmp_path / "S"
    for d, build in ((prev, "1"), (out, "2")):
        (d / "models").mkdir(parents=True)
        (d / "models" / "S.glb").write_bytes(b"glb")
        (d / "skins.json").write_text(json.dumps({"ship": "S", "stamp": {"game_build": build}, "skins": []}))
    (prev / "package.json").write_text("{}")
    (prev / ".uploaded").write_text("S 1 rows")
    exp = object.__new__(Hull3DExporter)
    exp.log = lambda *_a: None
    exp._settle_previous(prev, out)
    assert (out / ".uploaded").is_file()


def test_parts_filed_without_a_build_version_are_taken_over_once(tmp_path):
    """Uploaders up to 0.91.2 left the version out when every ship was cached."""
    built: list = []
    old = _store(tmp_path, built, pipeline="")
    old.export("Data/a.cgf", "Data/red.mtl")
    old.set_helpers("Data/a.cgf", {"gun": {}})
    old.flush()
    store = _store(tmp_path, built, pipeline=parts_mod.UNVERSIONED_OK_FOR)
    assert store.export("Data/a.cgf", "Data/red.mtl").cached
    assert store.helpers("Data/a.cgf") == {"gun": {}}
    assert store.index["data/a.cgf"]["src"] == store.part_src("Data/a.cgf", "Data/red.mtl")
    # Any other build version, or a changed mesh, builds it.
    _store(tmp_path, built, pipeline="p3").export("Data/a.cgf", "Data/red.mtl")
    _store(tmp_path, built, pipeline=parts_mod.UNVERSIONED_OK_FOR,
           files={**FILES, "Data/a.cgf": b"new"}).export("Data/a.cgf", "Data/red.mtl")
    assert len(built) == 3


def test_a_failure_filed_without_a_build_version_is_tried_again(tmp_path):
    built: list = []
    old = _store(tmp_path, built, pipeline="")
    old._remember("data/a.cgf", old.part_src("Data/a.cgf"),
                  PartRef(sha256=None, geometry_path="Data/a.cgf", error="RuntimeError: no glb"))
    old.flush()
    assert _store(tmp_path, built, pipeline=parts_mod.UNVERSIONED_OK_FOR).export("Data/a.cgf").sha256
    assert len(built) == 1


def test_an_old_merged_body_without_a_build_version_is_merged_again(tmp_path):
    source = [("Data/a.cgf", "Data/red.mtl", None)]
    old = _store(tmp_path, [], pipeline="")
    src = old.src_key(["Data/a.cgf", "Data/a.cgfm", "Data/red.mtl"], extra=repr([None]))
    old._remember("w.cdf", src, PartRef(sha256="body", bytes=3))
    blob = old.path_of("body")
    blob.write_bytes(b"glb")
    old.flush()

    def merged(made_at):
        os.utime(blob, (made_at, made_at))
        store = _store(tmp_path, [], pipeline=parts_mod.UNVERSIONED_OK_FOR)
        return store.export_composite("w.cdf", source).cached

    assert merged(parts_mod._MERGED_SINCE - 1) is False
    assert merged(parts_mod._MERGED_SINCE + 1) is True
