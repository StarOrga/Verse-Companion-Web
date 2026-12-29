import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { ImpersonationService } from '../auth/impersonation.service';
import { SupabaseClientProvider } from '../core/supabase.client';
import { AnalyticsService } from '../core/analytics.service';
import { BetaService } from '../core/beta.service';
import { captureFeedbackContext } from './feedback-context';
import { UserFeedbackService } from './user-feedback.service';
import type { AuthorFeedbackRow } from './user-feedback.types';

const UID = 'user-1';
const OPEN_TOPIC = '11111111-1111-4111-8111-111111111111';
const WORKED_TOPIC = '22222222-2222-4222-8222-222222222222';

function topic(id: string, canDelete: boolean): AuthorFeedbackRow {
  return {
    id,
    body: 'please add X',
    created_at: '2026-09-01T10:00:00Z',
    updated_at: '2026-09-01T10:00:00Z',
    decision_note: null,
    author_status: 'in_progress',
    area: null,
    can_delete: canDelete,
  };
}

/**
 * Stand-in for the PostgREST builder the service uses. `my_feedback` is the read
 * path, `admin_feedback` the withdraw path — and the fake enforces the same
 * asymmetry the database does: the delete reports success but is only *honoured*
 * for a row the RLS policy would let through, so the "server said ok, row is
 * still there" case (the one the service has to catch) is reachable in a test.
 */
class FakeSupabase {
  rows: AuthorFeedbackRow[] = [];
  /** Ids the policy refuses — deleted rows stay, exactly as PostgREST behaves. */
  refuse = new Set<string>();
  deletes: string[] = [];
  failNextDelete: string | null = null;
  inserts: Record<string, unknown>[] = [];

  readonly client = {
    from: (table: string) => {
      switch (table) {
        case 'my_feedback':
          return {
            select: () => ({
              order: () => Promise.resolve({ data: this.rows.map((r) => ({ ...r })), error: null }),
            }),
          };
        case 'feedback_author_messages':
          return {
            select: () => ({
              in: () => ({ order: () => Promise.resolve({ data: [], error: null }) }),
            }),
          };
        case 'feedback_read_state':
          return {
            select: () => Promise.resolve({ data: [], error: null }),
            upsert: () => ({ select: () => Promise.resolve({ data: [], error: null }) }),
          };
        case 'admin_feedback':
          return {
            insert: (row: Record<string, unknown>) => {
              this.inserts.push(row);
              return Promise.resolve({ error: null });
            },
            delete: () => ({
              eq: (_col: string, id: string) => {
                this.deletes.push(id);
                if (this.failNextDelete === id) {
                  this.failNextDelete = null;
                  return Promise.resolve({ error: { message: 'network down' } });
                }
                if (!this.refuse.has(id)) this.rows = this.rows.filter((r) => r.id !== id);
                return Promise.resolve({ error: null });
              },
            }),
          };
        default:
          throw new Error(`unexpected table ${table}`);
      }
    },
  };
}

