import { Injectable, Injector, Signal, computed, inject, untracked } from '@angular/core';
import { AuthService } from '../../auth/auth.service';
import { SearchWishlistService } from '../../codex/search/search-wishlist.service';
import { toErrorKey } from '../../core/describe-error';
import { logWarn } from '../../core/log';
import { HangarService } from '../../hangar/hangar.service';
import { HqOwnershipService } from '../hq-ownership.service';
import { HqLiveService } from '../now/hq-live.service';
import { isGameLive, readLocation } from '../now/hq-live.util';
import { HqSuppliesService, SupplyItem, SupplyUnit, lineAmount, roundAmount } from '../hq-supplies.service';
import { NachschubEdgeService } from '../nachschub/nachschub-edge.service';
import { stockMatches } from '../nachschub/nachschub-stock';
import type { RemovalPlan } from '../nachschub/nachschub.model';
import { AssignTargets, NachschubService, WishAssignment, isWishLine } from '../nachschub/nachschub.service';
import type { PathGroupSurface } from '../nachschub/path-group-analytics';
import { parseStockRef } from '../stock/hq-stock-ref';
import { HqInventoryService } from './hq-inventory.service';
import { restoreShipWish, snapshotShipWish } from './ship-wish-snapshot';

/*
 * ItemPathService - THE contract of the way an item takes outside the HQ (concept nachschub-hq r4-d1-s8): two stops,
 * Wunschliste -> Inventar / Hangar / Sammlung by kind. Every surface (search rows, Codex pages, popups) reads and
 * writes the path through this service only. Since concept 20261117-1110-pfad-stationen a wish can be assigned to a
 * Nachschub ("Operation") from here too (assignWish / planWishRemoval / removeWishPieces delegate to NachschubService);
 * the assignment lives inside the wish stop, there is no third stop.
 *
 * READ  `state(kind, className, name?)` -> Signal<ItemPathState>
 *   wished / wishQty  on the wishlist, and how many (SearchWishlistService adds up a ship's two homes)
 *   inventarQty       units in Inventar over all places;  places[] = [{ location, qty }]
 *   inHangar          ship owned (kind ship); hangarQty its copies, hangarShipId for the link "Im Hangar ansehen"
 *   nachschubQty      units still open in a Nachschub (read only: the HQ hints use it)
 *   assigned / free / assignments   the own wish's pieces assigned to Operationen (concept 20261117-1110-pfad-stationen:
 *                     a wish stays a wish when assigned; free = wishQty - assigned), where they sit, Einsatz progress
 *   nearestPlace / morePlaces       the one place the ownership strip names, and how many other places hold it
 *   steps             item/blueprint wish+inventar, ship wish+hangar, upcoming ONLY wish (hint 'notYetInGame')
 *   The stops run in parallel: an owned ship can be wished again (a second copy is allowed, r1).
 *
 * WRITE  every action resolves to a PathResult { ok, key, params?, undo?, tone? }: `key` is an i18n key
 *   (itemPath.done.* for the toast, errors.* / itemPath.err.* when ok is false). A refusal that is no failure (this
 *   step does not exist here) carries `tone: 'info'` and is shown neutral, never in the danger tone.
 *     addWish / setWishQty / removeWish
 *     moveToInventar(place, qty) writes Inventar (an empty place falls back to currentPlaceDefault()) and closes a
 *                                matching Nachschub line
 *     addToHangar                first copy, or one more copy of an owned ship
 *     adjustInventar / removeFromInventar / removeFromHangar
 *   Owning fulfils the wish (W1.5): Inventar and Hangar adds lower the item's own wish by what arrived (to zero = it
 *   goes); the toast says so and its undo brings the wish back with the rest.
 *   `ensureLoaded()`: surfaces call it once they show a state; loads once per user.
 *   `knownPlaces()`: the reader's Inventar places, for the place popover.
 *   `currentPlaceDefault()`: live location when the game runs and the app knows it, else PLACE_WITH_ME (A8).
 *
 * Blueprints are collected, not counted: their Inventar stop is one stock row at PLACE_BLUEPRINTS (the Sammlung).
 */

/** Stored location of "Bei mir" (replaces the old "Ortsfrei" label). */
export const PLACE_WITH_ME = 'Bei mir';
/** Stored location of collected blueprints (always available). */
export const PLACE_BLUEPRINTS = 'Blueprints';

export type PathStep = 'wish' | 'nachschub' | 'inventar' | 'hangar';

