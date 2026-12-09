"""Runtime compat shim for opening current (SC 4.x) Data.p4k with scdatatools 1.0.4.

THE PROBLEM
-----------
scdatatools 1.0.4 (released 2022-08-02) fails to open a present-day SC 4.x
``Data.p4k`` with::

    zipfile.BadZipFile: Corrupt extra field 0001 (size=18)

raised from ``scdatatools.p4k.P4KInfo._decodeExtra`` (p4k.py:183).

ROOT CAUSE (verified against the live 147 GB Data.p4k, build LIVE 4.x)
----------------------------------------------------------------------
Every central-directory entry carries a **206-byte** ``extra`` blob laid out as:

    offset 0   tp=0x0001  ln=32   ZIP64 sizes  (file_size, compress_size,
                                                header_offset as 3x u64, plus
                                                8 trailing bytes scdatatools
                                                ignores -- the >=24 branch reads
                                                only the first 24)
    offset 36  ...                SC's *proprietary* signature / encryption
                                   trailer (NOT a sequence of standard
                                   tp/ln extra records). The encryption flag
                                   the loader checks lives at byte 168.

``_decodeExtra`` walks ``extra`` as if the whole blob were a chain of standard
``(tp, ln)`` records (``offset += ln + 4``). After the legit 0x0001/ln=32
record it lands at offset 36, inside SC's signature trailer, and starts
mis-reading random signature bytes as fake extra records. For *most* entries
the bogus length is huge and the loop simply runs off the end harmlessly --
but for some entries (e.g.
``Data/Objects/planets/flora/.../betula_01_sapling_c_dead_bboard_ddna.dds.4a``)
the trailing bytes happen to read as ``tp=0x0001, ln=18``, which hits the
``else: raise BadZipFile`` branch and aborts opening the entire archive.

THE FIX
-------
The only standards-compliant ZIP64 data scdatatools needs is the **first**
0x0001 record. SC's trailer must not be parsed as extra records. We replace
``P4KInfo._decodeExtra`` with a version that:

  * still sets ``is_encrypted`` from byte 168 (unchanged behaviour),
  * decodes the legitimate leading ZIP64 0x0001 record exactly as upstream,
  * **stops** (``break``) instead of ``raise``-ing when it encounters a 0x0001
    record whose length is not one of the known ZIP64 sizes -- i.e. when the
    walk has desynced into SC's signature trailer.

This reads every byte that is actually present and skips the unknown remainder
rather than error-silencing real corruption: a genuinely truncated ZIP64 field
would also have produced unusable size fields, but here the leading record is
complete and valid (proven on live data), so breaking is correct.

USAGE
-----
Import and call :func:`apply_p4k_compat` **before** constructing ``P4KFile``::

    from sc_extract.p4k_compat import apply_p4k_compat
    apply_p4k_compat()
    from scdatatools.p4k import P4KFile
    p4k = P4KFile(r"...\\LIVE\\Data.p4k")

Idempotent. Returns True if the patch was applied (or already present),
False if scdatatools could not be imported.
"""

from __future__ import annotations

import struct
import zipfile

try:
    import zstandard as zstd
except ImportError:  # scdatatools needs it too, so apply_p4k_compat returns False
    zstd = None  # type: ignore[assignment]

_PATCHED_FLAG = "_sc_companion_compat_patched"

#: Compressed bytes per decompressobj call, see :func:`_decompress_sliced`.
_ZSTD_SLICE = 64 * 1024
#: How zstandard refuses input after a finished frame (not a corrupt stream).
_ZSTD_FRAME_DONE = "cannot use a decompressobj multiple times"


