import { AuthorQuestionDraft, FeedbackMessage, FeedbackRow, FeedbackStatus } from '../feedback.types';
import { buildTurnItems, isRefusedRoute, shipChange, splitRoute, walkReviews } from './admin-turn.logic';

function row(id: string, status: FeedbackStatus, extra: Partial<FeedbackRow> = {}): FeedbackRow {
  return {
    id,
    author_id: 'u1',
    body: `body ${id}`,
    status,
    ship_ref: null,
    processing_note: null,
    created_at: '2026-11-20T10:00:00Z',
    updated_at: '2026-11-20T10:00:00Z',
    shipped_at: null,
    processed_at: null,
    author: null,
    ...extra,
  };
}

const draft = (id: string, feedbackId: string, extra: Partial<AuthorQuestionDraft> = {}): AuthorQuestionDraft => ({
  id,
  feedback_id: feedbackId,
  body: 'Meinst du C8 oder C8X?',
  options: ['C8', 'C8X'],
  state: 'draft',
  created_at: '2026-11-21T10:00:00Z',
  ...extra,
});

describe('buildTurnItems', () => {
  it('lists release, then question, then review rows', () => {
    const rows = [
      row('rev', 'shipped', { reviewed_at: null, shipped_at: '2026-11-22T10:00:00Z' }),
      row('rel', 'open', { source: 'user', triaged: false }),
      row('qst', 'needs_input', { source: 'user', triaged: true }),
    ];
    const items = buildTurnItems(rows, new Map(), [draft('d1', 'qst')]);
    expect(items.map((i) => [i.kind, i.row.id])).toEqual([
      ['release', 'rel'],
      ['question', 'qst'],
      ['review', 'rev'],
    ]);
    expect(items[1].draft?.id).toBe('d1');
  });

  it('never lists a collaborator topic for release (database triages it)', () => {
    const rows = [row('c', 'open', { source: 'user', triaged: true })];
    expect(buildTurnItems(rows, new Map(), [])).toEqual([]);
  });

  it('ignores sent or dismissed drafts and drafts of missing topics', () => {
    const rows = [row('t', 'needs_input', { source: 'user', triaged: true })];
    const drafts = [draft('a', 't', { state: 'sent' }), draft('b', 't', { state: 'dismissed' }), draft('c', 'gone')];
    expect(buildTurnItems(rows, new Map(), drafts)).toEqual([]);
  });

  it('orders reviews oldest first', () => {
    const rows = [
      row('new', 'shipped', { reviewed_at: null, shipped_at: '2026-11-25T10:00:00Z' }),
      row('old', 'shipped', { reviewed_at: null, shipped_at: '2026-11-22T10:00:00Z' }),
    ];
    expect(buildTurnItems(rows, new Map(), []).map((i) => i.row.id)).toEqual(['old', 'new']);
  });

  it('does not ask for a sign-off that was given already', () => {
    const rows = [row('done', 'shipped', { reviewed_at: '2026-11-23T10:00:00Z' })];
    expect(buildTurnItems(rows, new Map(), [])).toEqual([]);
  });
});

describe('walkReviews', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];

  it('starts at the first review and counts "1 von 5"', () => {
    const w = walkReviews(ids, null);
    expect(w).toMatchObject({ total: 5, position: 1, currentId: 'a', nextId: 'b' });
  });

  it('follows the current id and wraps from the last to the first', () => {
    expect(walkReviews(ids, 'b')).toMatchObject({ position: 2, currentId: 'b', nextId: 'c' });
    expect(walkReviews(ids, 'e')).toMatchObject({ position: 5, nextId: 'a' });
  });

  it('stays at the same slot when the decided review vanished, so the next one shows', () => {
    const after = ['a', 'c', 'd', 'e'];
    expect(walkReviews(after, 'b', 1)).toMatchObject({ position: 2, currentId: 'c', total: 4 });
  });

  it('wraps to the first review when the last one was decided', () => {
    expect(walkReviews(['a', 'b'], 'c', 2)).toMatchObject({ position: 1, currentId: 'a' });
  });

  it('has no next for a single review and nothing for none', () => {
    expect(walkReviews(['a'], 'a').nextId).toBeNull();
    expect(walkReviews([], 'a')).toMatchObject({ total: 0, currentId: null, nextId: null, position: 0 });
  });
});

describe('splitRoute', () => {
  it('splits path and query', () => {
    expect(splitRoute('/codex/ships?q=c8&x=1')).toEqual({ path: '/codex/ships', query: { q: 'c8', x: '1' } });
  });

  it('refuses anything that leaves the app', () => {
    expect(splitRoute('https://evil.example/x')).toBeNull();
    expect(splitRoute('//evil.example')).toBeNull();
    expect(splitRoute('')).toBeNull();
    expect(splitRoute(null)).toBeNull();
  });

  it('refuses token hand-outs, link-shared pages, credential pages and the admin surface', () => {
    for (const r of [
      '/apps/uploader/connect', '/apps/starscape/connect?code=1', '/apps/uploader/auth', '/desktop/', '/desktop/login',
      '/handoff/abc', '/concept/x', '/set-password', '/invite/tok', '/shared/abc', '/hangar/shared/abc',
      '/admin', '/admin/feedback', '/ADMIN', '/%61dmin', '/codex/../admin', '/a/%zz', '/a\\b',
    ]) {
      expect(splitRoute(r), r).toBeNull();
    }
  });

  it('keeps ordinary routes, a longer first segment is no prefix match', () => {
    for (const r of ['/', '/codex/ships?q=c8', '/hangar', '/hangar/ships', '/apps/uploader', '/administrator']) {
      expect(splitRoute(r), r).not.toBeNull();
    }
    expect(isRefusedRoute('/admin/x')).toBe(true);
    expect(isRefusedRoute('/codex')).toBe(false);
  });
});

describe('shipChange', () => {
  const msg = (id: string, body: string, isSystem: boolean, at: string): FeedbackMessage => ({
    id,
    feedback_id: 't',
    author_id: isSystem ? null : 'a',
    is_system: isSystem,
    body,
    created_at: at,
    author: null,
  });

  it('takes the "Geändert:" sentence of the latest system reply, markup stripped', () => {
    const thread = [
      msg('m1', '✅ Geshipped in [#10](https://x/10). Geändert: alter Satz.\n\nLive seit …', true, '2026-12-01T10:00:00Z'),
      msg('m2', 'Geändert: vom Admin, zählt nicht', false, '2026-12-03T10:00:00Z'),
      msg('m3', '✅ Gemerged in #12. Geändert: Die `Kennzahlen`-Leiste klebt **ruhig** oben.\n⏳ …', true, '2026-12-02T10:00:00Z'),
    ];
    expect(shipChange(thread)).toBe('Die Kennzahlen-Leiste klebt ruhig oben.');
  });

  it('is null without a system reply that names the change', () => {
    expect(shipChange(undefined)).toBeNull();
    expect(shipChange([msg('m1', 'In Arbeit', true, '2026-12-01T10:00:00Z')])).toBeNull();
  });

  it('carries the sentence on the review item', () => {
    const rows = [row('rev', 'shipped', { reviewed_at: null, shipped_at: '2026-11-22T10:00:00Z', review_reply_pending: false })];
    const threads = new Map([['rev', [msg('m1', '✅ Geshipped in #9. Geändert: Titel umbricht.', true, '2026-11-22T11:00:00Z')]]]);
    const items = buildTurnItems(rows, threads, []);
    expect(items.find((i) => i.row.id === 'rev')?.changed).toBe('Titel umbricht.');
  });
});