export interface PathPlace {
  location: string;
  qty: number;
}

export interface ItemPathState {
  kind: string;
  className: string;
  wished: boolean;
  /** Wished quantity (the cart counter), 0 when not wished. */
  wishQty: number;
  /** Open lines of the class added up: pieces, or SCU when `nachschubUnit` is 'scu'. */
  nachschubQty: number;
  /** 'scu' when the open lines count an exact SCU amount (a blueprint's material), else null = pieces. */
  nachschubUnit: SupplyUnit | null;
  /** Pieces of the own wish assigned to active Operationen (never above `wishQty`). */
  assigned: number;
  /** `wishQty - assigned`: what the picker can still assign and a lowering takes first. */
  free: number;
  /** Where the assigned pieces sit, most recently assigned first. */
  assignments: readonly WishAssignment[];
  inventarQty: number;
  places: readonly PathPlace[];
  /** The place the ownership strip names (B5, see {@link nearestPlaceOf}); null without Inventar stock. */
  nearestPlace: string | null;
  /** Further places holding it ("+N weitere Orte"). */
  morePlaces: number;
  inHangar: boolean;
  /** Owned copies of the ship, 0 when it is not in the Hangar. */
  hangarQty: number;
  hangarShipId: string | null;
  steps: readonly PathStep[];
  /** 'notYetInGame' for announced ships (only the wish step exists). */
  hint: 'notYetInGame' | null;
  /**
   * False while the data behind `assigned` / `free` / `assignments` is still loading for a wished item (outside the
   * HQ it loads on the first read). `free` is 0 until then; absent = known (test states).
   */
  assignmentsKnown?: boolean;
  signedIn: boolean;
}

/** How a result that is not ok reads: `error` = it failed (danger tone), `info` = refused, nothing went wrong. */
export type PathTone = 'info' | 'error';

export interface PathResult {
  ok: boolean;
  /** i18n key: `itemPath.done.*` (toast text) on success, `errors.*` / `itemPath.err.*` when not ok. */
  key: string;
  params?: Record<string, string | number>;
  /** Reverts exactly this action; absent where nothing sensible can be undone. */
  undo?: () => Promise<PathResult>;
  /** Only when not ok; absent = 'error'. */
  tone?: PathTone;
}

/** A result that is not ok shows as a failure unless it says it is only a refusal. */
export function isPathError(r: Pick<PathResult, 'ok' | 'tone'>): boolean {
  return !r.ok && r.tone !== 'info';
}

/** `moveToInventar`: which line closes, and the unit of the quantity (default: the line's own). */
export interface MoveOpts {
  lineId?: string;
  unit?: 'pcs' | 'scu' | null;
}

const NO_PLACES: readonly PathPlace[] = [];
const NO_ASSIGNMENTS: readonly WishAssignment[] = [];

/**
 * The places in the order the ownership strip uses (B5). The app knows the player's position only as a place NAME
 * (the live state's `location.name` while the game runs, see `readLocation` in hq-live.util) - no coordinates, no
 * distances - so "nearest" means: the place the player is at right now when it holds the item, then "Bei mir",
 * then the place with the most pieces, then by name (stable).
 */
export function orderPlaces(places: readonly PathPlace[], current: string | null): readonly PathPlace[] {
  const here = (current ?? '').trim().toLowerCase();
  const rank = (p: PathPlace): number => (here && p.location.trim().toLowerCase() === here ? 0 : p.location === PLACE_WITH_ME ? 1 : 2);
  return [...places].sort((a, b) => rank(a) - rank(b) || b.qty - a.qty || a.location.localeCompare(b.location));
}

/** The one place of {@link orderPlaces}, or null without places. */
export function nearestPlaceOf(places: readonly PathPlace[], current: string | null): string | null {
  return orderPlaces(places, current)[0]?.location ?? null;
}

/** The stops a kind has. */
export function stepsOf(kind: string): readonly PathStep[] {
  if (kind === 'upcoming') return ['wish'];
  if (kind === 'ship') return ['wish', 'hangar'];
  return ['wish', 'inventar'];
}

/** The word the second node carries: Hangar for ships, Sammlung for blueprints, Inventar for everything else. */
export type OwnWord = 'inventar' | 'hangar' | 'sammlung';
export function ownWordOf(kind: string): OwnWord | null {
  if (kind === 'upcoming') return null;
  if (kind === 'ship') return 'hangar';
  return kind === 'blueprint' ? 'sammlung' : 'inventar';
}

