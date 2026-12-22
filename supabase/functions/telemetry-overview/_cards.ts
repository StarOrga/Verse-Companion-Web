// Pure card shaping for telemetry-overview (contract §5). No I/O - runs under node --test.
import { BILLING_URL, POSTHOG_HOST, ROUTINE_LINE, type HealthRow, type Level, type QuotaRow } from '../_shared/posthog-guard.ts';

export interface TopItem {
  label: string; value?: string; badge?: 'web' | 'server' | 'desktop'; level?: Level; url?: string; feedback?: { title: string; body: string };
  /** Errors card: ISO time the finding first / last appeared in the query window (#420). Absent when unknown. */
  firstSeen?: string; lastSeen?: string;
  /**
   * Errors card: the board's `external_ref` for this finding (`posthog:<issue id>`, what posthog-signal files its
   * topics under), so the page links a watcher topic about the same error group instead of offering a second one (#533).
   */
  ref?: string;
}
/** One probed external service with its current state (services card only). */
export interface ServiceStatus { service: string; level: Level; note?: string }
export interface Card {
  id: 'quota' | 'errors' | 'services' | 'usage' | 'ai' | 'desktop';
  level: Level;
  kpi: { value: number | null; display: string; unitKey: string };
  delta?: { value: number; unit: 'pct' | 'abs' | 'pt'; better: 'up' | 'down' };
  forecast?: { display: string; pct?: number };
  spark?: number[];
  bar?: { pct: number; monthPct: number };
  top: TopItem[];
  links: { labelKey: string; url: string }[];
  feedbackCta?: { title: string; body: string };
  upgradeUrl?: string;
  boardWaiting?: number;
  calmKey?: string;
  /** Services card: every probed service, problems first — the healthy ones too, so the admin sees all of them. */
  services?: ServiceStatus[];
  /** AI card (#421): the project's own monthly AI budget (`AI_MONTHLY_BUDGET_USD`) and what is left of it. Absent without the secret. */
  budget?: AiBudget;
}
/** Spend vs the configured monthly AI budget. `over` = spent beyond it; `forecastOver` = the linear forecast passes it. */
export interface AiBudget { limitUsd: number; remainingUsd: number; limit: string; remaining: string; over: boolean; forecastOver: boolean }

const ORDER: Record<Level, number> = { error: 0, warn: 1, ok: 2, unknown: 3 };
/** error → warn → ok → unknown; stable inside a level (the design's fixed card order). */
export function sortCards(cards: Card[]): Card[] {
  return cards.map((c, i) => ({ c, i })).sort((a, b) => ORDER[a.c.level] - ORDER[b.c.level] || a.i - b.i).map((x) => x.c);
}
export const attentionCount = (cards: Card[]) => cards.filter((c) => c.level === 'warn' || c.level === 'error').length;

const worst = (levels: Level[]): Level => levels.reduce<Level>((w, l) => (ORDER[l] < ORDER[w] ? l : w), 'unknown');
const fmt = (n: number) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 }).format(Math.round(n));
const pctText = (n: number) => `${Math.round(n)} %`;

/** Prefilled „In Feedback umwandeln“ text (r2-convert): title + Markdown body with the PostHog link. */
export function feedbackPrefill(title: string, problem: string, link?: string): { title: string; body: string } {
  return { title, body: [title, '', problem, ...(link ? ['', `PostHog: ${link}`] : []), '', ROUTINE_LINE].join('\n') };
}

const PRODUCT_LABEL: Record<QuotaRow['product'], string> = { events: 'Ereignisse', exceptions: 'Fehler (Exceptions)', replay: 'Session-Replay', llm: 'KI-Ereignisse', flags: 'Feature-Flag-Abfragen' };

export function quotaLevel(q: Pick<QuotaRow, 'pct' | 'forecastPct'>): Level {
  return q.pct >= 100 ? 'error' : q.pct >= 80 || q.forecastPct > 100 ? 'warn' : 'ok';
}

