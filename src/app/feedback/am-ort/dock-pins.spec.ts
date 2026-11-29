import type { DraftEntry } from '../feedback-draft.service';
import type { AuthorFeedbackRow } from '../user-feedback.types';
import { feedbackDockActive } from './dock-gate';
import {
  DockPin,
  dockCounts,
  draftPins,
  groupOf,
  overviewCounts,
  overviewGroups,
  pinEventState,
  pinTone,
  pinsOnPage,
  routeLink,
  routePath,
  sameRoutePath,
  titleOf,
  topicPins,
} from './dock-pins';
import { pathSteps, waitHintKey } from './feedback-status-path.component';

const SPOT = { selector: 'main > section:nth-of-type(2)', label: 'Loadout', rect: { x: 1, y: 2, w: 3, h: 4 }, viewport: { w: 1280, h: 800 } };

function entry(scope: string, over: Partial<DraftEntry> = {}): DraftEntry {
  return { scope, feedbackId: null, body: 'Raketenwerfer doppelt', images: [], updatedAt: '2026-11-29T00:00:00Z', dirty: false, failed: false, ...over };
}

function row(id: string, over: Partial<AuthorFeedbackRow> = {}): AuthorFeedbackRow {
  return { id, body: 'Titel\nmehr', created_at: '2026-11-28T00:00:00Z', updated_at: '2026-11-28T00:00:00Z', decision_note: null, author_status: 'in_progress', ...over };
}

describe('feedbackDockActive (B2 gate)', () => {
  const on = { signedIn: true, rolesLoaded: true, betaFeedback: true, isCollaborator: true };

  it('is on only for a signed-in collaborator/admin with the beta area on', () => {
    expect(feedbackDockActive(on)).toBe(true);
  });

  it('keeps the old panel for a plain viewer even when the beta area is on', () => {
    expect(feedbackDockActive({ ...on, isCollaborator: false })).toBe(false);
  });

  it('keeps the old panel with the switch off, before the role loaded, or signed out', () => {
    expect(feedbackDockActive({ ...on, betaFeedback: false })).toBe(false);
    expect(feedbackDockActive({ ...on, rolesLoaded: false })).toBe(false);
    expect(feedbackDockActive({ ...on, signedIn: false })).toBe(false);
  });
});

