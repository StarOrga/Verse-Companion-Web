import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { SupabaseClientProvider } from '../core/supabase.client';
import { environment } from '../../environments/environment';
import type { PendingImage } from '../admin/feedback/feedback-composer.component';
import {
  FEEDBACK_IMAGES_BUCKET,
  feedbackImagePath,
  uploadFeedbackImages,
} from './feedback-images.util';
import {
  DraftImageRef,
  FeedbackDraftRow,
  draftScopes,
  feedbackIdFromScope,
  isEmptyDraft,
  isPinScope,
  parseDraftRow,
} from './feedback-draft.types';
import type { FeedbackSpot } from './feedback-context';
import { clampFeedbackText } from './feedback-limits';

/** Columns every client reads; `route, spot` came with the pin drafts (migration 20261129010000). */
const DRAFT_COLUMNS = 'scope, feedback_id, body, images, updated_at';
const PIN_DRAFT_COLUMNS = `${DRAFT_COLUMNS}, route, spot`;

/**
 * PostgREST/Postgres answer for a column the database does not have yet: the
 * pin migration may land after this client, so the select falls back to the
 * old column list instead of losing every draft.
 */
export function isMissingColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === '42703' || error.code === 'PGRST204' || /column .* does not exist/i.test(error.message ?? '');
}

/** Where a pin draft hangs: the route it was written on and the element it points at. */
export interface PinLocation {
  route: string;
  spot: FeedbackSpot | null;
}

/** Quiet period after the last keystroke before a draft is written. */
const SAVE_DEBOUNCE_MS = 700;
/** Backoff before retrying a failed write (network blip, expired token). */
const RETRY_DELAY_MS = 4000;
/** How often one draft retries on its own before it waits for the next edit. */
const MAX_RETRIES = 5;

/**
 * localStorage keys the two new-topic composers used before drafts moved to the
 * account. Imported once, then removed — see `importLegacyDrafts`.
 */
const LEGACY_KEYS: readonly (readonly [string, string])[] = [
  ['sc.userFeedback.draft', draftScopes.userNew],
  ['sc.adminFeedback.draft', draftScopes.adminNew],
];

/** In-memory state of one composer's draft. */
export interface DraftEntry {
  scope: string;
  feedbackId: string | null;
  body: string;
  images: DraftImageRef[];
  updatedAt: string;
  /** The in-memory value has not reached the server (yet). */
  dirty: boolean;
  /** The last write attempt failed; the value is still held locally. */
  failed: boolean;
  /** Pin drafts only (`user:pin:<uuid>`): where the draft pin hangs. */
  route?: string | null;
  spot?: FeedbackSpot | null;
}

/**
 * Account-bound drafts for every feedback composer
 * (`public.feedback_drafts`, migration 20260729120000).
 *
 * WHY THIS EXISTS
 *   Someone wrote a long topic, never pressed send, and closed the tab — gone.
 *   The old net was one localStorage key for the new-topic box, text only, and
 *   only for users who had opted into `preferences` storage. Replies had none,
 *   attachments had none, and another device had none.
 *
 * THE RULES IT ENFORCES
 *   1. Everything typed anywhere in the feedback surface is kept: text and
 *      attachments, new topic and every reply box.
 *   2. It is kept on the ACCOUNT, so it survives a reload, a browser restart
 *      and a device change, and needs no storage consent — it is the user's own
 *      content, not a convenience preference.
 *   3. It is removed by exactly two things: a successful send, or the user
 *      pressing discard. Never by a reload, a closed panel or a failed write.
 *
 * WRITES
 *   Staged in memory on every keystroke, written debounced and serialized per
 *   scope (never two writes in flight for one composer, so a slow request can
 *   not land on top of a newer one). A failed write keeps the value and retries;
 *   it never clears anything. A scope is only written or deleted once the stored
 *   rows were read: a composer that opened empty because the load failed would
 *   otherwise replace the saved draft with its first keystrokes. `pagehide` flushes with `fetch(keepalive)`, which
 *   is the one path that still completes while the tab is being torn down —
 *   exactly the case that lost the original draft.
 */
