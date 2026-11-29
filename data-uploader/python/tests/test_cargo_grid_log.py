"""Cargo-grid gaps roll into one line per run (#417).

`cargoScu` also counts ore/resource containers, which `locate_grids` never sees,
and an empty default-loadout port is a noClass gap by design — neither is a
holotable data gap, so neither may raise a warning. Only noDims / noPos do.
"""
from __future__ import annotations

from sc_extract.dataforge_extract import CodexExtractor


def _extractor():
    ex = CodexExtractor.__new__(CodexExtractor)
    ex._cargo_gaps = {}
    logs: list = []
    ex.on_log = lambda lvl, m: logs.append((lvl, m))
    return ex, logs


def test_ore_pods_without_a_grid_produce_no_warning() -> None:
    ex, logs = _extractor()
    ex._note_cargo_grids("MISC_Prospector", 32, 0, [])
    ex._log_cargo_grid_gaps()
    assert [lvl for lvl, _ in logs] == ["info"]
    assert "sum differs" in logs[0][1]


def test_empty_default_ports_roll_up_at_info() -> None:
    ex, logs = _extractor()
    ex._note_cargo_grids("RSI_Aurora_MR", 3, 0, [{"port": "hardpoint_cargogrid", "reason": "noClass"}])
    ex._log_cargo_grid_gaps()
    assert all(lvl == "info" for lvl, _ in logs)
    assert "noClass 1" in logs[-1][1]


def test_dims_and_pos_gaps_raise_one_warning_naming_the_worst_ships() -> None:
    ex, logs = _extractor()
    ex._note_cargo_grids("DRAK_Mule", 2, 0, [{"port": "hardpoint_cargogrid", "reason": "noDims"}])
    ex._note_cargo_grids("MISC_Hull_C", 4608, 0,
                         [{"port": f"hardpoint_cargogrid_{i}", "reason": "noPos"} for i in range(3)])
    ex._note_cargo_grids("RSI_Aurora_MR", 3, 0, [{"port": "hardpoint_cargogrid", "reason": "noClass"}])
    ex._note_cargo_grids("MISC_Prospector", 32, 0, [])
    ex._log_cargo_grid_gaps()
    warns = [m for lvl, m in logs if lvl == "warn"]
    assert len(warns) == 1
    line = warns[0]
    assert line.startswith("cargo grids: 3 ship(s)")
    assert "noPos 3" in line and "noDims 1" in line and "noClass 1" in line
    assert line.index("MISC_Hull_C") < line.index("DRAK_Mule") < line.index("RSI_Aurora_MR")
    assert "MISC_Prospector" not in line


def test_the_rollup_lists_at_most_twenty_ships() -> None:
    ex, logs = _extractor()
    for i in range(25):
        ex._note_cargo_grids(f"SHIP_{i:02d}", 1, 0, [{"port": "hardpoint_cargogrid", "reason": "noPos"}])
    ex._log_cargo_grid_gaps()
    line = logs[-1][1]
    assert logs[-1][0] == "warn"
    assert "SHIP_19" in line and "SHIP_20" not in line and "+5 more" in line


def test_a_fully_located_ship_logs_nothing() -> None:
    ex, logs = _extractor()
    ex._note_cargo_grids("CRUS_C2", 696, 696, [])
    ex._log_cargo_grid_gaps()
    assert logs == []
