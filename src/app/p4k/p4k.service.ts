import { toErrorKey } from '../core/describe-error';
import { Injectable, inject, signal } from '@angular/core';
import { SupabaseClientProvider } from '../core/supabase.client';

export type ChannelTag = 'live' | 'ptu' | 'eptu' | 'tech-preview' | 'unknown';

export interface BundleDiffSummary {
  prev_id: string;
  new_id: string;
  count_diffs?: Record<string, { prev: number; new: number; delta: number }>;
  summary?: { entities_added: number; entities_removed: number };
}

/** Row shape returned by the `list_p4k_bundles_for_collaborator` RPC. */
export interface P4kBundleRow {
  id: string;
  channel: ChannelTag;
  patch_version: string;
  build_number: string;
  schema_version: number;
  quality_score: number | null;
  entity_counts: Record<string, unknown> | null;
  diff_summary: BundleDiffSummary | null;
  disabled: boolean;
  disabled_reason: string | null;
  tool_version: string | null;
  uploaded_by_id: string;
  uploaded_by_email: string;
  uploaded_by_name: string | null;
  created_at: string;
  /** Set when this upload was auto-retired by a newer tool-version upload of the
   *  same (channel, patch, build). Non-null ⇒ superseded history (not a manual
   *  moderation disable). */
  superseded_at: string | null;
}

/** One bundle's new state, for a patch-wide or leading change (B4.5). */
export interface BundleStateChange {
  id: string;
  disabled: boolean;
  reason: string | null;
}

@Injectable({ providedIn: 'root' })
export class P4kService {
  private readonly sb = inject(SupabaseClientProvider);

  readonly bundles = signal<P4kBundleRow[]>([]);
  readonly busy = signal(false);
  /** i18n key, never raw text. */
  readonly errorMsg = signal<string | null>(null);
  // Default ON: the history view should show every upload (incl. superseded
  // ones) out of the box — a re-upload with a newer tool version supersedes the
  // prior bundle, and hiding those made past uploads look lost.
  readonly includeHistory = signal(true);
  readonly includeDisabled = signal(false);

  private listSeq = 0;

  /** `keepError`: the reload after a failed write, whose reason has to stay on screen. */
  async listBundles(keepError = false): Promise<void> {
    const seq = ++this.listSeq;
    this.busy.set(true);
    if (!keepError) this.errorMsg.set(null);
    const { data, error } = await this.sb.client.rpc('list_p4k_bundles_for_collaborator', {
      include_history: this.includeHistory(),
      include_disabled: this.includeDisabled(),
    });
    // A toggle since then asked for another list: this late answer must not replace it.
    if (seq !== this.listSeq) return;
    if (error) {
      this.errorMsg.set(toErrorKey('p4k', 'list bundles', error));
    } else {
      this.bundles.set((data ?? []) as P4kBundleRow[]);
    }
    this.busy.set(false);
  }

  async setDisabled(bundleId: string, disabled: boolean, reason: string | null): Promise<void> {
    this.busy.set(true);
    this.errorMsg.set(null);
    const { error } = await this.sb.client.rpc('set_bundle_disabled', {
      bundle_id: bundleId,
      new_disabled: disabled,
      reason: reason,
    });
    if (error) {
      this.errorMsg.set(toErrorKey('p4k', 'set disabled', error, { bundleId }));
    } else {
      await this.listBundles();
    }
    this.busy.set(false);
  }

  /**
   * Apply several state changes (deactivate a patch, choose the leading upload)
   * through the same `set_bundle_disabled` RPC, in order, then reload once.
   * Stops at the first failure so the list never shows a half-guessed state.
   */
  async applyStates(changes: readonly BundleStateChange[]): Promise<void> {
    if (changes.length === 0) return;
    this.busy.set(true);
    this.errorMsg.set(null);
    let failed = false;
    for (const c of changes) {
      const { error } = await this.sb.client.rpc('set_bundle_disabled', {
        bundle_id: c.id,
        new_disabled: c.disabled,
        reason: c.reason,
      });
      if (error) {
        this.errorMsg.set(toErrorKey('p4k', 'set disabled', error, { bundleId: c.id }));
        failed = true;
        break;
      }
    }
    await this.listBundles(failed);
    this.busy.set(false);
  }

  async deleteBundle(bundleId: string): Promise<void> {
    this.busy.set(true);
    this.errorMsg.set(null);
    const { error } = await this.sb.client.rpc('delete_p4k_bundle', {
      bundle_id: bundleId,
    });
    if (error) {
      this.errorMsg.set(toErrorKey('p4k', 'delete bundle', error, { bundleId }));
    } else {
      await this.listBundles();
    }
    this.busy.set(false);
  }

  toggleHistory(): void {
    this.includeHistory.set(!this.includeHistory());
    void this.listBundles();
  }

  toggleDisabled(): void {
    this.includeDisabled.set(!this.includeDisabled());
    void this.listBundles();
  }
}

// ============================================================
// Filename heuristics — kept for the desktop tool's filename probe
// and any future legacy-table cleanup view. Pure helpers, no I/O.
// ============================================================

const CHANNEL_RX = /(?:^|[\\/_\-\.\s])(live|ptu|eptu|tech-?preview)(?:[\\/_\-\.\s]|$)/i;
const VERSION_RX = /(\d+\.\d+(?:\.\d+)?(?:[-_]?[a-z]+\d*)?)/i;

export function detectChannel(name: string): ChannelTag {
  const match = name.match(CHANNEL_RX);
  if (!match) return 'unknown';
  const tag = match[1].toLowerCase().replace(/^techpreview$/, 'tech-preview');
  if (tag === 'live' || tag === 'ptu' || tag === 'eptu' || tag === 'tech-preview') return tag;
  return 'unknown';
}

export function detectVersion(name: string): string | null {
  const match = name.match(VERSION_RX);
  return match ? match[1] : null;
}
