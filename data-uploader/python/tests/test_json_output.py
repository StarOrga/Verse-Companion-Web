"""Files the uploader reads must parse as strict JSON (`JSON.parse`)."""
import json
from types import SimpleNamespace

from sc_extract import dataforge_extract as dx


def _strict(text):
    def refuse(token):
        raise ValueError(f"not JSON: {token}")
    return json.loads(text, parse_constant=refuse)


def _ammo_extractor(tmp_path, value):
    rec = SimpleNamespace(name="AmmoParams.Round", guid="g", filename="a.xml")
    ex = dx.CodexExtractor.__new__(dx.CodexExtractor)
    ex.df = SimpleNamespace(records_by_type_name=lambda t: [rec],
                            record_to_dict=lambda r, max_depth=0: {"_RecordValue_": value})
    ex.out, ex.source, ex.counts = tmp_path, {}, {}
    ex.on_log = lambda *a, **k: None
    ex._bump = lambda k, n: ex.counts.__setitem__(k, n)
    ex._note_silhouette_candidate = lambda *a, **k: None
    return ex


def test_a_non_finite_number_costs_the_value_not_the_entity(tmp_path):
    ex = _ammo_extractor(tmp_path, {"speed": 700.0, "lifetime": float("inf"),
                                    "nested": [{"falloff": float("nan")}]})
    ex.extract_ammunition()
    row = _strict((tmp_path / "ammunition" / "Round.json").read_text(encoding="utf-8"))
    assert row["speed"] == 700.0
    assert row["lifetime"] is None
    assert row["raw"]["nested"] == [{"falloff": None}]


def test_infinity_is_no_integer():
    assert dx._to_int(float("inf")) is None
