import { Injectable, inject } from '@angular/core';
import type { Lang } from './codex.types';
import { OverlayEntry, OverlaySlices, toOverlayEntries } from './overlay-slices';

/**
 * Translated room labels (E14, holotisch concept 20261109-1745).
 *
 * The uploader registers every room label the game ships without German as an
 * English string `scc_room_<slug>` (`ShipDeckRoom.labelKey`); the translation
 * pipeline translates it like any new game string and publishes the
 * `scc_room_*` slice of its overlay as `translation-overlay/<lang>/rooms.json`
 * (docs/translation/ARCHITECTURE.md § Room labels). `OverlaySlices` reads it;
 * without it the map is empty and the deck plan keeps its English label.
 */
@Injectable({ providedIn: 'root' })
export class RoomLabelTranslations {
  private readonly slices = inject(OverlaySlices);
  /** One label map per loaded slice, so a repeated read returns the same object. */
  private readonly maps = new WeakMap<ReadonlyMap<string, OverlayEntry>, ReadonlyMap<string, string>>();

  /** `labelKey → translated label` for `lang`. Reactive, loads on the first read (`OverlaySlices.entries`). */
  labels(lang: Lang): ReadonlyMap<string, string> {
    const entries = this.slices.entries(lang, 'rooms');
    let map = this.maps.get(entries);
    if (!map) this.maps.set(entries, (map = labelsOf(entries)));
    return map;
  }
}

function labelsOf(entries: ReadonlyMap<string, OverlayEntry>): ReadonlyMap<string, string> {
  return new Map([...entries].filter(([k]) => k.startsWith('scc_room_')).map(([k, e]) => [k, e.t]));
}

/** `{ entries: { key: { h, t } } }` → key → text, `scc_room_*` keys only. */
export function toLabelMap(body: unknown): ReadonlyMap<string, string> {
  return labelsOf(toOverlayEntries(body));
}
