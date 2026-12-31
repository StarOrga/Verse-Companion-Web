/**
 * The context a feedback carries ("Feedback am Ort", migration 20261129010000): where the author was, on
 * what kind of device, in which build, and which element the topic hangs on. Stored as own columns of
 * `admin_feedback` (route / view / device / app_version / spot), no longer as a trailer in the body text.
 *
 * Everything here is pure; {@link captureFeedbackContext} is the one function that reads the browser.
 * Nothing in it is personal data: the route keeps its query string (it is part of "where"), but the
 * caller must hand over the router URL, never an absolute URL with host or fragment.
 */
import { readAppRelease } from '../core/analytics.service';
import type { BetaArea } from '../core/analytics.service';
import { BETA_AREAS } from '../core/beta.service';
import { PHONE_QUERY } from '../core/viewport-mode';

/** Column limits mirrored from `admin_feedback_context_check`; longer values are cut, never rejected. */
export const FEEDBACK_CONTEXT_LIMITS = {
  route: 2000,
  view: 120,
  appVersion: 80,
  selector: 400,
  label: 160,
} as const;

/** A box in CSS pixels. */
export interface FeedbackRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The element a topic is pinned to (`admin_feedback.spot`, `feedback_drafts.spot`). */
export interface FeedbackSpot {
  /** A stable CSS selector for the element (best effort; may stop matching after a release). */
  selector: string;
  /** What a human sees: the element's text or aria-label, short. */
  label: string;
  /**
   * The element's box in the author's VIEWPORT at report time (getBoundingClientRect), CSS px:
   * `rect.y < 0` means the author had scrolled past the element's top. The review capture
   * (scripts/routine-review-capture.mjs) scrolls the element back to this offset (#464).
   */
  rect: FeedbackRect;
  /** The viewport the rect was measured in. */
  viewport: { w: number; h: number };
  /** How far the page was scrolled at report time (px), absent at its top: the way back to a spot whose element is gone (#554). */
  scroll?: number;
  /** The author's β switches at report time, so the review capture shows the same view (#464). */
  beta?: FeedbackBeta;
  /**
   * The modes of the page when the spot was picked ({@link FeedbackContext.view}). Carried by the open bubble and its
   * draft only, so a text sent from another page keeps its own; the stored topic has it in the `view` column.
   */
  view?: string;
}

/** The β switches as they stood for the author. */
export type FeedbackBeta = Partial<Record<BetaArea, boolean>>;

/** `admin_feedback.device`. */
export interface FeedbackDevice {
  browser: string;
  viewport: { w: number; h: number };
  isPhone: boolean;
  /** Every β switch, so a topic without a spot says as well whether the old or the new view is meant (#552). */
  beta?: FeedbackBeta;
}

/** The full context of one feedback, one-to-one with the `admin_feedback` columns. */
export interface FeedbackContext {
  route: string;
  /** The modes the page was in: `hq=chart · storage=deck`, `holo` / `classic` on a Codex ship page, null without any. */
  view: string | null;
  device: FeedbackDevice;
  /** `<version>+<commit>`, `<version>` without a commit, `dev` on a local build. */
  appVersion: string;
  spot: FeedbackSpot | null;
}

/** The snake_case columns an insert into `admin_feedback` takes. */
export interface FeedbackContextColumns {
  route: string;
  view: string | null;
  device: FeedbackDevice;
  app_version: string;
  spot: FeedbackSpot | null;
}

/** Raw inputs of {@link buildFeedbackContext}; the browser reads happen in {@link captureFeedbackContext}. */
export interface FeedbackContextInput {
  /** Router URL: path + query, e.g. `/codex/ships?q=c8` (a leading origin / fragment is stripped). */
  url: string;
  view?: string | null;
  userAgent?: string;
  viewport: { w: number; h: number };
  isPhone: boolean;
  /** The release meta, `v0.302.4` or `dev`. */
  release?: string;
  /** The commit meta, short sha or empty. */
  commit?: string | null;
  spot?: FeedbackSpot | null;
  beta?: FeedbackBeta | null;
}

/** Cut a string to `max` characters. */
function clip(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

/** Path + query of a URL or router link, without origin and fragment; `/` for an empty input. */
export function routeOf(url: string): string {
  let path = (url ?? '').trim();
  path = path.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '');
  const hash = path.indexOf('#');
  if (hash >= 0) path = path.slice(0, hash);
  if (!path.startsWith('/')) path = `/${path}`;
  return clip(path, FEEDBACK_CONTEXT_LIMITS.route);
}

/**
 * A coarse browser name + major version from a user agent: `Chrome 131`, `Firefox 133`, `Safari 18`,
 * `Edge 131`, `Unknown`. Order matters: Edge and Opera also say Chrome, Chrome also says Safari.
 */
