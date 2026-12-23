import type { FeedbackRow } from '../../admin/feedback/feedback.types';
import { senderOf } from '../../admin/feedback/feedback-sender';

/**
 * Whose topics „Du bist dran“ shows (feedback #539): a click on the open tab steps from everyone
 * through each admin, all collaborators together and all viewers together. Pure, no Angular.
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

/**
 * Who filed a board topic. Null for an automatic one (guard, service, AI): it stands under everyone
 * only. A deleted account and a person of unknown role count as viewers.
 */
export function topicFiler(row: Pick<FeedbackRow, 'origin' | 'author_id' | 'source' | 'author'>): TopicFiler | null {
  const sender = senderOf(row.origin, row.author_id, row.source);
  if (sender !== 'person' && sender !== 'none') return null;
  const role = sender === 'person' ? row.author?.role : null;
  if (role === 'admin') {
    const name = row.author?.display_name?.trim() || (row.author?.username ? `@${row.author.username}` : null);
    return { key: `admin:${row.author_id}`, kind: 'admin', name };
  }
  const kind = role === 'collaborator' ? 'collaborator' : 'viewer';
  return { key: kind, kind, name: null };
}

/**
 * The groups that have a topic in `topics`: the admins by name, then collaborators, then viewers.
 * None when one group filed everything: it would show the same topics as everyone.
 */
export function turnGroups(topics: readonly { filer?: TopicFiler | null }[]): TurnGroup[] {
  const groups = new Map<string, TurnGroup>();
  for (const { filer } of topics) {
    if (!filer) continue;
    const known = groups.get(filer.key);
    if (known) known.count += 1;
    else groups.set(filer.key, { ...filer, count: 1 });
  }
  if ([...groups.values()].some((g) => g.count === topics.length)) return [];
  return [...groups.values()].sort(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || (a.name ?? '').localeCompare(b.name ?? '') || a.key.localeCompare(b.key),
  );
}

/**
 * The step after `current` (a group key; null = everyone): the next group, after the last one
 * everyone again. Without groups it stays with everyone.
 */
export function nextTurnGroup(groups: readonly TurnGroup[], current: string | null): TurnGroup | null {
  // Everyone is not in the list (-1), so its next step is the first group.
  return groups[groups.findIndex((g) => g.key === current) + 1] ?? null;
}
