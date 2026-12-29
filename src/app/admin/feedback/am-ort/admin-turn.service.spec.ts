import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AnalyticsService } from '../../../core/analytics.service';
import { SupabaseClientProvider } from '../../../core/supabase.client';
import { AuthService } from '../../../auth/auth.service';
import { BoardDelta } from '../feedback-delta';
import { AuthorQuestionDraft, FeedbackRow } from '../feedback.types';
import { AdminTurnService } from './admin-turn.service';

const topic: FeedbackRow = {
  id: 't1',
  seq: 399,
  author_id: 'u1',
  body: 'Suche findet Pisces nicht',
  status: 'needs_input',
  ship_ref: null,
  processing_note: null,
  created_at: '2026-11-20T10:00:00Z',
  updated_at: '2026-11-20T10:00:00Z',
  shipped_at: null,
  processed_at: null,
  author: null,
  source: 'user',
  triaged: true,
};

const draft: AuthorQuestionDraft = {
  id: 'd1',
  feedback_id: 't1',
  body: 'Meinst du die C8 oder die C8X?',
  options: ['C8', 'C8X'],
  state: 'draft',
  created_at: '2026-11-21T10:00:00Z',
};

function delta(drafts: AuthorQuestionDraft[], status: FeedbackRow['status']): BoardDelta {
  return {
    now: '2026-11-29T10:00:00Z',
    full: true,
    topics: [{ ...topic, status }],
    messages: [],
    author_messages: [],
    topic_ids: ['t1'],
    message_count: 0,
    author_message_count: 0,
    question_drafts: drafts,
  };
}

