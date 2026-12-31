import type { FeedbackRow } from '../../admin/feedback/feedback.types';
import { POSTHOG_GUARD_PROFILE_ID } from '../feedback.types';
import { AdminPerson, TurnPeople, nextTurnGroup, personName, topicFiler, turnGroups } from './turn-groups';

type Filed = Parameters<typeof topicFiler>[0];

function by(id: string | null, role: string | null, name: string | null = null, over: Partial<FeedbackRow> = {}): Filed {
  return { origin: 'human', author_id: id, source: 'admin', author: id ? { display_name: name, username: null, role } : null, ...over } as Filed;
}
const person = (id: string, username: string | null, display_name: string | null = null): AdminPerson => ({ id, username, display_name });
const groupsOf = (people: TurnPeople, ...rows: Filed[]) => turnGroups(rows.map((r) => ({ filer: topicFiler(r) })), people);

describe('topicFiler (#539)', () => {
  it('names each admin and joins collaborators and viewers', () => {
    expect(topicFiler(by('a', 'admin', ' Ada '))).toEqual({ key: 'admin:a', kind: 'admin', name: 'Ada' });
    expect(topicFiler(by('a', 'admin', null, { author: { display_name: null, username: 'ada', role: 'admin' } }))?.name).toBe('ada');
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

describe('personName (#553)', () => {
  it('prefers the username, falls back to the display name', () => {
    expect(personName({ username: 'Mollywator', display_name: 'first.last' })).toBe('Mollywator');
    expect(personName({ username: ' ', display_name: ' Ada ' })).toBe('Ada');
    expect(personName({ username: null, display_name: null })).toBeNull();
    expect(personName(null)).toBeNull();
  });
});

describe('turnGroups and nextTurnGroup (#539, #553)', () => {
  const me = person('m', 'Zoe');
  const admins = [person('b', 'Bea', 'b.mail'), person('t', null, 'test'), person('m', 'Zoe'), person('a', 'Ada')];

  it('steps through me, the other admins by name, collaborators, viewers, and back to everyone', () => {
    const groups = groupsOf({ me, admins },
      by('v1', 'viewer', 'V', { source: 'user' }), by('c1', 'collaborator', 'C'), by('b', 'admin', 'b.mail'), by('c2', 'collaborator', 'D'), by(null, null),
    );
    expect(groups.map((g) => [g.key, g.name, g.count])).toEqual([
      ['admin:m', 'Zoe', 0], ['admin:a', 'Ada', 0], ['admin:b', 'Bea', 1], ['collaborator', null, 2], ['viewer', null, 1],
    ]);
    const steps: (string | null)[] = [];
    let at: string | null = null;
    do steps.push((at = nextTurnGroup(groups, at)?.key ?? null));
    while (at);
    expect(steps).toEqual(['admin:m', 'admin:a', 'admin:b', 'collaborator', 'viewer', null]);
  });

  it('keeps the whole ring without topics, or when one admin filed them all', () => {
    const ring = ['admin:m', 'admin:a', 'admin:b', 'collaborator', 'viewer'];
    expect(groupsOf({ me, admins }).map((g) => g.key)).toEqual(ring);
    expect(groupsOf({ me, admins }, by('a', 'admin', 'Ada')).map((g) => g.key)).toEqual(ring);
  });

  it('leaves out an admin without a username until a topic of theirs waits; never the signed-in one', () => {
    expect(groupsOf({ me, admins }, by('t', 'admin', 'test')).find((g) => g.key === 'admin:t')).toMatchObject({ name: 'test', count: 1 });
    expect(groupsOf({ me: person('t', null), admins })[0]).toMatchObject({ key: 'admin:t', name: 'test' });
  });

  it('falls back to me and the admins of the topics without the list', () => {
    expect(groupsOf({ me, admins: null }, by('b', 'admin', 'Bea')).map((g) => g.key)).toEqual(['admin:m', 'admin:b', 'collaborator', 'viewer']);
  });
});
