import { TestBed } from '@angular/core/testing';
import { SupabaseClientProvider } from '../core/supabase.client';
import type { AppLanguage } from '../core/locale/locale.types';
import { CodexLocaleShards, LOCALE_SHARD_FETCH } from './codex-locale-shards';
import { DescriptionTranslations, overlayLookupKey } from './description-translations';

const EN = 'Manufacturer: Aegis Dynamics\\nFocus: Frigate\\n\\nLarger than a bomber.';
const KEY = '@vehicle_DescAEGS_Idris_M';
const SRC = { en: EN, de: KEY, key: KEY };

async function sha(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

describe('DescriptionTranslations', () => {
  /** `entries` null = nothing published (404); `game` = the build's own strings of the language. */
  function setup(opts: { token?: string | null; entries?: Record<string, unknown> | null; game?: Record<string, string> | null }) {
    const calls: string[] = [];
    const asked: string[] = [];
    const token = opts.token === undefined ? 'jwt' : opts.token;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SupabaseClientProvider,
          useValue: {
            client: {
              supabaseUrl: 'https://x.supabase.co',
              auth: { getSession: () => Promise.resolve({ data: { session: token ? { access_token: token } : null } }) },
            },
          },
        },
        {
          provide: LOCALE_SHARD_FETCH,
          useValue: (input: RequestInfo | URL) => {
            calls.push(String(input));
            return Promise.resolve(opts.entries
              ? new Response(JSON.stringify({ entries: opts.entries }), { status: 200 })
              : new Response('{"error":"not_published"}', { status: 404 }));
          },
        },
        {
          provide: CodexLocaleShards,
          useValue: {
            resolve: (build: string, lang: string, keys: string[]) => {
              asked.push(`${build}/${lang}/${keys.join(',')}`);
              return Promise.resolve(opts.game ? new Map(Object.entries(opts.game)) : null);
            },
          },
        },
      ],
    });
    return { svc: TestBed.inject(DescriptionTranslations), calls, asked };
  }

  /** Reads until every answer the text waits for has arrived. */
  async function read(svc: DescriptionTranslations, lang: AppLanguage, src = SRC): Promise<string | null> {
    for (let i = 0; i < 12; i++) {
      svc.text(lang, 'b1', src);
      await new Promise((r) => setTimeout(r, 2));
    }
    return svc.text(lang, 'b1', src);
  }

  it('shows our German where the game has none, and loads the slice once', async () => {
    const { svc, calls, asked } = setup({ entries: { vehicle_descaegs_idris_m: { h: await sha(EN), t: 'Fregatte' } } });
    expect(svc.text('de', 'b1', SRC)).toBeNull();
    expect(await read(svc, 'de')).toBe('Fregatte');
    expect(calls).toEqual(['https://x.supabase.co/functions/v1/translation-overlay?lang=de&ns=descriptions']);
    expect(asked).toEqual([]);
  });

  it('leaves the game\'s own German and English readers alone, without a request', async () => {
    const { svc, calls } = setup({ entries: {} });
    expect(await read(svc, 'de', { ...SRC, de: 'Hersteller: Aegis' })).toBeNull();
    expect(await read(svc, 'en')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('never shows a translation of an older English text', async () => {
    const { svc } = setup({ entries: { vehicle_descaegs_idris_m: { h: await sha('Older text'), t: 'Veraltet' } } });
    expect(await read(svc, 'de')).toBeNull();
  });

  it('another language: the game\'s own string wins over our translation', async () => {
    const entries = { vehicle_descaegs_idris_m: { h: await sha(EN), t: 'Nostra' } };
    const { svc, asked } = setup({ entries, game: { vehicle_DescAEGS_Idris_M: 'Del gioco' } });
    expect(await read(svc, 'it')).toBe('Del gioco');
    expect(asked).toEqual(['b1/it/vehicle_DescAEGS_Idris_M']);
  });

  it('another language: a marker, an English copy or no table falls through to our translation', async () => {
    const entries = { vehicle_descaegs_idris_m: { h: await sha(EN), t: 'Nostra' } };
    for (const game of [{ vehicle_DescAEGS_Idris_M: '! it TRANSLATION NOT FOUND !' }, { vehicle_DescAEGS_Idris_M: EN }, null]) {
      TestBed.resetTestingModule();
      expect(await read(setup({ entries, game }).svc, 'it')).toBe('Nostra');
    }
  });

  it('signed out or nothing published keeps the payload text', async () => {
    const out = setup({ token: null, entries: { vehicle_descaegs_idris_m: { h: await sha(EN), t: 'Fregatte' } } });
    expect(await read(out.svc, 'de')).toBeNull();
    expect(out.calls).toEqual([]);
    TestBed.resetTestingModule();
    expect(await read(setup({ entries: null }).svc, 'de')).toBeNull();
  });

  it('overlayLookupKey drops the @ and the ,P suffix and lower-cases', () => {
    expect(overlayLookupKey('@vehicle_DescAEGS_Idris_M')).toBe('vehicle_descaegs_idris_m');
    expect(overlayLookupKey('vehicle_DescRSI_Zeus_ES_Collector_Indust,P')).toBe('vehicle_descrsi_zeus_es_collector_indust');
  });
});
