"""The ZIP64 end record must resolve the same on every Python patch level (CVE-2025-8291)."""

import io
import struct
import zipfile

import pytest

from sc_extract.p4k_compat import p4k_end_rec_data

_CD_SIZE, _CD_OFFSET = 0, 100


def _zip64_tail(prefix: bytes) -> bytes:
    eocd64 = struct.pack(zipfile.structEndArchive64, zipfile.stringEndArchive64, 44, 45, 45,
                         0, 0, 0, 0, _CD_SIZE, _CD_OFFSET)
    locator = struct.pack(zipfile.structEndArchive64Locator,
                          zipfile.stringEndArchive64Locator, 0, len(prefix), 1)
    eocd = struct.pack(zipfile.structEndArchive, zipfile.stringEndArchive,
                       0, 0, 0xFFFF, 0xFFFF, 0xFFFFFFFF, 0xFFFFFFFF, 0)
    return prefix + eocd64 + locator + eocd


def _start_dir(endrec) -> int:
    """scdatatools' and P4KIndex' computation of the central directory's start."""
    concat = endrec[zipfile._ECD_LOCATION] - endrec[zipfile._ECD_SIZE] - endrec[zipfile._ECD_OFFSET]
    concat -= zipfile.sizeEndCentDir64 + zipfile.sizeEndCentDir64Locator
    return endrec[zipfile._ECD_OFFSET] + concat


def test_zip64_central_directory_start():
    fp = io.BytesIO(_zip64_tail(b"x" * 100))
    assert _start_dir(p4k_end_rec_data(fp)) == 100


@pytest.mark.parametrize("points_at_zip64_record", [False, True])
def test_both_meanings_of_the_location_field(monkeypatch, points_at_zip64_record):
    data = _zip64_tail(b"x" * 100)
    location = 100 if points_at_zip64_record else 100 + 56 + 20
    endrec = [zipfile.stringEndArchive64, 0, 0, 0, 0, _CD_SIZE, _CD_OFFSET, 0, b"", location]
    monkeypatch.setattr(zipfile, "_EndRecData", lambda _fp: list(endrec))
    assert _start_dir(p4k_end_rec_data(io.BytesIO(data))) == 100


def test_plain_zip_is_left_alone():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("a.txt", b"a")
    assert p4k_end_rec_data(buf) == zipfile._EndRecData(buf)


def test_not_a_zip():
    assert p4k_end_rec_data(io.BytesIO(b"nope")) is None