describe('AdminTurnService question flow', () => {
  let rpcCalls: { fn: string; args: unknown }[];
  let drafts: AuthorQuestionDraft[];
  let status: FeedbackRow['status'];
  let admins: { data: unknown; error: unknown };
  let rpcError: { code: string; message: string } | null;
  let updates: { table: string; patch: unknown; id: unknown }[];
  let inserts: { table: string; row: unknown }[];
  let track: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    rpcCalls = [];
    updates = [];
    inserts = [];
    drafts = [draft];
    status = topic.status;
    rpcError = null;
    admins = { data: [{ id: 'a', username: 'Ada', display_name: null }], error: null };
    track = vi.fn();
    const client = {
      rpc: (fn: string, args: unknown) => {
        rpcCalls.push({ fn, args });
        if (fn === 'list_users_for_admin') return { eq: () => ({ select: () => Promise.resolve(admins) }) };
        if (fn === 'publish_feedback_author_question') {
          if (rpcError) return Promise.resolve({ data: null, error: rpcError });
          drafts = [];
          status = 'needs_input_author'; // the author channel's trigger parks the topic
          return Promise.resolve({ data: 'msg-1', error: null });
        }
        return Promise.resolve({ data: delta(drafts, status), error: null });
      },
      from: (table: string) => ({
        insert: (row: unknown) => {
          inserts.push({ table, row });
          return Promise.resolve({ error: null });
        },
        update: (patch: unknown) => ({
          eq: (_c: string, id: unknown) => {
            updates.push({ table, patch, id });
            return Promise.resolve({ error: null });
          },
        }),
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseClientProvider, useValue: { client } },
        { provide: AuthService, useValue: { user: signal({ id: 'admin-1' }) } },
        { provide: AnalyticsService, useValue: { track } },
      ],
    });
  });

  it('shows the routine draft as a question row after the first read', async () => {
    const svc = TestBed.inject(AdminTurnService);
    await svc.refresh();
    expect(svc.items().map((i) => i.kind)).toEqual(['question']);
    expect(svc.count()).toBe(1);
  });

  it('reads the admin accounts with the first holder, and has none after a failed read (#553)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const svc = TestBed.inject(AdminTurnService);
    admins = { data: null, error: { message: 'denied' } };
    svc.hold()();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect([svc.admins(), svc.errorKey()]).toEqual([null, null]);
    admins = { data: [{ id: 'a', username: 'Ada', display_name: null }], error: null };
    svc.hold()();
    await vi.waitFor(() => expect(svc.admins()?.map((a) => a.username)).toEqual(['Ada']));
    warn.mockRestore();
  });

  it('publishes through the RPC with the draft id and the row leaves the list', async () => {
    const svc = TestBed.inject(AdminTurnService);
    await svc.refresh();
    expect(await svc.publishQuestion(draft)).toBe(true);
    expect(rpcCalls.find((c) => c.fn === 'publish_feedback_author_question')?.args).toEqual({ p_draft_id: 'd1' });
    expect(svc.items()).toEqual([]);
    expect(svc.errorKey()).toBeNull();
  });

  it('keeps the row and reports an error key when the RPC fails', async () => {
    const svc = TestBed.inject(AdminTurnService);
    await svc.refresh();
    rpcError = { code: '42501', message: 'denied' };
    expect(await svc.publishQuestion(draft)).toBe(false);
    expect(svc.errorKey()).toMatch(/^errors\./);
    expect(svc.count()).toBe(1);
    expect(svc.busyId()).toBeNull();
  });

  it('dismisses a draft by state update, not by the RPC', async () => {
    const svc = TestBed.inject(AdminTurnService);
    await svc.refresh();
    await svc.dismissDraft(draft);
    expect(updates[0]).toMatchObject({ table: 'feedback_author_question_drafts', id: 'd1' });
    expect((updates[0].patch as { state: string }).state).toBe('dismissed');
  });

  it('tracks accept and refuses a reopen without a note', async () => {
    const svc = TestBed.inject(AdminTurnService);
    await svc.refresh();
    await svc.acceptReview(topic);
    expect(track).toHaveBeenCalledWith('feedback:review_accept');
    expect(await svc.reopenReview(topic, '  ')).toBe(false);
    expect(track).not.toHaveBeenCalledWith('feedback:review_reopen');
  });

  it('reopens with the composer payload: the note into the thread, the Komplex flag onto the topic (#498)', async () => {
    const svc = TestBed.inject(AdminTurnService);
    await svc.refresh();
    expect(await svc.reopenReview(topic, { text: ' Abstand größer ', images: [], complex: true })).toBe(true);
    expect(inserts[0]).toMatchObject({ table: 'admin_feedback_messages', row: { feedback_id: 't1', body: 'Abstand größer' } });
    expect(updates.at(-1)).toMatchObject({ table: 'admin_feedback', id: 't1', patch: { status: 'open', complex: true } });
    expect(track).toHaveBeenCalledWith('feedback:review_reopen');
  });

  it('reopens a finished topic the same way, under its own event (#525)', async () => {
    const svc = TestBed.inject(AdminTurnService);
    await svc.refresh();
    expect(await svc.reopenTopic(topic, { text: '  ', images: [] })).toBe(false);
    expect(await svc.reopenTopic(topic, { text: ' Nochmal ansehen ', images: [] })).toBe(true);
    expect(inserts[0]).toMatchObject({ table: 'admin_feedback_messages', row: { feedback_id: 't1', body: 'Nochmal ansehen' } });
    expect(updates.at(-1)).toMatchObject({ table: 'admin_feedback', id: 't1', patch: { status: 'open', reviewed_at: null } });
    expect(track).toHaveBeenCalledWith('feedback:topic_reopen');
    expect(track).not.toHaveBeenCalledWith('feedback:review_reopen');
  });

  it('leaves the Komplex flag alone when the reopen carries none', async () => {
    const svc = TestBed.inject(AdminTurnService);
    await svc.refresh();
    await svc.reopenReview(topic, 'Abstand größer');
    expect(updates.at(-1)!.patch).not.toHaveProperty('complex');
  });

  it('comments on a received topic: one human message into the thread, the status untouched (#515)', async () => {
    const svc = TestBed.inject(AdminTurnService);
    await svc.refresh();
    expect(await svc.comment(topic, { text: '  ', images: [] })).toBe(false);
    expect(await svc.comment(topic, { text: ' Bitte auch mobil ', images: [] })).toBe(true);
    expect(inserts).toEqual([
      { table: 'admin_feedback_messages', row: { feedback_id: 't1', author_id: 'admin-1', is_system: false, body: 'Bitte auch mobil' } },
    ]);
    expect(updates.filter((u) => u.table === 'admin_feedback')).toEqual([]);
    expect(track).toHaveBeenCalledWith('feedback:comment_add');
  });
  it('answers the routine in the thread and leaves the status to it', async () => {
    const svc = TestBed.inject(AdminTurnService);
    await svc.refresh();
    expect(await svc.answer(topic, { text: 'Mergen', images: [] }, 'option')).toBe(true);
    expect(inserts).toEqual([
      { table: 'admin_feedback_messages', row: { feedback_id: 't1', author_id: 'admin-1', is_system: false, body: 'Mergen' } },
    ]);
    expect(updates.filter((u) => u.table === 'admin_feedback')).toEqual([]);
    expect(track).toHaveBeenCalledWith('feedback:question_answer', { via: 'option' });
  });
});
