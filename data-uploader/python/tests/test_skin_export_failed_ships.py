"""Ships a parallel 3D build loses are named in its result."""
from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

from sc_extract import skin_export_app as app
from sc_extract.ship_discovery import ShipRef


def _ref(ship_id: str) -> ShipRef:
    return ShipRef(ship_id, "MFR", ship_id, ship_id)


def test_failed_ships_leave_out_the_ones_without_a_hull():
    refs = [_ref(n) for n in ("BUILT", "NO_HULL", "RAISED", "DIED", "NEVER")]
    results = {
        0: ({"ship_id": "BUILT"}, None),
        1: (None, None),
        2: (None, {"ship_id": "RAISED", "paints": 0, "reason": "build failed: KeyError"}),
        3: (None, {"ship_id": "DIED", "paints": 0, "reason": "worker died (exit 1)"}),
    }
    assert app._failed_ships(refs, results) == [
        {"ship_id": "RAISED", "reason": "build failed: KeyError"},
        {"ship_id": "DIED", "reason": "worker died (exit 1)"},
        {"ship_id": "NEVER", "reason": "never built: no worker left"},
    ]


def test_a_run_whose_workers_all_die_names_the_ships_it_lost(tmp_path: Path, monkeypatch, capsys):
    # Real spawned workers: the archive does not exist, so none of them gets as
    # far as its first ship. Only the cached ship used to be in the result, and
    # nothing in it said that two more had been asked for.
    monkeypatch.setattr(app, "_total_ram_gb", lambda: 64.0)
    monkeypatch.setattr(app, "_fully_cached", lambda args, ref: (
        {"ship_id": "CACHED", "skins": [], "cached": True} if ref.ship_id == "CACHED" else None))
    argv = ["skin_export_app", "--p4k", str(tmp_path / "missing.p4k"), "--out", str(tmp_path / "out"),
            "--converter", str(tmp_path / "conv.exe"), "--workers", "2", "--max-workers", "2", "--no-reuse"]
    for name in ("CACHED", "LOST_A", "LOST_B"):
        argv += ["--ship", f"{name}:MFR:{name}:{name}"]
    monkeypatch.setattr(sys, "argv", argv)

    assert app.main() == 0

    events = [json.loads(line) for line in capsys.readouterr().out.splitlines() if line.startswith("{")]
    result = next(e["result"] for e in events if e["type"] == "done")
    assert [s["ship_id"] for s in result["ships"]] == ["CACHED"]
    assert [f["ship_id"] for f in result["failed_ships"]] == ["LOST_A", "LOST_B"]


def _catalog(out: Path, ship_id: str, **hull) -> None:
    (out / ship_id).mkdir(parents=True)
    (out / ship_id / "skins.json").write_text(json.dumps({"format": app.EXPORT_FORMAT, "skins": [
        {"id": "standard", "icon": None, **hull}, {"id": "red", "icon": "icons/red.webp"}]}), encoding="utf-8")
    (out / ship_id / "icons").mkdir()
    (out / ship_id / "icons" / "red.webp").write_bytes(b"webp")


def test_a_hull_that_failed_for_good_is_withheld_on_every_run_and_costs_no_attempt(tmp_path: Path):
    _catalog(tmp_path, "FAILED", model=None, error="converter crashed")
    _catalog(tmp_path, "NO_PAINT", model=None)
    args = SimpleNamespace(skip_existing=True, out=tmp_path, package=False)
    refs = [_ref("FAILED"), _ref("NO_PAINT")]
    results = {i: (app._fully_cached(args, r), None) for i, r in enumerate(refs)}
    assert all(entry for entry, _ in results.values())  # neither goes through the build again
    assert app._failed_ships(refs, results) == []
    assert app._withheld_ships(refs, results) == [{"ship_id": "FAILED", "reason": "converter crashed"}]
    # A time-out carries the same text, but may build next time.
    results = {0: ({"ship_id": "FAILED", "hull_error": "timed out"}, {"reason": "timed out", "retry": True})}
    assert app._withheld_ships(refs[:1], results) == []
    assert len(app._failed_ships(refs[:1], results)) == 1


def test_a_ship_whose_hull_or_icon_file_is_gone_is_built_again(tmp_path: Path):
    _catalog(tmp_path, "SHIP", model="models/a.glb")
    assert app._cached_catalog(tmp_path, "SHIP") is None
    (tmp_path / "SHIP" / "models").mkdir()
    (tmp_path / "SHIP" / "models" / "a.glb").write_bytes(b"glb")
    assert app._cached_catalog(tmp_path, "SHIP") is not None
    (tmp_path / "SHIP" / "icons" / "red.webp").unlink()
    assert app._cached_catalog(tmp_path, "SHIP") is None