describe('UserFeedbackService — withdraw (feedback 892013b6)', () => {
  let sb: FakeSupabase;
  let svc: UserFeedbackService;
  const user = signal<{ id: string } | null>({ id: UID });
  const previewing = signal(false);

  function setup(seed: AuthorFeedbackRow[]): UserFeedbackService {
    sb = new FakeSupabase();
    sb.rows = seed;
    user.set({ id: UID });
    previewing.set(false);
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseClientProvider, useValue: sb },
        { provide: AuthService, useValue: { user, session: () => null } },
        { provide: ImpersonationService, useValue: { activeOrPending: () => previewing() } },
      ],
    });
    svc = TestBed.inject(UserFeedbackService);
    return svc;
  }

  afterEach(() => TestBed.resetTestingModule());

  it('forgets the topics when another account signs in in the same tab', async () => {
    setup([topic(OPEN_TOPIC, true)]);
    await svc.refresh();
    expect(svc.topics().length).toBe(1);

    user.set(null);
    TestBed.tick();
    user.set({ id: 'user-2' });
    TestBed.tick();
    expect(svc.topics()).toEqual([]);
    expect(svc.loaded()).toBe(false);
  });

  it('drops a list that arrives after the account changed', async () => {
    setup([topic(OPEN_TOPIC, true)]);
    const late = svc.refresh();
    user.set({ id: 'user-2' });
    TestBed.tick();
    await late;
    expect(svc.topics()).toEqual([]);
    expect(svc.loaded()).toBe(false);
  });

  it('reads can_delete off the view instead of guessing from the coarse status', async () => {
    setup([topic(OPEN_TOPIC, true), topic(WORKED_TOPIC, false)]);
    await svc.refresh();

    // Both topics read as "in Bearbeitung" — only the flag separates them.
    expect(svc.topics().map((t) => t.author_status)).toEqual(['in_progress', 'in_progress']);
    expect(svc.topics().map((t) => t.can_delete)).toEqual([true, false]);
  });

  it('withdraws a topic and drops it from the list', async () => {
    setup([topic(OPEN_TOPIC, true), topic(WORKED_TOPIC, false)]);
    await svc.refresh();

    await expect(svc.withdraw(OPEN_TOPIC)).resolves.toEqual(true);
    expect(sb.deletes).toEqual([OPEN_TOPIC]);
    expect(svc.topics().map((t) => t.id)).toEqual([WORKED_TOPIC]);
    expect(svc.error()).toBeNull();
  });

  it('reports a refusal when the row survives the delete', async () => {
    // The routine claimed the topic between render and click: PostgREST answers
    // 204 either way, so a surviving row is the only evidence of the "no".
    setup([topic(OPEN_TOPIC, true)]);
    sb.refuse.add(OPEN_TOPIC);
    await svc.refresh();

    await expect(svc.withdraw(OPEN_TOPIC)).resolves.toEqual(false);
    expect(svc.error()).toBe('withdrawRefused');
    expect(svc.topics().map((t) => t.id)).toEqual([OPEN_TOPIC]);
  });

  it('surfaces a server error and keeps the topic', async () => {
    setup([topic(OPEN_TOPIC, true)]);
    sb.failNextDelete = OPEN_TOPIC;
    await svc.refresh();

    await expect(svc.withdraw(OPEN_TOPIC)).resolves.toEqual(false);
    expect(svc.error()).toBe('errors.generic');
    expect(svc.topics().map((t) => t.id)).toEqual([OPEN_TOPIC]);
    expect(svc.busy()).toBe(false);
  });

  it('refuses to withdraw while a role preview is active', async () => {
    // The JWT stays the admin's during a preview, so the delete would run under
    // their real identity — the same choke point that blocks send and reply.
    setup([topic(OPEN_TOPIC, true)]);
    await svc.refresh();
    previewing.set(true);

    await expect(svc.withdraw(OPEN_TOPIC)).resolves.toEqual(false);
    expect(sb.deletes).toEqual([]);
    expect(svc.error()).toBe('preview');
  });
});

describe('UserFeedbackService — submitAtSpot complex mark (feedback #466)', () => {
  const user = signal<{ id: string } | null>({ id: UID });
  let sb: FakeSupabase;

  function setup(): UserFeedbackService {
    sb = new FakeSupabase();
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseClientProvider, useValue: sb },
        { provide: AuthService, useValue: { user, session: () => null } },
        { provide: ImpersonationService, useValue: { activeOrPending: () => false } },
        { provide: AnalyticsService, useValue: { track: () => undefined } },
        { provide: BetaService, useValue: { state: () => ({ verse: false, codex: true, shell: true, feedback: false }) } },
      ],
    });
    return TestBed.inject(UserFeedbackService);
  }

  afterEach(() => TestBed.resetTestingModule());

  it('writes the context with a topic of the classic panel too (#552)', async () => {
    await expect(setup().submit({ text: 'from the panel', images: [] })).resolves.toBe(true);
    expect(sb.inserts[0]).toMatchObject({ source: 'user', route: '/', spot: null, device: { beta: { shell: true, verse: false } } });
  });

  const ctx = () => captureFeedbackContext('/verse');

  it('saves the dock composer complex tick on an admin topic', async () => {
    const svc = setup();
    await expect(svc.submitAtSpot({ text: 'think harder', images: [], complex: true }, ctx(), true)).resolves.toBe(true);
    expect(sb.inserts[0]['complex']).toBe(true);
  });

  it('stores an unticked admin topic as complex = false', async () => {
    const svc = setup();
    await svc.submitAtSpot({ text: 'plain', images: [] }, ctx(), true);
    expect(sb.inserts[0]['complex']).toBe(false);
  });

  it('never sends the mark for a viewer topic', async () => {
    const svc = setup();
    await svc.submitAtSpot({ text: 'viewer', images: [], complex: true }, ctx(), false);
    expect('complex' in sb.inserts[0]).toBe(false);
  });
});
