import { Injectable, inject, signal } from '@angular/core';
import { logWarn } from '../../../core/log';
import { SupabaseClientProvider } from '../../../core/supabase.client';
import { liveVersionOfSlug, type PatchTeasers } from './briefing-patch-title';

/** Waits before a failed read is repeated; after the last one only the next visit of the briefing tries again. */
export const TEASER_RETRY_MS = [15_000, 60_000, 300_000] as const;

/** Runs `read` until it succeeded once: a failure repeats it after the waits above, a further call right away. */
function untilRead(read: () => Promise<void>, failed: (err: unknown) => void): () => Promise<void> {
  let state: 'idle' | 'busy' | 'done' = 'idle';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const attempt = async (n: number): Promise<void> => {
    if (state !== 'idle') return;
    clearTimeout(timer);
    state = 'busy';
    try {
      await read();
      state = 'done';
    } catch (err) {
      state = 'idle';
      failed(err);
      if (n < TEASER_RETRY_MS.length) timer = setTimeout(() => void attempt(n + 1), TEASER_RETRY_MS[n]);
    }
  };
  return () => attempt(0);
}

/**
 * AI teaser titles for patch versions (`patch_teasers`, written by the
 * `patch-teaser` edge function). One good read per page load. A failure only logs
 * and leaves the map empty, so every patch title stays on "Neues in <version>";
 * the read is repeated after a while, and at once when the briefing opens again.
 */
@Injectable({ providedIn: 'root' })
export class PatchTeaserService {
  private readonly sb = inject(SupabaseClientProvider);
  readonly teasers = signal<PatchTeasers>({});
  /** LIVE version named by the current LIVE release-notes slug ('' until read, or when it fails). */
  readonly liveVersion = signal('');

  /** One public-read row: the newest LIVE line's release-notes slug names its full version. */
  readonly loadLive = untilRead(async () => {
    const { data, error } = await this.sb.client
      .from('patch_stability_patches')
      .select('patch_line, notes_slug')
      .order('live_at', { ascending: false })
      .limit(1);
    if (error) throw error;
    this.liveVersion.set(liveVersionOfSlug((data?.[0] as { notes_slug?: string } | undefined)?.notes_slug));
  }, (err) => logWarn('verse', 'live version slug unavailable', err));

  readonly load = untilRead(async () => {
    const { data, error } = await this.sb.client
      .from('patch_teasers')
      .select('version, title_de, title_en')
      .order('generated_at', { ascending: false })
      .limit(12);
    if (error) throw error;
    const out: Record<string, { de: string; en: string }> = {};
    for (const r of data ?? []) {
      const row = r as Record<string, unknown>;
      const version = String(row['version'] ?? '');
      if (version) out[version] = { de: String(row['title_de'] ?? ''), en: String(row['title_en'] ?? '') };
    }
    this.teasers.set(out);
  }, (err) => logWarn('verse', 'patch teasers unavailable', err));
}
