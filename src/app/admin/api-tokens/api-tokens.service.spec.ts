import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { fakeSupabase } from '../../testing/fake-supabase';
import { ApiTokensService } from './api-tokens.service';

describe('ApiTokensService', () => {
  const base = `${environment.supabase.url}/functions/v1/api/v1/tokens`;
  let fetchSpy: Mock;

  function setup(
    session: { access_token: string; user: { id: string } } | null = {
      access_token: 'jwt-1',
      user: { id: 'u1' },
    },
  ): ApiTokensService {
    const fake = fakeSupabase({ session });
    TestBed.configureTestingModule({ providers: [fake.provider] });
    return TestBed.inject(ApiTokensService);
  }

  function reply(status: number, body: unknown): void {
    fetchSpy.mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      json: () => (body === undefined ? Promise.reject(new Error('no body')) : Promise.resolve(body)),
    } as unknown as Response);
  }

  beforeEach(() => {
    fetchSpy = vi.spyOn(window, 'fetch').mockReturnValue(undefined as never);
  });

  it('list GETs the tokens route with the session bearer and unwraps data', async () => {
    reply(200, { data: [{ id: 't1' }] });
    const rows = await setup().list();
    expect(rows).toEqual([{ id: 't1' }] as never);
    const [url, init] = vi.mocked(fetchSpy).mock.lastCall! as [string, RequestInit];
    expect(url).toBe(base);
    expect(init.method).toBe('GET');
    expect(init.headers).toEqual(expect.objectContaining({ Authorization: 'Bearer jwt-1' }));
  });

  it('list answers an empty array when the body has no data', async () => {
    reply(200, {});
    expect(await setup().list()).toEqual([]);
  });

  it('omits the Authorization header without a session', async () => {
    reply(200, { data: [] });
    await setup(null).list();
    const init = vi.mocked(fetchSpy).mock.lastCall![1] as RequestInit;
    expect(Object.keys(init.headers as object)).not.toContain('Authorization');
  });

  it('create POSTs name and scopes and returns the created token', async () => {
    const created = {
      plaintext: 'scc_abc',
      token: { id: 't2', created_at: '2026-12-27T00:00:00Z', expires_at: '2027-03-27T00:00:00Z' },
    };
    reply(201, { data: created });
    const out = await setup().create('CI', ['news:read']);
    expect(out).toEqual(created as never);
    const [url, init] = vi.mocked(fetchSpy).mock.lastCall! as [string, RequestInit];
    expect(url).toBe(base);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ name: 'CI', scopes: ['news:read'] });
    expect(init.headers).toEqual(expect.objectContaining({ Authorization: 'Bearer jwt-1' }));
  });

  it('create sends the chosen lifetime, null for no expiry', async () => {
    reply(201, { data: { plaintext: 'scc_abc', token: { id: 't3' } } });
    await setup().create('CI', ['patch:read'], null);
    const init = fetchSpy.mock.lastCall![1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({ name: 'CI', scopes: ['patch:read'], expires_in_days: null });
  });

  /** POST answers `token`, DELETE answers `revokeStatus` — an `api` function that ignores the lifetime. */
  function createAgainst(token: object, revokeStatus = 200): void {
    fetchSpy.mockImplementation((_url: string, init: RequestInit) => {
      const post = init.method === 'POST';
      const status = post ? 201 : revokeStatus;
      const body = post ? { data: { plaintext: 'scc_abc', token } } : { ok: true };
      return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) } as unknown as Response);
    });
  }
  const T = { id: 't4', created_at: '2026-12-27T00:00:00Z' };

  it.each([
    ['no expires_at at all', T],
    ['a null expires_at', { ...T, expires_at: null }],
    ['another lifetime', { ...T, expires_at: '2027-03-27T00:00:00Z' }],
  ])('create revokes a token that came back with %s instead of 30 days', async (_what, token) => {
    createAgainst(token);
    const err = await setup()
      .create('CI', ['news:read'], 30)
      .catch((e) => e);
    expect(err.code).toBe('expiry_not_applied');
    const [url, init] = fetchSpy.mock.lastCall! as [string, RequestInit];
    expect(url).toBe(`${base}/t4`);
    expect(init.method).toBe('DELETE');
  });

  it('create says so when the token without expiry could not be revoked', async () => {
    createAgainst(T, 500);
    const err = await setup()
      .create('CI', ['news:read'], 30)
      .catch((e) => e);
    expect(err.code).toBe('expiry_not_applied_active');
  });

  it('create accepts the lifetime it asked for', async () => {
    createAgainst({ ...T, expires_at: '2027-01-26T00:00:00Z' });
    const out = await setup().create('CI', ['news:read'], 30);
    expect(out.token.id).toBe('t4');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('revoke DELETEs the token id route', async () => {
    reply(204, undefined);
    await setup().revoke('t9');
    const [url, init] = vi.mocked(fetchSpy).mock.lastCall! as [string, RequestInit];
    expect(url).toBe(`${base}/t9`);
    expect(init.method).toBe('DELETE');
    expect(init.headers).toEqual(expect.objectContaining({ Authorization: 'Bearer jwt-1' }));
  });

  it('throws the envelope code with the HTTP status', async () => {
    reply(403, { error: { code: 'forbidden', message: 'Nope' } });
    const err = await setup()
      .list()
      .catch((e) => e);
    expect(err.message).toBe('forbidden');
    expect(err.code).toBe('forbidden');
    expect(err.status).toBe(403);
  });

  it('falls back to <route>_failed when the error body is missing', async () => {
    const svc = setup();
    reply(500, undefined);
    const list = await svc.list().catch((e) => e);
    expect(list.message).toBe('list_failed');
    expect(list.status).toBe(500);
    expect(list.code).toBeUndefined();

    const create = await svc.create('x', []).catch((e) => e);
    expect(create.message).toBe('create_failed');

    const revoke = await svc.revoke('t1').catch((e) => e);
    expect(revoke.message).toBe('revoke_failed');
    expect(revoke.status).toBe(500);
  });
});
