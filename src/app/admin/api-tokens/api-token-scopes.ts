/**
 * What an API token may do, as the create dialog offers it (admin feedback #506).
 *
 * Mirrors supabase/functions/api/_scopes.ts — READ_SCOPES, EXPIRY_DAYS and
 * DEFAULT_EXPIRY_DAYS must match (supabase/functions/api/scopes.test.ts reads
 * this file and fails on drift). Only scopes the API really serves appear here:
 * no hangar or loadout scope until a route serves that data, and no third-party
 * data (UEX prices and the like) at all — the docs point to those APIs instead.
 */

/** Scopes a new token may be created with — one per read route. */
export const API_TOKEN_SCOPES = [
  'ships:read',
  'components:read',
  'keybinds:read',
  'patch:read',
  'news:read',
] as const;
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

export interface ApiScopeCategory {
  readonly id: 'game' | 'verse';
  readonly scopes: readonly ApiTokenScope[];
}

/** Scopes grouped by the kind of data they open. Labels: `admin.tokens.category.<id>.*`. */
export const API_SCOPE_CATEGORIES: readonly ApiScopeCategory[] = [
  { id: 'game', scopes: ['ships:read', 'components:read', 'keybinds:read'] },
  { id: 'verse', scopes: ['patch:read', 'news:read'] },
];

export interface ApiTokenTemplate {
  readonly id: 'codex' | 'patchWatch' | 'readAll';
  /** Stem of the name filled in when the name field is still empty (`templateTokenName`). */
  readonly name: string;
  readonly scopes: readonly ApiTokenScope[];
  readonly expiryDays: ApiTokenExpiry;
}

/**
 * Prefills for the common jobs. Each one is the narrowest set for its job;
 * "read all" lists today's scopes one by one instead of the `*:read` wildcard,
 * so a route added later never widens an existing token.
 */
export const API_TOKEN_TEMPLATES: readonly ApiTokenTemplate[] = [
  { id: 'codex', name: 'codex-reader', scopes: ['ships:read', 'components:read', 'keybinds:read'], expiryDays: 90 },
  { id: 'patchWatch', name: 'patch-watcher', scopes: ['patch:read', 'news:read'], expiryDays: 90 },
  { id: 'readAll', name: 'read-all', scopes: [...API_TOKEN_SCOPES], expiryDays: 30 },
];

/**
 * Default name for a token made from a template: stem, local date and a short
 * random suffix, e.g. `codex-reader-2026-12-27-k3f9`. A name is unique per owner
 * for good — a revoked token keeps it, and the list no longer shows that one —
 * so a fixed name would be refused from the second use on.
 */
export function templateTokenName(tpl: ApiTokenTemplate, now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => (b % 36).toString(36)).join('');
  return `${tpl.name}-${day}-${suffix}`;
}

/** Lifetimes in days; `null` = no expiry (explicit choice, never the default). */
export const API_TOKEN_EXPIRY_DAYS = [7, 30, 90, 365] as const;
export type ApiTokenExpiry = (typeof API_TOKEN_EXPIRY_DAYS)[number] | null;
export const API_TOKEN_DEFAULT_EXPIRY_DAYS: ApiTokenExpiry = 90;

/** The template whose scope set equals `scopes` exactly, else null ("custom"). */
export function matchingTemplate(scopes: readonly string[]): ApiTokenTemplate | null {
  const set = new Set(scopes);
  return (
    API_TOKEN_TEMPLATES.find((t) => t.scopes.length === set.size && t.scopes.every((s) => set.has(s))) ??
    null
  );
}

/** True when the token has expired (`expires_at` in the past). */
export function isTokenExpired(expiresAt: string | null | undefined, now = Date.now()): boolean {
  if (!expiresAt) return false;
  const t = Date.parse(expiresAt);
  return !Number.isFinite(t) || t <= now;
}

/**
 * True when a created token carries the lifetime that was asked for. An `api`
 * function from before #506 ignores `expires_in_days` and answers a token
 * without expiry; measured against the token's own `created_at`, so the
 * device clock plays no part.
 */
export function hasRequestedExpiry(
  token: { readonly created_at: string; readonly expires_at?: string | null },
  expiryDays: ApiTokenExpiry,
): boolean {
  if (expiryDays === null) return !token.expires_at;
  if (!token.expires_at) return false;
  const days = (Date.parse(token.expires_at) - Date.parse(token.created_at)) / 86_400_000;
  return Math.abs(days - expiryDays) < 0.5;
}
