"""A copy that breaks halfway never leaves a file a cache trusts by its name."""
from __future__ import annotations

import io
import os
import shutil
from pathlib import Path

import pytest

from sc_extract import build_cache, model_render
from sc_extract.assets3d import parts


@pytest.fixture
def disk_full(monkeypatch):
    def half(src, dst, **_kw):
        Path(dst).write_bytes(Path(src).read_bytes()[:3])
        raise OSError(28, "No space left on device")

    def half_write(self, data):
        with open(self, "wb") as f:
            f.write(data[:3])
        raise OSError(28, "No space left on device")

    def arm():
        monkeypatch.setattr(shutil, "copyfile", half)
        monkeypatch.setattr(Path, "write_bytes", half_write)
    return arm


def test_seeding_without_hard_links(tmp_path, monkeypatch, disk_full):
    blob = tmp_path / "skins-4.2" / "_parts" / ("a" * 64 + ".glb")
    blob.parent.mkdir(parents=True)
    blob.write_bytes(b"whole blob")

    def no_link(*_a):
        raise OSError("not supported by this file system")
    monkeypatch.setattr(os, "link", no_link)
    disk_full()
    build_cache.seed_from_previous(tmp_path / "skins-4.3")
    assert list((tmp_path / "skins-4.3" / "_parts").iterdir()) == []


def test_preview_cache(tmp_path, disk_full):
    Image = pytest.importorskip("PIL.Image")
    from sc_extract.images import AssetExtractor
    buf = io.BytesIO()
    Image.new("RGBA", (8, 8), (255, 0, 0, 255)).save(buf, "PNG")

    class P4K:
        namelist = staticmethod(lambda: ["Data/UI/a.dds"])
        getinfo = staticmethod(lambda n: n)
        open = staticmethod(lambda _i: io.BytesIO(buf.getvalue()))
    ex = AssetExtractor(P4K, tmp_path / "run", cache_dir=tmp_path / "cache")
    disk_full()
    assert ex.resolve("UI/a.tif") == "a.webp"
    assert list((tmp_path / "cache").iterdir()) == []


def test_model_render(tmp_path, monkeypatch, disk_full):
    renders, scratch = tmp_path / "renders", tmp_path / "scratch"
    scratch.mkdir()
    raw = scratch / "raw.glb"
    raw.write_bytes(b"raw glb")

    def render(_raw, still, _log):
        still.write_bytes(b"whole picture")
        return True
    monkeypatch.setattr(model_render, "render_glb", render)
    monkeypatch.setattr(parts.glb_materials, "strip_to_geometry", lambda *a: None)
    monkeypatch.setattr(parts.glb_materials, "read_glb", lambda p: ({"meshes": [{"primitives": [1]}]}, b""))
    monkeypatch.setattr(parts, "glb_bounds", lambda p: None)

    def optimize(src, out, *_a):
        os.link(src, out)
        disk_full()
    store = parts.PartStore(tmp_path / "_parts", lambda p: b"", lambda p: True, Path("conv.exe"),
                            optimize, tmp_path / "w")
    store.render_dir = renders
    assert store._publish(raw, scratch, "Data/a.cga").sha256
    assert list(renders.iterdir()) == []
