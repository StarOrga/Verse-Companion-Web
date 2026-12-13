/**
 * Pure derivations behind the admin "Wartet auf dich" rows of the Feedback am Ort dock
 * (`sc-feedback-admin-turn`): which topics wait on an admin, and how the Abnahme walk steps
 * through them ("2 von 5"). No Angular, no Supabase - unit-tested in `admin-turn.logic.spec.ts`.
 */
import {
  AuthorQuestionDraft,
  FeedbackMessage,
  FeedbackRow,
  awaitsReview,
  awaitsTriage,
  isArchived,
  plainText,
  reviewSince,
  timeOf,
} from '../feedback.types';

/** What the admin is asked for. `release` = Freigabe of a plain-user topic. */
export type TurnKind = 'release' | 'question' | 'review';

export interface TurnItem {
  kind: TurnKind;
  row: FeedbackRow;
  /** Set for `question`: the routine's proposal (one open draft per topic). */
  draft?: AuthorQuestionDraft;
  /** Set for `review` when the routine's review reply names it: the "Geändert: …" sentence. */
  changed?: string;
}

export type ThreadsById = ReadonlyMap<string, readonly FeedbackMessage[]>;

const byAge = (a: TurnItem, b: TurnItem): number => {
  const ta = timeOf(a.kind === 'review' ? reviewSince(a.row) : a.row.created_at);
  const tb = timeOf(b.kind === 'review' ? reviewSince(b.row) : b.row.created_at);
  return ta - tb;
};

/**
 * Everything that waits on an admin, grouped release, question, review, each oldest first.
 * Collaborator topics are triaged by the database (R2), so `awaitsTriage` never lists them.
 */
export function buildTurnItems(
  rows: readonly FeedbackRow[],
  threads: ThreadsById,
  drafts: readonly AuthorQuestionDraft[],
): TurnItem[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const release: TurnItem[] = [];
  const question: TurnItem[] = [];
  const review: TurnItem[] = [];

  for (const row of rows) {
    const replies = threads.get(row.id);
    if (awaitsTriage(row) && row.status === 'open' && !isArchived(row, replies)) {
      release.push({ kind: 'release', row });
    } else if (awaitsReview(row, replies)) {
      const changed = shipChange(replies);
      review.push(changed ? { kind: 'review', row, changed } : { kind: 'review', row });
    }
  }
  for (const draft of drafts) {
    if (draft.state !== 'draft') continue;
    const row = byId.get(draft.feedback_id);
    if (!row || isArchived(row, threads.get(row.id))) continue;
    question.push({ kind: 'question', row, draft });
  }
  return [...release.sort(byAge), ...question.sort(byAge), ...review.sort(byAge)];
}

/**
 * First path segments "Zur Stelle" never opens, and the same list the review capture refuses
 * (scripts/routine-review-capture.mjs, parity tested there): token hand-outs, link-shared pages,
 * credential pages, concept pages and the admin surface. Besides these: /hangar/shared and
 * /apps/<x>/connect, /apps/uploader/auth, see `isRefusedRoute`.
 */
export const REFUSED_FIRST_SEGMENTS = ['admin', 'desktop', 'handoff', 'concept', 'set-password', 'invite', 'shared'];

/** True for a stored route that must not be opened from a topic (see REFUSED_FIRST_SEGMENTS). */
export function isRefusedRoute(route: string): boolean {
  let path = route.split(/[?#]/, 1)[0];
  // Matrix params (;) and auxiliary outlets (() reach a route the segment check would not see.
  if (/[;()]/.test(path)) return true;
  try {
    path = decodeURIComponent(path);
  } catch {
    return true;
  }
  const seg = path.toLowerCase().split('/').filter(Boolean);
  if (seg.includes('..') || seg.includes('.')) return true;
  if (REFUSED_FIRST_SEGMENTS.includes(seg[0])) return true;
  if (seg[0] === 'hangar' && seg[1] === 'shared') return true;
  return seg[0] === 'apps' && (seg[2] === 'connect' || (seg[1] === 'uploader' && seg[2] === 'auth'));
}

/**
 * A stored `route` (path + query, e.g. `/codex/ships?q=c8`) as router inputs for "Zur Stelle".
 * Anything that is not an in-app path (foreign origin, protocol-relative, empty) yields null, so
 * the link is never a way out of the app.
 */
export function splitRoute(route: string | null | undefined): { path: string; query: Record<string, string> } | null {
  const raw = (route ?? '').trim();
  if (!raw.startsWith('/') || raw.startsWith('//') || /[\u0000-\u001f\\]/.test(raw) || isRefusedRoute(raw)) return null;
  const noHash = raw.split('#')[0];
  const cut = noHash.indexOf('?');
  const pathPart = cut < 0 ? noHash : noHash.slice(0, cut);
  const queryPart = cut < 0 ? '' : noHash.slice(cut + 1);
  const query: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(queryPart)) query[k] = v;
  return { path: pathPart || '/', query };
}

/** The routine's review reply line: "✅ Geshipped in <PR>. Geändert: <one sentence>" (verify-ship-live.mjs). */
const CHANGED_RE = /Ge(?:ä|ae)ndert:\s*(.+)/i;

/**
 * What the ship changed, in the routine's own short words: the "Geändert: …" sentence of the
 * latest system message that carries one (the ✅ review reply; a later ship's reply wins), markup
 * stripped. Null when no system message has it - the card then falls back to the topic summary.
 */
export function shipChange(messages: readonly FeedbackMessage[] | undefined): string | null {
  if (!messages?.length) return null;
  const sorted = [...messages].sort((a, b) => timeOf(b.created_at) - timeOf(a.created_at));
  for (const m of sorted) {
    if (!m.is_system) continue;
    const line = (m.body ?? '').split('\n').find((l) => CHANGED_RE.test(l));
    const text = line ? plainText(CHANGED_RE.exec(line)![1]) : '';
    if (text) return text;
  }
  return null;
}

// ---- Abnahme am Stueck --------------------------------------------------------------------

export interface ReviewWalk {
  total: number;
  /** 0-based index of the review on show, -1 when there is none. */
  index: number;
  /** 1-based, for "2 von 5". */
  position: number;
  currentId: string | null;
  /** The review "Naechste Abnahme" leads to; null when there is no other one. */
  nextId: string | null;
}

/**
 * Where the walk stands. `currentId` wins while that review is still pending; once it was
 * accepted or reopened it vanishes from `ids`, and the walk stays at `lastIndex` - which now
 * holds the next review, so a decision moves forward on its own - wrapping to the first.
 */
export function walkReviews(ids: readonly string[], currentId: string | null, lastIndex = 0): ReviewWalk {
  const total = ids.length;
  if (total === 0) return { total: 0, index: -1, position: 0, currentId: null, nextId: null };
  const found = currentId ? ids.indexOf(currentId) : -1;
  const index = found >= 0 ? found : lastIndex >= 0 && lastIndex < total ? lastIndex : 0;
  const nextId = total > 1 ? ids[(index + 1) % total] : null;
  return { total, index, position: index + 1, currentId: ids[index], nextId };
}
