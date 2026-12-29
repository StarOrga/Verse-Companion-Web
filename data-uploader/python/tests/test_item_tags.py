"""``AttachDef.Tags`` is one whitespace-separated string (see test_datacore_paints)."""
from sc_extract.dataforge_extract import _tags


def test_tags_are_read_from_the_string_the_datacore_emits():
    assert _tags({"Tags": "Paint_Starlancer @Paint_Starlancer_Grey"}) == [
        "Paint_Starlancer", "@Paint_Starlancer_Grey"]


def test_a_list_and_nothing_still_work():
    assert _tags({"Tags": ["a", "b"]}) == ["a", "b"]
    assert _tags({"Tags": ""}) == [] and _tags({}) == [] and _tags(None) == []