const fail = (key: string): PathResult => ({ ok: false, key });
/** Not a failure: the step simply is not there for this item. Shown neutral. */
const refuse = (key: string): PathResult => ({ ok: false, key, tone: 'info' });

/** What owning did to the item's own wish: the quantity before and what is left (0 = the wish went). */
interface WishFulfilled {
  before: number;
  left: number;
  restore: () => Promise<boolean>;
}

@Injectable({ providedIn: 'root' })
export class ItemPathService {
  private readonly auth = inject(AuthService);
  private readonly wishlist = inject(SearchWishlistService);
  private readonly supplies = inject(HqSuppliesService);
  private readonly inventory = inject(HqInventoryService);
  private readonly hangar = inject(HangarService);
  private readonly live = inject(HqLiveService);

  private readonly injector = inject(Injector);

  private readonly cache = new Map<string, Signal<ItemPathState>>();
  private loadedFor: string | null = null;

  /** The stores behind `state()` hold nothing until somebody loads them. Once per user. */
  ensureLoaded(): void {
    const id = this.auth.user()?.id ?? null;
    untracked(() => {
      this.wishlist.ensureLoaded();
      if (!id || this.loadedFor === id) return;
      this.loadedFor = id;
      void this.inventory.load();
      void this.injector.get(HqOwnershipService).ensureLoaded();
    });
  }

  /**
   * Class names of the blueprints the reader has (the PLACE_BLUEPRINTS shelf): the codex
   * blueprint list's "Nur meine" filter and its "Ich habe diese" toggle read this one set.
   */
  readonly ownedBlueprints = computed<ReadonlySet<string>>(() => {
    const out = new Set<string>();
    for (const i of this.inventory.items()) {
      if (i.location !== PLACE_BLUEPRINTS) continue;
      // Contract v3 (hq-live.md, Blueprint shelf): a shelf row may carry the plain class or a `blueprint:<class>` ref.
      const raw = i.class_name?.trim() ?? '';
      const cls = raw.startsWith('blueprint:') ? raw.slice('blueprint:'.length) || null : parseStockRef(raw)?.className;
      if (cls) out.add(cls);
    }
    return out;
  });

  /**
   * "Ich habe diese" (codex blueprint list): marks a blueprint as collected without the desktop
   * app, or takes the mark off again. Same rows as the item path's Inventar step.
   */
  setBlueprintOwned(className: string, name: string, owned: boolean): Promise<PathResult> {
    return owned
      ? this.moveToInventar('blueprint', className, name, PLACE_BLUEPRINTS, 1)
      : this.removeFromInventar('blueprint', className, name);
  }

  /** The places the reader already uses, without the blueprint shelf. */
  knownPlaces(): string[] {
    const seen = new Set<string>();
    for (const i of this.inventory.items()) if (i.location !== PLACE_BLUEPRINTS) seen.add(i.location);
    return [...seen];
  }

  /** The reader's place right now (A8): the live location while playing, else "Bei mir". */
  currentPlaceDefault(): string {
    return this.livePlace() ?? PLACE_WITH_ME;
  }

  private assignLoad: Promise<void> | null = null;

  /**
   * Supply lines pulled and the Nachschub list loaded (reactive). Starts the Nachschub load once when it is missing -
   * from a microtask, so no signal is written while a computed runs; a failed load is logged and the next read
   * retries. No timer, nothing in the zone that keeps running.
   */
  private assignmentsLoaded(): boolean {
    const ns = this.injector.get(NachschubService);
    const supplies = this.supplies as Partial<HqSuppliesService>;
    const linesReady = supplies.ready ? supplies.ready() : true;
    if (ns.loaded()) return linesReady;
    if (!this.assignLoad) {
      this.assignLoad = Promise.resolve()
        .then(() => untracked(() => ns.ensureLoaded()))
        .then(() => {
          if (!untracked(() => ns.loaded())) this.assignLoad = null;
        })
        .catch((err: unknown) => {
          logWarn('itemPath', 'assignments load failed', err);
          this.assignLoad = null;
        });
    }
    return false;
  }

  /** The live location name while the game runs and the app knows it, else null. */
  livePlace(): string | null {
    const state = this.live.state();
    if (state && isGameLive(state, this.live.events(), Date.now())) {
      const loc = readLocation(state);
      if (loc?.name) return loc.name;
    }
    return null;
  }

