"""FPS / item / armor packages whose build raises are named in the result."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

from sc_extract import skin_export_app as app
from sc_extract.assets3d import items as items_mod


def _builder(out):
    pkg = object.__new__(app._PackageBuilder)
    pkg.source, pkg.out, pkg.rows, pkg.failed, pkg.withheld = None, out, [], [], []
    pkg.store = SimpleNamespace(unfinished=[], broken=[], misses=0, fresh=0, checkpoint=lambda: None, flush=lambda: None, render_dir=None)
    return pkg


def test_a_package_that_raises_is_remembered_and_a_class_without_geometry_is_not(tmp_path, monkeypatch):
    def build(cls, *_):
        if cls == "BROKEN":
            raise ValueError("bad mesh")
        return None  # nothing to build for this class

    monkeypatch.setattr(items_mod, "build_item_package", build)
    pkg = _builder(tmp_path)

    assert pkg.standalone("items", ["BROKEN", "EMPTY"], None) == []
    assert pkg.failed == [{"kind": "items", "className": "BROKEN", "reason": "ValueError: bad mesh"}]


@pytest.mark.parametrize("how", ["part missing", "build raises"])
def test_a_package_that_lacks_parts_is_marked_until_it_is_complete(tmp_path, monkeypatch, how):
    """The host skips a marked package, so the complete one on the server stays."""
    folder = tmp_path / items_mod.ITEMS_DIR / "GUN"
    folder.mkdir(parents=True)
    pkg = _builder(tmp_path)
    broken = [True]

    def build(cls, *_):
        if broken[0] and how == "build raises":
            raise OSError(28, "No space left")
        if broken[0]:
            pkg.store.unfinished.append("Data/b.cgf")
        manifest = {"entity": {"className": cls}, "placements": [], "parts": {}, "root": None}
        return SimpleNamespace(manifest=manifest, manifest_bytes=1, root_bytes=0, unique_part_bytes=0)

    monkeypatch.setattr(items_mod, "build_item_package", build)
    pkg.standalone("items", ["GUN"], None)
    assert (folder / "package.retry").exists()
    broken[0] = False
    pkg.standalone("items", ["GUN"], None)
    assert not (folder / "package.retry").exists()


def test_a_model_the_converter_cannot_make_is_named_every_run_and_never_sent(tmp_path, monkeypatch):
    """Remembered in the part index, so the second run converts nothing."""
    from pathlib import Path

    from sc_extract.assets3d.parts import PartStore
    folder = tmp_path / items_mod.ITEMS_DIR / "GUN"
    folder.mkdir(parents=True)
    converted = []

    def convert(self, geo, mtl, scratch):
        converted.append(geo)
        raise RuntimeError("cgf-converter produced no glb")
    monkeypatch.setattr(PartStore, "convert_raw", convert)

    def build(cls, _source, store, _out):
        ref = store.export("Data/gun.cgf")
        manifest = {"entity": {"className": cls}, "placements": [], "parts": {},
                    "root": {"sha256": ref.sha256} if ref.sha256 else None}
        return SimpleNamespace(manifest=manifest, manifest_bytes=1, root_bytes=0, unique_part_bytes=0)
    monkeypatch.setattr(items_mod, "build_item_package", build)
    for _run in range(2):
        pkg = _builder(tmp_path)
        pkg.store = PartStore(tmp_path / "_parts", lambda p: b"mesh", lambda p: True,
                              Path("conv.exe"), lambda *a: None, tmp_path / "w")
        pkg.standalone("items", ["GUN"], None)
        assert pkg.failed == []
        assert pkg.withheld == [{"kind": "items", "className": "GUN",
                                 "reason": "no model: gun.cgf: RuntimeError: cgf-converter produced no glb"}]
        assert (folder / "package.retry").exists()
    assert converted == ["Data/gun.cgf"]


def test_an_item_whose_mesh_is_empty_is_no_failure(tmp_path, monkeypatch):
    monkeypatch.setattr(items_mod, "build_item_package", lambda cls, *_: SimpleNamespace(
        manifest={"entity": {"className": cls}, "placements": [], "parts": {}, "root": None},
        manifest_bytes=1, root_bytes=0, unique_part_bytes=0))
    pkg = _builder(tmp_path)
    assert len(pkg.standalone("items", ["LIGHT"], None)) == 1
    assert pkg.failed == pkg.withheld == []


def test_a_part_asked_for_twice_is_named_once(tmp_path, monkeypatch):
    pkg = _builder(tmp_path)
    monkeypatch.setattr(items_mod, "build_item_package",
                        lambda *_: pkg.store.unfinished.extend(["Data/b.cgf", "Data/a.cgf", "data/B.cgf"]))
    pkg.standalone("items", ["GUN"], None)
    assert pkg.failed[0]["reason"] == "part(s) not built: Data/b.cgf, Data/a.cgf"
