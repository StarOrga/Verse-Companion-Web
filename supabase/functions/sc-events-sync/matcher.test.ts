// Tests for matcher.ts — `deno test` or `node --test matcher.test.ts` (Node 24).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractDateRanges, matchCommLinks, parseCommLink, planUpserts, type EventRow } from './matcher.ts';

const pub = new Date('2026-10-14T16:00:00Z');
const link = (id: number, title: string, body: string, at = '2026-10-14T16:00:00+00:00') =>
  parseCommLink({ id, title, rsi_url: `https://robertsspaceindustries.com/en/comm-link/transmission/${id}-x`, created_at: at, translations: { en_EN: body } })!;

test('date ranges: cross-month, same-month, explicit year, year rollover', () => {
  assert.deepEqual(extractDateRanges('runs October 21 – November 3, 2026.', pub).map((r) => [r.start, r.end]), [['2026-10-21', '2026-11-03']]);
  assert.deepEqual(extractDateRanges('From Oct. 14 to 27 watch', pub).map((r) => [r.start, r.end]), [['2026-10-14', '2026-10-27']]);
  assert.deepEqual(extractDateRanges('Dec 28 through Jan 4', new Date('2026-12-01Z')).map((r) => [r.start, r.end]), [['2026-12-28', '2027-01-04']]);
  assert.deepEqual(extractDateRanges('February 11–23', pub).map((r) => [r.start, r.end]), [['2027-02-11', '2027-02-23']]);
});

test('schema check rejects foreign hosts and missing fields', () => {
  assert.equal(parseCommLink({ id: 1, title: 'x', rsi_url: 'https://evil.example/x', created_at: '2026-01-01' }), null);
  assert.equal(parseCommLink({ id: 'a', title: 'x' }), null);
  assert.ok(parseCommLink({ id: 2, title: 'x', rsi_url: 'https://robertsspaceindustries.com/a', created_at: '2026-01-01T00:00:00Z', translations: null }));
});

test('title match confirms an estimated row; locked rows stay untouched', () => {
  const { candidates, unsure } = matchCommLinks([
    link(1, 'Day of the Vara 2956', 'Day of the Vara returns! The festivities run from October 21 to November 3.'),
    link(2, 'Luminalia 2956', 'Gifts are coming soon.'),
    link(3, 'Ship Showdown 2956 Winners', 'Voting ran July 28 – September 2.'),
  ], Date.parse('2026-10-16T00:00:00Z'));
  assert.equal(candidates.length, 1);
  assert.deepEqual([candidates[0].series, candidates[0].start, candidates[0].end], ['day-of-the-vara', '2026-10-21', '2026-11-03']);
  assert.equal(unsure.length, 1);
  const row = (id: string, locked: boolean): EventRow => ({ id, series: 'day-of-the-vara', kind: 'seasonal', name: 'DotV', start_date: '2026-10-20', end_date: '2026-11-02', date_status: 'estimated', status: 'scheduled', free_fly: false, url: '', locked, hidden: false, source: 'seed', source_comm_link_id: null, source_published_at: null });
  const open = planUpserts([row('dotv-2956', false)], candidates, '2026-10-16');
  assert.equal(open.changes.find((c) => c.id === 'dotv-2956')?.action, 'confirm');
  const locked = planUpserts([row('dotv-2956', true)], candidates, '2026-10-16');
  assert.equal(locked.upserts.filter((u) => u.id === 'dotv-2956').length, 0);
});

test('TWISC mention with a range near the family name is a candidate', () => {
  const { candidates } = matchCommLinks([link(9, 'This Week in Star Citizen', 'Next up: Luminalia kicks off December 10 through December 22 across Stanton.')]);
  assert.deepEqual(candidates.map((c) => [c.series, c.start, c.end, c.source]), [['luminalia', '2026-12-10', '2026-12-22', 'twisc']]);
});

