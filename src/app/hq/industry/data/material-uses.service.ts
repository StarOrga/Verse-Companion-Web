import { Injectable, inject, signal } from '@angular/core';
import { CodexService } from '../../../codex/codex.service';
import { ingredientTokensOf } from '../../../codex/materials/material-page.util';
import { logWarn } from '../../../core/log';
import { SupabaseClientProvider } from '../../../core/supabase.client';
import { materialById } from '../../mining/data/work-order-reference';
import { MaterialUse } from './worth';

const PAGE = 1000;
const MAX_PAGES = 5;

/**
 * Which blueprints of the current Codex build take a material, and the quality they demand at least (public read).
 * Read per material, kept for the session. A failed read stays null ("not known") and is asked again next time.
 */
@Injectable({ providedIn: 'root' })
export class MaterialUsesService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly codex = inject(CodexService);
  private readonly asked = new Set<string>();
  private readonly uses = signal<Readonly<Record<string, readonly MaterialUse[]>>>({});

  /** Null while it is not known. Reactive. */
  usesOf(materialId: string): readonly MaterialUse[] | null {
    return this.uses()[materialId] ?? null;
  }

  load(materialIds: readonly string[]): void {
    for (const id of materialIds) {
      if (this.asked.has(id)) continue;
      this.asked.add(id);
      this.read(id).then(
        (list) => this.uses.update((u) => ({ ...u, [id]: list })),
        (err: unknown) => {
          this.asked.delete(id);
          logWarn('hq', 'blueprints of a material could not be read', err);
        },
      );
    }
  }

  private async read(id: string): Promise<MaterialUse[]> {
    const material = materialById(id);
    const build = material ? await this.codex.loadCurrentBuild() : null;
    if (!material || !build) throw new Error('no codex build');
    const byId = new Map<string, MaterialUse>();
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data, error } = await this.sb.client
        .from('codex_blueprint_ingredients')
        .select('blueprint_class_name, min_quality')
        .eq('build_id', build.id)
        .in('ingredient_class_name', ingredientTokensOf(material))
        .order('id', { ascending: true })
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) throw error;
      for (const r of data ?? []) if (r.blueprint_class_name) byId.set(r.blueprint_class_name, { id: r.blueprint_class_name, minQuality: r.min_quality ?? 0 });
      if ((data ?? []).length < PAGE) break;
    }
    return [...byId.values()];
  }
}
