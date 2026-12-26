"""A full disk or a locked file is not remembered as "this mesh has no part"."""
from __future__ import annotations

from pathlib import Path
from subprocess import TimeoutExpired

import pytest

from sc_extract.assets3d.parts import PartRef, PartStore

SHA = "a" * 64


def _store(tmp_path):
    return PartStore(tmp_path / "_parts", lambda p: b"mesh", lambda p: True, Path("conv.exe"),
                     lambda *a: None, tmp_path / "w")


def _publish(self, raw, scratch, geo):
    self.path_of(SHA).write_bytes(b"glb")
    return PartRef(SHA, 3, geo)


@pytest.mark.parametrize("exc", [OSError(28, "No space left"), FileNotFoundError(2, "conv.exe"),
                                 MemoryError(), TimeoutExpired("conv.exe", 600)])
@pytest.mark.parametrize("composite", [False, True])
def test_the_next_run_tries_again(tmp_path, monkeypatch, exc, composite):
    fail = [True]

    def convert(self, geo, mtl, scratch):
        if fail[0] and geo.endswith("b.cgf"):
            raise exc
        return scratch / "raw.glb"
    monkeypatch.setattr(PartStore, "convert_raw", convert)
    monkeypatch.setattr(PartStore, "_publish", _publish)
    monkeypatch.setattr("sc_extract.assets3d.parts.glb_materials.read_glb", lambda p: ({}, b""))
    monkeypatch.setattr("sc_extract.assets3d.parts.glb_materials.write_glb", lambda *a: None)
    monkeypatch.setattr("sc_extract.assets3d.parts.glb_node_transforms", lambda g: {})
    monkeypatch.setattr("sc_extract.assets3d.parts.merge_glbs", lambda raws: ({}, b""))

    def export(store):
        if composite:  # one of two pieces: never cache a body without it
            return store.export_composite("Data/gun.cdf", [("Data/a.cgf", None, None),
                                                           ("Data/b.cgf", None, None)])
        return store.export("Data/b.cgf")
    store = _store(tmp_path)
    assert export(store).sha256 is None
    assert len(store.unfinished) == 1
    store.save_index()
    fail[0] = False
    assert export(_store(tmp_path)).sha256 == SHA


def test_a_mesh_the_archive_does_not_have_stays_remembered(tmp_path, monkeypatch):
    def convert(self, geo, mtl, scratch):
        raise FileNotFoundError(geo)  # as P4KReader.read raises it
    monkeypatch.setattr(PartStore, "convert_raw", convert)
    store = _store(tmp_path)
    store.export("Data/b.cgf")
    assert store.export("Data/b.cgf").cached


def test_a_timeout_an_older_version_stored_is_tried_again(tmp_path, monkeypatch):
    monkeypatch.setattr(PartStore, "_build", lambda self, geo, mtl: PartRef(SHA, 3, geo))
    store = _store(tmp_path)
    store.index["data/b.cgf"] = {"sha256": None, "bytes": 0, "bounds": None, "src": store.part_src("Data/b.cgf"),
                                 "error": f"TimeoutExpired: {TimeoutExpired('conv.exe', 600)}"}
    assert store.export("Data/b.cgf").sha256 == SHA


def test_node_transforms_lost_to_a_timeout_are_not_remembered(tmp_path, monkeypatch):
    def convert(self, geo, mtl, scratch):
        raise TimeoutExpired("conv.exe", 600)
    monkeypatch.setattr(PartStore, "convert_raw", convert)
    store = _store(tmp_path)
    assert store.helpers("Data/b.cgf") == {}
    assert "helpers:data/b.cgf" not in store.index and store.unfinished == ["Data/b.cgf"]


def test_a_part_that_ran_out_of_time_is_tried_once_per_run(tmp_path, monkeypatch):
    calls = []

    def convert(self, geo, mtl, scratch):
        calls.append(geo)
        raise TimeoutExpired("conv.exe", 600)
    monkeypatch.setattr(PartStore, "convert_raw", convert)
    store = _store(tmp_path)
    for i in range(3):  # three packages use the mesh: node tree, part, piece of two bodies
        store.helpers("Data/b.cgf", "Data/b.mtl")
        assert "TimeoutExpired" in store.export("Data/B.cgf").error
        for gun in ("Data/gun.cdf", "Data/rifle.cdf"):
            assert store.export_composite(gun, [("Data/b.cgf", None, None)]).sha256 is None
        # Every one of them is told that something is missing.
        assert len(store.unfinished) == 4 * (i + 1)
    assert calls == ["Data/b.cgf"]


def test_a_piece_that_ran_out_of_time_is_not_converted_for_the_next_body(tmp_path, monkeypatch):
    calls = []

    def convert(self, geo, mtl, scratch):
        calls.append(geo)
        raise TimeoutExpired("conv.exe", 600)
    monkeypatch.setattr(PartStore, "convert_raw", convert)
    store = _store(tmp_path)
    store.export_composite("Data/gun.cdf", [("Data/b.cgf", None, None)])
    store.export_composite("Data/rifle.cdf", [("Data/b.cgf", None, None)])
    assert calls == ["Data/b.cgf"] and store.unfinished == ["Data/gun.cdf", "Data/rifle.cdf"]
