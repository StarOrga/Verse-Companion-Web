import type { FeedbackRow } from '../../admin/feedback/feedback.types';
import { senderOf } from '../../admin/feedback/feedback-sender';

/**
 * Whose topics „Du bist dran“ shows (feedback #539): a click on the open tab steps from everyone
 * through a fixed ring (#553): me, every other admin, all collaborators together, all viewers together.
 * Pure, no Angular.
 */
export type TurnGroupKind = 'admin' | 'collaborator' | 'viewer';

/** The group a topic's author belongs to. */
export interface TopicFiler {
  /** `admin:<profile id>` for one admin, else the kind. */
  key: string;
  kind: TurnGroupKind;
  /** The admin's name; null for the two joint groups and for an admin without a name. */
  name: string | null;
}

export interface TurnGroup extends TopicFiler {
  count: number;
}

const KIND_ORDER: readonly TurnGroupKind[] = ['admin', 'collaborator', 'viewer'];

/** What a person is called in the panel: the username they chose, else the display name (which can be the start of their e-mail). */
export function personName(p: { username?: string | null; display_name?: string | null } | null | undefined): string | null {
  return p?.username?.trim() || p?.display_name?.trim() || null;
}

/**
 * Who filed a board topic. Null for an automatic one (guard, service, AI): it stands under everyone
 * only. A deleted account and a person of unknown role count as viewers.
 */
export function topicFiler(row: Pick<FeedbackRow, 'origin' | 'author_id' | 'source' | 'author'>): TopicFiler | null {
  const sender = senderOf(row.origin, row.author_id, row.source);
  if (sender !== 'person' && sender !== 'none') return null;
  const role = sender === 'person' ? row.author?.role : null;
  if (role === 'admin') {
    return { key: `admin:${row.author_id}`, kind: 'admin', name: personName(row.author) };
  }
  const kind = role === 'collaborator' ? 'collaborator' : 'viewer';
  return { key: kind, kind, name: null };
}

/** An admin account as the ring needs it (`list_users_for_admin`). */
export interface AdminPerson {
  id: string;
  username: string | null;
  display_name: string | null;
}

/** Who takes part in the ring besides the authors of the topics. */
export interface TurnPeople {
  /** The signed-in admin: always the first group. */
  me: AdminPerson | null;
  /** Every admin account; null while the list is not there (not loaded yet, or the read failed). */
  admins: readonly AdminPerson[] | null;
}

/**
 * The fixed ring behind everyone (#553): the signed-in admin, every other admin by name, all
 * collaborators, all viewers. A group without a topic takes part too (count 0).
 *
 * Left out is an admin without a username and without a topic here: such an account never finished
 * its profile (an automated test account), nobody files anything with it. The signed-in admin always
 * stays. Without the list the admins are the ones known from the topics plus the signed-in one.
 */
export function turnGroups(topics: readonly { filer?: TopicFiler | null }[], people: TurnPeople): TurnGroup[] {
  const groups = new Map<string, TurnGroup>();
  const add = (p: AdminPerson) => {
    const key = `admin:${p.id}`;
    groups.set(key, { key, kind: 'admin', name: personName(p) ?? groups.get(key)?.name ?? null, count: 0 });
  };
  const { me, admins } = people;
  if (me) add(me);
  const filed = new Set(topics.map((t) => t.filer?.key));
  for (const p of admins ?? []) {
    if (p.id === me?.id || p.username?.trim() || filed.has(`admin:${p.id}`)) add(p);
  }
  for (const kind of ['collaborator', 'viewer'] as const) groups.set(kind, { key: kind, kind, name: null, count: 0 });
  for (const { filer } of topics) {
    if (!filer) continue;
    const known = groups.get(filer.key);
    groups.set(filer.key, { ...filer, name: known?.name ?? filer.name, count: (known?.count ?? 0) + 1 });
  }
  const mine = me && `admin:${me.id}`;
  const rank = (g: TurnGroup) => (g.key === mine ? -1 : KIND_ORDER.indexOf(g.kind));
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || (a.name ?? '').localeCompare(b.name ?? '') || a.key.localeCompare(b.key));
}

/** The step after `current` (a group key; null = everyone): the next group, after the last one everyone again. */
export function nextTurnGroup(groups: readonly TurnGroup[], current: string | null): TurnGroup | null {
  // Everyone is not in the list (-1), so its next step is the first group.
  return groups[groups.findIndex((g) => g.key === current) + 1] ?? null;
}
