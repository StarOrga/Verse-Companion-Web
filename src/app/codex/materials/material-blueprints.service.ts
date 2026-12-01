import { Injectable, inject } from '@angular/core';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { CodexService } from '../codex.service';
import { materialById } from '../../hq/mining/data/work-order-reference';
import { MaterialBlueprint, ingredientTokensOf, sortBlueprints } from './material-page.util';

/** PostgREST answers at most this many rows per request: the ingredient rows are read page by page. */
const PAGE = 1000;
/** Class names per `in.(...)` request, so the URL stays short even for an ore that 800+ blueprints use. */
const NAME_CHUNK = 100;
/** Safety stop: never more pages than this (the whole LIVE 4.10.3 table has ~4 900 ingredient rows). */
const MAX_PAGES = 20;

/** Thrown when the current Codex build cannot be read (as opposed to "there is no build"). */
class BuildLookupError extends Error {
  constructor() {
    super('current codex build could not be read');
    this.name = 'BuildLookupError';
  }
}

/**
 * Which blueprints of the current Codex build need a material of the refinery reference (read-only, existing
 * tables, no schema change): the ingredient rows whose `ingredient_class_name` is one of the material's tokens
 * (`ingredientTokensOf`), then the names of those blueprints. Unlike `CodexService.blueprintsUsingIngredient`,
 * which answers `[]` on a failure, this THROWS on a failure, so the page can tell "no blueprint needs it" from
 * "could not be read" and offer a retry. Answers are cached per material for the session.
 */
@Injectable({ providedIn: 'root' })
export class MaterialBlueprintsService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly codex = inject(CodexService);
  private readonly cache = new Map<string, Promise<MaterialBlueprint[]>>();

  blueprintsNeeding(materialId: string): Promise<MaterialBlueprint[]> {
    const hit = this.cache.get(materialId);
    if (hit) return hit;
    const run = this.read(materialId);
    this.cache.set(materialId, run);
    // A failure is not cached: the retry reads again.
    run.catch(() => {
      if (this.cache.get(materialId) === run) this.cache.delete(materialId);
    });
    return run;
  }

  private async read(materialId: string): Promise<MaterialBlueprint[]> {
    const material = materialById(materialId);
    if (!material) return [];
    const build = await this.codex.loadCurrentBuild();
    if (!build) {
      if (this.codex.buildError()) throw new BuildLookupError();
      return [];
    }
    const tokens = ingredientTokensOf(material);
    const classNames = new Set<string>();
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data, error } = await this.sb.client
        .from('codex_blueprint_ingredients')
        .select('blueprint_class_name')
        .eq('build_id', build.id)
        .in('ingredient_class_name', tokens)
        .order('blueprint_class_name', { ascending: true })
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) throw error;
      const rows = (data ?? []) as { blueprint_class_name?: string | null }[];
      for (const r of rows) if (r.blueprint_class_name) classNames.add(r.blueprint_class_name);
      if (rows.length < PAGE) break;
    }
    if (classNames.size === 0) return [];
    const names = [...classNames];
    const out: MaterialBlueprint[] = [];
    for (let i = 0; i < names.length; i += NAME_CHUNK) {
      const slice = names.slice(i, i + NAME_CHUNK);
      const { data, error } = await this.sb.client
        .from('codex_blueprints')
        .select('class_name, name_localized')
        .eq('build_id', build.id)
        .in('class_name', slice);
      if (error) throw error;
      const found = new Map(((data ?? []) as { class_name: string; name_localized: string | null }[]).map((r) => [r.class_name, r.name_localized]));
      // A blueprint the ingredient table names but the blueprint table lacks still links (its page says what it has).
      for (const c of slice) out.push({ className: c, name: found.get(c) ?? null });
    }
    return sortBlueprints(out);
  }
}
