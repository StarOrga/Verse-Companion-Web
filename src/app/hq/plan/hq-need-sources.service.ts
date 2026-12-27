import { Injectable, inject, signal } from '@angular/core';
import { type BlueprintDetail, CodexService, type ResolvedEntity, pickLocalized } from '../../codex/codex.service';
import { humanizeClassName } from '../../codex/codex-format';
import { BuyOption, UexShopService } from '../../codex/uex-shop.service';
import { logWarn } from '../../core/log';
import type { CraftRecipe } from './einsatz-proposal';
import type { MapPlace } from './map/hq-map.types';
import { placeDistance } from './map/hq-places';
import { SourceHit, resolveSources } from './map/hq-sources';
import { slug } from './map/hq-route';

/** Shop lookups at once: each can hit several UEX lists on a cold tab. */
const IN_FLIGHT = 3;
/** A read that failed, told apart from one that found nothing. */
const FAILED = Symbol('failed');

/** One place an item can be bought. */
export interface NeedSource extends SourceHit {
  terminal: string | null;
}

export interface NeedSources {
  /** `failed`: UEX or the Codex could not be read, which is not the same as "no shop known". */
  state: 'loading' | 'ready' | 'failed';
  /** Codex kind of the item once it is resolved, for its link. */
  kind: string | null;
  /** Cheapest first, one per place. */
  options: readonly NeedSource[];
  /** A blueprint that makes the item exists (Codex recipe), so the line can be crafted instead of bought. */
  craftable?: boolean;
  /** That blueprint and its ingredients per crafted piece (only when `craftable`). */
  recipe?: CraftRecipe | null;
}

/** The Codex recipe as the proposal reads it; ingredients without a resolved class are left out. */
export function toCraftRecipe(detail: BlueprintDetail): CraftRecipe {
  const row = detail.row;
  const named = typeof row['name_localized'] === 'string' ? (row['name_localized'] as string).trim() : '';
  return {
    blueprintClassName: detail.classNameSlug,
    blueprintName: named || humanizeClassName(detail.classNameSlug),
    ingredients: detail.ingredients
      .filter((i) => !!i.ingredientClassName && i.quantity > 0)
      .map((i) => ({ className: i.ingredientClassName as string, name: i.nameLocalized?.trim() || humanizeClassName(i.ingredientClassName as string), qty: i.quantity })),
  };
}

export function buyPlace(o: BuyOption): MapPlace | null {
  if (!o.place) return null;
  const system = o.system ?? '';
  const planet = o.planet && o.planet !== o.place ? o.planet : null;
  return {
    id: [system, planet, o.place].filter((p): p is string => !!p).map(slug).join('/'),
    system,
    planet,
    location: o.place,
  };
}

export function toNeedSources(options: readonly BuyOption[]): NeedSource[] {
  const terminals = new Map<string, string>();
  const codex = options.flatMap((o) => {
    const place = buyPlace(o);
    if (!place) return [];
    if (!terminals.has(place.id)) terminals.set(place.id, o.terminal);
    return [{ place, price: o.price }];
  });
  return resolveSources({ codex }).map((hit) => ({ ...hit, terminal: terminals.get(hit.place.id) ?? null }));
}

/** The default stop: the nearest place when the reader's position is known, else the cheapest. */
export function bestSource(options: readonly NeedSource[], here: MapPlace | null): NeedSource | null {
  if (options.length === 0) return null;
  if (!here) return options[0];
  return options.reduce((best, o) => (placeDistance(here, o.place) < placeDistance(here, best.place) ? o : best));
}

/** The options as the reader wants to choose: nearest first, then cheapest (price order without a position). */
export function sourcesByDistance(options: readonly NeedSource[], here: MapPlace | null): readonly NeedSource[] {
  if (!here) return options;
  return [...options].sort(
    (a, b) => placeDistance(here, a.place) - placeDistance(here, b.place) || (a.price ?? Infinity) - (b.price ?? Infinity),
  );
}

/**
 * Where a Nachschub line can be bought (D43, the source the map was waiting for): the item's English
 * name from the Codex, matched against UEX shop prices. Answers stay for the tab's lifetime; a
 * failed lookup is `failed` and asked again by the next `ensure`.
 */
@Injectable({ providedIn: 'root' })
export class HqNeedSourcesService {
  private readonly codex = inject(CodexService);
  private readonly uex = inject(UexShopService);

  private readonly state = signal<ReadonlyMap<string, NeedSources>>(new Map());
  readonly sources = this.state.asReadonly();

  /** Starts the lookup of every class name without an answer: not asked for yet, or failed the last time. */
  ensure(classNames: readonly string[]): void {
    const known = this.state();
    const fresh = [...new Set(classNames.filter((c) => c && (known.get(c)?.state ?? 'failed') === 'failed'))];
    if (fresh.length === 0) return;
    this.state.update((m) => {
      const next = new Map(m);
      for (const c of fresh) next.set(c, { ...(known.get(c) ?? { kind: null, options: [] }), state: 'loading' });
      return next;
    });
    void this.lookup(fresh);
  }

  private async lookup(classNames: readonly string[]): Promise<void> {
    let entities: Awaited<ReturnType<CodexService['resolveEntities']>> = new Map();
    try {
      entities = await this.codex.resolveEntities([...classNames]);
    } catch (err) {
      logWarn('hq', 'need sources: entities failed', err);
      for (const c of classNames) this.set(c, { ...(this.state().get(c) ?? { kind: null, options: [] }), state: 'failed' });
      return;
    }
    const queue = [...classNames];
    const worker = async (): Promise<void> => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const e = entities.get(c);
        const kind = e?.kind ?? null;
        const [shops, recipe] = await Promise.all([e ? this.shopsOf(e, c) : [], e && kind !== 'ship' && kind !== 'blueprint' ? this.recipeOf(c) : null]);
        const before = this.state().get(c);
        this.set(c, {
          state: shops === FAILED || recipe === FAILED ? 'failed' : 'ready',
          kind,
          options: shops === FAILED ? (before?.options ?? []) : toNeedSources(shops),
          craftable: recipe === FAILED ? before?.craftable : recipe !== null,
          recipe: recipe === FAILED ? before?.recipe : recipe,
        });
      }
    };
    await Promise.all(Array.from({ length: IN_FLIGHT }, worker));
  }

  /** Every shop that sells it; the UEX service has logged a failure. A ship goes by its GUID, UEX may write its name differently. */
  private async shopsOf(e: ResolvedEntity, className: string): Promise<readonly BuyOption[] | typeof FAILED> {
    const name = (e.name ? pickLocalized(e.name, 'en') : '') || e.nameLocalized || className;
    try {
      return await (e.kind === 'ship' ? this.uex.whereToBuyShip({ guid: e.guid ?? null, name }, Infinity) : this.uex.whereToBuyEntity(e.kind, name));
    } catch {
      return FAILED;
    }
  }

  /** The blueprint that produces this class, with its ingredients; null = there is none. */
  private async recipeOf(className: string): Promise<CraftRecipe | null | typeof FAILED> {
    try {
      const detail = await this.codex.getCraftingRecipe(className);
      return detail ? toCraftRecipe(detail) : null;
    } catch (err) {
      logWarn('hq', 'need sources: recipe lookup failed', err);
      return FAILED;
    }
  }

  private set(className: string, value: NeedSources): void {
    this.state.update((m) => new Map(m).set(className, value));
  }
}