  /** Reactive state of one item. Cached per (kind, className, name). */
  state(kind: string, className: string, name?: string | null): Signal<ItemPathState> {
    const id = `${kind}|${className.toLowerCase()}|${name ?? ''}`;
    let s = this.cache.get(id);
    if (!s) {
      s = computed(() => this.read(kind, className, name));
      this.cache.set(id, s);
    }
    return s;
  }

  /** One-off read (what `state()` computes). */
  read(kind: string, className: string, name?: string | null): ItemPathState {
    const cls = className.toLowerCase();
    const ship = kind === 'ship' ? this.hangar.shipByClassName(className) : null;
    const owned = ship?.status === 'owned' ? ship : null;
    let places: PathPlace[] = [];
    let nachschubQty = 0;
    let nachschubUnit: SupplyUnit | null = null;
    let wishLines = false;
    if (kind !== 'upcoming') {
      for (const i of this.inventory.items()) {
        // The same match as the Nachschub line closing (nachschub-stock): manual `<kind>:<Class>` rows and crates.
        if (!stockMatches(i.class_name, cls)) continue;
        const q = i.qty > 0 ? i.qty : 1;
        const have = places.find((p) => p.location === i.location);
        if (have) have.qty += q;
        else places.push({ location: i.location, qty: q });
      }
      const lines = this.supplies.openLinesFor(className);
      nachschubUnit = lines[0]?.unit ?? null;
      // Lines of the other kind of quantity (pieces vs SCU) are not added to the first one's.
      nachschubQty = roundAmount(lines.filter((l) => (l.unit ?? null) === nachschubUnit).reduce((n, l) => n + lineAmount(l), 0));
      wishLines = lines.some((l) => isWishLine(l));
    }
    if (!places.length) places = NO_PLACES as PathPlace[];
    const wishQty = this.wishlist.qtyOf(kind, className, name);
    // The assignment needs the supply lines (HqSuppliesService pulls them by itself for a signed-in user) AND the
    // Nachschub list, which only the HQ loaded so far: a wished item read anywhere (search row, card, detail) asks
    // for it once (B8/B4). Until both are there `assignmentsKnown` is false and `free` is 0, so no surface offers
    // assigned pieces as free (A3).
    const signedIn = !!this.auth.user();
    const known = wishQty > 0 && signedIn ? this.assignmentsLoaded() : true;
    const alloc = known && wishLines && wishQty > 0 ? this.injector.get(NachschubService).allocationOf({ kind, className, forClassName: null }) : null;
    const assigned = Math.min(wishQty, alloc?.assigned ?? 0);
    return {
      kind,
      className,
      wished: this.wishlist.has(kind, className, name),
      wishQty,
      nachschubQty,
      nachschubUnit,
      assigned,
      free: known ? Math.max(0, wishQty - assigned) : 0,
      assignments: alloc?.assignments ?? NO_ASSIGNMENTS,
      assignmentsKnown: known,
      inventarQty: places.reduce((n, p) => n + p.qty, 0),
      places,
      nearestPlace: places.length ? nearestPlaceOf(places, this.livePlace()) : null,
      morePlaces: Math.max(0, places.length - 1),
      inHangar: !!owned,
      hangarQty: owned ? (owned.qty ?? 1) : 0,
      hangarShipId: owned?.id ?? null,
      steps: stepsOf(kind),
      hint: kind === 'upcoming' ? 'notYetInGame' : null,
      signedIn: !!this.auth.user(),
    };
  }

  // ── wish ───────────────────────────────────────────────────────────────────

  /** One on the wishlist. An owned ship takes a wish too: one more copy (r1, second copy allowed). */
  async addWish(kind: string, className: string, name?: string | null): Promise<PathResult> {
    if (!this.auth.user()) return fail('itemPath.err.failed');
    if (this.wishlist.has(kind, className, name)) return { ok: true, key: 'itemPath.done.wishOn', params: { name: name ?? className } };
    try {
      if (!(await this.wishlist.add(kind, className, name))) return fail('itemPath.err.failed');
    } catch (err) {
      return fail(toErrorKey('itemPath', 'addWish', err));
    }
    return { ok: true, key: 'itemPath.done.wishOn', params: { name: name ?? className }, undo: () => this.removeWish(kind, className, name) };
  }