describe('dock pins', () => {
  it('maps the brief A8 colours', () => {
    expect(pinTone('waiting')).toBe('warning');
    expect(pinTone('review')).toBe('accent');
    expect(pinTone('approval')).toBe('hot');
    expect(pinTone('in_progress')).toBe('muted');
    expect(pinTone('draft')).toBe('draft');
  });

  it('matches pages by path, ignoring query and trailing slash', () => {
    expect(routePath('/codex/ships?q=c8#x')).toBe('/codex/ships');
    expect(sameRoutePath('/codex/ships/', '/codex/ships?q=1')).toBe(true);
    expect(sameRoutePath('/codex', '/codex/ships')).toBe(false);
    expect(sameRoutePath(null, '/')).toBe(false);
  });

  it('turns only pin-scoped drafts with a route into draft pins (restore across devices)', () => {
    const pins = draftPins([
      entry('user:pin:11111111-1111-4111-8111-111111111111', { route: '/codex/ships', spot: SPOT }),
      entry('user:pin:22222222-2222-4222-8222-222222222222'),
      entry('user:new', { route: '/codex/ships' }),
    ]);
    expect(pins.length).toBe(1);
    expect(pins[0]).toEqual(expect.objectContaining({ kind: 'draft', state: 'draft', route: '/codex/ships', spot: SPOT }));
  });

  it('reads topic state from user_status and falls back to author_status', () => {
    const [a, b] = topicPins([row('a', { user_status: 'received' }), row('b', { author_status: 'question' })]);
    expect(a.state).toBe('received');
    expect(b.state).toBe('waiting');
    expect(a.title).toBe('Titel');
  });

  it('counts drafts, pins on this page and waiting questions', () => {
    const pins: DockPin[] = [
      ...draftPins([entry('user:pin:11111111-1111-4111-8111-111111111111', { route: '/a', spot: SPOT })]),
      ...topicPins([
        row('w', { user_status: 'waiting', route: '/b' }),
        row('l', { user_status: 'live', route: '/a' }),
        row('r', { user_status: 'received', route: '/a?x=1' }),
      ]),
    ];
    expect(pinsOnPage(pins, '/a').map((p) => p.id)).toEqual(['draft:user:pin:11111111-1111-4111-8111-111111111111', 'topic:r']);
    expect(dockCounts(pins, '/a')).toEqual({ drafts: 1, here: 2, waiting: 1 });
  });

  it('groups the sheet in order, by scope and filter', () => {
    const pins = topicPins([
      row('w', { user_status: 'waiting', route: '/b' }),
      row('d', { user_status: 'declined', route: '/a' }),
      row('i', { user_status: 'in_progress', route: '/a' }),
    ]);
    expect(groupOf(pins[1])).toBe('live');
    expect(overviewGroups(pins, 'all', '/a', 'all').map((g) => g.group)).toEqual(['waiting', 'in_progress', 'live']);
    expect(overviewGroups(pins, 'page', '/a', 'all').map((g) => g.group)).toEqual(['in_progress', 'live']);
    expect(overviewGroups(pins, 'all', '/a', 'waiting').map((g) => g.group)).toEqual(['waiting']);
    expect(overviewCounts(pins, 'all', '/a')).toEqual(expect.objectContaining({ all: 3, waiting: 1, live: 1, in_progress: 1 }));
  });

  it('splits a route for a real anchor', () => {
    expect(routeLink('/codex/ships?q=c8&size=4')).toEqual({ path: '/codex/ships', query: { q: 'c8', size: '4' } });
    expect(routeLink(null)).toBeNull();
    expect(routeLink('https://x')).toBeNull();
  });

  it('folds approval into the event vocabulary and clips titles', () => {
    expect(pinEventState('approval')).toBe('waiting');
    expect(titleOf('![img](u)\n\n## Kopf')).toBe('Kopf');
    expect(titleOf('x'.repeat(200)).length).toBe(80);
  });
});

describe('status path (R4, one look on desktop and phone)', () => {
  it('marks steps before the current one as done', () => {
    expect(pathSteps('waiting').map((s) => s.state)).toEqual(['done', 'done', 'now', 'todo']);
    expect(pathSteps('received').map((s) => s.state)).toEqual(['now', 'todo', 'todo', 'todo']);
  });

  it('puts Nicht umgesetzt in place of Live', () => {
    const steps = pathSteps('declined');
    expect(steps.map((s) => s.status)).toEqual(['received', 'in_progress', 'waiting', 'declined']);
    expect(steps[3].state).toBe('now');
  });

  it('shows the one-day wait line while it is with the team', () => {
    expect(waitHintKey('received')).toBe('feedbackDock.path.waitDay');
    expect(waitHintKey('waiting')).toBe('feedbackDock.path.waitAnswer');
    expect(waitHintKey('live')).toBeNull();
  });
});

describe('admin turn pins (bundle R items)', () => {
  it('maps Freigabe, Rückfrage and Abnahme to the A8 colours', async () => {
    const { adminTurnPins } = await import('./admin-slot');
    const row = (id: string) => ({ id, body: 'Waffengröße fehlt', updated_at: '2026-11-29', route: '/codex', spot: null }) as never;
    const pins = adminTurnPins([
      { kind: 'release', row: row('a') },
      { kind: 'question', row: row('b') },
      { kind: 'review', row: row('c') },
    ]);
    expect(pins.map((p) => [p.kind, p.state, pinTone(p.state)])).toEqual([
      ['admin', 'approval', 'hot'],
      ['admin', 'waiting', 'warning'],
      ['admin', 'review', 'accent'],
    ]);
    expect(pins[0].title).toBe('Waffengröße fehlt');
  });
});
