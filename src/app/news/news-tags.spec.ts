import { eventTags, newsTags } from './news-tags';
import type { VerseEvent } from './news-events';
import type { VerseNewsItem } from './news.service';

const item = (title: string, extra: Partial<VerseNewsItem> = {}): VerseNewsItem => ({
  id: title, title, url: 'https://robertsspaceindustries.com/comm-link/transmission/1-x',
  publishedAt: '2026-12-10T12:00:00Z', channel: 'comm-link', source: 'comm-link', ...extra,
});
const ev = (name: string, extra: Partial<VerseEvent> = {}): Pick<VerseEvent, 'name' | 'kind' | 'freeFly' | 'summary'> => ({
  name, kind: 'seasonal', freeFly: false, summary: { en: '', de: '' }, ...extra,
});

describe('news tags (feedback #535)', () => {
  it('gives a post one reward wording, wherever the item lands', () => {
    expect(newsTags(item('Twitch Drops: Luminalia 2956', { reward: 'account' }))).toEqual(['reward']);
    // In-game items, but the calendar is opened on the website: no "Ingame".
    expect(newsTags(item('Luminalia 2956 - Glow & Behold', { reward: 'both' }))).toEqual(['reward']);
    expect(newsTags(item('Star Citizen | Luminalia 2956', { channel: 'youtube' }))).toEqual(['reward']);
  });

  it('adds "Ingame" when the reward is earned in the game', () => {
    expect(newsTags(item('Alpha 4.10.2: RSI Discovery Month'))).toEqual(['ingame', 'reward']);
    expect(newsTags(item('Red Festival 2957'))).toEqual(['ingame', 'reward']);
    expect(newsTags(item('Pirate Week', { reward: 'ingame' }))).toEqual(['ingame', 'reward']);
    expect(newsTags(item('Twitch Drops: Red Festival 2957'))).toEqual(['reward']);
  });

  it('marks a pledge-store offer, never as a reward (feedback #462)', () => {
    expect(newsTags(item('Monthly Store Bundle 2026'))).toEqual(['store']);
    expect(newsTags(item('Star Citizen | IAE 2956 Store Bundle & Deals', { channel: 'youtube' }))).toEqual(['store']);
    expect(newsTags(item('Aegis Idris Limited Ship Sale'))).toEqual(['store']);
    // A reward wins over the sale: the free part is what nobody should miss.
    expect(newsTags(item('Monthly Store Bundle 2026', { reward: 'account' }))).toEqual(['reward']);
  });

  it('leaves plain articles, patches, Spectrum threads and the magazine untagged (feedback #464, #500)', () => {
    expect(newsTags(item('RSI Constellation Mk V Centaurus'))).toEqual([]);
    expect(newsTags(item('Star Citizen Alpha 4.10 Store Bundle', { channel: 'patch' }))).toEqual([]);
    expect(newsTags(item('Luminalia 2956: Celebrate the Glow Festival With Us!', { channel: 'spectrum', reward: 'both' }))).toEqual([]);
    expect(newsTags(item('Jump Point Now Available! - ISSUE: 14 06 - It’s Beginning to Look Like Luminalia', { reward: 'both' }))).toEqual([]);
  });

  it('tags events by the same two questions; no tag names a place outside the game', () => {
    expect(eventTags(ev('Luminalia 2956'))).toEqual(['reward']);
    expect(eventTags(ev('RSI Discovery Month 2956', { kind: 'showcase' }))).toEqual(['ingame', 'reward']);
    expect(eventTags(ev('Intergalactic Aerospace Expo 2956', { kind: 'expo', freeFly: true }))).toEqual(['ingame']);
    expect(eventTags(ev('CitizenCon 2956', { kind: 'showcase' }))).toEqual([]);
    expect(eventTags(ev('CitizenCon 2956', { kind: 'showcase' }), [item('Twitch Drops: CitizenCon 2956')])).toEqual(['reward']);
  });
});
