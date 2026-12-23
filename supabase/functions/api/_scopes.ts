// The scope catalogue of the public /v1 API — one place for what a token may do.
//
// A scope is resource-level and read-only (`<resource>:read`). Every read route
// in index.ts names exactly one of them; a token carries the ones it was
// granted at creation and can never gain more (there is no update route).
//
// The admin UI mirrors this list in src/app/admin/api-tokens/api-token-scopes.ts
// (scopes.test.ts fails when the two drift apart).
//
// Only our own data is served. Third-party data (UEX commodity prices, the
// community wiki, FleetYards, …) is never re-exposed here — the docs point to
// those APIs instead.

/** Scopes a new token may be created with — one per read route. */
export const READ_SCOPES = [
  'ships:read',
  'components:read',
  'keybinds:read',
  'patch:read',
  'news:read',
] as const;
export type ReadScope = (typeof READ_SCOPES)[number];

/**
 * Wildcard still honoured on tokens that carry it (created before #506), but
 * no longer issued: it silently widens to every read route added later, which
 * is the opposite of least privilege. "Read everything" now means the explicit
 * list of today's read scopes.
 */
export const LEGACY_WILDCARD = '*:read';

/** Accepted on POST /v1/tokens. `*:read` and the never-used `admin:tokens` are not. */
export const ISSUABLE_SCOPES: ReadonlySet<string> = new Set<string>(READ_SCOPES);

/** Lifetimes a token may be created with, in days. `null` = no expiry (explicit opt-in). */
export const EXPIRY_DAYS = [7, 30, 90, 365] as const;
/** Applied when the request names no lifetime at all. */
export const DEFAULT_EXPIRY_DAYS = 90;

export type ExpiryChoice =
  | { ok: true; expiresAt: string | null }
  | { ok: false };

/**
 * Turn the request's `expires_in_days` into an absolute timestamp.
 *   - field absent      -> DEFAULT_EXPIRY_DAYS
 *   - `null`            -> no expiry
 *   - one of EXPIRY_DAYS -> now + n days
 *   - anything else     -> rejected
 */
export function resolveExpiry(body: Record<string, unknown>, now = Date.now()): ExpiryChoice {
  if (!('expires_in_days' in body) || body.expires_in_days === undefined) {
    return { ok: true, expiresAt: new Date(now + DEFAULT_EXPIRY_DAYS * 86_400_000).toISOString() };
  }
  const v = body.expires_in_days;
  if (v === null) return { ok: true, expiresAt: null };
  if (typeof v === 'number' && (EXPIRY_DAYS as readonly number[]).includes(v)) {
    return { ok: true, expiresAt: new Date(now + v * 86_400_000).toISOString() };
  }
  return { ok: false };
}

/**
 * True once a token's expiry lies in the past. A token without expiry never
 * expires; an unreadable timestamp counts as expired (fail closed).
 */
export function isExpired(expiresAt: string | null | undefined, now = Date.now()): boolean {
  if (!expiresAt) return false;
  const t = Date.parse(expiresAt);
  return !Number.isFinite(t) || t <= now;
}
