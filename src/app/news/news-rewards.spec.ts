import { eventReward, itemReward, runningRewardEnd } from './news-rewards';
import type { VerseNewsItem } from './news.service';
import { stageScore, REWARD_STAGE_BOOST } from './news-stage';

const item = (title: string, extra: Partial<VerseNewsItem> = {}): VerseNewsItem => ({
  id: title, title, url: 'https://robertsspaceindustries.com/comm-link/transmission/1-x',
  publishedAt: '2026-12-10T12:00:00Z', channel: 'comm-link', source: 'comm-link', ...extra,
});

describe('news rewards (feedback #461)', () => {
  it('trusts the server verdict and fills an old feed from title + teaser', () => {
    expect(itemReward(item('Anything', { reward: 'account' }))).toBe('account');
    expect(itemReward(item('Twitch Drops: Luminalia 2956'))).toBe('account');
    // Luminalia always has the in-game gifts and the website gift calendar (feedback #462).
    expect(itemReward(item('Luminalia 2956 - Glow & Behold', { summary: 'Let the ceremonial lamps burn bright.' }))).toBe('both');
    // An older server verdict that knew only half is joined with the mirror.
    expect(itemReward(item('Luminalia 2956 - Glow & Behold', { reward: 'ingame' }))).toBe('both');
    expect(itemReward(item('December 2026 Subscriber Promotions', { summary: 'In-game rewards (flair) for subscribers.' }))).toBeNull();
    expect(itemReward(item('Monthly Store Bundle 2026'))).toBeNull();
    expect(itemReward(item('Twitch Drops', { channel: 'patch' }))).toBeNull();
  });

  it('never marks the Jump Point magazine, even with a cached server verdict (feedback #500)', () => {
    const jp = item('Jump Point Now Available! - ISSUE: 14 06 - It’s Beginning to Look Like Luminalia', { reward: 'both' });
    expect(itemReward(jp)).toBeNull();
    expect(itemReward(item('Luminalia 2956 - Glow & Behold'))).toBe('both');
  });

  it('never marks a Spectrum thread, even one titled after a reward event (feedback #464)', () => {
    const thread = item('Luminalia 2956: Celebrate the Glow Festival With Us!', { channel: 'spectrum', source: 'spectrum', reward: 'both' });
    expect(itemReward(thread)).toBeNull();
  });

  it('knows a reward still in its run (feedback #535)', () => {
    const drops = item('Twitch Drops: Luminalia 2956', { reward: 'account', rewardWindow: { start: '2026-12-10', end: '2027-01-02' } });
    expect(runningRewardEnd(drops, Date.parse('2026-12-22T12:00:00Z'))).toBe('2027-01-02');
    expect(runningRewardEnd(drops, Date.parse('2027-01-02T23:00:00Z')), 'the last day counts in full').toBe('2027-01-02');
    expect(runningRewardEnd(drops, Date.parse('2027-01-03T00:00:00Z'))).toBeNull();
    expect(runningRewardEnd(drops, Date.parse('2026-12-09T12:00:00Z'))).toBeNull();
    expect(runningRewardEnd(item('Twitch Drops: Luminalia 2956', { reward: 'account' }), Date.parse('2026-12-22T12:00:00Z'))).toBeNull();
  });

  it('marks an event from its summary and joins the posts that name it', () => {
    const lum = { name: 'Luminalia 2956', summary: { en: 'Winter festival with a daily gift calendar.', de: '' } };
    expect(eventReward(lum)).toBe('both');
    const fest = { name: 'Red Festival 2957', summary: { en: 'Hunt for red envelopes.', de: '' } };
    expect(eventReward(fest)).toBe('ingame');
    expect(eventReward(fest, [item('Twitch Drops: Red Festival 2957')])).toBe('both');
    expect(eventReward({ name: 'Day of the Vara 2956', summary: { en: 'Halloween-style festival with contests and themed paints.', de: '' } })).toBeNull();
  });

  it('lifts a reward post on the stage without pinning it', () => {
    const now = Date.parse('2026-12-12T12:00:00Z');
    const plain = item('RSI Constellation Mk V Centaurus', { publishedAt: '2026-12-12T12:00:00Z' });
    const gift = item('Luminalia 2956', { publishedAt: '2026-12-10T12:00:00Z', reward: 'ingame' });
    const oldGift = item('Luminalia 2956', { publishedAt: '2026-12-02T12:00:00Z', reward: 'ingame' });
    expect(stageScore(gift, now)).toBeGreaterThan(stageScore(plain, now));
    expect(stageScore(oldGift, now)).toBeLessThan(stageScore(plain, now));
    expect(REWARD_STAGE_BOOST).toBeGreaterThan(1);
  });
});