  /** The cart counter of the detail page: set the wished quantity, 0 or less takes the entry off (with undo). */
  async setWishQty(kind: string, className: string, name: string | null | undefined, qty: number): Promise<PathResult> {
    if (!this.auth.user()) return fail('itemPath.err.failed');
    if (qty <= 0) return this.removeWish(kind, className, name);
    if (!this.wishlist.has(kind, className, name)) return this.addWish(kind, className, name);
    // A3: a plain counter never cuts into assigned pieces; that removal goes through planWishRemoval / removeWishPieces.
    if (qty < this.read(kind, className, name).assigned) return refuse('itemPath.err.wishAssigned');
    try {
      if (!(await this.wishlist.setQty(kind, className, name, qty))) return fail('itemPath.err.failed');
    } catch (err) {
      return fail(toErrorKey('itemPath', 'setWishQty', err));
    }
    // A counter step is its own feedback: no toast, nothing to undo.
    return { ok: true, key: 'itemPath.done.wishQty', params: { name: name ?? className, qty } };
  }

  async removeWish(kind: string, className: string, name?: string | null): Promise<PathResult> {
    if (!this.auth.user()) return fail('itemPath.err.failed');
    if (this.read(kind, className, name).assigned > 0) return refuse('itemPath.err.wishAssigned');
    // A ship wish is a hangar row: its custom name and notes go with it and must come back with the undo.
    const shipRow = kind === 'ship' ? snapshotShipWish(this.hangar, className) : null;
    try {
      if (!(await this.wishlist.remove(kind, className, name))) return fail('itemPath.err.failed');
    } catch (err) {
      return fail(toErrorKey('itemPath', 'removeWish', err));
    }
    return {
      ok: true,
      key: 'itemPath.done.wishOff',
      params: { name: name ?? className },
      undo: async () => {
        const r = await this.addWish(kind, className, name);
        return r.ok && !(await restoreShipWish(this.hangar, className, shipRow)) ? fail('itemPath.err.failed') : r;
      },
    };
  }

  // ── assigning the wish to an Operation (concept 20261117-1110-pfad-stationen)

  /** The picker's rows (B7): active Operationen newest first with Einsatz progress, slots used / 7, can a new one be made. */
  assignTargets(): AssignTargets {
    return this.injector.get(NachschubService).assignTargets();
  }

  /** The picker opens on a Codex page where the Operationen may not be loaded yet: load them once (no-op after). */
  loadAssignTargets(): Promise<void> {
    return this.injector.get(NachschubService).ensureLoaded();
  }

  /** Name proposal for a new Operation made for `qty` pieces of this item. */
  proposeOperationName(name: string, qty: number): Promise<string> {
    return this.injector.get(NachschubService).proposeName(name, qty);
  }

  /** Assign `qty` free pieces of the own wish to Operation `target` or a new one ('new'); the wish keeps its quantity. */
  async assignWish(kind: string, className: string, qty: number, target: string | 'new', opts: { name?: string; surface?: PathGroupSurface } = {}): Promise<PathResult> {
    if (!this.auth.user()) return fail('itemPath.err.failed');
    return this.injector.get(NachschubService).assignWish({ kind, className, forClassName: null }, qty, target, opts);
  }

  /** What lowering the own wish by `removeQty` would do: free pieces first, then the Operationen (A4-A7). Changes nothing. */
  planWishRemoval(kind: string, className: string, removeQty: number): RemovalPlan {
    return this.injector.get(NachschubService).planWishRemoval({ kind, className, forClassName: null }, removeQty);
  }

  /**
   * Lower the own wish by `removeQty` pieces per the plan (free first; `split` / `dissolve` as the dialog chose). Call
   * after the UI asked when the plan `needsConfirm`. One undo restores wish, assignments and dissolved Operationen.
   */
  async removeWishPieces(
    kind: string,
    className: string,
    name: string | null | undefined,
    removeQty: number,
    opts: { split?: Readonly<Record<string, number>>; dissolve?: readonly string[]; surface?: PathGroupSurface } = {},
  ): Promise<PathResult> {
    if (!this.auth.user()) return fail('itemPath.err.failed');
    return this.injector.get(NachschubService).applyWishRemoval({ kind, className, forClassName: null, name: name ?? null }, removeQty, opts);
  }

  // ── Inventar ───────────────────────────────────────────────────────────────

