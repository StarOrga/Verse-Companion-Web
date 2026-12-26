"""Ships a parallel 3D build loses are named in its result."""
from __future__ import annotations

import json
import sys
from pathlib import Path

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
