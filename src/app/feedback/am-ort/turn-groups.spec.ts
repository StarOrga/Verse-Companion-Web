import type { FeedbackRow } from '../../admin/feedback/feedback.types';
import { POSTHOG_GUARD_PROFILE_ID } from '../feedback.types';
import { nextTurnGroup, topicFiler, turnGroups } from './turn-groups';

type Filed = Parameters<typeof topicFiler>[0];

function by(id: string | null, role: string | null, name: string | null = null, over: Partial<FeedbackRow> = {}): Filed {
  return { origin: 'human', author_id: id, source: 'admin', author: id ? { display_name: name, username: null, role } : null, ...over } as Filed;
}
const groupsOf = (...rows: Filed[]) => turnGroups(rows.map((r) => ({ filer: topicFiler(r) })));

describe('topicFiler (#539)', () => {
  it('names each admin and joins collaborators and viewers', () => {
    expect(topicFiler(by('a', 'admin', ' Ada '))).toEqual({ key: 'admin:a', kind: 'admin', name: 'Ada' });
    expect(topicFiler(by('a', 'admin', null, { author: { display_name: null, username: 'ada', role: 'admin' } }))?.name).toBe('@ada');
    expect(topicFiler(by('c', 'collaborator', 'Cleo'))).toEqual({ key: 'collaborator', kind: 'collaborator', name: null });
    expect(topicFiler(by('v', 'viewer', 'Vic', { source: 'user' }))).toEqual({ key: 'viewer', kind: 'viewer', name: null });
  });

  it('counts an unknown role and a deleted account as viewers', () => {
    expect(topicFiler(by('x', null, 'X', { source: 'user' }))?.kind).toBe('viewer');
    expect(topicFiler(by(null, null, null, { source: 'user' }))?.kind).toBe('viewer');
  });

  it('puts automatic topics in no group', () => {
    expect(topicFiler(by(null, null))).toBeNull();
    expect(topicFiler(by(POSTHOG_GUARD_PROFILE_ID, 'admin', 'Guard'))).toBeNull();
    expect(topicFiler(by('a', 'admin', 'Ada', { origin: 'service' }))).toBeNull();
  });
});

describe('turnGroups and nextTurnGroup (#539)', () => {
  it('steps through the admins by name, collaborators, viewers, and back to everyone', () => {
    const groups = groupsOf(
      by('v1', 'viewer', 'V', { source: 'user' }), by('c1', 'collaborator', 'C'), by('b', 'admin', 'Bea'), by('a', 'admin', 'Ada'),
      by('c2', 'collaborator', 'D'), by('a', 'admin', 'Ada'), by(null, null),
    );
    expect(groups.map((g) => [g.key, g.count])).toEqual([['admin:a', 2], ['admin:b', 1], ['collaborator', 2], ['viewer', 1]]);
    const steps: (string | null)[] = [];
    let at: string | null = null;
    do steps.push((at = nextTurnGroup(groups, at)?.key ?? null));
    while (at);
    expect(steps).toEqual(['admin:a', 'admin:b', 'collaborator', 'viewer', null]);
  });

  it('has nothing to step through without topics, or when one group filed them all', () => {
    expect(groupsOf()).toEqual([]);
    expect(groupsOf(by('a', 'admin', 'Ada'), by('a', 'admin', 'Ada'))).toEqual([]);
    expect(nextTurnGroup([], null)).toBeNull();
  });

  it('tells a single group from the automatic topics beside it', () => {
    const one = groupsOf(by('a', 'admin', 'Ada'), by(null, null));
    expect(nextTurnGroup(one, null)?.key).toBe('admin:a');
    expect(nextTurnGroup(one, 'admin:a')).toBeNull();
  });
});
