/**
 * The admin telemetry page's data: the `telemetry-overview` Edge Function's answer (contract §5, built in
 * `supabase/functions/telemetry-overview/_cards.ts`) and the pure helpers the page renders it with.
 */

export type OverviewLevel = 'ok' | 'warn' | 'error' | 'unknown';
export type CardId = 'quota' | 'errors' | 'services' | 'usage' | 'ai' | 'desktop';
export type ItemBadge = 'web' | 'server' | 'desktop';

export interface FeedbackText { title: string; body: string }

export interface OverviewItem {
  label: string;
  value?: string;
  badge?: ItemBadge;
  level?: OverviewLevel;
  url?: string;
  feedback?: FeedbackText;
  /** Errors card: ISO time the finding first / last appeared (#420). Absent from an older server answer. */
  firstSeen?: string;
  lastSeen?: string;
  /** Errors card: the board's `external_ref` for this finding (`posthog:<issue id>`, #533). Absent from an older server answer. */
  ref?: string;
}

/** One probed external service and its state — the services card lists every one of them (#419). */
export interface ServiceStatus { service: string; level: OverviewLevel; note?: string }

export interface OverviewCard {
  id: CardId;
  level: OverviewLevel;
  kpi: { value: number | null; display: string; unitKey: string };
  delta?: { value: number; unit: 'pct' | 'abs' | 'pt'; better: 'up' | 'down' };
  forecast?: { display: string; pct?: number };
  spark?: number[];
  bar?: { pct: number; monthPct: number };
  top: OverviewItem[];
  links: { labelKey: string; url: string }[];
  feedbackCta?: FeedbackText;
  upgradeUrl?: string;
  boardWaiting?: number;
  calmKey?: string;
  /** Services card only: every probed service, problems first. Absent from an older server answer. */
  services?: ServiceStatus[];
  /** AI card only (#421): spend vs the project's monthly AI budget. Absent without the server secret or from an older answer. */
  budget?: AiBudget;
}

/** `limit` / `remaining` are display strings; `remaining` is the overrun amount when `over`. */
export interface AiBudget { limitUsd: number; remainingUsd: number; limit: string; remaining: string; over: boolean; forecastOver: boolean }

export interface Overview {
  generatedAt: string;
  lastVisitAt: string | null;
  posthogReachable: boolean;
  attention: number;
  cards: OverviewCard[];
  quotas: { product: string; usage: number; limit: number; pct: number; forecastPct: number }[];
}

/** The fixed order of the design when nothing is urgent, and the tie-break inside one level. */
export const CARD_ORDER: readonly CardId[] = ['quota', 'errors', 'services', 'usage', 'ai', 'desktop'];
const LEVEL_RANK: Record<OverviewLevel, number> = { error: 0, warn: 1, ok: 2, unknown: 3 };

export const needsAttention = (c: OverviewCard): boolean => c.level === 'warn' || c.level === 'error';

/** Same sort the server applies: error, warn, ok, unknown; inside a level the design order. */
export function sortCards(cards: readonly OverviewCard[]): OverviewCard[] {
  return [...cards].sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || CARD_ORDER.indexOf(a.id) - CARD_ORDER.indexOf(b.id));
}

/**
 * An auto-refresh must not erase what the visit is about: the "seen" POST resets the server's "since your last
 * visit" window, so the next answer would report no new errors. The errors card of the first load of a visit
 * therefore stays pinned; every other card (quota, services, usage, cost, apps) takes the fresh values.
 */
export function mergeRefresh(first: Overview, fresh: Overview): Overview {
  const pinned = first.cards.find((c) => c.id === 'errors');
  if (!pinned) return fresh;
  const cards = sortCards(fresh.cards.map((c) => (c.id === 'errors' ? pinned : c)));
  return { ...fresh, lastVisitAt: first.lastVisitAt, cards, attention: cards.filter(needsAttention).length };
}

/** `points` of the inline spark polyline in a 120 × 26 box; flat series draw a centred line. */
export function sparkPoints(values: readonly number[], width = 120, height = 26, pad = 3): string {
  if (values.length < 2) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = span === 0 ? height / 2 : height - pad - ((v - min) / span) * (height - 2 * pad);
      return `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`;
    })
    .join(' ');
}

/** "+12 %", "−9 %", "+3 Pkt." (unit text added by the caller for abs/pt) with a real minus sign. */
export function deltaText(d: NonNullable<OverviewCard['delta']>): string {
  const sign = d.value > 0 ? '+' : d.value < 0 ? '−' : '±';
  const n = Math.abs(d.value);
  return d.unit === 'pct' ? `${sign}${n} %` : `${sign}${n}`;
}

/** A change is good when it moves the way the card says is better; a worse one is a warning, never an error. */
export const deltaIsWorse = (d: NonNullable<OverviewCard['delta']>): boolean =>
  d.better === 'up' ? d.value < 0 : d.value > 0;

