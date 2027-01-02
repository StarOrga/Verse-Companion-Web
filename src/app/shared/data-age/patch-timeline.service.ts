import { Injectable, computed, inject, signal } from '@angular/core';
import { logWarn } from '../../core/log';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { PatchTimeline, patchTimelineOf } from './data-age';

/** The table is refreshed once a day; a tab left open asks again after this long. */
const REFRESH_MS = 6 * 60 * 60_000;
/** After a failed read the next line on screen may try again, but not every one of a table. */
const RETRY_MS = 60_000;

/**
 * The LIVE patches with their dates (`patch_stability_patches`, public read): which patch is live now and which one
 * was live when a UEX price was reported. Read once for the whole app by the first data-age line on screen. Without
 * it the lines read "Spiel –" and nothing is called unverified: nothing is claimed that nobody knows.
 */
@Injectable({ providedIn: 'root' })
export class PatchTimelineService {
  private readonly sb = inject(SupabaseClientProvider);
  private nextAt = 0;
  private inFlight = false;

  readonly timeline = signal<PatchTimeline | null>(null);
  /** The newest LIVE patch (x.y), null until it is known. */
  readonly live = computed(() => this.timeline()?.patches[0]?.line ?? null);

  /** Reads the table when it was not read lately. Never throws. */
  ensureLoaded(): void {
    const now = Date.now();
    if (this.inFlight || now < this.nextAt) return;
    this.inFlight = true;
    void this.read().finally(() => (this.inFlight = false));
  }

  private async read(): Promise<void> {
    try {
      const { data, error } = await this.sb.client
        .from('patch_stability_patches')
        .select('patch_line, live_at, notes_slug')
        .order('live_at', { ascending: false })
        .limit(12);
      if (error) throw error;
      const now = Date.now();
      const timeline = patchTimelineOf((data ?? []) as { patch_line: string; live_at: string; notes_slug: string | null }[], now);
      if (!timeline.patches.length) throw new Error('no live patches');
      this.timeline.set(timeline);
      this.nextAt = now + REFRESH_MS;
    } catch (err) {
      this.nextAt = Date.now() + RETRY_MS;
      logWarn('codex', 'live patch dates could not be read', err);
    }
  }
}
