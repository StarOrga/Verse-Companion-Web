import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { WishNamesService } from '../../codex/search/wish-names.service';
import { CodexService } from '../../codex/codex.service';
import { BlueprintNamesService } from '../../codex/blueprint-name';
import { humanizeClassName } from '../../codex/codex-format';
import { toErrorKey } from '../../core/describe-error';
import { logWarn } from '../../core/log';
import { AuthService } from '../../auth/auth.service';
import { HangarService } from '../../hangar/hangar.service';
import { WishlistStore, wishKey } from '../../hq/data/wishlist.store';
import { HqInventoryService } from '../../hq/data/hq-inventory.service';
import { componentRowsToRecItems, fpsRowsToRecItems, itemRowsToRecItems, REC_COMPONENT_KINDS } from '../../hq/nachschub/rec-catalogue';
import {
  READY_COUNT,
  dismissSuggestion,
  emptyDismissState,
  onWishlistAdd,
  recommend,
  visibleSuggestions,
  type RecItem,
  type Recommendation,
} from '../../hq/nachschub/recommend';
import { positionKey } from '../../hq/nachschub/nachschub.model';
import { NachschubService, type WishRef } from '../../hq/nachschub/nachschub.service';
import { WishRemovalFlowService } from '../../hq/nachschub/wish-removal-flow.service';
import { CART_PARAM } from '../../hq/hq-routes';
import { UndoToastService } from '../../shared/undo-toast/undo-toast.service';
import { cartGroups, lastAdded, type CartItem } from './wish-cart.model';

/** What identifies a position as it is now: a wish put on the list again has a new row (date) or another quantity. */
function stamp(i: Pick<CartItem, 'qty' | 'createdAt'>): string {
  return `${i.qty}|${i.createdAt}`;
}

/** The query string of a router URL, without the fragment. */
function queryOf(url: string): URLSearchParams {
  const q = url.split('#', 1)[0].split('?')[1] ?? '';
  return new URLSearchParams(q);
}

/**
 * The Warenkorb: the wishlist (store rows plus wished ships) as the cart dialog and the quick access read it.
 *
 * Open or closed lives in the URL (`?cart=1`), so the cart has its own address. Removing is immediate with an undo toast:
 * the position vanishes from the cart at once (`hidden`), the real delete runs when the toast window closes, undo just
 * un-hides it - no question asked, also for a whole group (r4 s2-a2).
 */
@Injectable({ providedIn: 'root' })
export class WishCartService {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly store = inject(WishlistStore);
  private readonly hangar = inject(HangarService);
  private readonly names = inject(WishNamesService);
  private readonly blueprintNames = inject(BlueprintNamesService);
  private readonly inventory = inject(HqInventoryService);
  private readonly codex = inject(CodexService);
  private readonly undo = inject(UndoToastService);
  private readonly nachschub = inject(NachschubService);
  private readonly removal = inject(WishRemovalFlowService);

  private readonly url = signal(this.router.url);
  readonly isOpen = computed(() => queryOf(this.url()).has(CART_PARAM));

  /**
   * Positions removed in the undo window: still in the store, already gone from the cart. The value is what the position looked
   * like when it was removed (see `stamp`): a position that changed since - it was wished again from the Codex - is no longer
   * the removed one, so it shows up again and the delayed delete leaves it alone.
   */
  private readonly hidden = signal<ReadonlyMap<string, string>>(new Map());

