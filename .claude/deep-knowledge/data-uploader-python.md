# Data Uploader Python Sidecar

The Data Uploader ships an embedded Python interpreter
(`data-uploader/resources/python/python.exe`) downloaded by
`scripts/fetch-embedded-python.js` from
[astral-sh/python-build-standalone](https://github.com/astral-sh/python-build-standalone).
The sidecar source is in `data-uploader/python/sc_extract/`.

## The embedded Python is 3.11, pinned from both sides

- **Floor 3.11:** Pillow 13 requires it, and every Pillow 12.x carries critical
  advisories (2026-12-09; the sidecar ran 3.10 until then, EOL since 2026-10).
- **Ceiling 3.11:** scdatatools 1.0.4, the newest release, imports
  `distutils.util`, which Python 3.12 removed. "It imports on my 3.12" only holds
  when setuptools' distutils shim happens to be installed.

numpy no longer decides this: scdatatools' `numpy~=1.21.5` is bypassed by
`--no-deps` (next section) and numpy 1.26.4 has cp39 to cp312 wheels.

### Bumping rules

- **Open the real `Data.p4k` before shipping any Python bump, patch level
  included.** The test suite reads only small archives, and CPython's
  CVE-2025-8291 fix (3.10.19 / 3.11.14 / 3.12.12) changed what
  `zipfile._EndRecData` returns for ZIP64, so every real archive failed with "Bad
  magic number for central directory" while the synthetic ones passed.
  `p4k_compat.p4k_end_rec_data` restores one meaning; `tests/test_p4k_end_record.py`
  covers both.
- Compare bytes old against new: open the archive with both interpreters, read
  the same sample (DataCore and encrypted entries included), compare one hash.
- xxhash and zstandard have to leave scdatatools' ranges: their old pins have no
  wheel past cp310 and zstandard 0.12 does not compile on 3.12.

## scdatatools installs with `--no-deps` (since 2026-10-02)

scdatatools 1.0.4 is the newest release and its metadata pins three deps that
carry security advisories (`pycryptodome~=3.12.0`, `sentry-sdk==1.5.8`,
`numpy~=1.21.5`). So it lives alone in `python/requirements-nodeps.txt` and
`fetch-embedded-python.js` installs it with `--no-deps` **after**
`requirements.txt`, which pins every runtime dep of scdatatools itself — the
three patched ones deliberately outside its ranges, the rest at what the old
full resolve picked. Consequences:

- `pip check` in the embedded Python reports only "has
  requirement … but you have …" lines. That is expected; any OTHER line (a
  "requires X, which is not installed") means a dep went missing from
  `requirements.txt`.
- A new scdatatools version must have its `scdatatools.egg-info/requires.txt`
  mirrored into `requirements.txt` — `--no-deps` pulls in nothing on its own.
- Verified on 2026-10-02 with the live `Data.p4k`: 1.37M entries listed,
  encrypted entries decrypted (pycryptodome 3.23 AES), all sidecar tests green.

## Local-dev fallback

The bridge (`src/main/python-bridge.ts`) looks for the interpreter in
this order: `$SC_EXTRACT_PYTHON` env override → `process.resourcesPath/python/python.exe`
(packaged) → system `python` (dev). For local dev without running
`npm run python:fetch`, the system Python must also be 3.11 with the
`requirements.txt` deps (scdatatools 1.0.4) installed, OR run with
`SC_EXTRACT_PYTHON=...` pointing to a working venv.

> ⚠️ A system `python` that is 3.12 (or anything ≠ 3.11) will still *spawn* and,
> if scdatatools is force-installed, run — but a bare `python` on a default
> Windows box can also resolve to the 0-byte Microsoft Store alias stub, and a
> 3.12 without scdatatools silently drops into **stub mode** (fabricated data,
> exit 0). Prefer `SC_EXTRACT_PYTHON` pointing at a real 3.11 venv for dev.

## Stdout encoding — the cp1252 trap (fixed)

The bridge spawns every sidecar with `-E`, which makes Python ignore
`PYTHONUTF8`/`PYTHONIOENCODING`. On Windows the child's *piped* stdout therefore
defaults to the legacy locale code page (cp1252 on a German box), while the
Node side reads it as UTF-8. The events emit `ensure_ascii=False` JSON, so any
char outside cp1252 (`→`, `…`, smart quotes, CJK/Cyrillic loc strings) used to
raise `UnicodeEncodeError` mid-stream (run dies, exit 1) or mangle to `�`.

Fix (do not regress): `events.py` calls `sys.stdout.reconfigure(encoding="utf-8",
errors="replace")` at import for ALL entrypoints, the bridges pass `-X utf8`
(a CLI flag `-E` does NOT strip), and `emit_event` has a pure-ASCII
`buffer.write` fallback. Keep all three — they are belt-and-suspenders.

## CI

`.github/workflows/data-uploader-build.yml` has these test and build jobs:

- `python-sidecar-test` (ubuntu, Python 3.11) — runs pytest against the
  synthetic fixture, no scdatatools install (pip only installs pytest).
  `test_end_to_end.py` (extract, outlines and 3D build over a P4K it writes itself,
  only the mesh converter is a stand-in) is skipped there.
- `python-end-to-end` (ubuntu, Python 3.11) — the full `requirements.txt` and
  `npm ci`: runs `test_end_to_end.py` and the P4K reader tests that need
  scdatatools. `SC_E2E=1` makes a missing dependency fail instead of skip.
- `build-windows` (windows, triggered by `data-uploader-v*` tag) — runs
  `fetch-embedded-python.js` against PBS Windows 3.11.x + full
  requirements.txt including scdatatools.

The sidecar tests must succeed before the binary publishes.

The PBS download retries transient failures (network errors, 5xx, a stream
that breaks mid-body) 4× with 2s/4s/8s backoff and logs every attempt as
`[fetch-python] download attempt N/4`; a 404 (wrong `PBS_RELEASE`/`ASSET`
pin) fails at once. Added after the `data-uploader-v0.25.2` build died 300 ms
into the first `fetch()` with a bare `fetch failed` on a reachable URL
(2026-09-04). If a build still fails with `[fetch-python] FAILED: download
failed after 4 attempts`, the runner's network was down for ≥14 s — rerun the
job. The retry helper is unit-tested in
`data-uploader/test/fetch-embedded-python.spec.ts`.
