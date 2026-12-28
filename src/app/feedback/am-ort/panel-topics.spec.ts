import type { FeedbackMessage, FeedbackRow } from '../../admin/feedback/feedback.types';
import { buildTurnItems } from '../../admin/feedback/am-ort/admin-turn.logic';
import type { AuthorFeedbackRow } from '../user-feedback.types';
import {
  boardTopics, fitPicture, isOwnCut, ownTopics, pageGroup, pageName, pageTiles, panelPins, stackOf, stationCount, stationTopics, topicLink, topicPicture, withOwnQuestions,
} from './panel-topics';

const SPOT = { selector: '#x', label: 'X', rect: { x: 600, y: 400, w: 100, h: 50 }, viewport: { w: 1200, h: 800 } };
const SHOT = 'https://x/object/public/feedback-images/u/screenshot.png';

function row(id: string, over: Partial<FeedbackRow> = {}): FeedbackRow {
  return {
    id, seq: 7, author_id: 'u', body: `Text ${id}`, summary: `Titel ${id}`, status: 'open', reviewed_at: null, ship_ref: null, processing_note: null,
    created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-21T10:00:00Z', shipped_at: null, processed_at: null, author: null, source: 'admin', ...over,
  } as FeedbackRow;
}

function own(id: string, over: Partial<AuthorFeedbackRow> = {}): AuthorFeedbackRow {
  return { id, body: `Thema ${id}`, created_at: '2026-11-28T00:00:00Z', updated_at: '2026-11-28T00:00:00Z', decision_note: null, author_status: 'in_progress', ...over };
}

const board = (rows: FeedbackRow[], threads: ReadonlyMap<string, FeedbackMessage[]> = new Map()) => boardTopics(rows, threads, buildTurnItems(rows, threads, []));

describe('boardTopics (an admin sees the whole board)', () => {
  it('sorts every topic onto one step', () => {
    const topics = board([
      row('open'),
      row('work', { status: 'in_progress' }),
      row('held', { status: 'in_progress', ship_ref: 'https://github.com/o/r/pull/1', processed_at: '2026-11-21T09:00:00Z' }),
      row('release', { source: 'user', triaged: false }),
      row('review', { status: 'shipped', shipped_at: '2026-11-22T10:00:00Z' }),
      row('done', { status: 'shipped', reviewed_at: '2026-11-23T10:00:00Z' }),
      row('no', { status: 'declined', decision_note: 'Gibt es schon' }),
    ]);
    expect(Object.fromEntries(topics.map((t) => [t.id, [t.station, t.state]]))).toEqual({
      open: ['received', 'received'],
      work: ['in_progress', 'in_progress'],
      held: ['turn', 'waiting'],
      release: ['turn', 'approval'],
      review: ['turn', 'review'],
      done: ['live', 'live'],
      no: ['live', 'declined'],
    });
    expect(topics.find((t) => t.id === 'no')).toMatchObject({ text: 'Gibt es schon', quote: false });
    expect(stationTopics(topics, 'turn').map((t) => t.id)).toEqual(['release', 'held', 'review']);
  });

  it('carries the pair of a review, and only a full pair', () => {
    const [both] = board([row('r', { status: 'shipped', review_before_url: 'b.png', review_after_url: 'a.png' })]);
    expect([both.image, both.before]).toEqual(['a.png', 'b.png']);
    const [half] = board([row('r', { status: 'shipped', review_before_url: 'b.png', body: `x ![screenshot-1.png](${SHOT})` })]);
    expect([half.image, half.before]).toEqual([SHOT, null]);
  });
});

describe('ownTopics (everybody else sees their own)', () => {
  it('puts a question on "Du bist dran" and a declined topic beside the live ones', () => {
    const topics = ownTopics([
      own('q', { user_status: 'waiting' }), own('n', { user_status: 'declined', decision_note: 'Passt nicht' }), own('r', { user_status: 'received' }),
    ]);
    expect(Object.fromEntries(topics.map((t) => [t.id, t.station]))).toEqual({ q: 'turn', n: 'live', r: 'received' });
    expect(topics.find((t) => t.id === 'n')!.text).toBe('Passt nicht');
  });

  it('a question to the admin themself wins over the board side of the same topic', () => {
    const merged = withOwnQuestions(board([row('a'), row('b')]), ownTopics([own('a', { user_status: 'waiting' }), own('b')]));
    expect(merged.map((t) => [t.id, t.station, t.number])).toEqual([['a', 'turn', 7], ['b', 'received', 7]]);
  });
});

