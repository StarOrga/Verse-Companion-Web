"""Re-extracting into the same folder must not leave the last run's output."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from sc_extract import dataforge_extract, extract, missions, starmap


def _cfg(out: Path) -> extract.ExtractConfig:
    return extract.ExtractConfig(p4k_path=out / "missing.p4k", out_dir=out, channel="LIVE",
                                 patch_version="4.0.0", build_number="1")


def _written_dirs() -> set:
    """Every sub-folder the extractor modules write their projections to."""
    found = set()
    for mod in (dataforge_extract, missions, starmap):
        src = Path(mod.__file__).read_text(encoding="utf-8")
        found |= set(re.findall(r'(?:self\.out|out_dir) / "(\w+)"', src))
    return found


@pytest.mark.parametrize("sub", sorted(_written_dirs() - {"previews", "records"}))
def test_every_projection_dir_is_cleared(tmp_path: Path, sub: str):
    old = tmp_path / sub / "gone_since_last_patch.json"
    old.parent.mkdir()
    old.write_text("{}", encoding="utf-8")
    extract._clean_stale_output(tmp_path, include_records=False)
    assert not old.exists()


def test_the_dirs_of_the_audit_are_covered():
    assert {"missions", "locations", "silhouettes", "skins"} <= _written_dirs()


def test_caches_and_the_reused_record_dump_stay(tmp_path: Path):
    for sub in ("icons", "previews", "records"):
        (tmp_path / sub).mkdir()
    extract._clean_stale_output(tmp_path, include_records=False)
    assert sorted(p.name for p in tmp_path.iterdir()) == ["icons", "previews", "records"]


def test_an_aborted_re_extract_does_not_look_finished(tmp_path: Path, monkeypatch):
    # `sc:extract:reuse` and a resume take the manifest as "this extract is complete".
    (tmp_path / "manifest.json").write_text(json.dumps({"build_number": "1"}), encoding="utf-8")
    (tmp_path / "_parts_pending.json").write_text("{}", encoding="utf-8")

    def dies(_cfg):
        raise RuntimeError("killed")

    monkeypatch.setattr(extract, "_stub_extract", dies)
    with pytest.raises(RuntimeError):
        extract.run_extract(_cfg(tmp_path))
    assert not (tmp_path / "manifest.json").exists()
    assert not (tmp_path / "_parts_pending.json").exists()
