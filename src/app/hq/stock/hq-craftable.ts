import { Injectable, computed, inject, signal } from '@angular/core';
import { CodexService } from '../../codex/codex.service';
import { BlueprintNamesService } from '../../codex/blueprint-name';
import { humanizeBlueprintName } from '../../codex/codex-format';
import { toErrorKey } from '../../core/describe-error';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { HqInventoryService } from '../data/hq-inventory.service';
import { PLACE_BLUEPRINTS } from '../data/item-path.service';
import { type StockRow, stockQtyOf } from '../nachschub/nachschub-stock';
import { ingredientTokenOfCrate, parseStockRef } from './hq-stock-ref';

/**
 * "Aus meinem Lager baubar" (concept 20261129-0440, round 9 `r9-d-craft`): which blueprints the reader could craft
 * right now from the material in the own stock. Need = `codex_blueprint_ingredients` of the current build (the game
 * files); stock = the reader's Inventar rows, matched by {@link stockQtyOf} (the same class/crate rule the Nachschub
 * line closing uses).
 *
 * Rules, taken from the Nachschub craft check (`craftCheck` in `plan/einsatz-proposal.ts`): quantities are summed as
 * stored, reservations and a recipe's minimum quality are not subtracted. Stricter than that check: an ingredient
 * without a resolved class or without a positive quantity makes the need UNKNOWN, and an unknown or empty need is
 * never craftable.
 */

/** One ingredient row of a blueprint as the game files give it. */
export interface MaterialNeed {
  readonly className: string | null;
  readonly qty: number | null;
}

export interface MaterialShort {
  readonly className: string;
  readonly need: number;
  readonly have: number;
  readonly missing: number;
}

export interface CraftableResult {
  /** True only when the need is known and every material is covered. */
  readonly craftable: boolean;
  /** The need was missing, empty or had an unresolved ingredient. */
  readonly unknown: boolean;
  /** Materials the stock holds too little of (empty when craftable or unknown). */
  readonly missing: readonly MaterialShort[];
}

/** Float noise from stock sums is trimmed before comparing (units are pieces or SCU). */
const trim = (n: number): number => Math.round(n * 1e6) / 1e6;

/**
 * The one decision: is this blueprint's material need covered by the stock? `stockQty(className)` answers how much the
 * stock holds of a recipe ingredient. Duplicate ingredient rows of one class add up.
 */
export function craftableFromStock(need: readonly MaterialNeed[] | null | undefined, stockQty: (className: string) => number): CraftableResult {
  const unknown: CraftableResult = { craftable: false, unknown: true, missing: [] };
  if (!need || need.length === 0) return unknown;
  const byClass = new Map<string, { className: string; qty: number }>();
  for (const n of need) {
    const cls = (n.className ?? '').trim();
    const qty = Number(n.qty);
    if (!cls || !Number.isFinite(qty) || qty <= 0) return unknown;
    const k = cls.toLowerCase();
    byClass.set(k, { className: byClass.get(k)?.className ?? cls, qty: (byClass.get(k)?.qty ?? 0) + qty });
  }
  const missing: MaterialShort[] = [];
  for (const { className, qty } of byClass.values()) {
    const have = Math.max(0, Number(stockQty(className)) || 0);
    const need = trim(qty);
    if (trim(have) < need) missing.push({ className, need, have, missing: trim(need - have) });
  }
  return { craftable: missing.length === 0, unknown: false, missing };
}

/** The Inventar rows that hold material: blueprints (the Sammlung place) and empty rows are not stock. */
export function materialRows(rows: readonly (StockRow & { location?: string | null })[]): StockRow[] {
  return rows.filter((r) => r.location !== PLACE_BLUEPRINTS && Number(r.qty) > 0);
}