  /**
   * The quantity lands in Inventar at `place`; a matching open Nachschub line closes (or shrinks by `qty`), and the
   * item's own wish shrinks by what arrived. Blueprints are collected, not counted: one row at PLACE_BLUEPRINTS.
   */
  async moveToInventar(kind: string, className: string, name: string, place: string, qty = 1, opts: MoveOpts = {}): Promise<PathResult> {
    if (!this.auth.user()) return fail('itemPath.err.failed');
    if (!stepsOf(kind).includes('inventar')) return refuse('itemPath.err.unavailable');
    const where = (kind === 'blueprint' ? PLACE_BLUEPRINTS : place.trim()) || this.currentPlaceDefault();
    const open = this.supplies.openLinesFor(className);
    const line = (opts.lineId ? open.find((l) => l.id === opts.lineId) : undefined) ?? open[0];
    // An SCU amount lands in Inventar as SCU (the row's unit), exact; pieces stay whole numbers.
    const scu = (opts.unit ?? line?.unit) === 'scu';
    const n = scu ? roundAmount(Math.max(qty, 0)) : Math.max(1, Math.round(qty));
    if (n <= 0) return fail('itemPath.err.failed');
    try {
      if (!(await this.inventory.addStock(where, name, n, scu ? 'scu' : 'pcs', className))) return fail(this.inventory.error() ?? 'itemPath.err.failed');
    } catch (err) {
      return fail(toErrorKey('itemPath', 'moveToInventar', err));
    }
    const lineBefore = line ? { id: line.id, qty: line.qty, amount: line.amount, packageId: line.packageId } : null;
    // A line of an active Nachschub closes by the stock rise itself (NachschubService.reconcile against its baseline);
    // shrinking it here as well would count the arrival twice and could close a second line of the same class.
    const nachschub = line?.packageId ? this.injector.get(NachschubService) : null;
    const tracked = !!(nachschub && line?.packageId && nachschub.active().some((p) => p.id === line.packageId));
    if (line && !tracked) {
      const have = lineAmount(line);
      if (n >= have - 1e-9) this.supplies.setDone(line.id, true);
      else if (line.amount !== null) this.supplies.setLine(line.id, Math.max(1, Math.round((line.qty * (have - n)) / have)), roundAmount(have - n));
      else this.supplies.setQty(line.id, line.qty - n);
    }
    if (tracked) void nachschub?.reconcile();
    // What the open lines of active Nachschuebe ask for answers them first - whichever line the stock rise closes, a
    // wish line then lowers its wish once by the whole line (NachschubService.fulfilWishLines, H2). A loose line
    // answers its own part here. Only the rest answers the item's own wish directly, so nothing is counted twice.
    const trackedNeed = this.trackedLines(className).reduce((s, l) => s + lineAmount(l), 0);
    const looseNeed = line && !tracked ? lineAmount(line) : 0;
    const toWish = Math.max(0, n - trackedNeed - looseNeed);
    // SCU stock answers a material wish; an item wished as such keeps its own kind.
    const wishKind = scu && !this.wishlist.has(kind, className, name) ? 'material' : kind;
    const wish = toWish > 1e-9 ? await this.fulfilOwnWish(wishKind, className, name, scu ? Math.ceil(toWish - 1e-9) : toWish) : null;
    return {
      ok: true,
      ...(wish ? this.wishDone(name, wish) : { key: 'itemPath.done.inventar', params: { name, where } }),
      undo: async () => {
        const removed = await this.inventory.removeStock(where, name, n, className);
        let reopened = true;
        if (lineBefore) {
          this.supplies.setDone(lineBefore.id, false);
          this.supplies.setLine(lineBefore.id, lineBefore.qty, lineBefore.amount);
          // The arrival may have finished (and archived) its Nachschub meanwhile: bring it back with the line.
          if (tracked && nachschub && lineBefore.packageId && !nachschub.active().some((p) => p.id === lineBefore.packageId)) {
            reopened = (await nachschub.reactivate(lineBefore.packageId)).ok;
          }
        }
        const back = wish ? await wish.restore() : true;
        // A wish line that was met and is open again gives its pieces back to the wish (NachschubService.reconcile).
        if (tracked) void nachschub?.reconcile();
        if (!reopened) return fail('itemPath.err.failed');
        return removed && back ? { ok: true, key: 'itemPath.done.undone', params: { name } } : fail('itemPath.err.failed');
      },
    };
  }

  /** Open lines of a class that sit in an active Nachschub (they close by the stock rise, not here). */
  private trackedLines(className: string): SupplyItem[] {
    const open = this.supplies.openLinesFor(className).filter((l) => !!l.packageId);
    if (!open.length) return [];
    const active = new Set(this.injector.get(NachschubService).active().map((p) => p.id));
    return open.filter((l) => active.has(l.packageId ?? ''));
  }