describe('panelPins', () => {
  it('pins the open topics that have a page', () => {
    const topics = ownTopics([own('a', { route: '/hq', spot: SPOT }), own('b'), own('c', { route: '/hq', user_status: 'live' })]);
    expect(panelPins(topics).map((p) => [p.id, p.station])).toEqual([['topic:a', 'in_progress']]);
  });
});

describe('stackOf', () => {
  const turn = ownTopics(['a', 'b', 'c', 'd', 'e'].map((id, i) => own(id, { user_status: 'waiting', updated_at: `2026-11-2${i}T00:00:00Z` })));

  it('shows the next three behind the front card and wraps round', () => {
    const s = stackOf(turn, { id: 'd', index: 3 }, 3);
    expect([s.front!.id, s.behind.map((t) => t.id)]).toEqual(['d', ['e', 'a', 'b']]);
    expect(stackOf(turn.slice(0, 1), { id: null, index: 0 }, 3).behind).toEqual([]);
  });

  it('keeps the place when the front card is settled', () => {
    expect(stackOf(turn.filter((t) => t.id !== 'b'), { id: 'b', index: 1 }, 3).front!.id).toBe('c');
    expect(stackOf([], { id: 'b', index: 1 }, 3).front).toBeNull();
  });
});

describe('pages', () => {
  it('names a page by its i18n key, a detail page by its thing', () => {
    expect(pageName('/verse/news?x=1')).toEqual({ key: 'fusionBar.place.news', detail: null });
    expect(pageName('/codex/index?kind=ship')).toEqual({ key: 'codex.kinds.ship', detail: null });
    expect(pageName('/codex/ship/misc_freelancer_max')).toEqual({ key: null, detail: 'Freelancer Max' });
    expect(pageName('/somewhere/new')).toEqual({ key: null, detail: '/somewhere/new' });
  });

  it('names each admin page as a sub-page of Admin, never two the same (#514)', () => {
    expect(pageName('/admin')).toEqual({ key: 'adminHub.tiles.users.title', detail: null, parent: 'nav.adminMenu' });
    expect(pageName('/admin/translations?lang=de')).toEqual({ key: 'adminHub.tiles.translations.title', detail: null, parent: 'nav.adminMenu' });
    expect(pageName('/admin/api-tokens')).toEqual({ key: 'adminHub.tiles.integrations.title', detail: null, parent: 'nav.adminMenu' });
    expect(pageName('/admin/unknown')).toEqual({ key: 'nav.adminMenu', detail: null });
    expect(pageName('/admin/feedback')).toEqual({ key: 'adminFeedback.title', detail: null });
  });

  it('counts a detail route under its page, a codex entry and a codex list kind on their own (#514)', () => {
    expect(pageGroup('/verse/gallery/abc?x=1')).toBe('/verse/gallery');
    expect(pageGroup('/verse/gallery')).toBe('/verse/gallery');
    expect(pageGroup('/admin/translations')).toBe('/admin/translations');
    expect(pageGroup('/admin')).toBe('/admin');
    expect(pageGroup('/codex/ship/misc_freelancer_max')).toBe('/codex/ship/misc_freelancer_max');
    expect(pageGroup('/codex/index?kind=ship&q=c')).toBe('/codex/index?kind=ship');
    expect(pageGroup('/somewhere/new?x')).toBe('/somewhere/new');
    expect(pageGroup(null)).toBe('');
  });

  it('merges the topics of one page into one tile and keeps sub-pages apart (#514)', () => {
    const tiles = pageTiles(ownTopics([
      own('1', { route: '/verse/gallery' }), own('2', { route: '/verse/gallery/abc' }),
      own('3', { route: '/admin' }), own('4', { route: '/admin/translations' }),
    ]), '/verse/gallery/xyz');
    expect(tiles.map((t) => [t.path, t.topics.length, t.here])).toEqual([
      ['/verse/gallery', 2, true], ['/admin', 1, false], ['/admin/translations', 1, false],
    ]);
    expect(tiles[0].link).toEqual({ path: '/verse/gallery', query: {} });
  });

  it('links into the app only, and to the board page without its query', () => {
    expect(topicLink('/codex/ships?q=c8')).toEqual({ path: '/codex/ships', query: { q: 'c8' } });
    expect(topicLink('/admin/feedback?topic=1')).toEqual({ path: '/admin/feedback', query: {} });
    expect(topicLink('/admin/telemetry')).toBeNull();
    expect(topicLink('https://x')).toBeNull();
    expect(topicLink(null)).toBeNull();
  });

  it('puts the page on screen first, waiting pages next, topics without a page last, and leaves live ones out', () => {
    const tiles = pageTiles(ownTopics([
      own('1', { route: '/hq' }), own('2', { route: '/hq?tab=a' }), own('3', { route: '/verse', user_status: 'waiting' }),
      own('4'), own('5', { route: '/codex', body: `x ![screenshot-1.png](${SHOT})` }), own('6', { route: '/settings', user_status: 'live' }),
    ]), '/codex?x=1');
    expect(tiles.map((t) => [t.path, t.topics.length, t.here])).toEqual([['/codex', 1, true], ['/verse', 1, false], ['/hq', 2, false], ['', 1, false]]);
    expect(tiles[0].image).toBe(SHOT);
    expect(tiles[3].link).toBeNull();
  });

  it('narrows the tiles to the topics of one step, Live included (#484)', () => {
    const topics = ownTopics([
      own('1', { route: '/hq' }), own('2', { route: '/hq?tab=a', user_status: 'waiting' }), own('3', { route: '/verse', user_status: 'waiting' }),
      own('4', { route: '/settings', user_status: 'live' }),
    ]);
    expect(pageTiles(topics, '/codex', 'turn').map((t) => [t.path, t.topics.length])).toEqual([['/hq', 1], ['/verse', 1]]);
    expect(pageTiles(topics, '/codex', 'in_progress').map((t) => [t.path, t.topics.map((x) => x.id)])).toEqual([['/hq', ['1']]]);
    expect(pageTiles(topics, '/codex', 'live').map((t) => t.path)).toEqual(['/settings']);
    expect(pageTiles(topics, '/codex', 'received')).toEqual([]);
    expect(pageTiles(topics, '/codex', null).map((t) => [t.path, t.topics.length])).toEqual([['/hq', 2], ['/verse', 1]]);
  });

  it('borrows the picture of a finished topic when no open one brings a picture of the page', () => {
    const [tile] = pageTiles(ownTopics([
      own('1', { route: '/hq' }), own('2', { route: '/hq?tab=a', user_status: 'live', body: `x ![screenshot-1.png](${SHOT})` }),
    ]), '/codex');
    expect([tile.topics.length, tile.image]).toEqual([1, SHOT]);
  });

  it('shows the page on a tile, an author\'s own cut only when no picture of the page exists (#530)', () => {
    const cut = own('1', { route: '/hq', body: 'x ![image.png](cut)' });
    const shot = own('2', { route: '/hq', user_status: 'live', body: `x ![screenshot-1.png](${SHOT})` });
    expect(pageTiles(ownTopics([cut, shot]), '/codex').map((t) => [t.image, t.whole])).toEqual([[SHOT, false]]);
    expect(pageTiles(ownTopics([cut]), '/codex').map((t) => [t.image, t.whole])).toEqual([['cut', true]]);
  });
});