export function browserOf(userAgent: string | undefined): string {
  const ua = userAgent ?? '';
  const table: readonly [string, RegExp][] = [
    ['Edge', /\b(?:Edg|EdgA|EdgiOS)\/(\d+)/],
    ['Opera', /\b(?:OPR|OPiOS)\/(\d+)/],
    ['Firefox', /\b(?:Firefox|FxiOS)\/(\d+)/],
    ['Chrome', /\b(?:Chrome|CriOS)\/(\d+)/],
    ['Safari', /\bVersion\/(\d+)[\s\S]*\bSafari\//],
  ];
  for (const [name, re] of table) {
    const m = re.exec(ua);
    if (m) return `${name} ${m[1]}`;
  }
  return 'Unknown';
}

/** `0.302.4+7226987` / `0.302.4` / `dev`: the release meta without its `v`, plus the commit when known. */
export function appVersionOf(release: string | undefined, commit: string | null | undefined): string {
  const version = (release ?? '').trim().replace(/^v/, '') || 'dev';
  const sha = (commit ?? '').trim();
  const out = version !== 'dev' && /^[0-9a-f]{7,40}$/i.test(sha) ? `${version}+${sha.slice(0, 7)}` : version;
  return clip(out, FEEDBACK_CONTEXT_LIMITS.appVersion);
}

/** The known switches with a real boolean, or nothing: a draft's spot is client data. */
export function normalizeBeta(beta: unknown): { beta?: FeedbackBeta } {
  if (!beta || typeof beta !== 'object') return {};
  const out: FeedbackBeta = {};
  for (const area of BETA_AREAS) {
    const on = (beta as Record<string, unknown>)[area];
    if (typeof on === 'boolean') out[area] = on;
  }
  return Object.keys(out).length ? { beta: out } : {};
}

/** Normalise a spot to the stored limits (selector / label cut, numbers rounded and finite). */
export function normalizeSpot(spot: FeedbackSpot | null | undefined): FeedbackSpot | null {
  if (!spot || typeof spot.selector !== 'string' || !spot.selector) return null;
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0);
  return {
    selector: clip(spot.selector, FEEDBACK_CONTEXT_LIMITS.selector),
    label: clip((spot.label ?? '').replace(/\s+/g, ' ').trim(), FEEDBACK_CONTEXT_LIMITS.label),
    rect: { x: n(spot.rect?.x), y: n(spot.rect?.y), w: n(spot.rect?.w), h: n(spot.rect?.h) },
    viewport: { w: n(spot.viewport?.w), h: n(spot.viewport?.h) },
    ...(n(spot.scroll) > 0 ? { scroll: n(spot.scroll) } : {}),
    ...normalizeBeta(spot.beta),
  };
}

/** The context from plain inputs (pure; this is what the unit tests pin). */
export function buildFeedbackContext(input: FeedbackContextInput): FeedbackContext {
  const view = (input.view ?? '').trim();
  return {
    route: routeOf(input.url),
    view: view ? clip(view, FEEDBACK_CONTEXT_LIMITS.view) : null,
    device: {
      browser: browserOf(input.userAgent),
      viewport: { w: Math.round(input.viewport.w), h: Math.round(input.viewport.h) },
      isPhone: input.isPhone,
      ...normalizeBeta(input.beta),
    },
    appVersion: appVersionOf(input.release, input.commit),
    spot: normalizeSpot(input.spot),
  };
}

/** The `admin_feedback` insert columns for a context. */
export function contextColumns(ctx: FeedbackContext): FeedbackContextColumns {
  return { route: ctx.route, view: ctx.view, device: ctx.device, app_version: ctx.appVersion, spot: ctx.spot };
}

/**
 * Reads the live browser: router URL, viewport, user agent, the `app-version` / `app-commit` metas and the
 * phone breakpoint. `url` is passed in (the router's `urlAfterRedirects`) because `location` would also
 * carry origin and fragment.
 */
export function captureFeedbackContext(
  url: string,
  extra: { view?: string | null; spot?: FeedbackSpot | null; beta?: FeedbackBeta | null } = {},
  win: Window | undefined = typeof window !== 'undefined' ? window : undefined,
): FeedbackContext {
  const doc = win?.document;
  return buildFeedbackContext({
    url,
    view: extra.view,
    spot: extra.spot,
    beta: extra.beta,
    userAgent: win?.navigator?.userAgent,
    viewport: { w: win?.innerWidth ?? 0, h: win?.innerHeight ?? 0 },
    isPhone: !!win?.matchMedia?.(PHONE_QUERY).matches,
    release: readAppRelease(doc),
    commit: doc?.querySelector('meta[name="app-commit"]')?.getAttribute('content'),
  });
}
