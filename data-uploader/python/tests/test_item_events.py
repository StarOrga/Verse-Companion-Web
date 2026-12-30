"""`item` events: one per object really built, none for quick ones."""
from __future__ import annotations

from sc_extract import events


def _sent(monkeypatch):
    sent: list = []
    monkeypatch.setattr(events, "emit_event", lambda event_type, **p: sent.append((event_type, p)))
    return sent


def test_an_item_names_its_time_and_the_steps_that_took_it(monkeypatch):
    sent = _sent(monkeypatch)
    events.item("ship", "AEGS_Gladius", 12.3456, {"convert": 9.0, "icons": 0.01, "optimize": 2.5})
    assert sent == [("item", {"kind": "ship", "name": "AEGS_Gladius", "ms": 12346,
                              "steps": {"convert": 9000, "optimize": 2500}})]


def test_quick_objects_are_not_reported_and_a_repeat_says_so(monkeypatch):
    sent = _sent(monkeypatch)
    events.item("items_package", "A", events.ITEM_MIN_S / 2, fresh=0)
    events.item("items_package", "B", 1.0, fresh=0)
    assert sent == [("item", {"kind": "items_package", "name": "B", "ms": 1000, "fresh": 0})]
