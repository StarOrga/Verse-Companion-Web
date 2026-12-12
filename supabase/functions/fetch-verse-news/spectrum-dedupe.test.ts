// Tests for spectrum-dedupe.ts — `node --test spectrum-dedupe.test.ts` (Node 24 type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropSpectrumDuplicates, titleKeys } from './spectrum-dedupe.ts';

const at = (title: string, publishedAt: string) => ({ title, publishedAt });

test('title keys are the full title and its head before the separator', () => {
  assert.deepEqual(titleKeys('Luminalia 2956 - Glow & Behold'), ['luminalia 2956 glow behold', 'luminalia 2956']);
  assert.deepEqual(titleKeys('Luminalia 2956: Celebrate the Glow Festival With Us!'), ['luminalia 2956 celebrate the glow festival with us', 'luminalia 2956']);
  // A short head names no single article.
  assert.deepEqual(titleKeys('News: Something'), ['news something']);
});

test('the Announcements thread over a comm-link is dropped (feedback #464)', () => {
  const comm = [at('Luminalia 2956 - Glow & Behold', '2026-12-10T12:00:00Z')];
  const spectrum = [
    at('Luminalia 2956: Celebrate the Glow Festival With Us!', '2026-12-10T15:58:00Z'),
    at('Spectrum Redesign: Phase 3 Now Live', '2026-11-25T11:05:03Z'),
  ];
  assert.deepEqual(dropSpectrumDuplicates(spectrum, comm).map((s) => s.title), ['Spectrum Redesign: Phase 3 Now Live']);
});

test('an identical title is a duplicate, an old namesake is not', () => {
  const comm = [at('Alpha 4.5 Released', '2026-12-01T12:00:00Z')];
  assert.equal(dropSpectrumDuplicates([at('Alpha 4.5 Released', '2026-12-02T00:00:00Z')], comm).length, 0);
  assert.equal(dropSpectrumDuplicates([at('Alpha 4.5 Released', '2026-10-01T00:00:00Z')], comm).length, 1);
});

test('threads without a matching comm-link stay', () => {
  const comm = [at('This Week in Star Citizen', '2026-12-08T12:00:00Z')];
  const spectrum = [at('RSI Launcher 2.19.2 Release Notes', '2026-12-08T15:00:00Z')];
  assert.equal(dropSpectrumDuplicates(spectrum, comm).length, 1);
  assert.equal(dropSpectrumDuplicates(spectrum, []).length, 1);
});
