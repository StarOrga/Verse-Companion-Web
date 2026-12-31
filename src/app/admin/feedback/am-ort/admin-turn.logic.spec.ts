import { AuthorQuestionDraft, FeedbackMessage, FeedbackRow, FeedbackStatus } from '../feedback.types';
import { buildTurnItems, isRefusedRoute, shipChange, shipPage, splitRoute } from './admin-turn.logic';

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
    const rows = [row('t', 'needs_input_author', { source: 'user', triaged: true })];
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

// The panel showed a held PR and an unanswered Rückfrage under "In Arbeit" for four days (#506, #522).
describe('buildTurnItems: the routine waits for the admin', () => {
  const PR = 'https://github.com/o/r/pull/1';
  const say = (id: string, isSystem: boolean, at: string, body = id): FeedbackMessage => ({
    id, feedback_id: 't', author_id: isSystem ? null : 'a', is_system: isSystem, body, created_at: at, author: null,
  });
  const hold = say('m1', true, '2026-12-19T17:53:00Z', '⏸️ Zur Prüfung bereit\n[[Mergen|Noch nicht]]');
  const items = (r: FeedbackRow, thread: FeedbackMessage[], drafts: AuthorQuestionDraft[] = []) =>
    buildTurnItems([r], new Map([[r.id, thread]]), drafts);

  it('asks for a word on a finished PR the routine holds, with its one-tap answers', () => {
    const [item] = items(row('t', 'in_progress', { ship_ref: PR }), [hold]);
    expect(item.kind).toBe('answer');
    expect(item.ask).toEqual({ body: '⏸️ Zur Prüfung bereit', options: ['Mergen', 'Noch nicht'], at: '2026-12-19T17:53:00Z' });
  });

  it('asks the routine\'s Rückfrage, also when a later notice carries no options', () => {
    const [item] = items(row('t', 'needs_input'), [hold, say('m2', true, '2026-12-20T10:00:00Z', 'Erneut aufgetreten')]);
    expect(item.ask?.options).toEqual(['Mergen', 'Noch nicht']);
    expect(items(row('t', 'needs_input'), [])[0].ask).toMatchObject({ body: '', options: [] });
  });

  it('leaves work the routine is on, and an answered question, with the routine', () => {
    const answered = [hold, say('m2', false, '2026-12-20T10:00:00Z', 'Mergen')];
    expect(items(row('t', 'in_progress'), [hold])).toEqual([]);
    expect(items(row('t', 'in_progress', { ship_ref: PR }), answered)).toEqual([]);
    expect(items(row('t', 'needs_input'), answered)).toEqual([]);
  });

  it('asks once when a question draft to the author is open', () => {
    expect(items(row('t', 'needs_input'), [hold], [draft('d', 't')]).map((i) => i.kind)).toEqual(['question']);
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

// #494: the panel offers "Passt" only for a review item - never while the routine still owes work.
describe('buildTurnItems sign-off gating', () => {
  const say = (id: string, isSystem: boolean, at: string): FeedbackMessage => ({
    id, feedback_id: 't', author_id: isSystem ? null : 'a', is_system: isSystem, body: id, created_at: at, author: null,
  });
  const reviews = (rows: FeedbackRow[], threads = new Map<string, FeedbackMessage[]>()) =>
    buildTurnItems(rows, threads, []).filter((i) => i.kind === 'review').map((i) => i.row.id);
  const shipped = (id: string, extra: Partial<FeedbackRow> = {}) =>
    row(id, 'shipped', { reviewed_at: null, shipped_at: '2026-12-19T13:02:00Z', ...extra });

  it('offers no sign-off while the topic is open or in progress', () => {
    expect(reviews([row('o', 'open', { reviewed_at: null }), row('p', 'in_progress', { reviewed_at: null })])).toEqual([]);
  });

  it('offers no sign-off while the merge is still being delivered (review_reply_pending)', () => {
    const merged = say('🔀 Gemerged, Deploy läuft', true, '2026-12-19T13:02:30Z');
    expect(reviews([shipped('d', { review_reply_pending: true })], new Map([['d', [merged]]]))).toEqual([]);
  });

  it('offers no sign-off while a human message is newer than the last system reply', () => {
    const thread = [say('✅ live', true, '2026-12-19T13:54:00Z'), say('noch nicht ganz', false, '2026-12-19T14:00:00Z')];
    expect(reviews([shipped('h', { review_reply_pending: false })], new Map([['h', thread]]))).toEqual([]);
  });

  it('offers no sign-off once it is signed off', () => {
    expect(reviews([shipped('s', { review_reply_pending: false, reviewed_at: '2026-12-19T15:00:00Z' })])).toEqual([]);
  });

  it('offers the sign-off once the routine has replied and nothing is left to do', () => {
    const thread = [say('noch was?', false, '2026-12-19T13:04:00Z'), say('✅ live', true, '2026-12-19T13:54:00Z')];
    expect(reviews([shipped('ok', { review_reply_pending: false })], new Map([['ok', thread]]))).toEqual(['ok']);
  });
});

describe('shipPage (#549)', () => {
  const msg = (body: string, day: number, isSystem = true): FeedbackMessage =>
    ({ id: `m${day}`, feedback_id: 't', author_id: null, is_system: isSystem, body, created_at: `2026-12-0${day}T10:00:00Z`, author: null });
  const live = (url: string) => `✅ Geshipped in #9. Geändert: x.\n\nLive seit 14:05 auf \`${url}\` — das Production-Deployment für die`;
  const site = 'https://versecompanion-alpha.vercel.app';

  it('reads the page of the newest ship reply, in both wordings', () => {
    expect(shipPage([msg(live(`${site}/hq/storage?tab=a`), 2), msg(live(`${site}/codex`), 1)])).toBe('/hq/storage?tab=a');
    expect(shipPage([msg(live(`${site}/codex`), 1), msg(`Live auf \`${site}/verse/news\` (geprüft 14:05): die Seite`, 3)])).toBe('/verse/news');
  });

  it('takes no other site, no bare root and no human message', () => {
    expect(shipPage(undefined)).toBeNull();
    expect(shipPage([
      msg(live('https://evil.example/hq'), 1), msg(live(`${site}.evil.example/hq`), 2), msg(live(`${site}/`), 3), msg(live(`${site}/hq`), 4, false),
    ])).toBeNull();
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
