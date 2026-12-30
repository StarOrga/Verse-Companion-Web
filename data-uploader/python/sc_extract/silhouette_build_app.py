"""Events-emitting CLI for the silhouette build — consumed by the Electron
data-uploader (see `src/main/silhouette-bridge.ts`). Same JSON-line events
contract (`events.py`) and the same cgf-converter resolution `skin_export_app.py`
uses; wraps `SilhouetteExporter` (mesh -> cached geometry) instead of
`Hull3DExporter` (mesh -> web glb).

Data is 100% from the P4K; the cgf-converter build tool is resolved/provided by
the host (same binary the skin build already ensured — see
`src/main/skin-bridge.ts` `ensureConverter` / `converterPath`).

CLI:
    python -m sc_extract.silhouette_build_app --p4k <Data.p4k> --out <dir> \\
        --converter <cgf-converter.exe> --tool-version 0.31.0 \\
        --build-json '{"channel":"LIVE","patchVersion":"4.9.0","buildNumber":"..."}'
        [--manifest <out>/silhouettes/_build_manifest.json] [--tolerance-m 0.15]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Dict

from .events import count, done, error, item, log, phase, progress
from . import stage_timing
from .live_limits import LiveLimits
from .silhouette_build import build_rows, cache_dir_for, write_skips


def main() -> int:
    ap = argparse.ArgumentParser(description="Events-emitting silhouette build")
    ap.add_argument("--p4k", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path,
                    help="extractor out_dir (reads silhouettes/_build_manifest.json "
                         "by default, writes silhouettes/rows/<kind>__<class>.json)")
    ap.add_argument("--converter", required=True, type=Path)
    ap.add_argument("--tool-version", required=True)
    ap.add_argument("--build-json", required=True,
                    help='{"channel":"LIVE","patchVersion":"4.9.0","buildNumber":"..."}')
    ap.add_argument("--manifest", type=Path, default=None,
                    help="defaults to <out>/silhouettes/_build_manifest.json")
    ap.add_argument("--tolerance-m", type=float, default=0.15)
    ap.add_argument("--recipe", default="",
                    help="build recipe of the silhouette output (silhouette@N, build-recipes.ts): "
                         "keys the cache instead of the code, so only a bumped recipe recomputes")
    ap.add_argument("--workers", type=int, default=1,
                    help="meshes converted at once at the start (the host sizes it from the resource limits)")
    ap.add_argument("--max-workers", type=int, default=0,
                    help="most meshes at once the limits can ever ask for while this run goes")
    ap.add_argument("--live-limits", type=Path, default=None,
                    help="file the host rewrites when the limits change (live_limits.py)")
    args = ap.parse_args()

    def on_log(level: str, msg: str) -> None:
        log(level if level in ("info", "warn", "error") else "info", msg)

    exporter = None
    try:
        manifest_path = args.manifest or (args.out / "silhouettes" / "_build_manifest.json")
        if not manifest_path.exists():
            log("warn", f"no silhouette manifest at {manifest_path} — nothing to build")
            done(result={"written": 0, "skipped": 0, "cached": 0})
            return 0
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        entities = manifest.get("entities", [])
        if not entities:
            write_skips(args.out, list(manifest.get("skips") or []))
            log("info", "silhouette manifest is empty — nothing to build")
            done(result={"written": 0, "skipped": 0, "cached": 0})
            return 0
        build: Dict[str, Any] = json.loads(args.build_json)

        phase("discover")
        # One line per step that can block: a stall report names the last one.
        log("info", "loading p4k reader")
        from .p4k_compat import apply_p4k_compat
        apply_p4k_compat()
        from .p4k_index import open_p4k
        from .silhouette_export import SilhouetteExportConfig, SilhouetteExporter

        log("info", f"opening {args.p4k}")
        p4k = open_p4k(args.p4k)
        log("info", f"opened: {len(p4k.namelist())} entries; {len(entities)} entities to silhouette")

        cfg = SilhouetteExportConfig(
            cgf_converter=args.converter, work_dir=args.out / "_silhouette_work",
            cache_dir=cache_dir_for(args.out), tool_version=args.tool_version, on_log=on_log,
            recipe=args.recipe,
        )
        exporter = SilhouetteExporter(p4k, cfg)
        log("info", "pruning silhouette cache")
        pruned = exporter.prune_cache()
        if pruned:
            log("info", f"silhouette cache: dropped {pruned} entr(y/ies) of older silhouette code")
        live = LiveLimits(args.workers, args.live_limits).start()
        cap = max(args.workers, args.max_workers, live.workers)
        exporter.use_processes(cap, lambda: live.workers)

        log("info", "probing GPU raster")
        from . import silhouette_gpu
        from .silhouette import raster_backend
        backend = raster_backend()
        if backend == "gpu":
            from .gpu_share import gpu_share
            share = gpu_share()
            log("info", f"silhouette raster: GPU ({silhouette_gpu.status()['name']})"
                        + (f", share {share}%" if share < 100 else ""))
        elif os.environ.get("SC_USE_GPU", "").strip() == "1":
            log("info", f"silhouette raster: CPU — GPU requested but unavailable "
                        f"({silhouette_gpu.status()['reason']})")
        else:
            log("info", "silhouette raster: CPU")
        silhouette_gpu.set_disable_hook(
            lambda reason: log("warn", f"silhouette raster: GPU failed ({reason}) — CPU from here on"))

        phase("extract", pct=0)
        last_pct = -1
        t0, before = time.perf_counter(), stage_timing.snapshot()

        def on_progress(current: int, total: int, detail: str) -> None:
            nonlocal last_pct
            pct = int(current / max(total, 1) * 100)
            if pct != last_pct:
                last_pct = pct
                phase("extract", pct=pct)
            progress("entities", current=current, total=total, detail=detail)

        stats = build_rows(
            exporter, entities, out_dir=args.out, build=build, tolerance_m=args.tolerance_m,
            workers=args.workers, log=on_log, on_progress=on_progress, on_count=count,
            manifest_skips=manifest.get("skips") or [],
            live_workers=lambda: live.workers, max_workers=cap, on_item=item,
        )
        wall = time.perf_counter() - t0
        workers = max(1, int(stats.get("peakWorkers") or args.workers))
        # Same per-run accounting as skin_export_app: names the bottleneck.
        # With several worker threads the booked seconds are summed over them.
        log("info", f"silhouette timing ({wall:.1f}s wall, {workers} worker(s), "
                    f"{backend} raster): "
                    f"{stage_timing.summary(stage_timing.since(before), wall * workers)}")
        exporter.close(kill=bool(stats.get("abandoned")))
        done(result=stats)
        if stats.get("abandoned"):
            # A mesh blew its time budget and its worker thread cannot be killed;
            # the interpreter would wait for it at exit. The result is out, so leave now.
            sys.stdout.flush()
            sys.stderr.flush()
            os._exit(0)
        return 0
    except Exception as exc:  # noqa: BLE001 — surface as a structured error event
        error(f"{type(exc).__name__}: {exc}")
        if exporter is not None:
            exporter.close(kill=True)
        # Same as above: an abandoned worker must not hold the interpreter at exit.
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(1)


if __name__ == "__main__":
    sys.exit(main())
