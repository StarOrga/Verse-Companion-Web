import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { AnalyticsService } from '../../../core/analytics.service';
import { toErrorKey } from '../../../core/describe-error';
import { logWarn } from '../../../core/log';
import { SupabaseClientProvider } from '../../../core/supabase.client';
import { AuthService } from '../../../auth/auth.service';
import { accountScope } from '../../../core/account-scope';
import { FeedbackLiveService } from '../feedback-live.service';
import { BoardDelta, BoardState, FULL_RESYNC_MS, applyBoardDelta, sinceFrom } from '../feedback-delta';
import type { ComposerPayload } from '../feedback-composer.component';
import { AuthorQuestionDraft, FeedbackRow } from '../feedback.types';
import { buildFeedbackBody, uploadFeedbackImages } from '../../../feedback/feedback-images.util';
import { withViewMarker } from '../../../feedback/feedback-area.types';
import type { AdminPerson } from '../../../feedback/am-ort/turn-groups';
import { TurnItem, buildTurnItems } from './admin-turn.logic';

/** How often the rows re-read the board while a consumer holds them open. */
export const ADMIN_TURN_POLL_MS = 60_000;

/**
 * The admin board as the dock sees it: the same `admin_feedback_board_delta` read the Feedback-Board
 * page uses, folded into the rows that wait on an admin (Freigabe, Rueckfrage-Entwurf, Abnahme) and
 * the writes that settle them. The feedback panel (`sc-feedback-panel`) is its only view; the dock turns
 * the board into the panel's topics (`panel-topics.ts`). Consumers call `hold()` and release the returned function; polling
 * runs only while at least one holder exists.
 */
