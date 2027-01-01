"""Run cgf-converter with a time limit that a busy PC cannot use up.

The limit used to be 600 s on the clock. The converter runs below everything
else on the PC, so next to a game it may get almost no CPU: on 2027-01-01 the
PC was 89 % busy with other programs, a six-second conversion ran out of its ten
minutes, and ten armor packages were not built (`TimeoutExpired`). Nothing was
wrong with those meshes.

So the clock only ends a converter that stands still. One that gets on, however
slowly, may work until it has used the limit as CPU time, or :data:`WALL_MAX_S`.
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
from typing import Any, Callable, List, Optional

#: CPU seconds one conversion may use; on the clock, the earliest end of one that stands still.
LIMIT_S = 600.0
#: The end on the clock, also for one that still gets on.
WALL_MAX_S = 3600.0
#: Less CPU than this over :data:`STILL_WINDOW_S` = it stands still.
STILL_CPU_S = 1.0
STILL_WINDOW_S = 300.0
#: A line this often while it runs: the host's stall watchdog ends a silent job.
SIGN_OF_LIFE_S = 120.0
_POLL_S = 5.0


class ConverterTimeout(subprocess.TimeoutExpired):
    """`TimeoutExpired` without the command line, which filled the whole log line."""

    def __init__(self, cmd: List[str], seconds: float, cpu: Optional[float]) -> None:
        super().__init__(cmd, seconds)
        self.cpu = cpu

    def __str__(self) -> str:
        used = "" if self.cpu is None else f" ({self.cpu:.0f} s of CPU)"
        return f"timed out after {self.timeout:.0f} s{used}"


def cpu_seconds(proc: "subprocess.Popen[bytes]") -> Optional[float]:
    """CPU time the process has used, or None where it cannot be read."""
    if sys.platform != "win32":
        try:
            with open(f"/proc/{proc.pid}/stat", encoding="ascii", errors="replace") as fh:
                fields = fh.read().rsplit(")", 1)[1].split()
            return (int(fields[11]) + int(fields[12])) / os.sysconf("SC_CLK_TCK")
        except (OSError, ValueError, IndexError):
            return None
    import ctypes
    from ctypes import wintypes
    made, ended, kernel, user = (wintypes.FILETIME() for _ in range(4))
    ok = ctypes.windll.kernel32.GetProcessTimes(
        wintypes.HANDLE(int(proc._handle)), ctypes.byref(made), ctypes.byref(ended),  # type: ignore[attr-defined]
        ctypes.byref(kernel), ctypes.byref(user))
    if not ok:
        return None
    return sum((t.dwHighDateTime << 32) + t.dwLowDateTime for t in (kernel, user)) / 1e7


class Limit:
    """Decides from (clock, CPU) samples whether a run is over. Pure, no process."""

    def __init__(self) -> None:
        self._mark_at = 0.0
        self._mark_cpu = 0.0
        self._still = False

    def exceeded(self, wall: float, cpu: Optional[float]) -> bool:
        if cpu is None:  # cannot tell slow from stuck: the clock alone, as before
            return wall >= LIMIT_S
        if cpu - self._mark_cpu >= STILL_CPU_S:
            self._mark_at, self._mark_cpu = wall, cpu
        self._still = wall - self._mark_at >= STILL_WINDOW_S
        return cpu >= LIMIT_S or wall >= WALL_MAX_S or (self._still and wall >= LIMIT_S)


def run_converter(cmd: List[str], cwd: str, log: Callable[[str, str], Any],
                  name: str) -> "subprocess.CompletedProcess[bytes]":
    """Like ``subprocess.run(cmd, cwd=cwd, capture_output=True)``; raises
    :class:`ConverterTimeout`. ``name`` is the mesh, for the sign of life."""
    limit = Limit()
    start = said = time.monotonic()
    with subprocess.Popen(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as proc:
        try:
            while True:
                try:
                    out, err = proc.communicate(timeout=_POLL_S)
                    return subprocess.CompletedProcess(cmd, proc.returncode, out, err)
                except subprocess.TimeoutExpired:
                    pass  # communicate() may be called again, no output is lost
                now = time.monotonic()
                cpu = cpu_seconds(proc)
                if limit.exceeded(now - start, cpu):
                    raise ConverterTimeout(cmd, now - start, cpu)
                if now - said >= SIGN_OF_LIFE_S:
                    said = now
                    used = "" if cpu is None else f", {cpu:.0f} s of CPU"
                    log("info", f"  still converting {name} ({(now - start) / 60:.0f} min{used})")
        except BaseException:
            proc.kill()
            raise


__all__ = ["ConverterTimeout", "Limit", "cpu_seconds", "run_converter"]
