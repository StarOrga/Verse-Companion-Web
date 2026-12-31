import type { PatchLineGroup } from '../../../news/patch-notes';
import type { VersePatchStatus } from '../../data/verse.models';
import { briefingStatus } from './briefing.model';
import { isShipped, lineOf, liveVersionOfTitle, patchFresh, patchLineState, patchesHook } from './briefing-patch-state';
import { plannedPatchItem } from './briefing-patch-title';

/**
 * Admin feedback #503 (2026-12-19): "wie kann das eine news sein, wenn 5.0 doch
 * gerade schon live ist!?" — the Patches moon read "5.0 · Wann der nächste
 * Patch kommt und was er ändert" while the hero ran "Star Citizen Alpha 5.0
 * LIVE Release Notes". A live line must read as live, and "next" is only a line
 * above every line known to be live.
 */

const grp = (line: string, o: { live?: boolean; current?: boolean } = {}): PatchLineGroup => ({
  line,
  segments: line.split('.').map(Number),
  entries: [],
  latestAt: '2026-12-18T00:00:00Z',
  hasLive: !!o.live,
  isCurrentLive: !!o.current,
});

const digest = (line: string, extra: Partial<VersePatchStatus> = {}): VersePatchStatus => ({
  line, liveAt: '2026-12-10T00:00:00Z', channels: {}, status: 'live', ...extra,
});

const build = (version: string) => ({
  version, startedAt: '2026-12-15T00:00:00Z', threadFirstAt: null, wave: null, replies: 0, votes: 0,
  ticketShare: null, ticketVoteShare: null, previous: null,
});

const liveItem = { key: 'patch:5.0', kind: 'patch' as const, title: '5.0' };

describe('liveVersionOfTitle', () => {
  it('reads the version of a LIVE release-notes title, nothing else', () => {
    expect(liveVersionOfTitle('Star Citizen Alpha 5.0 LIVE Release Notes')).toBe('5.0');
    expect(liveVersionOfTitle('Star Citizen Alpha 4.10.2 LIVE Patch Notes')).toBe('4.10.2');
    expect(liveVersionOfTitle('Star Citizen Alpha 5.1 PTU Patch Notes')).toBe('');
    expect(liveVersionOfTitle('Inside Star Citizen: what comes in Alpha 5.1')).toBe('');
    expect(liveVersionOfTitle(null)).toBe('');
  });
});

describe('patchLineState', () => {
  it('5.0 LIVE notes present: 5.0 is live and never next, even while the feed still lists it as untested', () => {
    // The feed lags: 4.3 is its current LIVE line and 5.0 has no LIVE entry yet.
    const groups = [grp('5.0'), grp('4.3', { live: true, current: true })];
    const s = patchLineState({ groups, digest: null, titles: ['Star Citizen Alpha 5.0 LIVE Release Notes'] });
    expect(s).toEqual({ live: '5.0', next: null });
    expect(patchesHook(s)).toEqual({ key: 'verse.gates.patches.hookLive', params: { line: '5.0' } });
  });

  it('the digest LIVE line outranks a lagging feed', () => {
    const s = patchLineState({ groups: [grp('5.0'), grp('4.3', { live: true, current: true })], digest: digest('5.0') });
    expect(s.live).toBe('5.0');
    expect(s.next).toBeNull();
  });

  it('PTU 5.1 present: next is 5.1 — from the feed', () => {
    const groups = [grp('5.1'), grp('5.0', { live: true, current: true })];
    const s = patchLineState({ groups, digest: digest('5.0') });
    expect(s).toEqual({ live: '5.0', next: '5.1' });
    expect(patchesHook(s)).toEqual({ key: 'verse.gates.patches.hook', params: { next: '5.1' } });
  });

  it('PTU 5.1 present: next is 5.1 — from the digest channel builds alone', () => {
    const s = patchLineState({ groups: [], digest: digest('5.0', { channelInfo: { ptu: build('5.1.0-PTU.10012345'), hotfix: build('5.0.1') } }) });
    expect(s).toEqual({ live: '5.0', next: '5.1' });
  });

  it('a point release of the live line in the PTU is not a next main line, a hotfix never is', () => {
    const s = patchLineState({ groups: [], digest: digest('5.0', { channels: { ptu: '5.0.1' }, channelInfo: { hotfix: build('5.1.0') } }) });
    expect(s.next).toBeNull();
  });

  it('roadmap / slug hints count as live', () => {
    expect(patchLineState({ groups: [], digest: digest('4.3'), liveHints: ['5.0.0', ''] }).live).toBe('5.0');
  });

  it('nothing known: the generic hook', () => {
    const s = patchLineState({ groups: [], digest: null });
    expect(s).toEqual({ live: null, next: null });
    expect(patchesHook(s).key).toBe('verse.gates.patches.hookNoLine');
  });
});