describe('pictures', () => {
  const PAGE_SPOT = { selector: '#sc-main', label: 'Ganze Seite', rect: { x: 0, y: 80, w: 1910, h: 1674 }, viewport: { w: 1920, h: 1000 } };

  it('takes the page screenshot for a spot on the page, the added picture when the spot is the whole page (#530)', () => {
    const both = '![screenshot-2.png](page) ![image.png](a) ![image.png](b)';
    expect(topicPicture(both, SPOT)).toEqual({ image: 'page', page: 'page' });
    expect(topicPicture(both, PAGE_SPOT)).toEqual({ image: 'a', page: 'page' });
    expect(topicPicture(both, null)).toEqual({ image: 'a', page: 'page' });
    expect(topicPicture('![screenshot-2.png](page)', PAGE_SPOT)).toEqual({ image: 'page', page: 'page' });
    expect(topicPicture('![image.png](a)', SPOT)).toEqual({ image: 'a', page: null });
    expect(topicPicture('nur Text', SPOT)).toEqual({ image: null, page: null });
  });

  it('knows the author\'s own cut from a shot of the page (#530)', () => {
    const [cut, shot, review] = board([
      row('1', { spot: PAGE_SPOT, body: 'x ![image.png](a)' }),
      row('2', { spot: PAGE_SPOT, body: 'x ![screenshot-1.png](p)' }),
      row('3', { spot: PAGE_SPOT, body: 'x ![image.png](a)', review_after_url: 'after' }),
    ]).sort((a, b) => a.id.localeCompare(b.id));
    expect([cut, shot, review].map((t) => [t.image, isOwnCut(t)])).toEqual([['a', true], ['p', false], ['after', false]]);
  });

  it('shows the author\'s own cut complete and centred (#530)', () => {
    // The bubble crop of #530: filling the frame from the top cut its last line off.
    const fit = fitPicture({ w: 403, h: 329 }, { w: 480, h: 240 }, PAGE_SPOT, 2.2, 240, true)!;
    expect(fit.height).toBeCloseTo(240);
    expect(fit.top).toBeCloseTo(0);
    expect(fit.left).toBeCloseTo((480 - fit.width) / 2);
    expect(fit.mark).toBeNull();
    // A tiny one is not blown up without end.
    expect(fitPicture({ w: 40, h: 20 }, { w: 480, h: 240 }, null, 1, 240, true)).toEqual({ left: 200, top: 100, width: 80, height: 40, mark: null });
    // A pasted shot of the whole view still cuts to a real spot.
    expect(fitPicture({ w: 1200, h: 800 }, { w: 300, h: 100 }, SPOT, 2, 100, true)!.mark).not.toBeNull();
  });

  it('cuts to the spot and keeps the picture over the whole frame', () => {
    const fit = fitPicture({ w: 2400, h: 1600 }, { w: 300, h: 100 }, SPOT, 2)!;
    expect(fit.width).toBe(600);
    expect(fit.mark).toEqual({ x: 125, y: 37.5, w: 50, h: 25 });
    const corner = fitPicture({ w: 1200, h: 800 }, { w: 300, h: 100 }, { ...SPOT, rect: { x: 0, y: 0, w: 20, h: 20 } }, 2)!;
    expect([corner.left, corner.top].map(Math.abs)).toEqual([0, 0]);
  });

  it('centres the spot in the part above the text when the picture fills the card (#516)', () => {
    const full = fitPicture({ w: 2400, h: 1600 }, { w: 300, h: 300 }, SPOT, 2)!;
    const top = fitPicture({ w: 2400, h: 1600 }, { w: 300, h: 300 }, SPOT, 2, 100)!;
    // Still covers the whole frame ...
    expect(top.top + top.height).toBeGreaterThanOrEqual(300);
    expect(top.width).toBeGreaterThanOrEqual(300);
    // ... but the spot sits in the visible top band, not behind the text.
    expect(top.mark!.y + top.mark!.h / 2).toBeLessThan(100);
    expect(full.mark!.y + full.mark!.h / 2).toBeGreaterThan(100);
  });

  it('shows the whole picture when it is no shot of the view, or the spot is the page', () => {
    expect(fitPicture({ w: 500, h: 800 }, { w: 300, h: 100 }, SPOT, 2)).toMatchObject({ width: 300, top: 0, mark: null });
    expect(fitPicture({ w: 1200, h: 800 }, { w: 300, h: 100 }, { ...SPOT, rect: { x: 0, y: -90, w: 1200, h: 4900 } }, 2)!.mark).toBeNull();
    expect(fitPicture({ w: 0, h: 0 }, { w: 300, h: 100 }, SPOT, 2)).toBeNull();
  });
});

it('a tab says 99+ instead of hundreds', () => {
  expect([stationCount(9), stationCount(340)]).toEqual(['9', '99+']);
});
