import { Injectable, inject, signal } from '@angular/core';
import { SupabaseClientProvider } from '../core/supabase.client';
import { logWarn } from '../core/log';
import type { AppLanguage } from '../core/locale/locale.types';
import { LOCALE_SHARD_FETCH } from './codex-locale-shards';

/** One translated game string: `h` = sha256 of the English text it was made from, `t` = the text. */
export interface OverlayEntry {
  readonly h: string;
  readonly t: string;
}

/** The slices `translation-overlay` serves (`supabase/functions/translation-overlay/_key.ts`). */
export type OverlayNamespace = 'rooms' | 'descriptions';

const EMPTY: ReadonlyMap<string, OverlayEntry> = new Map();

/**
 * The small slices of the game-string translation the website reads
 * (docs/translation/ARCHITECTURE.md § Room labels, § Ship descriptions). They
 * come through the signed-in `translation-overlay` function, so a signed-out
 * reader, English, or a language with nothing published gets an empty map and
 * the caller keeps its English text.
 */
@Injectable({ providedIn: 'root' })
export class OverlaySlices {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly fetchFn = inject(LOCALE_SHARD_FETCH);
  private readonly loaded = signal<Readonly<Record<string, ReadonlyMap<string, OverlayEntry>>>>({});
  private readonly pending = new Set<string>();

  /**
   * `key → entry` of one slice. Reactive: empty until loaded, then the map.
   * Reading it starts the load once per language and slice (the signal is only
   * written after an await, so this is safe inside a `computed`).
   */
  entries(lang: AppLanguage, ns: OverlayNamespace): ReadonlyMap<string, OverlayEntry> {
    const id = `${lang}/${ns}`;
    const have = this.loaded()[id];
    if (have) return have;
    if (lang !== 'en' && !this.pending.has(id)) {
      this.pending.add(id);
      void this.load(id, lang, ns);
    }
    return EMPTY;
  }

  private async load(id: string, lang: AppLanguage, ns: OverlayNamespace): Promise<void> {
    try {
      const { data } = await this.sb.client.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        // Signed out: try again on the next read (after a sign-in).
        this.pending.delete(id);
        return;
      }
      const base = (this.sb.client as unknown as { supabaseUrl: string }).supabaseUrl;
      const res = await this.fetchFn(`${base}/functions/v1/translation-overlay?lang=${lang}&ns=${ns}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      // 404 = nothing published for this language yet: English, no retry.
      const map = res.ok ? toOverlayEntries(await res.json()) : EMPTY;
      if (!res.ok && res.status !== 404) logWarn('codex.overlay', 'translation slice failed', { ns, status: res.status });
      this.loaded.update((m) => ({ ...m, [id]: map }));
    } catch (e) {
      // A translation never blocks the page; the English text stays.
      logWarn('codex.overlay', 'translation slice failed', e);
      this.loaded.update((m) => ({ ...m, [id]: EMPTY }));
    }
  }
}

/** `{ entries: { key: { h, t } } }` → key → entry; malformed or blank entries are left out. */
export function toOverlayEntries(body: unknown): ReadonlyMap<string, OverlayEntry> {
  const entries = (body as { entries?: unknown } | null)?.entries;
  if (!entries || typeof entries !== 'object') return EMPTY;
  const out = new Map<string, OverlayEntry>();
  for (const [k, v] of Object.entries(entries as Record<string, unknown>)) {
    const { h, t } = (v ?? {}) as { h?: unknown; t?: unknown };
    if (typeof t === 'string' && t.trim()) out.set(k, { h: typeof h === 'string' ? h : '', t: t.trim() });
  }
  return out;
}
