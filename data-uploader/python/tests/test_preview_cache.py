"""Preview WebPs are encoded once per distinct source DDS, across runs."""
from __future__ import annotations

import io
from pathlib import Path

import pytest

PIL = pytest.importorskip("PIL")
from PIL import Image  # noqa: E402

from sc_extract.images import AssetExtractor, preview_cache_dir  # noqa: E402


class _P4K:
    def __init__(self, files):
        self.files = files

    def namelist(self):
        return list(self.files)

    def getinfo(self, name):
        return name

    def open(self, info):
        return io.BytesIO(self.files[info])


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", (8, 8), (255, 0, 0, 255)).save(buf, "PNG")
    return buf.getvalue()


def test_second_run_copies_from_the_cache(tmp_path, monkeypatch):
    p4k = _P4K({"Data/UI/a.dds": _png()})
    cache = tmp_path / "cache"
    first = AssetExtractor(p4k, tmp_path / "run1", cache_dir=cache)
    assert first.resolve("UI/a.tif") == "a.webp"
    assert len(list(cache.glob("*.webp"))) == 1

    encoded = []
    real_open = Image.open

    def spy(*a, **k):
        encoded.append(1)
        return real_open(*a, **k)

    monkeypatch.setattr(Image, "open", spy)
    second = AssetExtractor(p4k, tmp_path / "run2", cache_dir=cache)
    assert second.resolve("UI/a.tif") == "a.webp"
    assert encoded == []  # served from the cache, not decoded again
    assert (tmp_path / "run2" / "a.webp").read_bytes() == (tmp_path / "run1" / "a.webp").read_bytes()


def test_prune_keeps_exactly_the_current_art(tmp_path):
    cache = tmp_path / "cache"
    cache.mkdir()
    (cache / "old.webp").write_bytes(b"x")
    ex = AssetExtractor(_P4K({"Data/UI/a.dds": _png()}), tmp_path / "run", cache_dir=cache)
    ex.resolve("UI/a.tif")
    assert ex.prune_cache() == 1
    assert [f.name for f in cache.glob("*.webp")] != ["old.webp"]


def test_cache_dir_only_next_to_extract_dirs(tmp_path):
    assert preview_cache_dir(tmp_path / ".sc-companion-extracts" / "LIVE-4.3") == \
        (tmp_path / ".sc-companion-extracts" / "preview-cache").resolve()
    assert preview_cache_dir(tmp_path / "x") is None


def _png_of(color) -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", (8, 8), color).save(buf, "PNG")
    return buf.getvalue()


def _red(path: Path) -> bool:
    r, _g, b, _a = Image.open(path).convert("RGBA").getpixel((4, 4))
    return r > b


def test_same_file_name_in_two_folders_stays_two_pictures(tmp_path):
    p4k = _P4K({"Data/UI/guns/icon.dds": _png_of((255, 0, 0, 255)),
                "Data/UI/hats/Icon.dds": _png_of((0, 0, 255, 255))})
    ex = AssetExtractor(p4k, tmp_path / "run")
    gun, hat = ex.resolve("UI/guns/icon.tif"), ex.resolve("UI/hats/Icon.tif")
    assert gun == "icon.webp" and hat.lower() != gun
    assert _red(tmp_path / "run" / gun) and not _red(tmp_path / "run" / hat)
    # the same source under another spelling is still one file
    assert ex.resolve("UI/HATS/icon.tif").lower() == hat.lower()


def test_a_picture_of_an_earlier_run_is_not_kept(tmp_path):
    (tmp_path / "run").mkdir()
    (tmp_path / "run" / "a.webp").write_bytes(b"half a fi")
    ex = AssetExtractor(_P4K({"Data/UI/a.dds": _png()}), tmp_path / "run")
    assert ex.resolve("UI/a.tif") == "a.webp"
    assert _red(tmp_path / "run" / "a.webp")