describe('patchFresh', () => {
  const live50 = { live: '5.0', next: null };

  it('announces the LIVE line item as live, with the full version where known', () => {
    expect(patchFresh(liveItem, live50, null)).toEqual({ kind: 'live', version: '5.0' });
    expect(patchFresh(liveItem, live50, '5.0.0-LIVE.9999')).toEqual({ kind: 'live', version: '5.0' });
    expect(patchFresh(liveItem, live50, '5.0.2-LIVE.9999')).toEqual({ kind: 'live', version: '5.0.2' });
    // A live version of another line never lands on the item.
    expect(patchFresh(liveItem, live50, '4.3.2')).toEqual({ kind: 'live', version: '5.0' });
  });

  it('a coming test build reads with its channel, a stale one announces nothing', () => {
    expect(patchFresh({ key: 'build:ptu:5.1.0', kind: 'patch', title: '5.1.0' }, live50, '5.0.0')).toEqual({ kind: 'build', channel: 'ptu', version: '5.1' });
    expect(patchFresh({ key: 'build:ptu:5.0.1', kind: 'patch', title: '5.0.1' }, live50, '5.0.0')).toEqual({ kind: 'build', channel: 'ptu', version: '5.0.1' });
    expect(patchFresh({ key: 'build:ptu:5.0.0', kind: 'patch', title: '5.0.0' }, live50, null)).toBeNull();
    expect(patchFresh({ key: 'build:eptu:4.3.1', kind: 'patch', title: '4.3.1' }, live50, null)).toBeNull();
    expect(patchFresh({ key: 'build:ptu:5.0.0', kind: 'patch', title: '5.0.0' }, live50, '5.0.0')).toEqual({ kind: 'live', version: '5.0' });
  });

  it('ignores non-patch items', () => {
    expect(patchFresh({ key: 'news:rsi:1', kind: 'news', title: 'Star Citizen Alpha 5.0 LIVE Release Notes' }, live50, null)).toBeNull();
    expect(patchFresh(null, live50, null)).toBeNull();
  });
});

describe('isShipped / lineOf', () => {
  it('compares by line, then by the point release', () => {
    expect(lineOf('5.0.1-PTU.1')).toBe('5.0');
    expect(lineOf('Star Citizen 1.0')).toBeNull();
    const s = { live: '5.0', next: null };
    expect(isShipped('4.3.2', s)).toBe(true);
    expect(isShipped('5.0', s)).toBe(true);
    expect(isShipped('5.0.1', s)).toBe(false);
    expect(isShipped('5.0.1', s, '5.0.2')).toBe(true);
    expect(isShipped('5.1.0', s)).toBe(false);
  });
});

describe('briefingStatus with the agreed live line', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');

  it('a feed that lags behind the live line names the live line and calls nothing due', () => {
    const groups = [grp('5.0'), grp('4.3', { live: true, current: true })];
    const s = briefingStatus(groups, digest('5.0'), now, '5.0');
    expect(s?.live.line).toBe('5.0');
    expect(s?.next).toBeNull();
  });

  it('without the live line the old behaviour stands', () => {
    expect(briefingStatus([], digest('4.3'), now)?.live.line).toBe('4.3');
  });
});

describe('plannedPatchItem with the live line', () => {
  it('drops a roadmap "next" release that is already live', () => {
    expect(plannedPatchItem({ patchLine: '5.0', name: '5.0' }, {}, '5.0')).toBeNull();
    expect(plannedPatchItem({ patchLine: '4.3', name: '4.3' }, {}, '5.0')).toBeNull();
    expect(plannedPatchItem({ patchLine: '5.1', name: '5.1' }, {}, '5.0')?.key).toBe('plan:5.1');
    expect(plannedPatchItem({ patchLine: '', name: 'Star Citizen 1.0' }, {}, '5.0')?.key).toBe('plan:Star Citizen 1.0');
  });
});
