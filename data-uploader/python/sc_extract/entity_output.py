"""How an extracted entity reaches the disk: file names, JSON the uploader can
parse, one file per entity, and one bad record costing only itself."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Callable, Dict, Optional, Tuple

from .dataforge import Record


def _safe_filename(name: str) -> str:
    keep = "".join(c if (c.isalnum() or c in "._-") else "_" for c in name)
    return keep[:180] or "unnamed"


# More broken records than this in one run is a layout change, not an odd record.
_MAX_FAILED_RECORDS = 20


def _finite(v: Any) -> Any:
    """``v`` with every NaN / Infinity replaced by None."""
    if isinstance(v, float):
        return v if math.isfinite(v) else None
    if isinstance(v, dict):
        return {k: _finite(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_finite(x) for x in v]
    return v


def json_text(obj: Any, indent: Optional[int] = None) -> str:
    """JSON the uploader can parse. ``json.dumps`` writes a non-finite float as
    ``NaN`` / ``Infinity``, which ``JSON.parse`` rejects — one such number in
    ``raw`` cost the whole entity. It becomes null instead."""
    try:
        return json.dumps(obj, ensure_ascii=False, indent=indent, allow_nan=False)
    except ValueError:
        return json.dumps(_finite(obj), ensure_ascii=False, indent=indent, allow_nan=False)


class EntityOutput:
    """Base of the extractor: guarded projection and collision-free files."""

    on_log: Callable[[str, str], None]

    # ── one bad record ────────────────────────────────────────────────────────
    #: Records whose projection failed in this run, as manifest warnings.
    failed_records: Tuple[str, ...] = ()

    def _guard(self, kind: str, r: Record, project: Callable[[Any], None]) -> None:
        """``project(r)``; an unexpected record costs itself, not the run.

        Never silent: logged here and listed in the manifest's ``warnings``.
        More than ``_MAX_FAILED_RECORDS`` failures mean the record layout
        changed, and then the run must stop instead of uploading a build full
        of holes. Disk and memory errors are never the record's fault."""
        try:
            project(r)
        except (OSError, MemoryError):
            raise
        except Exception as exc:  # noqa: BLE001 — any shape surprise in one record
            msg = f"{kind}: {r.name} skipped: {type(exc).__name__}: {exc}"
            self.failed_records += (msg,)
            self.on_log("warn", msg)
            if len(self.failed_records) > _MAX_FAILED_RECORDS:
                raise RuntimeError(f"{len(self.failed_records)} records failed to project — "
                                   f"the DataCore layout changed? last: {msg}") from exc

    # ── one file per entity ───────────────────────────────────────────────────
    def _write_entity(self, d: Path, obj: Dict[str, Any]) -> int:
        """Write ``obj`` as ``<className>.json``; returns how many files that
        added. Windows file names ignore case and ``_safe_filename`` folds odd
        characters, so two classes can want one name; the second gets its guid
        appended instead of replacing the first. Two records of the SAME class
        are one entity on the server: the later one replaces the file and adds
        none, and the log names both.
        The uploader keys on ``className`` in the file, never on the name."""
        cls, guid = obj["className"], str(obj["guid"])
        stem = _safe_filename(cls)
        owners = self.__dict__.setdefault("_file_owner", {})
        if owners.setdefault((d.name, stem.lower()), cls) != cls:
            stem = f"{stem}__{guid[:8]}"
        written = self.__dict__.setdefault("_file_guid", {})
        before = written.get((d.name, stem.lower()))
        written[d.name, stem.lower()] = guid
        (d / f"{stem}.json").write_text(json_text(obj, indent=2), encoding="utf-8")
        if before is None:
            return 1
        self.on_log("warn", f"{d.name}: two records are named {cls}: {before} and {guid}; the second one is kept")
        return 0
