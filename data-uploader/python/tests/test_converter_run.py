"""The converter's time limit tells a busy PC from a converter that hangs.

2027-01-01: next to other programs at 89 % CPU, four conversions ran out of
600 s on the clock with almost no CPU used, and ten armor packages stayed old.
"""
from __future__ import annotations

import sys
import time

import pytest

from sc_extract import converter_run as cr
from sc_extract import skin_export_app as app
from sc_extract.converter_report import is_transient, timed_out


def _ended_at(cpu_at, until=4000):
    limit = cr.Limit()
    return next((t for t in range(5, until, 5) if limit.exceeded(t, cpu_at(t))), None)


def test_a_slow_converter_may_go_on_and_a_stuck_one_ends_at_the_old_limit():
    assert _ended_at(lambda t: t * 0.03, until=3600) is None  # 3 % of one core: starved, but it gets on
    assert _ended_at(lambda t: 2.0) == 600  # started, then nothing
    assert _ended_at(lambda t: None) == 600  # CPU not readable: the clock, as before


def test_a_converter_that_computes_all_the_time_and_one_that_crawls_still_end():
    assert _ended_at(lambda t: float(t)) == 600
    assert _ended_at(lambda t: t * 0.03) == cr.WALL_MAX_S


def test_one_that_stops_after_a_long_slow_start_ends_five_minutes_later():
    assert _ended_at(lambda t: min(t, 1000) * 0.03) in range(1250, 1305)


def test_the_output_comes_back_and_the_cpu_time_is_real(tmp_path, monkeypatch):
    monkeypatch.setattr(cr, "_POLL_S", 0.1)
    monkeypatch.setattr(cr, "SIGN_OF_LIFE_S", 0.2)
    logs, seen = [], []
    real = cr.cpu_seconds
    monkeypatch.setattr(cr, "cpu_seconds", lambda p: seen.append(real(p)) or seen[-1])
    code = "import time,sys\nt=time.process_time()\nwhile time.process_time()-t<0.8: pass\nprint('out'); print('err',file=sys.stderr); sys.exit(3)"
    # A venv's python.exe only starts the real one: its own CPU time stays 0.
    python = getattr(sys, "_base_executable", None) or sys.executable
    r = cr.run_converter([python, "-c", code], str(tmp_path), lambda *a: logs.append(a), "b.cgf")
    assert (r.returncode, r.stdout.strip(), r.stderr.strip()) == (3, b"out", b"err")
    assert max(seen) > 0.3
    assert logs and logs[0][0] == "info" and "still converting b.cgf" in logs[0][1]


def test_a_stuck_process_is_killed_and_the_message_says_why(tmp_path, monkeypatch):
    for name, value in {"_POLL_S": 0.1, "LIMIT_S": 1.0, "STILL_WINDOW_S": 0.5}.items():
        monkeypatch.setattr(cr, name, value)
    t0 = time.monotonic()
    with pytest.raises(cr.ConverterTimeout) as exc:
        cr.run_converter([sys.executable, "-c", "import time; time.sleep(60)"], str(tmp_path), lambda *a: None, "b.cgf")
    assert time.monotonic() - t0 < 20
    assert str(exc.value).startswith("timed out after ") and "sleep" not in str(exc.value)
    assert is_transient(exc.value) and timed_out(f"ConverterTimeout: {exc.value}")


def test_packages_that_stay_old_are_named_in_short_lines(monkeypatch):
    lines = []
    monkeypatch.setattr(app, "log", lambda level, m: lines.append((level, m)))
    app._name_lost_packages([])
    assert lines == []
    app._name_lost_packages([{"className": f"armor_helmet_{i:02d}"} for i in range(43)])
    assert len(lines) == 5 and all(level == "warn" and len(m) < 400 for level, m in lines)
    assert lines[0][1].startswith("packages not built: armor_helmet_00, armor_helmet_01")
    assert [m.endswith("+3 more") for _l, m in lines] == [False, False, False, False, True]