/** The PostHog project root, derived from any deep link the server sent (they all share `/project/<id>`). */
export function posthogRoot(cards: readonly OverviewCard[]): string {
  for (const c of cards) {
    for (const l of c.links) {
      const m = /^(https:\/\/[^/]+\/project\/[^/]+)/.exec(l.url);
      if (m) return m[1];
    }
  }
  return 'https://eu.posthog.com';
}

/**
 * Where the AI providers show the prepaid credit balance (#421). No provider lets the inference keys read it, so the
 * AI card links the Claude Console billing page instead of a live figure. Client-side, so it shows even while the
 * server could not reach the cost data.
 */
export const CLAUDE_BILLING_URL = 'https://platform.claude.com/settings/billing';

/** The card's outbound links: what the server sent, plus the Claude billing page on the AI card. */
export function cardLinks(card: OverviewCard): OverviewCard['links'] {
  const links = card.links ?? [];
  if (card.id !== 'ai' || links.some((l) => l.url === CLAUDE_BILLING_URL)) return links;
  return [{ labelKey: 'claudeBilling', url: CLAUDE_BILLING_URL }, ...links];
}

/** Services the server names by id; anything else renders verbatim. */
export const KNOWN_SERVICES = ['claude', 'posthog', 'supabase', 'r2', 'uex', 'rsi', 'readme'] as const;

/**
 * The services card's rows: every service the server probed, each with its state. A service that is also a top
 * finding takes that item (its note and its feedback action); a healthy or unprobed one shows its level text.
 * Without the list (an older server answer) the card keeps its top findings.
 */
export function serviceItems(card: OverviewCard, levelText: (level: OverviewLevel) => string): OverviewItem[] {
  if (card.id !== 'services' || !card.services?.length) return card.top;
  const findings = new Map(card.top.map((it) => [it.label, it]));
  return card.services.map((s) => {
    const finding = findings.get(s.service);
    if (finding) return { ...finding, level: s.level };
    return { label: s.service, level: s.level, value: s.note ?? levelText(s.level) };
  });
}

/** How long ago a finding first appeared, in the largest whole unit (minutes, hours, days). */
export interface SeenAge { unit: 'm' | 'h' | 'd'; n: number }

/**
 * The finding's age relative to the answer's own `generatedAt` (not the wall clock, so it never drifts between
 * polls). Under a minute reads as one minute; an unreadable or future time gives null and the row stays as it was.
 */
export function seenAge(firstSeen: string | undefined, now: string | number): SeenAge | null {
  if (!firstSeen) return null;
  const t = Date.parse(firstSeen);
  const ref = typeof now === 'number' ? now : Date.parse(now);
  if (!Number.isFinite(t) || !Number.isFinite(ref) || t > ref + 60_000) return null;
  const min = Math.max(1, Math.floor((ref - t) / 60_000));
  if (min < 60) return { unit: 'm', n: min };
  const h = Math.floor(min / 60);
  if (h < 24) return { unit: 'h', n: h };
  return { unit: 'd', n: Math.floor(h / 24) };
}

/** A feedback topic a finding already became — what the checked speech bubble links to. */
export interface LinkedTopic { id: string; seq: number | null }

/**
 * Match topics to findings: the seeded body opens with the finding's title as its own first line, and that line is
 * what an admin rarely rewrites. `rows` come newest first, so a title written twice links the newest topic.
 */
export function topicsByTitle(
  rows: readonly { id: string; seq?: number | null; body?: string | null }[],
  titles: readonly string[],
): ReadonlyMap<string, LinkedTopic> {
  const wanted = new Set(titles.map((t) => t.trim()).filter(Boolean));
  const out = new Map<string, LinkedTopic>();
  for (const r of rows) {
    const first = (r.body ?? '').split('\n', 1)[0].trim();
    if (wanted.has(first) && !out.has(first)) out.set(first, { id: r.id, seq: r.seq ?? null });
  }
  return out;
}

/**
 * The board key a finding's topic carries when the PostHog watcher (posthog-signal) filed it: `posthog:<issue id>`.
 * The server sends it as `ref`; an older answer without it still names the issue in its PostHog link.
 */
export function findingRef(it: Pick<OverviewItem, 'ref' | 'url'>): string | null {
  if (it.ref) return it.ref;
  const m = it.url ? /\/error_tracking\/([^/?#]+)/.exec(it.url) : null;
  return m ? `posthog:${decodeURIComponent(m[1])}` : null;
}

/**
 * Match topics to findings by their board key (#533): a watcher topic opens with its own title ("Neue Fehlergruppe: …"),
 * never the finding's, so only `external_ref` ties the two. `rows` come newest first; the newest topic wins.
 */
export function topicsByRef(
  rows: readonly { id: string; seq?: number | null; external_ref?: string | null }[],
  refs: readonly string[],
): ReadonlyMap<string, LinkedTopic> {
  const wanted = new Set(refs);
  const out = new Map<string, LinkedTopic>();
  for (const r of rows) {
    const ref = r.external_ref ?? '';
    if (wanted.has(ref) && !out.has(ref)) out.set(ref, { id: r.id, seq: r.seq ?? null });
  }
  return out;
}
