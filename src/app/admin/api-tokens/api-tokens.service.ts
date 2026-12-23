import { Injectable, inject } from '@angular/core';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { deadlineSignal } from '../../core/deadline';

import type { ApiTokenExpiry, ApiTokenScope } from './api-token-scopes';

/** The scope catalogue lives in api-token-scopes.ts; re-exported for older imports. */
export { API_TOKEN_SCOPES, type ApiTokenScope } from './api-token-scopes';

export interface ApiTokenRow {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  /** Null = no expiry. Absent on rows read before the expiry migration. */
  expires_at?: string | null;
  revoked_at: string | null;
}

export interface CreatedToken {
  plaintext: string;
  token: ApiTokenRow;
}

/**
 * The `api` function's error envelope as a thrown Error the translator can
 * read: the stable `code` (never the prose `message`) plus the HTTP status, so
 * `describeError` maps 401/403/429/5xx to the matching `errors.*` sentence.
 */
function apiError(
  body: { error?: { code?: string } } | null,
  status: number,
  fallback: string,
): Error & { status: number; code?: string } {
  const code = body?.error?.code;
  return Object.assign(new Error(code ?? fallback), { status, code });
}

@Injectable({ providedIn: 'root' })
export class ApiTokensService {
  private readonly sb = inject(SupabaseClientProvider);

  /**
   * Build the absolute URL of the `api` Edge Function. We bypass the standard
   * `client.functions.invoke()` helper because that helper always POSTs with a
   * JSON body and doesn't natively support method-per-route in the way our
   * router expects. Direct fetch keeps the contract explicit (GET, POST, DELETE
   * with :id in the path) and lets the auth.interceptor inject the session JWT
   * the same way it does for other function calls.
   */
  private apiUrl(suffix = ''): string {
    const base = (this.sb.client as unknown as { supabaseUrl: string }).supabaseUrl;
    return `${base}/functions/v1/api${suffix}`;
  }

  private async authHeaders(): Promise<Record<string, string>> {
    const { data } = await this.sb.client.auth.getSession();
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (data.session?.access_token) {
      headers['Authorization'] = `Bearer ${data.session.access_token}`;
    }
    return headers;
  }

  async list(): Promise<ApiTokenRow[]> {
    const res = await fetch(this.apiUrl('/v1/tokens'), {
      method: 'GET',
      headers: await this.authHeaders(),
      // A read: ends after 20 s instead of leaving the list on "loading".
      // create/revoke are writes and get no deadline.
      signal: deadlineSignal(),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw apiError(body, res.status, 'list_failed');
    return (body?.data ?? []) as ApiTokenRow[];
  }

  /** `expiryDays` null = no expiry; omitted = the server default (90 days). */
  async create(name: string, scopes: readonly ApiTokenScope[], expiryDays?: ApiTokenExpiry): Promise<CreatedToken> {
    const payload: Record<string, unknown> = { name, scopes };
    if (expiryDays !== undefined) payload['expires_in_days'] = expiryDays;
    const res = await fetch(this.apiUrl('/v1/tokens'), {
      method: 'POST',
      headers: await this.authHeaders(),
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw apiError(body, res.status, 'create_failed');
    return body.data as CreatedToken;
  }

  async revoke(id: string): Promise<void> {
    const res = await fetch(this.apiUrl(`/v1/tokens/${id}`), {
      method: 'DELETE',
      headers: await this.authHeaders(),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw apiError(body, res.status, 'revoke_failed');
    }
  }
}
