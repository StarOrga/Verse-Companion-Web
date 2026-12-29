#!/usr/bin/env node
// Registers a freshly built + mirrored desktop build in Supabase from CI:
//   1. inserts a `desktop_releases` row (immutable catalog entry) carrying the
//      release token the CI baked into the binary,
//   2. points the ALPHA ring of that product at it (`desktop_channels`).
// Promotion to beta/stable is NOT done here — it stays the deliberate separate
// step (/admin/desktop-releases, promote_desktop_channel / promote_starscape_channel).
//
// Replaces the old "print SQL + 7-day token artefact + paste" hand-off: the
// token never leaves the runner, so there is nothing left to lose or copy.
//
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… SC_RELEASE_TOKEN=<uuid> \
//   node scripts/register-desktop-release.mjs --product uploader|starscape \
//       --version 1.2.3 --platforms platforms.json [--notes "text"] [--state state.json]
//
// --state writes {product, version, releaseId, previousAlphaReleaseId} after a
// successful register. When a later verification step fails, the workflow runs
//   node scripts/register-desktop-release.mjs --rollback state.json
// which restores the previous alpha pointer and deletes the just-created row,
// so a re-run of the same version can register again (the token is regenerated
// per run, so "same version + token" cannot be replayed).
//
// Refuses to overwrite: when (product, version) already has a row it fails —
// the same "one build per version" rule as the mirror guard (a second build
// carries a different token and would strand installs of the first).

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PRODUCTS = new Set(['uploader', 'starscape']);

function makeCall({ baseUrl, serviceKey, fetchImpl }) {
  const rest = `${baseUrl.replace(/\/+$/, '')}/rest/v1`;
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' };
  return async (path, init = {}) => {
    const res = await fetchImpl(`${rest}/${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
    const text = await res.text();
    if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path.split('?')[0]} -> ${res.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
}

/** Undo a register: restore the previous alpha pointer (or drop it), then delete the row. Idempotent. */
export async function rollbackRelease({ baseUrl, serviceKey, product, releaseId, previousAlphaReleaseId = null, fetchImpl = fetch }) {
  if (!PRODUCTS.has(product)) throw new Error(`unknown product '${product}'`);
  if (!releaseId) throw new Error('releaseId required');
  const call = makeCall({ baseUrl, serviceKey, fetchImpl });
  const enc = encodeURIComponent;
  const [ptr] = await call(`desktop_channels?product=eq.${enc(product)}&channel=eq.alpha&select=release_id`);
  if (ptr?.release_id === releaseId) {
    const target = `desktop_channels?product=eq.${enc(product)}&channel=eq.alpha`;
    if (previousAlphaReleaseId) {
      await call(target, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ release_id: previousAlphaReleaseId, updated_at: new Date().toISOString() }),
      });
    } else {
      await call(target, { method: 'DELETE' });
    }
  }
  await call(`desktop_releases?id=eq.${enc(releaseId)}&product=eq.${enc(product)}`, { method: 'DELETE' });
}

export async function registerRelease({ baseUrl, serviceKey, product, version, token, platforms, notes, fetchImpl = fetch, onRegistered }) {
  if (!PRODUCTS.has(product)) throw new Error(`unknown product '${product}'`);
  if (!/^\d+\.\d+\.\d+([-.][0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`invalid version '${version}'`);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) throw new Error('release token is not a UUID');
  if (!platforms || typeof platforms !== 'object' || Object.keys(platforms).length === 0) throw new Error('platforms must be a non-empty object');

  const call = makeCall({ baseUrl, serviceKey, fetchImpl });
  const enc = encodeURIComponent;

  const existing = await call(`desktop_releases?product=eq.${enc(product)}&version=eq.${enc(version)}&select=id`);
  if (existing.length) {
    throw new Error(`${product} ${version} is already registered (id ${existing[0].id}) - bump the version, do not overwrite`);
  }

  const [prev] = await call(`desktop_channels?product=eq.${enc(product)}&channel=eq.alpha&select=release_id`);
  const previousAlphaReleaseId = prev?.release_id ?? null;

  const [row] = await call('desktop_releases?select=id', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ product, version, release_token: token, platforms, notes: notes ?? `${product} ${version}` }),
  });
  if (!row?.id) throw new Error('insert returned no id');

  try {
    await call('desktop_channels?on_conflict=product,channel', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ product, channel: 'alpha', release_id: row.id, updated_at: new Date().toISOString() }),
    });
    const [ptr] = await call(`desktop_channels?product=eq.${enc(product)}&channel=eq.alpha&select=release_id`);
    if (ptr?.release_id !== row.id) throw new Error('alpha pointer read-back does not match the new row');
  } catch (err) {
    // The caller gets no state file for its own rollback, so undo here: a pointer that did land goes back,
    // and the row goes, or a re-run is refused as "already registered".
    try {
      await rollbackRelease({ baseUrl, serviceKey, product, releaseId: row.id, previousAlphaReleaseId, fetchImpl });
    } catch (undo) {
      throw new Error(`${err.message}; the rollback failed too (${undo.message}), row ${row.id} is left behind`, { cause: err });
    }
    throw err;
  }
  onRegistered?.({ product, version, releaseId: row.id, previousAlphaReleaseId });
  return row.id;
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SC_RELEASE_TOKEN } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing (repo secrets)');
  }
  const rollbackFile = arg('rollback');
  if (rollbackFile) {
    const st = JSON.parse(readFileSync(rollbackFile, 'utf8').replace(/^﻿/, ''));
    await rollbackRelease({ baseUrl: SUPABASE_URL, serviceKey: SUPABASE_SERVICE_ROLE_KEY, product: st.product, releaseId: st.releaseId, previousAlphaReleaseId: st.previousAlphaReleaseId });
    console.log(`rolled back ${st.product} ${st.version} (id ${st.releaseId}); a re-run can register again.`);
    return;
  }
  const platformsFile = arg('platforms');
  if (!platformsFile) throw new Error('--platforms <file.json> required');
  const id = await registerRelease({
    baseUrl: SUPABASE_URL,
    serviceKey: SUPABASE_SERVICE_ROLE_KEY,
    product: arg('product'),
    version: arg('version'),
    token: SC_RELEASE_TOKEN ?? '',
    platforms: JSON.parse(readFileSync(platformsFile, 'utf8').replace(/^﻿/, '')),
    notes: arg('notes'),
    onRegistered: (st) => { if (arg('state')) writeFileSync(arg('state'), JSON.stringify(st)); },
  });
  console.log(`registered ${arg('product')} ${arg('version')} (id ${id}); alpha ring points at it. Promote beta/stable separately.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(`::error::${String(err?.message ?? err).replaceAll(process.env.SUPABASE_SERVICE_ROLE_KEY || '\0', '***')}`);
    process.exitCode = 1;
  });
}