@Injectable({ providedIn: 'root' })
export class AdminTurnService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);
  private readonly analytics = inject(AnalyticsService);
  private readonly live = inject(FeedbackLiveService);

  private boardState: BoardState | null = null;
  private since: string | null = null;
  private lastFullAt = 0;
  private holders = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Stops the live subscription (admin feedback #475); set while a holder exists. */
  private stopLive: (() => void) | null = null;
  /** The read on the wire; a second refresh waits for it and then reads once more. */
  private reading: Promise<void> | null = null;
  private again = false;

  private readonly rows = signal<readonly FeedbackRow[]>([]);
  private readonly threads = signal<BoardState['threads']>(new Map());
  private readonly drafts = signal<readonly AuthorQuestionDraft[]>([]);
  /** The whole board, for the panel's lists (Eingegangen, In Arbeit, Live). */
  readonly boardRows = this.rows.asReadonly();
  readonly boardThreads = this.threads.asReadonly();

  /** Every admin account, for the ring of „Du bist dran“ (#553); null until read. A failed read is tried again with the next poll. */
  private readonly adminList = signal<readonly AdminPerson[] | null>(null);
  readonly admins = this.adminList.asReadonly();
  private readingAdmins = false;

  readonly loaded = signal(false);
  /** An `errors.*` key while the last read or write failed; null otherwise. */
  readonly errorKey = signal<string | null>(null);
  /** Topic id (or draft id) a write is running for. */
  readonly busyId = signal<string | null>(null);

  /** The board with everyone's feedback: gone with the admin who read it. A running poll refills it for the next one. */
  private readonly account = accountScope(() => {
    this.boardState = null;
    this.since = null;
    this.lastFullAt = 0;
    this.rows.set([]);
    this.threads.set(new Map());
    this.drafts.set([]);
    this.adminList.set(null);
    this.loaded.set(false);
    this.errorKey.set(null);
  });

  readonly items = computed<TurnItem[]>(() => buildTurnItems(this.rows(), this.threads(), this.drafts()));
  readonly count = computed(() => this.items().length);
  readonly reviews = computed(() => this.items().filter((i) => i.kind === 'review'));

  /** Start polling for one consumer; call the returned function when it goes away. */
  hold(destroyRef?: DestroyRef): () => void {
    this.holders += 1;
    if (this.holders === 1) {
      const poll = () => {
        void this.refresh();
        if (!this.adminList()) void this.loadAdmins();
      };
      poll();
      this.timer = setInterval(poll, ADMIN_TURN_POLL_MS);
      this.stopLive = this.live.watch(() => void this.refresh());
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.holders = Math.max(0, this.holders - 1);
      if (this.holders === 0) {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        this.stopLive?.();
        this.stopLive = null;
      }
    };
    destroyRef?.onDestroy(release);
    return release;
  }

  /**
   * Re-read the board. Reads never overlap (they would race on `since`): a call while one runs
   * waits for it and triggers exactly one more read after it, so a live change is never dropped.
   */
  async refresh(): Promise<void> {
    if (this.reading) {
      this.again = true;
      return this.reading;
    }
    const run = (async () => {
      do {
        this.again = false;
        await this.readOnce();
      } while (this.again);
    })();
    this.reading = run;
    try {
      await run;
    } finally {
      this.reading = null;
    }
  }

  /** The admin accounts, without their e-mail addresses. A failure only costs the ring the admins without a topic. */
  private async loadAdmins(): Promise<void> {
    if (this.readingAdmins) return;
    this.readingAdmins = true;
    const stillMine = this.account.capture();
    try {
      const { data, error } = await this.sb.client.rpc('list_users_for_admin').eq('role', 'admin').select('id,username,display_name');
      if (!stillMine()) return;
      if (error) logWarn('admin-turn', 'load admins', error);
      else this.adminList.set((data ?? []) as AdminPerson[]);
    } catch (err) {
      logWarn('admin-turn', 'load admins threw', err);
    } finally {
      this.readingAdmins = false;
    }
  }

  private async readOnce(): Promise<void> {
    const stillMine = this.account.capture();
    let full = !this.boardState || Date.now() - this.lastFullAt > FULL_RESYNC_MS;
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data, error } = await this.sb.client.rpc('admin_feedback_board_delta', {
        p_since: full ? null : this.since,
      });
      if (!stillMine()) return;
      if (error) {
        this.errorKey.set(toErrorKey('admin-turn', 'load board', error));
        return;
      }
      const delta = data as BoardDelta;
      const { state, changed, consistent } = applyBoardDelta(this.boardState, delta);
      if (!consistent && !full) {
        full = true;
        continue;
      }
      this.boardState = state;
      this.since = sinceFrom(delta.now);
      if (delta.full) this.lastFullAt = Date.now();
      this.errorKey.set(null);
      if (changed || !this.loaded()) {
        this.rows.set(state.topics);
        this.threads.set(state.threads);
      }
      this.drafts.set(delta.question_drafts ?? []);
      this.loaded.set(true);
      return;
    }
  }

  // ---- Freigabe ---------------------------------------------------------------------------

  /** Release a plain-user topic to the routine. */
  async release(row: FeedbackRow): Promise<boolean> {
    return this.write(row.id, 'release', async () => {
      const { error } = await this.sb.client.from('admin_feedback').update({ triaged: true }).eq('id', row.id);
      return error;
    });
  }

  /** Decline with a note the author reads (same two writes as the board's "Nicht umsetzen"). */
  async decline(row: FeedbackRow, note: string): Promise<boolean> {
    const text = note.trim();
    if (!text) return false;
    const uid = this.auth.user()?.id ?? null;
    return this.write(row.id, 'decline', async () => {
      const { error } = await this.sb.client
        .from('admin_feedback')
        .update({ status: 'declined', decision_note: text, processed_at: new Date().toISOString() })
        .eq('id', row.id);
      if (error) return error;
      if (!uid) return null;
      const { error: noteErr } = await this.sb.client.from('feedback_author_messages').insert({
        feedback_id: row.id,
        author_id: uid,
        from_admin: true,
        is_question: false,
        body: text,
      });
      return noteErr;
    });
  }

  // ---- Rueckfrage -------------------------------------------------------------------------

  /** "An Nutzer senden": the RPC copies the draft into the author channel and parks the topic. */
  async publishQuestion(draft: AuthorQuestionDraft): Promise<boolean> {
    return this.write(draft.id, 'publish question', async () => {
      const { error } = await this.sb.client.rpc('publish_feedback_author_question', { p_draft_id: draft.id });
      return error;
    });
  }

  /** Drop the routine's proposal without asking the author. */
  async dismissDraft(draft: AuthorQuestionDraft): Promise<boolean> {
    return this.write(draft.id, 'dismiss question draft', async () => {
      const { error } = await this.sb.client
        .from('feedback_author_question_drafts')
        .update({ state: 'dismissed', decided_at: new Date().toISOString(), decided_by: this.auth.user()?.id ?? null })
        .eq('id', draft.id);
      return error;
    });
  }

  // ---- Abnahme ----------------------------------------------------------------------------

  async acceptReview(row: FeedbackRow): Promise<boolean> {
    const ok = await this.write(row.id, 'accept review', async () => {
      const { error } = await this.sb.client
        .from('admin_feedback')
        .update({ reviewed_at: new Date().toISOString() })
        .eq('id', row.id);
      return error;
    });
    if (ok) this.analytics.track('feedback:review_accept');
    return ok;
  }

  /**
   * "Nachbessern": the reason goes into the thread first (the routine's continuation reads it),
   * then the topic returns to the routine's queue - the order of the board's reply-reopens.
   * The note comes from the shared composer (#498): its attachments are uploaded and linked into the
   * body like on the board's thread replies (admins may attach any file), and a `complex` the
   * composer sends along is written to the topic with the reopen (the `admin_feedback_update`
   * policy lets an admin set it on any row).
   */
  async reopenReview(row: FeedbackRow, note: string | ComposerPayload): Promise<boolean> {
    return this.reopen(row, note, 'reopen review', 'feedback:review_reopen');
  }

  /**
   * "Wieder öffnen" on a finished topic in the Live list (#525): shipped and signed off, issue created
   * or declined. The same two writes as "Nachbessern" and as the board's reply into an archived topic -
   * the reason into the thread first, then `status = 'open'` - so the routine picks it up again.
   */
  async reopenTopic(row: FeedbackRow, note: string | ComposerPayload): Promise<boolean> {
    return this.reopen(row, note, 'reopen topic', 'feedback:topic_reopen');
  }

  private async reopen(
    row: FeedbackRow,
    note: string | ComposerPayload,
    op: string,
    event: 'feedback:review_reopen' | 'feedback:topic_reopen',
  ): Promise<boolean> {
    const payload: ComposerPayload = typeof note === 'string' ? { text: note, images: [] } : note;
    const text = payload.text.trim();
    const uid = this.auth.user()?.id ?? null;
    if ((!text && !payload.images.length) || !uid) return false;
    const ok = await this.write(row.id, op, async () => {
      const urls = await uploadFeedbackImages(this.sb.client, uid, payload.images, true);
      const body = buildFeedbackBody(text, payload.images, urls);
      const { error: msgErr } = await this.sb.client
        .from('admin_feedback_messages')
        .insert({ feedback_id: row.id, author_id: uid, is_system: false, body });
      if (msgErr) return msgErr;
      const patch: Record<string, unknown> = { status: 'open', reviewed_at: null, processing_note: null, processed_at: null };
      if (payload.complex !== undefined) patch['complex'] = payload.complex;
      const { error } = await this.sb.client.from('admin_feedback').update(patch).eq('id', row.id);
      return error;
    });
    if (ok) this.analytics.track(event);
    return ok;
  }

  /**
   * "Kommentieren" on a received topic (#515): an ordinary human message into its thread, the same
   * insert as the board's thread reply. The status stays as it is - the routine reads the comment
   * when it takes the topic up (an `open` row is outside the reopen-on-reply trigger's statuses).
   */
  async comment(row: FeedbackRow, payload: ComposerPayload): Promise<boolean> {
    const ok = await this.say(row, payload, 'comment');
    if (ok) this.analytics.track('feedback:comment_add');
    return ok;
  }

  /**
   * The admin's answer to the routine (a Rückfrage or a held PR): the same plain thread message. No
   * status change - the routine's queue reads pick a topic up because its newest message is human.
   */
  async answer(row: FeedbackRow, payload: ComposerPayload, via: 'option' | 'text'): Promise<boolean> {
    const ok = await this.say(row, payload, 'answer');
    if (ok) this.analytics.track('feedback:question_answer', { via });
    return ok;
  }

  private async say(row: FeedbackRow, payload: ComposerPayload, op: string): Promise<boolean> {
    const text = payload.text.trim();
    const uid = this.auth.user()?.id ?? null;
    if ((!text && !payload.images.length) || !uid) return false;
    return this.write(row.id, op, async () => {
      const urls = await uploadFeedbackImages(this.sb.client, uid, payload.images, true);
      const body = withViewMarker(buildFeedbackBody(text, payload.images, urls), payload.view);
      const { error } = await this.sb.client
        .from('admin_feedback_messages')
        .insert({ feedback_id: row.id, author_id: uid, is_system: false, body });
      return error;
    });
  }

  private async write(
    id: string,
    op: string,
    run: () => Promise<{ code?: string | null; message?: string } | null>,
  ): Promise<boolean> {
    this.busyId.set(id);
    this.errorKey.set(null);
    try {
      const error = await run();
      if (error) {
        this.errorKey.set(toErrorKey('admin-turn', op, error, { id }));
        return false;
      }
      await this.refresh();
      return true;
    } catch (err) {
      logWarn('admin-turn', `${op} threw`, err);
      this.errorKey.set(toErrorKey('admin-turn', op, err, { id }));
      return false;
    } finally {
      this.busyId.set(null);
    }
  }
}