export function quotaCard(quotas: QuotaRow[], reachable: boolean, now: Date): Card {
  const links = [{ labelKey: 'billing', url: BILLING_URL }];
  if (!reachable || !quotas.length) {
    return { id: 'quota', level: 'unknown', kpi: { value: null, display: '–', unitKey: 'quotaPct' }, top: [], links, upgradeUrl: BILLING_URL };
  }
  const sorted = [...quotas].sort((a, b) => Math.max(b.pct, b.forecastPct) - Math.max(a.pct, a.forecastPct));
  const lead = sorted[0];
  const level = worst(quotas.map(quotaLevel));
  const month = now.getUTCDate() / new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const top: TopItem[] = sorted.slice(0, 3).map((q) => {
    const lv = quotaLevel(q);
    return {
      label: PRODUCT_LABEL[q.product], value: `${pctText(q.pct)} · Prognose ${pctText(q.forecastPct)}`, level: lv, url: BILLING_URL,
      feedback: lv === 'ok' ? undefined : feedbackPrefill(`PostHog-Kontingent: ${PRODUCT_LABEL[q.product]} sparen`, `${PRODUCT_LABEL[q.product]} liegt bei ${pctText(q.pct)} des Freikontingents (Prognose zum Periodenende ${pctText(q.forecastPct)}). Bitte einen Sparvorschlag ausarbeiten (weniger senden statt mehr Kontingent kaufen).`, BILLING_URL),
    };
  });
  const card: Card = {
    id: 'quota', level, kpi: { value: Math.round(lead.pct), display: pctText(lead.pct), unitKey: 'quotaPct' },
    forecast: { display: pctText(lead.forecastPct), pct: Math.round(lead.forecastPct) },
    bar: { pct: Math.min(100, Math.round(lead.pct)), monthPct: Math.round(month * 100) },
    top, links, upgradeUrl: BILLING_URL, calmKey: 'quotaCalm',
  };
  if (level !== 'ok') {
    card.feedbackCta = feedbackPrefill(
      `PostHog-Kontingent: ${PRODUCT_LABEL[lead.product]} sparen`,
      `${PRODUCT_LABEL[lead.product]} liegt bei ${pctText(lead.pct)} des Freikontingents (Prognose ${pctText(lead.forecastPct)}). Bitte einen Sparvorschlag ausarbeiten.`,
      BILLING_URL,
    );
  }
  return card;
}

export interface NewIssue { id: string; name: string; count: number; source: 'web' | 'server' | 'desktop'; firstSeen?: string; lastSeen?: string }

/** A HogQL datetime cell (`2026-11-27T10:12:13.123+00:00`, or `2026-11-27 10:12:13` meaning UTC) → ISO, undefined when unreadable. */
export function hogIso(cell: unknown): string | undefined {
  if (typeof cell !== 'string' || !cell.trim()) return undefined;
  let v = cell.trim().replace(' ', 'T');
  if (!/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(v)) v += 'Z';
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
}

/** `2026-11-27 10:12 UTC` — the plain timestamp the prefilled feedback body carries. */
const utcText = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
/** A card that reads one HogQL query is only "reachable" when PostHog answered AND that query returned rows (null = it failed) — else it must show unknown, never a calm "ok". */
export function queryReachable(posthogReachable: boolean, rows: unknown[] | null | undefined): boolean {
  return posthogReachable && rows != null;
}

export function errorsCard(issues: NewIssue[], reachable: boolean, boardWaiting: number, projectUrl: string): Card {
  const links = [{ labelKey: 'errorTracking', url: `${projectUrl}/error_tracking` }];
  if (!reachable) return { id: 'errors', level: 'unknown', kpi: { value: null, display: '–', unitKey: 'newErrors' }, top: [], links, boardWaiting };
  const level: Level = issues.length >= 3 || boardWaiting >= 3 ? 'error' : issues.length > 0 || boardWaiting > 0 ? 'warn' : 'ok';
  return {
    id: 'errors', level, kpi: { value: issues.length, display: String(issues.length), unitKey: 'newErrors' },
    top: issues.slice(0, 3).map((i) => {
      const url = `${projectUrl}/error_tracking/${i.id}`;
      const seen = i.firstSeen ? ` Zuerst aufgetreten: ${utcText(i.firstSeen)}${i.lastSeen ? `, zuletzt: ${utcText(i.lastSeen)}` : ''}.` : '';
      const item: TopItem = { label: i.name, value: `${i.count}×`, badge: i.source, level: 'warn' as Level, url, ref: `posthog:${i.id}`, feedback: feedbackPrefill(`Fehler: ${i.name}`, `Neuer Fehler (${i.source}) mit ${i.count} Vorkommen seit dem letzten Besuch.${seen}`, url) };
      if (i.firstSeen) item.firstSeen = i.firstSeen;
      if (i.lastSeen) item.lastSeen = i.lastSeen;
      return item;
    }),
    links, boardWaiting, calmKey: 'errorsCalm',
  };
}