  /** A tracked wish line answers the arrival: the Nachschub reconcile closes it and lowers the wish once. No wish change here. */
  private lineAnswers(): null {
    void this.injector.get(NachschubService).reconcile();
    return null;
  }

  /** An open wish line of this ship in an active Nachschub: then the line answers a new copy, not the wish directly. */
  private shipWishTracked(className: string): boolean {
    return this.trackedLines(className).some((l) => isWishLine(l));
  }

  /** The stepper of the Inventar popover: stock at one place moves, a Nachschub line stays as it is. */
  async adjustInventar(className: string, name: string, place: string, delta: number): Promise<PathResult> {
    if (!this.auth.user()) return fail('itemPath.err.failed');
    const n = Math.abs(Math.round(delta));
    const write = (more: boolean): Promise<boolean> =>
      more ? this.inventory.addStock(place, name, n, 'pcs', className) : this.inventory.removeStock(place, name, n, className);
    try {
      if (n && !(await write(delta > 0))) return fail(this.inventory.error() ?? 'itemPath.err.failed');
    } catch (err) {
      return fail(toErrorKey('itemPath', 'adjustInventar', err));
    }
    return {
      ok: true,
      key: 'itemPath.done.inventarOff',
      params: { name },
      undo: async () => ((await write(delta < 0)) ? { ok: true, key: 'itemPath.done.undone', params: { name } } : fail('itemPath.err.failed')),
    };
  }

  /** "Entfernen": the item leaves every place. */
  async removeFromInventar(kind: string, className: string, name: string): Promise<PathResult> {
    if (!this.auth.user()) return fail('itemPath.err.failed');
    const places = this.read(kind, className, name).places;
    const cls = className.toLowerCase();
    // The rows are gone once removed: the undo has to know which of them counted SCU.
    const scu = new Set(this.inventory.items().filter((i) => i.unit === 'scu' && stockMatches(i.class_name, cls)).map((i) => i.location));
    try {
      for (const p of places) {
        if (!(await this.inventory.removeStock(p.location, name, p.qty, className))) return fail(this.inventory.error() ?? 'itemPath.err.failed');
      }
    } catch (err) {
      return fail(toErrorKey('itemPath', 'removeFromInventar', err));
    }
    return {
      ok: true,
      key: 'itemPath.done.inventarOff',
      params: { name },
      undo: async () => {
        for (const p of places) {
          if (!(await this.inventory.addStock(p.location, name, p.qty, scu.has(p.location) ? 'scu' : 'pcs', className))) return fail('itemPath.err.failed');
        }
        return { ok: true, key: 'itemPath.done.undone', params: { name } };
      },
    };
  }

  // ── Hangar ─────────────────────────────────────────────────────────────────

  /**
   * One copy more in the Hangar, and one copy less on the wishlist:
   *   not there yet        -> the first copy (owned);
   *   only wished (n)      -> the row turns owned with ONE copy; the other n-1 stay wished (as the owned ship's wish);
   *   owned already        -> one more copy on the same row (a second copy is allowed, r1).
   * Undo puts copies and wish back exactly as they were.
   */
  async addToHangar(className: string, name?: string | null): Promise<PathResult> {
    if (!this.auth.user()) return fail('itemPath.err.failed');
    const label = name ?? className;
    const had = this.hangar.shipByClassName(className);
    try {
      if (had?.status === 'wishlist') return await this.buyWishedShip(had.id, had.qty ?? 1, className, label);
      if (had) {
        const before = had.qty ?? 1;
        const copies = await this.injector.get(NachschubEdgeService).addShipCopy(className);
        if (!copies) return fail('itemPath.err.failed');
        const wish = this.shipWishTracked(className) ? this.lineAnswers() : await this.fulfilOwnWish('ship', className, name, 1);
        return {
          ok: true,
          ...(wish ? this.wishDone(label, wish) : { key: 'itemPath.done.hangarCopy', params: { name: label, n: copies } }),
          undo: async () => {
            const ok = await this.hangar.updateShip(had.id, { qty: before });
            const back = wish ? await wish.restore() : true;
            return ok && back ? { ok: true, key: 'itemPath.done.undone', params: { name: label } } : fail('itemPath.err.failed');
          },
        };
      }
      const added = await this.hangar.addShip(className, 'owned');
      if (!added) return fail('itemPath.err.failed');
      // A wish kept from an earlier copy (removed from the Hangar since) is answered by this one.
      const wish = this.shipWishTracked(className) ? this.lineAnswers() : await this.fulfilOwnWish('ship', className, name, 1);
      return {
        ok: true,
        ...(wish ? this.wishDone(label, wish) : { key: 'itemPath.done.hangar', params: { name: label } }),
        undo: async () => {
          const ok = await this.hangar.removeShip(added.id);
          const back = wish ? await wish.restore() : true;
          return ok && back ? { ok: true, key: 'itemPath.done.undone', params: { name: label } } : fail('itemPath.err.failed');
        },
      };
    } catch (err) {
      return fail(toErrorKey('itemPath', 'addToHangar', err));
    }
  }

