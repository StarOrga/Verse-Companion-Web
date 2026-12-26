"""FPS / item / armor packages whose build raises are named in the result."""
from __future__ import annotations

from types import SimpleNamespace

from sc_extract import skin_export_app as app
from sc_extract.assets3d import items as items_mod


def test_a_package_that_raises_is_remembered_and_a_class_without_geometry_is_not(monkeypatch):
    def build(cls, *_):
        if cls == "BROKEN":
            raise ValueError("bad mesh")
        return None  # nothing to build for this class

    monkeypatch.setattr(items_mod, "build_item_package", build)
    pkg = object.__new__(app._PackageBuilder)
    pkg.source, pkg.out, pkg.rows, pkg.failed = None, None, [], []
    pkg.store = SimpleNamespace(unfinished=[], checkpoint=lambda: None, flush=lambda: None, render_dir=None)

    assert pkg.standalone("items", ["BROKEN", "EMPTY"], None) == []
    assert pkg.failed == [{"kind": "items", "className": "BROKEN", "reason": "ValueError: bad mesh"}]