def _decodeExtra_tolerant(self) -> None:
    """Drop-in replacement for ``P4KInfo._decodeExtra`` tolerant of SC's trailer.

    Mirrors scdatatools 1.0.4 logic byte-for-byte for the ZIP64 0x0001 record,
    but ``break``s instead of ``raise``-ing on an unknown 0x0001 length, which
    is the signal that the walk has run past the standard extra records into
    SC's proprietary signature trailer.
    """
    # Encryption flag: byte 168 of the extra blob (unchanged from upstream).
    self.is_encrypted = len(self.extra) >= 168 and self.extra[168] > 0x00

    offset = 0
    total = len(self.extra)
    while (offset + 4) < total:
        tp, ln = struct.unpack("<HH", self.extra[offset : offset + 4])
        if tp == 0x0001:
            if ln >= 24:
                counts = struct.unpack("<QQQ", self.extra[offset + 4 : offset + 28])
            elif ln == 16:
                counts = struct.unpack("<QQ", self.extra[offset + 4 : offset + 20])
            elif ln == 8:
                counts = struct.unpack("<Q", self.extra[offset + 4 : offset + 12])
            elif ln == 0:
                counts = ()
            else:
                # Desynced into SC's signature trailer -- the leading ZIP64
                # record has already been consumed. Stop, don't abort the archive.
                break

            idx = 0
            if self.file_size in (0xFFFFFFFFFFFFFFFF, 0xFFFFFFFF):
                self.file_size = counts[idx]
                idx += 1
            if self.compress_size == 0xFFFFFFFF:
                self.compress_size = counts[idx]
                idx += 1
            if self.header_offset == 0xFFFFFFFF:
                self.header_offset = counts[idx]
                idx += 1
        offset += ln + 4


def _decompress_sliced(self, data: bytes) -> bytes:
    """Drop-in for ``scdatatools.p4k.ZStdDecompressor.decompress``, in linear time.

    ``p4k.open(info).read()`` hands the whole compressed entry to one
    ``decompressobj().decompress()`` call, and zstandard (measured on 0.12) grows
    that call's result by re-copying it, so its cost is quadratic in the output:
    ~107 s for the 337 MB DataCore on an idle machine. Feeding the same stream in
    bounded slices bounds each call's output, so the copying stays linear (~1 s).
    The decoder and the bytes it produces do not change.

    Stream end and corruption keep upstream's outcomes: input past the end of the
    frame is dropped, while a corrupt stream yields ``b""`` for the failing call.
    """
    parts = []
    view = memoryview(data)
    try:
        for start in range(0, len(view), _ZSTD_SLICE):
            parts.append(self._decomp.decompress(view[start : start + _ZSTD_SLICE]))
    except zstd.ZstdError as exc:
        self.eof = True
        if _ZSTD_FRAME_DONE not in str(exc):
            return b""
    return b"".join(parts)


def p4k_end_rec_data(fp):
    """``zipfile._EndRecData`` with one meaning of ``_ECD_LOCATION`` on every Python.

    CPython's CVE-2025-8291 fix (3.10.19 / 3.11.14 / 3.12.12 and newer) changed
    that field for a ZIP64 archive: it used to be the offset of the plain
    end-of-central-directory record, now it is the offset of the ZIP64 record
    in front of it. scdatatools and :mod:`sc_extract.p4k_index` subtract both
    ZIP64 records themselves, so with the new meaning every real Data.p4k fails
    with "Bad magic number for central directory". Restore the old meaning.
    """
    endrec = zipfile._EndRecData(fp)
    if endrec and endrec[zipfile._ECD_SIGNATURE] == zipfile.stringEndArchive64:
        location = endrec[zipfile._ECD_LOCATION]
        fp.seek(location)
        if fp.read(4) == zipfile.stringEndArchive64:
            endrec[zipfile._ECD_LOCATION] = (
                location + zipfile.sizeEndCentDir64 + zipfile.sizeEndCentDir64Locator
            )
    return endrec


class _ZipfileForP4K:
    """The ``zipfile`` module as scdatatools.p4k sees it: only the end record differs.

    Scoped to that one module, so stdlib ``ZipFile`` users in this process keep
    the interpreter's own (patched) behaviour.
    """

    _EndRecData = staticmethod(p4k_end_rec_data)

    def __getattr__(self, name):
        return getattr(zipfile, name)


def apply_p4k_compat() -> bool:
    """Monkeypatch scdatatools so the current SC 4.x Data.p4k opens, and reads fast.

    Idempotent; safe to call multiple times. Returns True if patched (or
    already patched), False if scdatatools is not importable.
    """
    try:
        from scdatatools import p4k as scd_p4k
        from scdatatools.p4k import P4KInfo, ZStdDecompressor
    except ImportError:
        return False

    if getattr(P4KInfo, _PATCHED_FLAG, False):
        return True

    scd_p4k.zipfile = _ZipfileForP4K()
    P4KInfo._decodeExtra = _decodeExtra_tolerant
    ZStdDecompressor.decompress = _decompress_sliced
    setattr(P4KInfo, _PATCHED_FLAG, True)
    return True
