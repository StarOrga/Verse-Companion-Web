import { Injectable } from '@angular/core';
import { preferenceStorage } from '../../core/consent.service';

/** The areas that play the "what's new" reveal (#508). */
export type RevealArea = 'gallery' | 'patches' | 'news';

/** localStorage key of an area's last-seen mark (preferences category, see ConsentService). */
export function revealSeenKey(area: RevealArea): string {
  return `sc.reveal.seen.${area}`;
}

export const REVEAL_SEEN_KEYS: readonly string[] = (['gallery', 'patches', 'news'] as const).map(revealSeenKey);

/**
 * "Last seen" per area: the newest publication time the reader has already had
 * on screen, so the reveal plays once per new batch. Persisted only with the
 * `preferences` consent; without it the mark lives for this tab's session, so
 * the reveal still plays at most once per batch per session.
 */
@Injectable({ providedIn: 'root' })
export class NewSeenStore {
  private readonly memory = new Map<RevealArea, number>();

  /** The area's last-seen mark (ms), null on a first visit. */
  seenAt(area: RevealArea): number | null {
    const mem = this.memory.get(area) ?? null;
    try {
      const raw = preferenceStorage()?.getItem(revealSeenKey(area));
      const stored = raw ? Number(raw) : NaN;
      if (Number.isFinite(stored)) return mem === null ? stored : Math.max(stored, mem);
    } catch {
      /* storage blocked: the session memory decides */
    }
    return mem;
  }

  /** Moves the mark forward to `at`; never back. */
  markSeen(area: RevealArea, at: number | null): void {
    if (at === null || !Number.isFinite(at)) return;
    const prev = this.seenAt(area);
    if (prev !== null && at <= prev) return;
    this.memory.set(area, at);
    try {
      preferenceStorage()?.setItem(revealSeenKey(area), String(at));
    } catch {
      /* storage blocked / full: the session memory holds it */
    }
  }
}