export function servicesCard(rows: HealthRow[], projectUrl: string): Card {
  const links = [{ labelKey: 'serviceHealth', url: `${projectUrl}/error_tracking` }];
  if (!rows.length) return { id: 'services', level: 'unknown', kpi: { value: null, display: '–', unitKey: 'servicesOk' }, top: [], links };
  const bad = rows.filter((r) => r.level === 'warn' || r.level === 'error').sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
  // The KPI counts the healthy ones: "7/7 ok" reads as all fine, where "0/7 gestört" read like something was wrong.
  const healthy = rows.filter((r) => r.level === 'ok').length;
  // Problems first (error, warn), then unknown, then ok; stable inside a level.
  const rank: Record<Level, number> = { error: 0, warn: 1, unknown: 2, ok: 3 };
  const services = rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank[a.r.level] - rank[b.r.level] || a.i - b.i)
    .map(({ r }) => (r.level === 'ok' || !r.note ? { service: r.service, level: r.level } : { service: r.service, level: r.level, note: r.note }));
  return {
    id: 'services', level: worst(rows.map((r) => r.level).filter((l) => l !== 'unknown')),
    kpi: { value: healthy, display: `${healthy}/${rows.length}`, unitKey: 'servicesOk' },
    top: bad.slice(0, 3).map((r) => ({
      label: r.service, value: r.note ?? (r.level === 'error' ? 'nicht erreichbar' : 'auffällig'), level: r.level, badge: 'server' as const,
      feedback: feedbackPrefill(`Dienst ${r.service}: ${r.level === 'error' ? 'ausgefallen' : 'auffällig'}`, `Der Dienst ${r.service} meldet ${r.level} (${r.note ?? 'ohne Details'}), ${r.consecutive_failures} Fehlversuche in Folge.`),
    })),
    services,
    links, calmKey: 'servicesCalm',
  };
}

export interface Mover { label: string; cur: number; prev: number }
export function usageCard(daily: number[], movers: Mover[], reachable: boolean, projectUrl: string): Card {
  const links = [{ labelKey: 'webAnalytics', url: `${projectUrl}/web` }, { labelKey: 'dashboards', url: `${projectUrl}/dashboard` }];
  if (!reachable || daily.length < 2) return { id: 'usage', level: 'unknown', kpi: { value: null, display: '–', unitKey: 'activeUsers' }, top: [], links };
  const spark = daily.slice(-7);
  const today = spark[spark.length - 1];
  const prevMean = spark.slice(0, -1).reduce((s, v) => s + v, 0) / Math.max(1, spark.length - 1);
  const deltaPct = prevMean > 0 ? ((today - prevMean) / prevMean) * 100 : 0;
  return {
    id: 'usage', level: deltaPct <= -30 ? 'warn' : 'ok', kpi: { value: today, display: fmt(today), unitKey: 'activeUsers' },
    delta: { value: Math.round(deltaPct), unit: 'pct', better: 'up' }, spark,
    top: movers.slice(0, 3).map((m) => ({ label: m.label, value: `${m.cur >= m.prev ? '+' : ''}${fmt(m.cur - m.prev)}`, badge: 'web' as const })),
    links, calmKey: 'usageCalm',
  };
}

