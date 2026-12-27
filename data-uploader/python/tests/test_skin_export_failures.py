"""3D build: a ship that fails or was never built is counted, not fatal or lost."""
from __future__ import annotations

import json
import sys

import pytest

from sc_extract import skin_export_app as app


@pytest.fixture
def run_main(tmp_path, monkeypatch, capsys):
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps({"ships": [
        {"ship_id": s, "mfr": "AEGS", "ship": s} for s in ("AEGS_A", "AEGS_B", "AEGS_C")]}),
        encoding="utf-8")

    def run(*extra):
        monkeypatch.setattr(sys, "argv", [
            "x", "--p4k", str(tmp_path / "Data.p4k"), "--out", str(tmp_path / "skins"),
            "--converter", str(tmp_path / "conv.exe"), "--manifest", str(manifest),
            "--no-reuse", *extra])
        code = app.main()
        events = [json.loads(ln) for ln in capsys.readouterr().out.splitlines() if ln.startswith("{")]
        return code, next((e["result"] for e in events if e.get("type") == "done"), None)
    return run


def _entry(ship_id):
    return {"ship_id": ship_id, "skins": [{"has_model": True}]}


def test_one_failing_ship_does_not_end_a_serial_run(run_main, monkeypatch):
    class Run:
        pkg = None

        def __init__(self, *_a, **_k):
            pass

        def build(self, ref):
            if ref.ship_id == "AEGS_B":
                raise ValueError("odd mesh")
            return _entry(ref.ship_id), None
    monkeypatch.setattr(app, "_ShipRun", Run)
    code, result = run_main("--workers", "1", "--max-workers", "1")
    assert code == 0
    assert [s["ship_id"] for s in result["ships"]] == ["AEGS_A", "AEGS_C"]
    assert result["verdict"]["reasons"] == {"build failed: ValueError": ["AEGS_B"]}


def test_ships_no_worker_took_are_in_the_verdict(run_main, monkeypatch):
    def all_workers_died(_args, jobs, _workers, _total, _done, results, *_a, **_k):
        results[jobs[0][0]] = (_entry(jobs[0][1].ship_id), None)
        return {"hits": 0, "misses": 0, "ships": 1, "peak": 2}
    monkeypatch.setattr(app, "_build_parallel", all_workers_died)
    monkeypatch.setattr(app, "_total_ram_gb", lambda: 64.0)
    code, result = run_main("--workers", "2", "--max-workers", "2")
    assert code == 0
    assert result["verdict"]["ships_without_models"] == 2
    assert result["verdict"]["reasons"] == {"not built (no worker left)": ["AEGS_B", "AEGS_C"]}


class _NoShipBuilds:
    """Every ship raises; the standalone packages of the same run still build."""

    def __init__(self, *_a, **_k):
        self.pkg = self
        self.store = self
        self.hits = self.misses = 0
        self.failed: list = []
        self.withheld: list = []
        self.rows: list = []

    def build(self, ref):
        raise ValueError(f"odd mesh {ref.ship_id}")

    def standalone(self, kind, _names, _limit):
        return [{"kind": kind}]

    def flush(self):
        pass


def test_packages_are_built_when_every_ship_failed(run_main, monkeypatch):
    monkeypatch.setattr(app, "_ShipRun", _NoShipBuilds)
    code, result = run_main("--workers", "1", "--max-workers", "1",
                            "--package", "--fps", "--items", "--armor")
    assert code == 0
    assert result["ships"] == []
    assert [f["ship_id"] for f in result["failed_ships"]] == ["AEGS_A", "AEGS_B", "AEGS_C"]
    assert [result[k][0]["kind"] for k in ("fpsPackages", "itemPackages", "armorPackages")] \
        == ["fps", "items", "armor"]


def test_a_run_for_ships_only_still_fails_when_none_was_built(run_main, monkeypatch):
    monkeypatch.setattr(app, "_ShipRun", _NoShipBuilds)
    code, result = run_main("--workers", "1", "--max-workers", "1", "--package")
    assert code == 1
    assert result is None
