"""The silhouette build names every step that can block before it starts, so a
stall report's last log line says where the job hung."""
from __future__ import annotations

import json
import sys

import pytest

from sc_extract import p4k_compat, p4k_index, silhouette, silhouette_build_app, silhouette_export


class _Hang(Exception):
    """Stands in for a step that never returns."""


class _Archive:
    def namelist(self):
        return []


def _hang(*_args, **_kwargs):
    raise _Hang


@pytest.mark.parametrize("module, name, last_log", [
    (p4k_compat, "apply_p4k_compat", "loading p4k reader"),
    (p4k_index, "open_p4k", "opening "),
    (silhouette_export.SilhouetteExporter, "prune_cache", "pruning silhouette cache"),
    (silhouette, "raster_backend", "probing GPU raster"),
])
def test_last_log_names_the_step_that_hangs(tmp_path, monkeypatch, capsys, module, name, last_log):
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps({"entities": [{"kind": "ship"}]}), encoding="utf-8")
    monkeypatch.setattr(sys, "argv", [
        "silhouette_build_app", "--p4k", str(tmp_path / "Data.p4k"), "--out", str(tmp_path),
        "--converter", "cgf-converter.exe", "--tool-version", "0", "--build-json", "{}",
        "--manifest", str(manifest),
    ])
    monkeypatch.setattr(p4k_compat, "apply_p4k_compat", lambda: None)
    monkeypatch.setattr(p4k_index, "open_p4k", lambda _path: _Archive())
    monkeypatch.setattr(silhouette_export.SilhouetteExporter, "use_processes", lambda *_a: None)
    monkeypatch.setattr(module, name, _hang)

    def leave(code):
        raise SystemExit(code)  # main() ends a failed run with os._exit

    monkeypatch.setattr(silhouette_build_app.os, "_exit", leave)
    with pytest.raises(SystemExit):
        silhouette_build_app.main()

    events = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert events[-1]["type"] == "error" and "_Hang" in events[-1]["message"]
    logs = [e for e in events if e["type"] == "log"]
    assert logs[-1]["message"].startswith(last_log)
    assert all(e["level"] == "info" for e in logs)
