"""FPS / item / armor packages whose build raises are named in the result."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

from sc_extract import skin_export_app as app
from sc_extract.assets3d import items as items_mod


def _builder(out):
    pkg = object.__new__(app._PackageBuilder)
    pkg.source, pkg.out, pkg.rows, pkg.failed = None, out, [], []
    pkg.store = SimpleNamespace(unfinished=[], checkpoint=lambda: None, flush=lambda: None, render_dir=None)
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
