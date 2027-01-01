import { Injectable, computed, inject, signal } from '@angular/core';
import { CodexBuildDiffService } from '../codex/codex-build-diff.service';
import { CodexListRow, CodexService } from '../codex/codex.service';
import { ConsentService } from '../core/consent.service';
import { readMigrated } from '../core/storage-keys';
import { logWarn } from '../core/log';
import { PatchNewShips, patchNewShips, shipNameKey } from './patch-new-ships';

/** Patch version whose new ships the reader dismissed on the news notice. */
export const PATCH_SHIPS_SEEN_KEY = 'verse-companion.patch-ships.seen';

/** More class names than any patch brings; bounds the name read. */
const ADDED_LIMIT = 60;

/**
 * "New ships and vehicles of this patch" for the Verse News notice (admin feedback #510).
 *
 * The notice only knew the RSI ship-matrix delta (`UpcomingShipsService`): ships that newly
 * appeared on the *announced* list since the reader last looked. A ship a patch brings into the
 * game LEAVES that list the moment it is in our game data, so the patch's own new ships could
 * never show there — 5.0 brought five, the notice said "2 new" (two hulls the cached matrix feed
 * still listed). The truth for "new in this patch" is the ingest-time record of the game data:
 * `codex_patch_news('ship')` (fallback: the two-build diff), cleaned up by {@link patchNewShips}.
 *
 * Best-effort and silent: any failure leaves `data` null and the notice shows the matrix part only.
 */
@Injectable({ providedIn: 'root' })
export class PatchNewShipsService {
  private readonly codex = inject(CodexService);
  private readonly diff = inject(CodexBuildDiffService);
  private readonly consent = inject(ConsentService);

  readonly data = signal<PatchNewShips | null>(null);
  private readonly seenPatch = signal<string | null>(readMigrated(PATCH_SHIPS_SEEN_KEY));
  private loading: Promise<void> | null = null;

  /** The patch's new ships while the reader has not dismissed them for this patch, else null. */
  readonly unseen = computed<PatchNewShips | null>(() => {
    const d = this.data();
    if (!d || d.ships.length === 0 || this.seenPatch() === d.patch) return null;
    return d;
  });

  /** Loads once per session; concurrent callers share the read. */
  ensureLoaded(): Promise<void> {
    if (this.data()) return Promise.resolve();
    if (!this.loading) {
      this.loading = this.load().finally(() => {
        this.loading = null;
      });
    }
    return this.loading;
  }

  /** The reader saw this patch's ships: the notice drops them until the next patch. */
  acknowledge(): void {
    const d = this.data();
    if (!d) return;
    this.seenPatch.set(d.patch);
    if (!this.consent.preferencesAllowed() || typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(PATCH_SHIPS_SEEN_KEY, d.patch);
    } catch { /* quota / private mode */ }
  }

  private async load(): Promise<void> {
    try {
      const build = await this.codex.loadCurrentBuild();
      // The patch record belongs to the LIVE build; a reader looking at an older patch gets none.
      if (!build || !build.isCurrent) return;
      const rows = await this.addedRows();
      if (rows.length === 0) {
        this.data.set({ patch: build.patchVersion, ships: [], editions: 0 });
        return;
      }
      const known = await this.diff.carriedNames(build.id, rows);
      const sorted = [...rows].sort((a, b) => shipNameKey(a).localeCompare(shipNameKey(b)));
      this.data.set(patchNewShips(build.patchVersion, sorted, known));
    } catch (error) {
      logWarn('news', 'patch new ships failed', error);
    }
  }

  /** Ship rows the patch recorded as new; the two-build diff when the record holds nothing. */
  private async addedRows(): Promise<CodexListRow[]> {
    const news = await this.diff.patchNewsMemo('ship');
    if (news.added.length === 0) return this.diff.addedShipsMemo();
    const names = news.added.slice(0, ADDED_LIMIT);
    const byName = await this.codex.getShipsByClassNames(names, 'none');
    return names.map((cn) => byName.get(cn)).filter((r): r is CodexListRow => !!r);
  }
}