/** `AI_MONTHLY_BUDGET_USD` → a positive number, else null (absent, empty, zero or garbage ⇒ no budget line). */
export function parseBudgetUsd(raw: string | undefined | null): number | null {
  if (raw == null) return null;
  const n = Number(String(raw).trim().replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

const usd = (n: number) => `$${n.toFixed(2)}`;

export function aiCard(i: { monthCostUsd: number; day: number; daysInMonth: number; errorRate24h: number | null; top: { fn: string; cost: number }[]; reachable: boolean; budgetUsd?: number | null }, projectUrl: string): Card {
  const links = [{ labelKey: 'llmObservability', url: `${projectUrl}/llm-observability` }];
  if (!i.reachable) return { id: 'ai', level: 'unknown', kpi: { value: null, display: '–', unitKey: 'aiCostUsd' }, top: [], links };
  const forecast = (i.monthCostUsd / Math.max(1, i.day)) * i.daysInMonth;
  const errLevel: Level = (i.errorRate24h ?? 0) >= 0.1 ? 'warn' : 'ok';
  const card: Card = {
    id: 'ai', level: errLevel,
    kpi: { value: Math.round(i.monthCostUsd * 100) / 100, display: usd(i.monthCostUsd), unitKey: 'aiCostUsd' },
    forecast: { display: usd(forecast) },
    top: i.top.slice(0, 3).map((t) => ({ label: t.fn, value: usd(t.cost), badge: 'server' as const })),
    links, calmKey: 'aiCalm',
  };
  const b = i.budgetUsd;
  if (b && b > 0) {
    const remainingUsd = Math.round((b - i.monthCostUsd) * 100) / 100;
    const over = i.monthCostUsd >= b;
    const forecastOver = forecast > b;
    card.budget = { limitUsd: b, remainingUsd, limit: usd(b), remaining: usd(Math.abs(remainingUsd)), over, forecastOver };
    card.forecast = { display: usd(forecast), pct: Math.round((forecast / b) * 100) };
    card.bar = { pct: Math.min(100, Math.round((i.monthCostUsd / b) * 100)), monthPct: Math.round((i.day / i.daysInMonth) * 100) };
    card.level = worst([errLevel, over ? 'error' : forecastOver ? 'warn' : 'ok']);
  }
  return card;
}

/** A desktop job-diagnostics report: `logLink` is a presigned 24 h URL of the stored r2:// log (null when R2 is not configured). */
export interface DiagItem { product: string; version: string; message: string; logLink: string | null }

/** `r2://<bucket>/<key>` → `<key>` (null for anything else). */
export function diagKeyOf(ref: string): string | null {
  const m = /^r2:\/\/[^/]+\/(.+)$/.exec(ref);
  return m ? m[1] : null;
}

export function desktopCard(rows: { product: string; version: string; installs: number }[], reachable: boolean, projectUrl: string, diag: DiagItem[] = []): Card {
  const links = [{ labelKey: 'desktopEvents', url: `${projectUrl}/activity/explore` }];
  if (!reachable) return { id: 'desktop', level: 'unknown', kpi: { value: null, display: '–', unitKey: 'desktopInstalls' }, top: [], links };
  const total = rows.reduce((s, r) => s + r.installs, 0);
  return {
    id: 'desktop', level: 'ok', kpi: { value: total, display: fmt(total), unitKey: 'desktopInstalls' },
    top: [
      // newest job-diagnostics reports first; the presigned log link rides in the feedback body
      ...diag.slice(0, 3).map((d) => ({
        label: `${d.product} ${d.version}: ${d.message}`, value: 'Log', badge: 'desktop' as const, level: 'warn' as Level,
        feedback: feedbackPrefill(`Desktop-Diagnose: ${d.message}`, `Job-Diagnose der Desktop-App ${d.product} ${d.version}.${d.logLink ? ` Log (24 h gültig): ${d.logLink}` : ''}`, `${projectUrl}/activity/explore`),
      })),
      ...rows.map((r) => ({ label: `${r.product} ${r.version}`, value: fmt(r.installs), badge: 'desktop' as const })),
    ].slice(0, 3),
    links, calmKey: diag.length ? undefined : 'desktopCalm',
  };
}

export const projectUrl = (id: string | number | null) => (id ? `${POSTHOG_HOST}/project/${id}` : POSTHOG_HOST);