  /** A ship wished `wished` times is bought once: the row owns one copy, the rest stays on the wishlist. */
  private async buyWishedShip(id: string, wished: number, className: string, label: string): Promise<PathResult> {
    if (!(await this.hangar.updateShip(id, { status: 'owned', qty: 1 }))) return fail('itemPath.err.failed');
    // With a wish line of the ship in an Operation the line answers the copy (and lowers the wish once when it is
    // met): the wish keeps its full quantity, now as the owned ship's wish.
    const tracked = this.shipWishTracked(className);
    if (tracked) this.lineAnswers();
    const left = wished - (tracked ? 0 : 1);
    if (left > 0 && !(await this.wishlist.setQty('ship', className, label, left))) {
      // The move is one step for the reader: a wish that cannot stay keeps the purchase out too.
      await this.hangar.updateShip(id, { status: 'wishlist', qty: wished });
      return fail('itemPath.err.failed');
    }
    return {
      ok: true,
      ...this.wishDone(label, { left }),
      undo: async () => {
        // The owned ship's wish goes first, while the row is still owned (a wished row would go along with it).
        const gone = left > 0 ? await this.wishlist.remove('ship', className, label) : true;
        const ok = gone && (await this.hangar.updateShip(id, { status: 'wishlist', qty: wished }));
        return ok ? { ok: true, key: 'itemPath.done.undone', params: { name: label } } : fail('itemPath.err.failed');
      },
    };
  }

  /** The hangar row goes, and with it what hangs on it. No undo: the caller asks first. */
  async removeFromHangar(className: string, name?: string | null): Promise<PathResult> {
    if (!this.auth.user()) return fail('itemPath.err.failed');
    const ship = this.hangar.shipByClassName(className);
    if (!ship) return fail('itemPath.err.failed');
    try {
      if (!(await this.hangar.removeShip(ship.id))) return fail('itemPath.err.failed');
    } catch (err) {
      return fail(toErrorKey('itemPath', 'removeFromHangar', err));
    }
    return { ok: true, key: 'itemPath.done.hangarOff', params: { name: name ?? className } };
  }

  // ── owning fulfils the wish ──────────────────────────────────────────────────

  /**
   * `gained` copies arrived: the item's own wish (not material wished for a blueprint) shrinks by that, to zero = it
   * goes. Null when nothing was wished - or when the wishlist write failed: the add itself stands, the wish stays.
   */
  private async fulfilOwnWish(kind: string, className: string, name: string | null | undefined, gained: number): Promise<WishFulfilled | null> {
    const before = this.wishlist.qtyOf(kind, className, name);
    if (before <= 0 || gained <= 0) return null;
    const left = Math.max(0, before - gained);
    try {
      if (!(await this.wishlist.setQty(kind, className, name, left))) {
        logWarn('itemPath', 'wish not fulfilled', { kind });
        return null;
      }
    } catch (err) {
      logWarn('itemPath', 'wish not fulfilled', err);
      return null;
    }
    // Undo gives back only what this step took, so a wish changed in the meantime keeps that change.
    const took = before - left;
    return { before, left, restore: () => this.wishlist.setQty(kind, className, name, this.wishlist.qtyOf(kind, className, name) + took) };
  }

  /** The toast after owning answered a wish: fulfilled, or how many are still wished. */
  private wishDone(name: string, w: Pick<WishFulfilled, 'left'>): Pick<PathResult, 'key' | 'params'> {
    return w.left > 0 ? { key: 'itemPath.done.ownWishLeft', params: { name, left: w.left } } : { key: 'itemPath.done.ownWish', params: { name } };
  }
}
