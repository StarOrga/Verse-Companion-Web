import { Injectable, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { SupabaseClientProvider } from '../core/supabase.client';
import { logWarn } from '../core/log';
import { cleanLocaleValue, humanizeBlueprintName } from './codex-format';
import { CodexService, ResolvedEntity, pickLocalized } from './codex.service';
import type { Lang, LocalizedText } from './codex.types';

/**
 * The ONE name of a blueprint, as its Codex page (`blueprint-detail.component.ts`) shows it: the blueprint's own
 * payload name in the reader's language, then its `name_localized`, then the name of what it crafts (the output's
 * catalogue entry), then the class name without `BP_CRAFT_`. Only a handful of blueprints carry a name of their
 * own, so in practice the name is the crafted item's ("PyroBurst-Schrotflinte", not "AMRS Scatter Gun S3").
 */
export interface BlueprintNameSource {
  readonly className: string;
  readonly payloadName?: LocalizedText | null;
  readonly nameLocalized?: string | null;
  /** The crafted thing's catalogue entry, when it resolved. */
  readonly output?: Pick<ResolvedEntity, 'name' | 'nameLocalized'> | null;
}

/** The name of the crafted thing alone ('' when the catalogue gives none). */
export function blueprintOutputName(output: BlueprintNameSource['output'], lang: Lang): string {
  if (!output) return '';
  return (output.name ? pickLocalized(output.name, lang) : '') || cleanLocaleValue(output.nameLocalized) || '';
}

export function blueprintDisplayName(src: BlueprintNameSource, lang: Lang): string {
  return (
    (src.payloadName ? pickLocalized(src.payloadName, lang) : '') ||
    cleanLocaleValue(src.nameLocalized) ||
    blueprintOutputName(src.output, lang) ||
    humanizeBlueprintName(src.className)
  );
}

/** The reader's language the way the blueprint page reads it: German or English. */
export function blueprintLang(current: string | null | undefined): Lang {
  return current === 'de' ? 'de' : 'en';
}

/** Class names per `in.(...)` request (URL length), for the blueprint rows and the output lookups alike. */
const CHUNK = 100;

interface BlueprintNameRow {
  class_name?: string | null;
  name_localized?: string | null;
  output_class_name?: string | null;
  name?: LocalizedText | null;
  out?: string | null;
}

/** The crafted class: the column, else the payload (as the blueprint page reads it). */
const outputOf = (r: BlueprintNameRow | undefined): string | null => r?.output_class_name ?? r?.out ?? null;

/**
 * Names many blueprints at once with {@link blueprintDisplayName}: the blueprint rows in chunks, then the outputs of
 * the ones without a name of their own through `CodexService.resolveEntities` (chunked as well). A failed blueprint
 * read throws (the caller shows its error state); an output that does not resolve falls back exactly as the page does.
 */
@Injectable({ providedIn: 'root' })
export class BlueprintNamesService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly codex = inject(CodexService);
  private readonly translate = inject(TranslateService);

  private readonly known = signal<ReadonlyMap<string, string>>(new Map());
  private readonly asked = new Set<string>();

  /** The name of a blueprint asked for with {@link request}; the readable class name (without `BP_CRAFT_`) until it is known. Reads a signal. */
  nameOf(className: string): string {
    return this.known().get(className.trim().toLowerCase()) ?? humanizeBlueprintName(className);
  }

  /** Look up the names of blueprints not asked for yet, for {@link nameOf}. Safe to call repeatedly; a failed read is asked again next time. */
  async request(classNames: readonly string[]): Promise<void> {
    const fresh = [...new Set(classNames.map((c) => c.trim()).filter(Boolean))].filter((c) => !this.asked.has(c.toLowerCase()));
    if (!fresh.length) return;
    fresh.forEach((c) => this.asked.add(c.toLowerCase()));
    try {
      const build = await this.codex.loadCurrentBuild();
      if (!build) throw new Error('no current build');
      const found = await this.namesOf(fresh, build.id);
      this.known.update((m) => new Map([...m, ...found]));
    } catch (err) {
      fresh.forEach((c) => this.asked.delete(c.toLowerCase()));
      logWarn('codex', 'blueprint names unavailable', err);
    }
  }

  /** Lower-cased class name → shown name, one entry per asked class (unknown ones get the humanized class name). */
  async namesOf(classNames: readonly string[], buildId: string, lang?: Lang): Promise<Map<string, string>> {
    const l = lang ?? blueprintLang(this.translate.getCurrentLang());
    const asked = [...new Set(classNames.filter(Boolean))];
    const rows = new Map<string, BlueprintNameRow>();
    for (let i = 0; i < asked.length; i += CHUNK) {
      const { data, error } = await this.sb.client
        .from('codex_blueprints')
        .select('class_name, name_localized, output_class_name, name:payload->name, out:payload->>outputClassName')
        .eq('build_id', buildId)
        .in('class_name', asked.slice(i, i + CHUNK));
      if (error) throw error;
      for (const r of (data ?? []) as BlueprintNameRow[]) if (r.class_name) rows.set(r.class_name.toLowerCase(), r);
    }
    // Only blueprints without a name of their own need their output looked up.
    const outputs = new Set<string>();
    for (const r of rows.values()) {
      const own = (r.name ? pickLocalized(r.name, l) : '') || cleanLocaleValue(r.name_localized);
      const o = outputOf(r);
      if (!own && o) outputs.add(o);
    }
    const resolved = new Map<string, ResolvedEntity>();
    const outList = [...outputs];
    for (let i = 0; i < outList.length; i += CHUNK) {
      try {
        for (const [k, v] of await this.codex.resolveEntities(outList.slice(i, i + CHUNK))) resolved.set(k, v);
      } catch (err) {
        // Their names fall back to the class name; the blueprints that have a name of their own keep it.
        logWarn('codex', 'blueprint output names failed', err);
      }
    }
    const out = new Map<string, string>();
    for (const c of asked) {
      const r = rows.get(c.toLowerCase());
      out.set(
        c.toLowerCase(),
        blueprintDisplayName(
          {
            className: c,
            payloadName: r?.name ?? null,
            nameLocalized: r?.name_localized ?? null,
            output: resolved.get(outputOf(r) ?? '') ?? null,
          },
          l,
        ),
      );
    }
    return out;
  }
}
