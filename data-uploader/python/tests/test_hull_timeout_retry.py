"""A hull or part that ran out of time is built again on the next run, not cached."""
from __future__ import annotations

import json
from subprocess import TimeoutExpired
from types import SimpleNamespace

import pytest

from sc_extract import skin_export_app as app
from sc_extract.hull3d import EXPORT_FORMAT, Hull3DExporter, HullExportConfig
from sc_extract.ship_discovery import ShipRef

TIMEOUT = TimeoutExpired("conv.exe", 600)


class _P4K:
    def infolist(self):
        return []


@pytest.mark.parametrize("exc,cached", [(TIMEOUT, False), (OSError(28, "No space left"), False),
                                        (RuntimeError("no usable glb"), True)])
def test_only_a_hull_the_converter_refuses_is_cached(tmp_path, monkeypatch, exc, cached):
    def fail(*_a, **_k):
        raise exc
    monkeypatch.setattr(Hull3DExporter, "_export_hull", fail)
    exporter = Hull3DExporter(_P4K(), HullExportConfig(
        cgf_converter=tmp_path / "conv.exe", out_dir=tmp_path / "out", work_dir=tmp_path / "work"))
    paint = SimpleNamespace(id="standard", name="Standard", description="", source="factory",
                            name_verified=True, mtl="a.mtl", icon_dds=None)
    exporter.export_ship(SimpleNamespace(ship_id="SHIP", paints=[paint]))
    assert (app._cached_catalog(tmp_path / "out", "SHIP") is not None) is cached


def test_a_timeout_cached_by_an_older_version_is_built_again(tmp_path):
    (tmp_path / "SHIP").mkdir()
    (tmp_path / "SHIP" / "skins.json").write_text(json.dumps(
        {"format": EXPORT_FORMAT, "skins": [{"id": "standard", "model": None, "error": str(TIMEOUT)}]}))
    assert app._cached_catalog(tmp_path, "SHIP") is None


def test_a_hull_that_timed_out_is_named_as_failed():
    refs = [ShipRef(n, "M", n, n) for n in ("SLOW", "REFUSED")]
    results = {0: ({"ship_id": "SLOW"}, {"ship_id": "SLOW", "reason": "timed out", "retry": True}),
               1: ({"ship_id": "REFUSED"}, {"ship_id": "REFUSED", "reason": "no glb", "retry": False})}
    assert app._failed_ships(refs, results) == [{"ship_id": "SLOW", "reason": "timed out"}]


def test_a_package_without_a_part_that_timed_out_goes_out_but_is_not_done(tmp_path, monkeypatch):
    from sc_extract.assets3d import ships
    store = SimpleNamespace(unfinished=[], checkpoint=lambda: None, release_raw=lambda: None)
    slow = [True]

    def build(ship_id, _src, _reader, st, _hull, out, _interior):
        out.mkdir(exist_ok=True)
        (out / "package.json").write_text("{}")
        if slow[0]:
            st.unfinished.append("Data/gun.cga")
        return SimpleNamespace(manifest={"placements": [], "parts": {}}, manifest_bytes=2, root_bytes=0,
                               interior_bytes=0, unique_part_bytes=0, locators=None)
    monkeypatch.setattr(ships, "build_ship_package", build)
    pkg = object.__new__(app._PackageBuilder)
    pkg.source = pkg.reader = pkg._interior_raw = None
    pkg.interior, pkg.out, pkg.store, pkg.rows, pkg._hull_nodes = False, tmp_path, store, [], {}

    assert pkg.build("SHIP", None, None)["failed"] is True
    assert (tmp_path / "SHIP" / "package.json").exists() and not app._package_done(tmp_path / "SHIP")
    slow[0] = False
    assert "failed" not in pkg.build("SHIP", None, None)
    assert app._package_done(tmp_path / "SHIP")
