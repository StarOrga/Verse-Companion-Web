/**
 * Each finished language leaves the database at once (ingest-catalog op
 * `locale_stage`): when it is called, with which count, and that no answer to it
 * can stop an upload.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { uploadCatalog } from '../src/main/catalog-bridge.js';

vi.mock('electron-log', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

type Call = { op: string; body: Record<string, unknown> };
type Reply = { status: number; json: Record<string, unknown> };

let outDir: string;
let calls: Call[];
let onStage: (lang: string) => Reply;

const LANGS = { de: 1500, en: 700, fr: 3 };
const staged = () => calls.filter((c) => c.op === 'locale_stage').map((c) => ({ lang: c.body.lang, rows: c.body.rows }));
const rowsSent = () => calls.filter((c) => c.op === 'locale_strings').flatMap((c) => c.body.rows as { lang: string }[]);
const run = (hooks = {}) => uploadCatalog('jwt', outDir, () => {}, { backoffMs: () => 0, ...hooks });

beforeEach(() => {
  calls = [];
  onStage = () => ({ status: 200, json: { ok: true, staged: true } });
  outDir = mkdtempSync(join(tmpdir(), 'sc-stage-'));
  const source = { channel: 'LIVE', patch: '4.0.0', build: '1' };
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({ channel: 'LIVE', patch_version: '4.0.0', build_number: '1', entity_counts: {} }));
  for (const [dir, name] of [['manufacturers', 'AEGS'], ['ships', 'SHIP_0']] as const) {
    mkdirSync(join(outDir, dir));
    writeFileSync(join(outDir, dir, 'x.json'), JSON.stringify({ className: name, name: { en: name }, source }));
  }
  mkdirSync(join(outDir, 'localization'));
  for (const [lang, n] of Object.entries(LANGS)) {
    const table: Record<string, string | null> = { skipped: null };
    for (let i = 0; i < n; i++) table[`k${i}`] = `${lang}${i}`;
    writeFileSync(join(outDir, 'localization', `${lang}.json`), JSON.stringify(table));
  }
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    const op = String(body.op);
    calls.push({ op, body });
    const r: Reply = op === 'locale_stage'
      ? onStage(String(body.lang))
      : { status: 200, json: op === 'init' ? { ok: true, build_id: 'b-1' } : { ok: true } };
    return Promise.resolve({ ok: r.status < 400, status: r.status, json: async () => r.json });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(outDir, { recursive: true, force: true });
});

describe('uploadCatalog locale_stage', () => {
  it('stages each language once, with its row count, after its last row', async () => {
    expect((await run()).ok).toBe(true);
    expect(staged()).toEqual(Object.entries(LANGS).map(([lang, rows]) => ({ lang, rows })));
    for (const [lang, rows] of Object.entries(LANGS)) {
      const at = calls.findIndex((c) => c.op === 'locale_stage' && c.body.lang === lang);
      const before = calls.slice(0, at).filter((c) => c.op === 'locale_strings').flatMap((c) => c.body.rows as { lang: string }[]);
      expect(before.filter((r) => r.lang === lang)).toHaveLength(rows);
    }
  });

  it('an older function (unknown op) turns it off and the upload finishes', async () => {
    onStage = () => ({ status: 400, json: { error: 'invalid_body', message: "unknown op 'locale_stage'" } });
    expect((await run()).ok).toBe(true);
    expect(staged()).toHaveLength(1);
    expect(rowsSent()).toHaveLength(2203);
    expect(calls.some((c) => c.op === 'finalize')).toBe(true);
  });

  it('one failure keeps only that language back, a second one turns it off', async () => {
    onStage = (lang) => (lang === 'de' ? { status: 400, json: { error: 'x' } } : { status: 200, json: { ok: true, staged: true } });
    expect((await run()).ok).toBe(true);
    expect(staged().map((s) => s.lang)).toEqual(['de', 'en', 'fr']);

    calls = [];
    onStage = () => ({ status: 400, json: { error: 'x' } });
    expect((await run()).ok).toBe(true);
    expect(staged().map((s) => s.lang)).toEqual(['de', 'en']);
    expect(rowsSent()).toHaveLength(2203);
  });

  it('a resumed run states the full count of the language it was cut off in', async () => {
    const sentFor = (phase: string) => (phase === 'codex_locale_strings' ? 1000 : 0);
    expect((await run({ buildId: 'b-1', sentFor })).ok).toBe(true);
    expect(rowsSent()).toHaveLength(1203);
    expect(staged()[0]).toEqual({ lang: 'de', rows: 1500 });
  });
});