test('roll-forward adds next year as estimated when a series has nothing upcoming', () => {
  const past: EventRow = { id: 'aw-2956', series: 'alien-week', kind: 'seasonal', name: 'Alien Week 2956', start_date: '2026-06-17', end_date: '2026-07-06', date_status: 'confirmed', status: 'scheduled', free_fly: false, url: '', locked: true, hidden: false, source: 'seed', source_comm_link_id: null, source_published_at: null };
  const { upserts } = planUpserts([past], [], '2026-10-16');
  assert.deepEqual(upserts.map((u) => [u.id, u.start_date, u.date_status]), [['aw-2957', '2027-06-17', 'estimated']]);
});

test('roll-forward leaves a series alone while a hidden upcoming row holds its slot', () => {
  const base = { series: 'alien-week', kind: 'seasonal', status: 'scheduled', free_fly: false, url: '', source: 'seed', source_comm_link_id: null, source_published_at: null } as const;
  const past: EventRow = { ...base, id: 'aw-2956', name: 'Alien Week 2956', start_date: '2026-06-17', end_date: '2026-07-06', date_status: 'confirmed', locked: true, hidden: false };
  const hidden: EventRow = { ...base, id: 'aw-2957', name: 'Alien Week 2957', start_date: '2027-06-16', end_date: '2027-07-05', date_status: 'estimated', locked: false, hidden: true };
  assert.equal(planUpserts([past, hidden], [], '2026-10-16').upserts.length, 0);
});

// ---- side posts (feedback #535): the Drops, contest or bundle of an edition never stand for the edition

const LUM = 'https://robertsspaceindustries.com/comm-link/transmission/21461-Luminalia-2956';
const DROPS = 'https://robertsspaceindustries.com/comm-link/transmission/21470-Twitch-Drops-Luminalia-2956';
const luminalia = () => matchCommLinks([
  { id: 21461, title: 'Luminalia 2956 - Glow & Behold', url: LUM, publishedAt: '2026-12-08T17:00:00Z', body: '13 Days of Luminalia\nFrom December 10 through 22, there is a new gift to unwrap each day.' },
  { id: 21470, title: 'Twitch Drops: Luminalia 2956', url: DROPS, publishedAt: '2026-12-01T17:00:00Z', body: 'From December 10 to January 2 , celebrate the season by watching any Drops-enabled stream.' },
], Date.parse('2026-12-22T12:00:00Z')).candidates;
const lumRow = (over: Partial<EventRow>): EventRow => ({
  id: 'lum-2956', series: 'luminalia', kind: 'seasonal', name: 'Luminalia 2956', start_date: '2026-12-10', end_date: '2027-01-02', date_status: 'confirmed',
  status: 'scheduled', free_fly: false, url: DROPS, locked: false, hidden: false, source: 'title', source_comm_link_id: 21470, source_published_at: '2026-12-10T17:00:00Z', ...over,
});

test('the gift calendar post, not its Twitch Drops, files the Luminalia row', () => {
  const [row] = planUpserts([], luminalia(), '2026-12-22').upserts;
  assert.deepEqual([row.url, row.start_date, row.end_date], [LUM, '2026-12-10', '2026-12-22']);
});

test('a row already filed from the Drops post is corrected, also when its dates match', () => {
  const [row] = planUpserts([lumRow({})], luminalia(), '2026-12-22').upserts;
  assert.deepEqual([row.id, row.url, row.end_date], ['lum-2956', LUM, '2026-12-22']);
  assert.equal(planUpserts([lumRow({ end_date: '2026-12-22' })], luminalia(), '2026-12-22').upserts[0].url, LUM);
  assert.equal(planUpserts([lumRow({ locked: true })], luminalia(), '2026-12-22').upserts.length, 0);
});

test('a side post never overrides the own post, but stands in while there is none', () => {
  const drops = luminalia().filter((c) => c.side);
  assert.equal(drops.length, 1);
  assert.equal(planUpserts([lumRow({ url: LUM, end_date: '2026-12-22', source_published_at: '2026-11-01T00:00:00Z' })], drops, '2026-12-22').upserts.length, 0);
  assert.equal(planUpserts([lumRow({ url: '', date_status: 'estimated', source_published_at: null })], drops, '2026-12-11').upserts[0].url, DROPS);
});