  constructor() {
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) this.url.set(e.urlAfterRedirects);
    });
    effect(() => {
      if (this.auth.user()) void this.store.ensureLoaded();
    });
    // Anything newly added brings the dismissed suggestions back (r4 s2-a3).
    let seen = 0;
    effect(() => {
      const n = this.rawItems().length;
      untracked(() => {
        if (n > seen) this.dismissed.set(onWishlistAdd());
        seen = n;
      });
    });
    // Ask for the names of what the cart shows.
    effect(() => {
      const items = this.rawItems();
      untracked(() => {
        const nameless = items.filter((i) => !i.name);
        this.names.request(nameless.filter((i) => i.kind !== 'upcoming' && i.kind !== 'blueprint').map((i) => i.className));
        // Blueprints are no catalogue entries of their own: their names (usually the crafted item's) have their own lookup.
        void this.blueprintNames.request([
          ...nameless.filter((i) => i.kind === 'blueprint').map((i) => i.className),
          ...items.map((i) => i.forClassName ?? '').filter(Boolean),
        ]);
      });
    });
  }

  // ---------------------------------------------------------------------------------------------------- reading

  private readonly rawItems = computed<readonly CartItem[]>(() => {
    const rows: CartItem[] = this.store.rows().map((r) => ({
      kind: r.kind,
      className: r.className,
      name: r.name,
      qty: r.qty,
      forClassName: r.forClassName || null,
      key: positionKey({ kind: r.kind, className: r.className, forClassName: r.forClassName }),
      createdAt: r.createdAt,
      manufacturer: r.manufacturer,
      shipId: null,
    }));
    for (const s of this.hangar.ships()) {
      if (s.status !== 'wishlist') continue;
      rows.push({
        kind: 'ship',
        className: s.shipClassName,
        name: s.customName,
        qty: s.qty ?? 1,
        forClassName: null,
        key: positionKey({ kind: 'ship', className: s.shipClassName }),
        createdAt: s.createdAt,
        manufacturer: null,
        shipId: s.id,
      });
    }
    return rows;
  });

  /** What the cart shows: every position except the ones in the undo window. */
  readonly items = computed<readonly CartItem[]>(() => {
    const hide = this.hidden();
    return this.rawItems().filter((i) => hide.get(i.key) !== stamp(i));
  });
  readonly byKey = computed(() => new Map(this.items().map((i) => [i.key, i] as const)));
  /** Number of positions - what "Ganze Wunschliste · N Positionen" counts. */
  readonly count = computed(() => this.items().length);
  readonly groups = computed(() => cartGroups(this.items()));

  /** The newest `n` positions, optionally cut to the ones `keep` accepts (the page type). */
  newest(n: number, keep?: (i: CartItem) => boolean): CartItem[] {
    return lastAdded(keep ? this.items().filter(keep) : this.items(), n);
  }

  /** The display name: the stored name, else the catalogue name, else the readable class name. */
  nameOf(i: Pick<CartItem, 'kind' | 'className' | 'name'>): string {
    if (i.kind === 'blueprint') return i.name?.trim() || this.blueprintNames.nameOf(i.className);
    return i.name?.trim() || this.names.nameOf(i.kind, i.className) || humanizeClassName(i.className);
  }

  // ---------------------------------------------------------------------------------------------------- opening

  open(): Promise<boolean> {
    return this.router.navigate([], { queryParams: { [CART_PARAM]: '1' }, queryParamsHandling: 'merge', preserveFragment: true });
  }

  close(): Promise<boolean> {
    return this.router.navigate([], { queryParams: { [CART_PARAM]: null }, queryParamsHandling: 'merge', preserveFragment: true });
  }

  // ---------------------------------------------------------------------------------------------------- writing

  /** The position whose counter a removal just changed: lit in its row for a moment (D3), then null. */
  readonly flashed = signal<string | null>(null);
  private flashTimer: ReturnType<typeof setTimeout> | null = null;

  /** The i18n key of the last failed removal or quantity change, shown in the cart and the wishlist popout for a few seconds, else null. */
  readonly error = signal<string | null>(null);
  private errorTimer: ReturnType<typeof setTimeout> | null = null;

  private fail(key: string): false {
    if (this.errorTimer !== null) clearTimeout(this.errorTimer);
    this.error.set(key);
    this.errorTimer = setTimeout(() => this.error.set(null), 6000);
    return false;
  }

  private flash(key: string): void {
    if (this.flashTimer !== null) clearTimeout(this.flashTimer);
    this.flashed.set(key);
    this.flashTimer = setTimeout(() => this.flashed.set(null), 1600);
  }

  private wishRef(i: CartItem): WishRef & { name: string } {
    return { kind: i.kind, className: i.className, forClassName: i.forClassName, name: this.nameOf(i) };
  }

  /** A wished position that has pieces assigned to an Operation (a Hangar-row ship wish never has). */
  private isAssigned(i: CartItem): boolean {
    return !i.shipId && this.nachschub.allocationOf(this.wishRef(i)).assigned > 0;
  }

  /**
   * Lower or remove a position through the ONE removal flow (C6): free pieces go first and need no question; a removal
   * that cuts into assigned pieces opens the dialog. The result's undo goes on the toast, the counter is lit.
   */
  private async lower(i: CartItem, by: number): Promise<boolean> {
    this.error.set(null);
    let r;
    try {
      r = await this.removal.lower(this.wishRef(i), by, 'wishlist');
    } catch (err) {
      return this.fail(toErrorKey('cart', 'lower', err));
    }
    if (!r) return false;
    if (!r.ok) {
      // The service rolled the write back: the counter still shows the real quantity. Say so.
      logWarn('cart', 'lower failed', r.key);
      return this.fail(r.key);
    }
    this.removal.announce(r);
    this.flash(i.key);
    return true;
  }

  async setQty(i: CartItem, qty: number): Promise<boolean> {
    const next = Math.min(999, Math.max(1, Math.round(qty)));
    if (next < i.qty && !i.shipId) return this.lower(i, i.qty - next);
    this.error.set(null);
    let saved = false;
    try {
      saved = i.shipId
        ? await this.hangar.updateShip(i.shipId, { qty: next })
        : await this.store.setQty({ kind: i.kind, className: i.className, name: i.name, forClassName: i.forClassName }, next);
    } catch (err) {
      logWarn('cart', 'setQty failed', err);
    }
    // Neither writer changes its row on a failure: the counter still shows the old quantity. Say so.
    return saved || this.fail('cart.qtyFailed');
  }

  /** Remove positions with an undo window; nothing is written before the toast closes. */
  remove(items: readonly CartItem[], messageKey = 'cart.removed', params?: Record<string, unknown>): void {
    if (!items.length) return;
    // A position with pieces assigned to an Operation goes through the removal flow (it may ask); the rest keeps the delayed delete.
    const held = items.filter((i) => this.isAssigned(i));
    if (held.length) {
      const rest = items.filter((i) => !held.includes(i));
      void (async () => {
        for (const i of held) if (!(await this.lower(i, i.qty))) return;
        if (rest.length) this.removeDelayed(rest, messageKey, rest.length === items.length ? params : undefined);
      })();
      return;
    }
    this.removeDelayed(items, messageKey, params);
  }

  private removeDelayed(items: readonly CartItem[], messageKey: string, params?: Record<string, unknown>): void {
    const keys = items.map((i) => i.key);
    this.hidden.update((h) => new Map([...h, ...items.map((i) => [i.key, stamp(i)] as const)]));
    this.undo.offer({
      messageKey,
      messageParams: params ?? { name: this.nameOf(items[0]), n: items.length },
      onUndo: () => this.unhide(keys),
      commit: async () => {
        // Only what is still the removed position: a wish that was added again meanwhile stays.
        const now = new Map(this.rawItems().map((i) => [i.key, stamp(i)] as const));
        await Promise.all(items.filter((i) => now.get(i.key) === stamp(i)).map((i) => this.erase(i)));
        this.unhide(keys);
      },
    });
  }

  private unhide(keys: readonly string[]): void {
    const gone = new Set(keys);
    this.hidden.update((h) => new Map([...h].filter(([k]) => !gone.has(k))));
  }

  private async erase(i: CartItem): Promise<void> {
    try {
      const ok = i.shipId ? await this.hangar.removeShip(i.shipId) : await this.store.remove(i.kind, i.className, i.name, i.forClassName);
      if (ok === false) logWarn('cart', 'remove failed', { kind: i.kind });
    } catch (err) {
      logWarn('cart', 'remove failed', err);
    }
  }

  /** A suggestion goes onto the wishlist (quantity 1). */
  async addSuggestion(r: Recommendation): Promise<boolean> {
    const item = this.catalogue().get(r.className);
    const kind = item?.kind === 'fps_weapon' ? 'weapon' : item?.kind === 'ship_component' ? 'component' : 'item';
    return this.store.add({ kind, className: r.className, name: r.name });
  }

  // ---------------------------------------------------------------------------------------------------- Passt dazu

  private readonly catalogue = signal<ReadonlyMap<string, RecItem>>(new Map());
  private catalogueAsked = false;
  private readonly dismissed = signal(emptyDismissState);

  /**
   * The ranked ready list (up to 7), recomputed whenever the wishlist or ownership changes. The catalogue (the lean FPS
   * lists, cached by the codex service) is read the first time the cart opens.
   */
  readonly ready = computed<readonly Recommendation[]>(() => {
    const cat = this.catalogue();
    if (!cat.size) return [];
    const anchors = lastAdded(
      this.items().filter((i) => i.kind === 'item' || i.kind === 'weapon' || i.kind === 'component'),
      3,
    ).map((i) => ({ className: i.className, addedAt: i.createdAt }));
    if (!anchors.length) return [];
    const owned = new Set<string>(this.inventory.items().map((r) => r.class_name ?? '').filter(Boolean));
    for (const s of this.hangar.ships()) if (s.status === 'owned') owned.add(s.shipClassName);
    return recommend({
      anchors,
      catalogue: cat,
      owned,
      wished: new Set(this.rawItems().map((i) => i.className)),
      stocked: new Set(owned),
      dismissed: this.dismissed().dismissed,
      count: READY_COUNT,
    });
  });

  /** The three shown: the ready list without what was just dismissed; each dismissal slides the next one up. */
  readonly suggestions = computed(() => visibleSuggestions(this.ready(), this.dismissed()));

  dismiss(className: string): void {
    this.dismissed.update((s) => dismissSuggestion(s, className));
  }

  /** Read the catalogue the first time the cart opens. */
  ensureCatalogue(): void {
    if (this.catalogueAsked) return;
    this.catalogueAsked = true;
    void (async () => {
      try {
        const [armor, weapons] = await Promise.all([this.codex.listFpsCatalog('armor', true, true), this.codex.listFpsCatalog('weapon', true, true)]);
        const all = [...fpsRowsToRecItems(armor, 'armor'), ...fpsRowsToRecItems(weapons, 'weapon')];
        this.catalogue.set(new Map(all.map((i) => [i.className, i] as const)));
        // The ship side comes in its own reads: a failure there still leaves the FPS suggestions in place.
        try {
          const lean = { payload: 'none', includeVariants: true, limit: 1000 } as const;
          const [comps, missiles, consumables] = await Promise.all([
            Promise.all(REC_COMPONENT_KINDS.map((k) => this.codex.listByKind('component', { ...lean, componentKind: k }))),
            this.codex.listByKind('item', { ...lean, attachType: 'Missile' }),
            this.codex.listByKind('item', { ...lean, attachType: 'FPS_Consumable' }),
          ]);
          all.push(
            ...componentRowsToRecItems(comps.flatMap((r) => r.rows)),
            ...itemRowsToRecItems(missiles.rows, 'missile'),
            ...itemRowsToRecItems(consumables.rows, 'consumable'),
          );
          this.catalogue.set(new Map(all.map((i) => [i.className, i] as const)));
        } catch (err) {
          logWarn('cart', 'ship suggestion catalogue unavailable', err);
        }
      } catch (err) {
        // Suggestions are advisory: no catalogue, no row - never an error state. Ask again on the next open.
        this.catalogueAsked = false;
        logWarn('cart', 'suggestion catalogue unavailable', err);
      }
    })();
  }

  /** The wishlist store's own key of a cart item. */
  wishKeyOf(i: Pick<CartItem, 'kind' | 'className' | 'name' | 'forClassName'>): string {
    return wishKey(i.kind, i.className, i.name, i.forClassName);
  }
}