@Injectable({ providedIn: 'root' })
export class FeedbackDraftService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _entries = signal<ReadonlyMap<string, DraftEntry>>(new Map());
  private readonly _loaded = signal(false);
  private readonly _late = signal<ReadonlyMap<string, DraftEntry>>(new Map());

  /** All known drafts, keyed by scope. */
  readonly entries = this._entries.asReadonly();
  /** The stored rows were read. Stays false after a failed load, until a retry succeeds. */
  readonly loaded = this._loaded.asReadonly();
  /**
   * Stored drafts that arrived after a composer may already have opened without
   * them (failed or slow load), keyed by scope. The composer on screen adds the
   * text to what it holds and takes the entry (`takeLate`).
   */
  readonly late = this._late.asReadonly();
  /** Scopes with unsaved local changes — used by the tests and the flush path. */
  readonly dirtyScopes = computed(() =>
    [...this._entries().values()].filter((e) => e.dirty).map((e) => e.scope),
  );

  private loadPromise: Promise<void> | null = null;
  private loadedFor: string | null = null;
  /** The last load of this account failed, so composers may be on screen without their draft. */
  private loadFailed = false;
  /** Texts the unload flush sent before the stored rows were read: ours, not an older draft. */
  private readonly beaconed = new Map<string, string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly writes = new Map<string, Promise<void>>();
  private readonly retries = new Map<string, number>();
  /** Location of a pin whose first keystroke has not arrived yet (see `placePin`). */
  private readonly pinLocations = new Map<string, PinLocation>();

  /** The account the drafts in memory belong to, with the last token it had. */
  private writer: { uid: string; token: string | null } | null = null;
  /** What an account had not stored yet when its session ended; staged again if the same account comes back. */
  private parked: { uid: string; entries: readonly DraftEntry[] } | null = null;

  constructor() {
    // A sign-out/sign-in must not leak one account's drafts into the next.
    effect(() => this.syncAccount());

    if (typeof window !== 'undefined') {
      const onHide = () => this.flushBeacon();
      // `pagehide` covers tab close, navigation and the bfcache; the
      // visibility hook additionally covers mobile backgrounding, where
      // `pagehide` is not guaranteed to fire at all.
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') this.flushBeacon();
      };
      window.addEventListener('pagehide', onHide);
      document.addEventListener('visibilitychange', onVisibility);
      this.destroyRef.onDestroy(() => {
        window.removeEventListener('pagehide', onHide);
        document.removeEventListener('visibilitychange', onVisibility);
      });
    }
  }

  private get uid(): string | null {
    return this.auth.user()?.id ?? null;
  }

  /** Follows the session. `ready` calls it too: it can run before the effect, and must not load on top of another account's text. */
  private syncAccount(): void {
    const uid = this.auth.user()?.id ?? null;
    const token = uid ? (this.auth.session()?.access_token ?? null) : null;
    untracked(() => {
      const changed = uid !== (this.writer?.uid ?? null);
      if (changed) this.rescue();
      this.writer = uid ? { uid, token } : null;
      if (changed) this.reset();
    });
  }

  // ---- Loading -----------------------------------------------------------

  /**
   * Load every draft of the signed-in user, once. Composers await this before
   * they render, so a restored draft is on screen from the first frame instead
   * of appearing under the user's cursor a moment later.
   */
  ready(): Promise<void> {
    untracked(() => this.syncAccount());
    const uid = this.uid;
    if (!uid) {
      this._loaded.set(true);
      return Promise.resolve();
    }
    if (this.loadPromise && this.loadedFor === uid) return this.loadPromise;
    this.loadedFor = uid;
    this.loadPromise = this.load();
    return this.loadPromise;
  }

  private async load(): Promise<void> {
    const forUid = this.loadedFor;
    let data: unknown[] | null = null;
    let error: { code?: string; message?: string } | null;
    try {
      ({ data, error } = await this.sb.client.from('feedback_drafts').select(PIN_DRAFT_COLUMNS));
      if (isMissingColumnError(error)) {
        ({ data, error } = await this.sb.client.from('feedback_drafts').select(DRAFT_COLUMNS));
      }
    } catch (e) {
      error = { message: String(e) };
    }
    // Signed out (or switched accounts) while the request was in flight — the
    // result belongs to somebody else now and must not be applied.
    if (this.loadedFor !== forUid) return;
    if (error) {
      // Loading is best effort: without it the composer simply starts empty.
      // Never surfaced as a hard error — a draft that fails to load must not
      // block writing feedback. The next caller (a composer, a write) tries again.
      this.loadFailed = true;
      this.loadPromise = null;
      if (forUid) this.unpark(forUid);
      return;
    }
    // What was typed before the rows arrived stays; a stored draft it never saw is joined below it.
    const next = new Map([...this._entries()].filter(([, e]) => e.dirty));
    const late = new Map<string, DraftEntry>();
    const joined: string[] = [];
    const known = new Map<string, DraftEntry>();
    for (const row of (data ?? []) as unknown as FeedbackDraftRow[]) {
      const stored: DraftEntry = { ...parseDraftRow(row), dirty: false, failed: false };
      known.set(stored.scope, stored);
    }
    // Text of this account that its last session could not store stands in for an older row.
    const back = this.takeParked(forUid);
    for (const e of back) {
      const stored = known.get(e.scope);
      if (!stored || Date.parse(stored.updatedAt) < Date.parse(e.updatedAt)) known.set(e.scope, { ...e, failed: false });
    }
    for (const stored of known.values()) {
      const typed = next.get(stored.scope);
      if (!typed) {
        next.set(stored.scope, stored);
        if (stored.dirty) joined.push(stored.scope);
        if (this.loadFailed) late.set(stored.scope, stored);
        continue;
      }
      if (this.beaconed.get(stored.scope) === stored.body) continue;
      next.set(stored.scope, { ...typed, ...joinDrafts(typed, stored) });
      late.set(stored.scope, stored);
      joined.push(stored.scope);
    }
    this.loadFailed = false;
    this.beaconed.clear();
    this._entries.set(next);
    this._late.set(late);
    this._loaded.set(true);
    for (const scope of joined) this.schedule(scope, SAVE_DEBOUNCE_MS);
    this.importLegacyDrafts();
  }

  /**
   * The session ended with text that is not stored yet (it can end at any moment, see SessionEndService). The access
   * token outlives the session for a while, so the text goes to the account of its author with that; a refused write
   * leaves the copy in memory, for a sign-in with the same account in this tab.
   */
  private rescue(): void {
    const writer = this.writer;
    if (!writer) return;
    const entries = [...this._entries().values()].filter((e) => e.dirty && !isEmptyDraft(e.body, e.images));
    if (entries.length === 0) return;
    // A session that ended again before its drafts were read still has the parked text of the one before.
    const all = new Map(this.takeParked(writer.uid).map((e) => [e.scope, e]));
    for (const e of entries) {
      const older = all.get(e.scope);
      all.set(e.scope, older ? { ...e, ...joinDrafts(e, older) } : e);
    }
    this.parked = { uid: writer.uid, entries: [...all.values()] };
    if (writer.token) this.sendDirty(writer.uid, writer.token);
  }

  /** The parked text of this account, once. Somebody else's is dropped. */
  private takeParked(uid: string | null): readonly DraftEntry[] {
    const parked = this.parked;
    this.parked = null;
    return parked && parked.uid === uid ? parked.entries : [];
  }

  /** The stored rows cannot be read right now: the parked text is back on screen at once, a later load joins the row. */
  private unpark(uid: string): void {
    for (const e of this.takeParked(uid)) {
      const typed = this._entries().get(e.scope);
      this.put({ ...e, ...(typed ? { ...typed, ...joinDrafts(typed, e) } : {}), dirty: true, failed: false });
      this._late.set(new Map(this._late()).set(e.scope, e));
      this.schedule(e.scope, SAVE_DEBOUNCE_MS);
    }
  }

  /** Drop everything in memory — a different account is signing in. */
  private reset(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.writes.clear();
    this.retries.clear();
    this.pinLocations.clear();
    this._entries.set(new Map());
    this._late.set(new Map());
    this._loaded.set(false);
    this.loadFailed = false;
    this.beaconed.clear();
    this.loadPromise = null;
    this.loadedFor = null;
  }

  /**
   * One-time hand-over from the old localStorage drafts. A user who typed
   * something before this shipped keeps it; the key is then removed so the two
   * stores can never disagree afterwards.
   */
  private importLegacyDrafts(): void {
    if (typeof localStorage === 'undefined') return;
    for (const [key, scope] of LEGACY_KEYS) {
      try {
        const text = localStorage.getItem(key);
        if (text && text.trim() && !this._entries().get(scope)) {
          this.stage(scope, text, []);
        }
        if (text !== null) localStorage.removeItem(key);
      } catch {
        /* private mode / quota — nothing to import */
      }
    }
  }

  // ---- Reads -------------------------------------------------------------

  entry(scope: string): DraftEntry | null {
    return this._entries().get(scope) ?? null;
  }

  /** The composer on screen has added the late draft to its text. */
  takeLate(scope: string): void {
    if (!this._late().has(scope)) return;
    const next = new Map(this._late());
    next.delete(scope);
    this._late.set(next);
  }

  // ---- Writes ------------------------------------------------------------

  /**
   * Record what the composer currently holds. Cheap and synchronous — the
   * network write is debounced behind it, so this is safe to call on every
   * keystroke.
   */
  stage(scope: string, body: string, images: readonly DraftImageRef[]): void {
    if (!this.uid) return;
    // A composer only knows text and attachments; a pin draft keeps the place it
    // hangs on across every keystroke (from the stored row or from placePin).
    const location = isPinScope(scope) ? this.locationOf(scope) : null;
    const entry: DraftEntry = {
      scope,
      feedbackId: feedbackIdFromScope(scope),
      body,
      images: [...images],
      updatedAt: new Date().toISOString(),
      dirty: true,
      failed: false,
      ...(location ? { route: location.route, spot: location.spot } : {}),
    };
    this.put(entry);
    this.retries.set(scope, 0);
    this.schedule(scope, SAVE_DEBOUNCE_MS);
  }

  /**
   * Fix where a pin draft hangs ("Feedback am Ort", A7). Called when the user
   * picks a spot, before the composer has written anything: the location is
   * held here and joins the row with the first staged value. An existing pin
   * draft is moved and re-written.
   */
  placePin(scope: string, route: string, spot: FeedbackSpot | null): void {
    if (!isPinScope(scope)) return;
    this.pinLocations.set(scope, { route, spot });
    const entry = this._entries().get(scope);
    if (!entry) return;
    this.put({ ...entry, route, spot, dirty: true });
    this.schedule(scope, SAVE_DEBOUNCE_MS);
  }

  /** Where a pin draft hangs: the stored row first, then a location placed this session. */
  locationOf(scope: string): PinLocation | null {
    const entry = this._entries().get(scope);
    if (entry?.route) return { route: entry.route, spot: entry.spot ?? null };
    return this.pinLocations.get(scope) ?? null;
  }

  private schedule(scope: string, delay: number): void {
    const existing = this.timers.get(scope);
    if (existing) clearTimeout(existing);
    this.timers.set(
      scope,
      setTimeout(() => {
        this.timers.delete(scope);
        void this.persist(scope);
      }, delay),
    );
  }

  /** Write the staged value now (composer blur, panel close, before send). */
  async flush(scope: string): Promise<void> {
    const timer = this.timers.get(scope);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(scope);
    }
    await this.persist(scope);
  }

  /**
   * Serialized per scope: a second call waits for the first, so the value that
   * lands last is always the value the user typed last.
   */
  private persist(scope: string): Promise<void> {
    const prev = this.writes.get(scope) ?? Promise.resolve();
    const next = prev.then(() => this.writeNow(scope)).catch(() => undefined);
    this.writes.set(scope, next);
    return next;
  }

  private async writeNow(scope: string): Promise<void> {
    if (!this._entries().get(scope)?.dirty || !this.uid) return;
    if (!this._loaded()) {
      await this.ready();
      if (!this._loaded()) return this.onWriteFailed(scope);
    }
    const entry = this._entries().get(scope);
    const uid = this.uid;
    if (!entry || !entry.dirty || !uid) return;
    // Snapshot: anything typed while the request is in flight stays dirty and
    // is picked up by the next write instead of being marked clean here.
    const snapshot = { body: entry.body, images: entry.images, route: entry.route, spot: entry.spot };

    if (isEmptyDraft(snapshot.body, snapshot.images)) {
      const { error } = await this.sb.client
        .from('feedback_drafts')
        .delete()
        .eq('user_id', uid)
        .eq('scope', scope);
      if (error) return this.onWriteFailed(scope);
      this.drop(scope);
      return;
    }

    const { error } = await this.sb.client
      .from('feedback_drafts')
      .upsert(
        {
          user_id: uid,
          scope,
          feedback_id: entry.feedbackId,
          body: snapshot.body,
          images: snapshot.images,
          // Only a pin row names the new columns, so the composer drafts keep
          // writing even before the pin migration is live.
          ...(snapshot.route ? { route: snapshot.route, spot: snapshot.spot ?? null } : {}),
        },
        { onConflict: 'user_id,scope' },
      );
    if (error) return this.onWriteFailed(scope);
    this.markClean(scope, snapshot);
  }

  private onWriteFailed(scope: string): void {
    const attempts = (this.retries.get(scope) ?? 0) + 1;
    this.retries.set(scope, attempts);
    const entry = this._entries().get(scope);
    if (entry) this.put({ ...entry, failed: true });
    // Keep trying for a while, then stop burning requests — the value stays in
    // memory and the next keystroke (or the pagehide flush) rearms the write.
    if (attempts <= MAX_RETRIES) this.schedule(scope, RETRY_DELAY_MS * attempts);
  }

  /**
   * The draft is on the server. Only clears `dirty` when the composer still
   * holds exactly what was written — otherwise the user typed on during the
   * request and the newer value must stay queued.
   */
  private markClean(scope: string, written: { body: string; images: DraftImageRef[] }): void {
    const entry = this._entries().get(scope);
    if (!entry) return;
    this.retries.set(scope, 0);
    const unchanged = entry.body === written.body && sameImages(entry.images, written.images);
    this.put({ ...entry, dirty: !unchanged, failed: false });
    if (!unchanged) this.schedule(scope, SAVE_DEBOUNCE_MS);
  }

  // ---- Removal -----------------------------------------------------------

  /**
   * The user pressed discard. The row goes, and so do the screenshots that were
   * uploaded for it — they were never part of a message, so nothing references
   * them afterwards.
   */
  async discard(scope: string): Promise<void> {
    const entry = this._entries().get(scope);
    this.cancel(scope);
    this.drop(scope);
    if (entry?.images.length) void this.removeUploads(entry.images);
    await this.deleteRow(scope);
  }

  /**
   * The message was sent. The row goes, the uploads stay: their URLs are now
   * part of the persisted message body.
   */
  async clearSent(scope: string): Promise<void> {
    this.cancel(scope);
    this.drop(scope);
    await this.deleteRow(scope);
  }

  private cancel(scope: string): void {
    const timer = this.timers.get(scope);
    if (timer) clearTimeout(timer);
    this.timers.delete(scope);
    this.retries.delete(scope);
    // pinLocations survive: a pin emptied by hand and typed into again still
    // hangs where it was picked.
  }

  private async deleteRow(scope: string): Promise<void> {
    const uid = this.uid;
    if (!uid) return;
    // Never read: a row under this scope is an older draft the writer did not
    // see, not the text they emptied or sent. Only our own unload flush may go.
    const flushed = this._loaded() ? null : (this.beaconed.get(scope) ?? null);
    if (!this._loaded()) {
      if (flushed === null) return;
      await this.ready();
      if (this._entries().get(scope)?.body !== flushed) return;
      this.drop(scope);
      this.takeLate(scope);
    }
    // Chained through the same per-scope queue so a delete can never overtake
    // an in-flight upsert and leave the row behind.
    const prev = this.writes.get(scope) ?? Promise.resolve();
    const next = prev
      .then(async () => {
        // Discard is the one action the user expects to stick: a draft that
        // comes back after a reload reads as "it ignored me". Worth one retry.
        for (let attempt = 0; attempt < 2; attempt++) {
          const { error } = await this.sb.client
            .from('feedback_drafts')
            .delete()
            .eq('user_id', uid)
            .eq('scope', scope);
          if (!error) return;
          await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
        }
      })
      .catch(() => undefined);
    this.writes.set(scope, next);
    await next;
  }

  /**
   * The writer closed the dock's bubble with unsent text (#480): the text leaves
   * the composer at once, but the undo toast may still bring it back. So the row
   * goes now and the snapshot is handed to the caller; the uploads stay until the
   * undo window has closed (`removeUploads`), and `restore` puts it all back.
   */
  async release(scope: string): Promise<DraftEntry | null> {
    const entry = this._entries().get(scope) ?? null;
    this.cancel(scope);
    this.drop(scope);
    await this.deleteRow(scope);
    return entry;
  }

  /** Undo of `release`: the snapshot is staged again (and written) under its scope. */
  restore(entry: DraftEntry): void {
    if (entry.route) this.placePin(entry.scope, entry.route, entry.spot ?? null);
    this.stage(entry.scope, entry.body, entry.images);
  }

  /** Best-effort cleanup of screenshots that never became a message. */
  async removeUploads(images: readonly DraftImageRef[]): Promise<void> {
    const paths = images.map((img) => feedbackImagePath(img.url)).filter((p): p is string => !!p);
    if (paths.length === 0) return;
    try {
      await this.sb.client.storage.from(FEEDBACK_IMAGES_BUCKET).remove(paths);
    } catch {
      /* the object simply stays in the bucket — never worth failing a discard */
    }
  }

  // ---- Attachments -------------------------------------------------------

  /**
   * Upload one composer attachment so the draft can reference it.
   *
   * Done at attach time rather than at save time for two reasons: the draft row
   * stays a few hundred bytes (no base64 in the database), and sending later
   * reuses this very URL instead of uploading the same screenshot twice.
   * Returns null when the upload fails — the image then lives in the composer
   * only, is still sent normally, and just does not survive a reload.
   */
  async uploadAttachment(image: PendingImage, allowFiles = false): Promise<string | null> {
    const uid = this.uid;
    if (!uid) return null;
    try {
      const [url] = await uploadFeedbackImages(this.sb.client, uid, [image], allowFiles);
      return url ?? null;
    } catch {
      return null;
    }
  }

  // ---- Unload flush ------------------------------------------------------

  /**
   * Write every dirty draft while the page is going away.
   *
   * `fetch(keepalive)` instead of the Supabase client: a normal request is
   * cancelled when the document is torn down, which is precisely the moment a
   * draft is most likely to be lost. Bodies here are a few KB — far below the
   * 64 KB keepalive budget.
   */
  flushBeacon(): void {
    const uid = this.uid;
    const token = this.auth.session()?.access_token;
    if (uid && token) this.sendDirty(uid, token);
  }

  private sendDirty(uid: string, token: string): void {
    if (typeof fetch === 'undefined') return;
    const dirty = [...this._entries().values()].filter((e) => e.dirty && !isEmptyDraft(e.body, e.images));
    const row = (e: DraftEntry) => ({
      user_id: uid,
      scope: e.scope,
      feedback_id: e.feedbackId,
      body: e.body,
      images: e.images,
    });
    // PostgREST wants one key set per bulk insert: pin rows carry route/spot,
    // the others must not name columns an older database lacks.
    const plain = dirty.filter((e) => !e.route).map(row);
    const pins = dirty.filter((e) => !!e.route).map((e) => ({ ...row(e), route: e.route, spot: e.spot ?? null }));
    if (!this._loaded()) for (const e of dirty) this.beaconed.set(e.scope, e.body);
    for (const rows of [plain, pins]) {
      if (rows.length > 0) this.beacon(token, rows);
    }
  }

  private beacon(token: string, rows: readonly object[]): void {
    try {
      void fetch(
        `${environment.supabase.url}/rest/v1/feedback_drafts?on_conflict=user_id,scope`,
        {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            apikey: environment.supabase.publishableKey,
            Authorization: `Bearer ${token}`,
            // Before the stored rows were read, an existing draft wins over this one.
            Prefer: `resolution=${this._loaded() ? 'merge' : 'ignore'}-duplicates,return=minimal`,
          },
          body: JSON.stringify(rows),
        },
      );
    } catch {
      /* nothing left to do at this point in the page's life */
    }
  }

  // ---- Map helpers -------------------------------------------------------

  private put(entry: DraftEntry): void {
    const next = new Map(this._entries());
    next.set(entry.scope, entry);
    this._entries.set(next);
  }

  private drop(scope: string): void {
    if (!this._entries().has(scope)) return;
    const next = new Map(this._entries());
    next.delete(scope);
    this._entries.set(next);
  }
}

/** Typed text with a stored draft below it, unless the text already holds it. */
export function joinDrafts<T extends { url?: string }>(
  typed: { body: string; images: readonly T[] },
  stored: { body: string; images: readonly DraftImageRef[] },
): { body: string; images: (T | DraftImageRef)[] } {
  const body = !typed.body.trim()
    ? stored.body
    : !stored.body.trim() || typed.body.includes(stored.body)
      ? typed.body
      : `${typed.body.trimEnd()}\n\n${stored.body.trimStart()}`;
  const urls = new Set(typed.images.map((i) => i.url));
  return { body: clampFeedbackText(body), images: [...typed.images, ...stored.images.filter((i) => !urls.has(i.url))] };
}

/** Two attachment lists are the same when the same URLs appear in the same order. */
function sameImages(a: readonly DraftImageRef[], b: readonly DraftImageRef[]): boolean {
  return a.length === b.length && a.every((img, i) => img.url === b[i].url);
}