/** Recipe ingredient classes the stock can stand for: each row's class and, for a commodity crate, its ingredient token. */
export function stockIngredientClasses(rows: readonly StockRow[]): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    const cls = parseStockRef(r.class_name)?.className;
    if (!cls) continue;
    out.add(cls);
    const token = ingredientTokenOfCrate(cls);
    if (token) out.add(token);
  }
  return [...out];
}

/** A blueprint the stock covers, with its shown name. */
export interface CraftableBlueprint {
  readonly className: string;
  readonly name: string;
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

const ING_CHUNK = 25;
const BP_CHUNK = 40;
/** PostgREST answers at most this many rows per request: every ingredient read is paged until a short page. */
export const CRAFTABLE_PAGE = 1000;
/** Safety stop per chunk; hitting it means the answer would be cut short, which is an error, never "complete". */
export const CRAFTABLE_MAX_PAGES = 20;

/** The paging guard stopped a read: the result would be incomplete. */
export class CraftableTruncatedError extends Error {
  constructor() {
    super('blueprint ingredient rows exceed the page guard');
    this.name = 'CraftableTruncatedError';
  }
}

type PageQuery = (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>;

/** Reads every row of a query page by page (`.range()`) until a page comes back short. Throws on an error or the guard. */
export async function readAllPages<T>(query: PageQuery): Promise<T[]> {
  const out: T[] = [];
  for (let page = 0; page < CRAFTABLE_MAX_PAGES; page++) {
    const { data, error } = await query(page * CRAFTABLE_PAGE, page * CRAFTABLE_PAGE + CRAFTABLE_PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < CRAFTABLE_PAGE) return out;
  }
  throw new CraftableTruncatedError();
}

interface IngredientRow {
  blueprint_class_name?: string | null;
  ingredient_class_name?: string | null;
  quantity?: number | null;
}

/**
 * Loads the material need of blueprints and answers "craftable from my stock". The switch state lives here (in memory
 * for the tab): the Lager picker and the Nachschub flow on Planen share it. Nothing is persisted.
 */
@Injectable({ providedIn: 'root' })
export class HqCraftableService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly codex = inject(CodexService);
  private readonly inv = inject(HqInventoryService);
  private readonly blueprintNames = inject(BlueprintNamesService);

  /** The switch "Nur aus meinem Lager baubar". */
  readonly onlyCraftable = signal(false);
  readonly state = signal<LoadState>('idle');
  /** i18n key of the last failed load. */
  readonly error = signal<string | null>(null);
  /** Material need per lower-cased blueprint class; null = looked up, nothing known. */
  private readonly needs = signal<ReadonlyMap<string, readonly MaterialNeed[] | null>>(new Map());
  private readonly names = signal<ReadonlyMap<string, string>>(new Map());
  /** Every candidate blueprint (one of its ingredients is in stock) after {@link loadFromStock}. */
  private readonly candidates = signal<readonly string[]>([]);

  readonly stockRows = computed(() => materialRows(this.inv.items()));
  readonly stockEmpty = computed(() => this.stockRows().length === 0);

  /** Answer for one blueprint against the current stock (unknown until its need is loaded). */
  check(blueprintClassName: string): CraftableResult {
    const rows = this.stockRows();
    return craftableFromStock(this.needs().get(blueprintClassName.toLowerCase()), (c) => stockQtyOf(rows, c));
  }

  /** The blueprints the stock covers, by name. */
  readonly craftable = computed<readonly CraftableBlueprint[]>(() => {
    const rows = this.stockRows();
    const needs = this.needs();
    const names = this.names();
    return this.candidates()
      .filter((c) => craftableFromStock(needs.get(c.toLowerCase()), (x) => stockQtyOf(rows, x)).craftable)
      .map((c) => ({ className: c, name: names.get(c.toLowerCase()) || humanizeBlueprintName(c) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  /** Finds every blueprint that takes a material of the stock and loads its full need (and name). */
  async loadFromStock(): Promise<void> {
    if (this.state() === 'loading') return;
    this.state.set('loading');
    this.error.set(null);
    try {
      if (!this.inv.loaded()) await this.inv.load();
      const build = await this.codex.loadCurrentBuild();
      const classes = stockIngredientClasses(this.stockRows());
      if (!build || classes.length === 0) {
        this.candidates.set([]);
        this.state.set('ready');
        return;
      }
      const found = new Set<string>();
      for (let i = 0; i < classes.length; i += ING_CHUNK) {
        const slice = classes.slice(i, i + ING_CHUNK);
        const rows = await readAllPages<IngredientRow>((from, to) =>
          this.sb.client
            .from('codex_blueprint_ingredients')
            .select('blueprint_class_name')
            .eq('build_id', build.id)
            .in('ingredient_class_name', slice)
            .order('blueprint_class_name', { ascending: true })
            .order('ingredient_index', { ascending: true })
            .range(from, to),
        );
        for (const r of rows) if (r.blueprint_class_name) found.add(r.blueprint_class_name);
      }
      const list = [...found];
      await this.loadNeeds(list, build.id);
      await this.loadNames(list.filter((c) => this.check(c).craftable), build.id);
      this.candidates.set(list);
      this.state.set('ready');
    } catch (err) {
      this.error.set(toErrorKey('hq', 'craftable.load', err));
      this.state.set('error');
    }
  }

  /** Loads the need of these blueprints (the Nachschub flow's blueprint groups); failures leave them unknown. */
  async ensureNeeds(blueprintClassNames: readonly string[]): Promise<void> {
    const known = this.needs();
    const todo = [...new Set(blueprintClassNames.filter((c) => c && !known.has(c.toLowerCase())))];
    if (todo.length === 0) return;
    this.needsPending.update((n) => n + 1);
    this.needsError.set(null);
    try {
      if (!this.inv.loaded()) await this.inv.load();
      const build = await this.codex.loadCurrentBuild();
      if (!build) return;
      await this.loadNeeds(todo, build.id);
    } catch (err) {
      this.needsError.set(toErrorKey('hq', 'craftable.needs', err));
    } finally {
      this.needsPending.update((n) => n - 1);
    }
  }
  /** {@link ensureNeeds} calls still running. */
  readonly needsPending = signal(0);
  /** i18n key of the last failed {@link ensureNeeds}; the blueprints stay unasked, so a retry asks again. */
  readonly needsError = signal<string | null>(null);

  private async loadNeeds(blueprints: readonly string[], buildId: string): Promise<void> {
    // Built aside and set at the end: a failed chunk leaves every blueprint of this call unasked (retryable).
    const next = new Map(this.needs());
    for (const c of blueprints) next.set(c.toLowerCase(), null);
    for (let i = 0; i < blueprints.length; i += BP_CHUNK) {
      const slice = blueprints.slice(i, i + BP_CHUNK);
      const rows = await readAllPages<IngredientRow>((from, to) =>
        this.sb.client
          .from('codex_blueprint_ingredients')
          .select('blueprint_class_name, ingredient_class_name, quantity')
          .eq('build_id', buildId)
          .in('blueprint_class_name', slice)
          .order('blueprint_class_name', { ascending: true })
          .order('ingredient_index', { ascending: true })
          .range(from, to),
      );
      for (const r of rows) {
        if (!r.blueprint_class_name) continue;
        const k = r.blueprint_class_name.toLowerCase();
        next.set(k, [...(next.get(k) ?? []), { className: r.ingredient_class_name ?? null, qty: r.quantity ?? null }]);
      }
    }
    this.needs.set(next);
  }

  /** The names the blueprint pages show (`BlueprintNamesService`): what a blueprint crafts, not its class name. */
  private async loadNames(blueprints: readonly string[], buildId: string): Promise<void> {
    if (blueprints.length === 0) return;
    const found = await this.blueprintNames.namesOf(blueprints, buildId);
    const next = new Map(this.names());
    for (const [k, v] of found) next.set(k, v);
    this.names.set(next);
  }
}
