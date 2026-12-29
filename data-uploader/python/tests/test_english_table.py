"""A run without the English language table must not end as a success."""
from __future__ import annotations

import io
from types import SimpleNamespace

import pytest

from sc_extract.extract import _load_localizer

EN = "Data/Localization/english/global.ini"
DE = "Data/Localization/german_(germany)/global.ini"


class FakeP4K:
    def __init__(self, files):
        self.files = files

    def namelist(self):
        return list(self.files)

    def getinfo(self, name):
        return SimpleNamespace(name=name)

    def open(self, info):
        data = self.files[info.name]
        if isinstance(data, Exception):
            raise data
        return io.BytesIO(data)


@pytest.mark.parametrize("files", [
    {EN: OSError("bad block"), DE: b"a=b\n"},
    {EN: b"", DE: b"a=b\n"},
    {DE: b"a=b\n"},
    {},
])
def test_a_missing_english_table_ends_the_run(files):
    with pytest.raises(RuntimeError, match="English language table"):
        _load_localizer(FakeP4K(files))


def test_another_broken_language_stays_a_warning():
    loc = _load_localizer(FakeP4K({EN: b"a=b\n", DE: OSError("bad block")}))
    assert loc.languages == ["en"]
