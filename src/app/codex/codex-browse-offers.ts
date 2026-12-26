import { signal } from '@angular/core';
import { logWarn } from '../core/log';
import type { BuyOption, UexShopService } from './uex-shop.service';

/** A list row as the offers need it. */
export interface OfferRow {
  slug: string;
  guid: string | null;
  /** English name, UEX's catalog is English only. */
  name: string;
}

/**
 * "Where to buy" of the Codex list (package D): the ship rows' offers from one shared UEX price
 * table, every other kind's on the first opening of its panel. An empty list means "sold nowhere";
 * a failed read is remembered as failed, never as empty, and the next look asks again.
 */
export class BrowseOffers {
  /** Answered ships, cheapest offer first; `[]` = UEX does not sell it. */
  readonly ships = signal<ReadonlyMap<string, BuyOption[]>>(new Map());
  /** Answered rows of the other kinds. */
  readonly entities = signal<ReadonlyMap<string, BuyOption[]>>(new Map());
  /** Rows whose last read failed. */
  readonly failed = signal<ReadonlySet<string>>(new Set());
  /** Ships being read or answered; a failed one leaves the set. */
  private readonly asked = new Set<string>();

  constructor(private readonly uex: UexShopService) {}

  /** Offers for the ship rows on screen that have none yet. */
  async loadShips(rows: readonly OfferRow[]): Promise<void> {
    const todo = rows.filter((r) => !this.asked.has(r.slug));
    if (!todo.length) return;
    for (const r of todo) this.asked.add(r.slug);
    this.markFailed(todo, false);
    const answered = new Map<string, BuyOption[]>();
    const missed: OfferRow[] = [];
    let cause: unknown;
    await Promise.all(
      todo.map(async (r) => {
        try {
          answered.set(r.slug, await this.uex.shipOffers({ guid: r.guid, name: r.name }));
        } catch (err) {
          cause = err;
          missed.push(r);
          this.asked.delete(r.slug);
        }
      }),
    );
    if (missed.length) logWarn('codex', 'browse ship offers failed', { ships: missed.length, err: cause });
    if (answered.size) this.ships.update((m) => new Map([...m, ...answered]));
    this.markFailed(missed, true);
  }

  /** Offers of one row whose panel opened (or whose failed read is retried). */
  async load(kind: string, row: OfferRow): Promise<void> {
    if (kind === 'ship') return this.loadShips([row]);
    if (this.entities().has(row.slug)) return;
    this.markFailed([row], false);
    try {
      const offers = await this.uex.whereToBuyEntity(kind, row.name);
      this.entities.update((m) => new Map(m).set(row.slug, offers));
    } catch (err) {
      logWarn('codex', 'browse offers failed', { kind, slug: row.slug, err });
      this.markFailed([row], true);
    }
  }

  private markFailed(rows: readonly OfferRow[], failed: boolean): void {
    if (rows.every((r) => this.failed().has(r.slug) === failed)) return;
    this.failed.update((s) => {
      const next = new Set(s);
      for (const r of rows) {
        if (failed) next.add(r.slug);
        else next.delete(r.slug);
      }
      return next;
    });
  }
}
