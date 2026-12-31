import { DestroyRef, Injectable, computed, signal } from '@angular/core';

/**
 * Which modes the page on screen is in: the HQ's star chart or classic view, the Storage deck or table, the item page
 * as Holotable or cards. Such a mode is remembered in the browser and never stands in the address, so a feedback
 * topic that only carried its route left open which of two very different screens it is about (admin feedback #552).
 *
 * The component that OWNS a mode publishes it while it lives; the feedback context reads the sum as one short text,
 * `hq=chart · storage=deck` (`admin_feedback.view`). A new switchable view publishes itself here in one line.
 */
@Injectable({ providedIn: 'root' })
export class PageModesService {
  private readonly entries = signal<readonly { key: string; read: () => string | null }[]>([]);

  /** The modes in the order they were published, or `null` on a page without any. */
  readonly text = computed<string | null>(() => {
    const parts = this.entries().map((e) => ({ key: e.key, value: e.read() })).filter((e) => !!e.value);
    return parts.length ? parts.map((e) => `${e.key}=${e.value}`).join(' · ') : null;
  });

  /** Publish a mode until `owner` is destroyed. `read` may use signals; `null` = the mode does not apply right now. */
  publish(key: string, read: () => string | null, owner: DestroyRef): void {
    const entry = { key, read };
    this.entries.update((l) => [...l, entry]);
    owner.onDestroy(() => this.entries.update((l) => l.filter((e) => e !== entry)));
  }
}
