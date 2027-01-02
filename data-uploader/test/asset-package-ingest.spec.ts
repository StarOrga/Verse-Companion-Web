import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

import { uploadPackage } from '../src/main/asset-package-ingest.js';

describe('package upload', () => {
  it("commits with the manifest's exact text, so the server need not read it back", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sc-pkg-'));
    // Umlaut and odd spacing: the server hashes these bytes, a re-serialized text would not match.
    const text = '{ "schemaVersion": 1, "kind": "item",  "entity": { "className": "kühler_s01" }, "parts": {} }\n';
    await writeFile(join(dir, 'package.json'), text);
    const calls: Record<string, unknown>[] = [];
    const sha = createHash('sha256').update(text).digest('hex');
    const call = vi.fn(async (body: unknown) => {
      const b = body as Record<string, unknown>;
      calls.push(b);
      return b['action'] === 'package_sign'
        ? { ok: true, json: { uploads: [{ type: 'manifest', sha256: sha, signedUrl: '', exists: true }] } }
        : { ok: true, json: { ok: true } };
    });
    const res = await uploadPackage({ kind: 'item', dir, outRoot: dir }, { call, onLog: vi.fn(), known: new Set() });
    expect(res.ok).toBe(true);
    const commit = calls.at(-1)!;
    expect(commit['action']).toBe('package_commit');
    expect(commit['manifest']).toBe(text);
    expect(createHash('sha256').update(commit['manifest'] as string).digest('hex')).toBe(commit['manifest_sha256']);
  });
});
