/**
 * Pure derivations behind the admin's "Du bist dran" cards of the Feedback am Ort panel: which
 * topics wait on an admin. No Angular, no Supabase - unit-tested in `admin-turn.logic.spec.ts`.
 */
import {
  AuthorQuestionDraft,
  FeedbackMessage,
  FeedbackRow,
  awaitsHoldAnswer,
  awaitsReview,
  awaitsTriage,
  isArchived,
  isAwaitingAdmin,
  parseAnswerOptions,
  plainText,
  reviewSince,
  timeOf,
} from '../feedback.types';

/**
 * What the admin is asked for. `release` = Freigabe of a plain-user topic, `question` = the routine's
 * proposal of a question to the author, `answer` = the routine asks the admin (a Rückfrage, or a
 * finished PR it holds until the admin says "Mergen").
 */
export type TurnKind = 'release' | 'question' | 'answer' | 'review';

/** What the routine wrote to the admin, its one-tap answers taken out of the text. */
export interface AdminQuestion {
  body: string;
  options: string[];
  /** When the topic began to wait. */
  at: string;
}

export interface TurnItem {
  kind: TurnKind;
  row: FeedbackRow;
  /** Set for `question`: the routine's proposal (one open draft per topic). */
  draft?: AuthorQuestionDraft;
  /** Set for `answer`. */
  ask?: AdminQuestion;
  /** Set for `review` when the routine's review reply names it: the "Geändert: …" sentence. */
  changed?: string;
}

export type ThreadsById = ReadonlyMap<string, readonly FeedbackMessage[]>;

const byAge = (a: TurnItem, b: TurnItem): number => {
  return timeOf(turnSince(a)) - timeOf(turnSince(b));
};

/** The moment a topic began to wait on the admin. */
export function turnSince(item: TurnItem): string {
  if (item.kind === 'review') return reviewSince(item.row);
  return item.ask?.at ?? item.row.created_at;
}

/**
 * The routine's open question to the admin. The newest routine message with a `[[A|B]]` line since the
 * last human one counts, as on the board: a later notice without options must not hide the question.
 */
function adminQuestion(row: FeedbackRow, replies: readonly FeedbackMessage[] | undefined): AdminQuestion {
  const newest = [...(replies ?? [])].reverse();
  const human = newest.findIndex((m) => !m.is_system);
  const open = human < 0 ? newest : newest.slice(0, human);
  const msg = open.find((m) => parseAnswerOptions(m.body)) ?? open[0];
  if (!msg) return { body: '', options: [], at: row.processed_at ?? row.updated_at };
  const parsed = parseAnswerOptions(msg.body);
  return { body: parsed?.text ?? msg.body, options: parsed?.options ?? [], at: msg.created_at };
}

/**
 * Everything that waits on an admin, grouped release, question, answer, review, each oldest first.
 * A topic with an open question draft is asked about once: the draft wins over `answer`.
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
  const answer: TurnItem[] = [];
  const review: TurnItem[] = [];
  const drafted = new Set(drafts.filter((d) => d.state === 'draft').map((d) => d.feedback_id));

  for (const row of rows) {
    const replies = threads.get(row.id);
    if (awaitsTriage(row) && row.status === 'open' && !isArchived(row, replies)) {
      release.push({ kind: 'release', row });
    } else if (awaitsReview(row, replies)) {
      const changed = shipChange(replies);
      review.push(changed ? { kind: 'review', row, changed } : { kind: 'review', row });
    } else if (!drafted.has(row.id) && (isAwaitingAdmin(row, replies) || awaitsHoldAnswer(row, replies))) {
      answer.push({ kind: 'answer', row, ask: adminQuestion(row, replies) });
    }
  }
  for (const draft of drafts) {
    if (draft.state !== 'draft') continue;
    const row = byId.get(draft.feedback_id);
    if (!row || isArchived(row, threads.get(row.id))) continue;
    question.push({ kind: 'question', row, draft });
  }
  return [...release.sort(byAge), ...question.sort(byAge), ...answer.sort(byAge), ...review.sort(byAge)];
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

/** The page named by the ship reply (verify-ship-live.mjs), on our live site only; a bare "/" is that script's default and names no page. */
const LIVE_PAGE_RE = /Live (?:seit [^`\n]{1,40} )?auf `https:\/\/versecompanion-alpha\.vercel\.app(\/[^`\s]+)`/;

/** The page a topic's latest ship changed (path + query), from the newest system message that names one (#549). */
export function shipPage(messages: readonly FeedbackMessage[] | undefined): string | null {
  let page: string | null = null;
  let at = -Infinity;
  for (const m of messages ?? []) {
    const hit = m.is_system ? LIVE_PAGE_RE.exec(m.body ?? '') : null;
    if (!hit || timeOf(m.created_at) < at) continue;
    page = hit[1];
    at = timeOf(m.created_at);
  }
  return page;
}
