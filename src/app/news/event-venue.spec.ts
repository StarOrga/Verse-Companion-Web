import { eventVenue } from './event-venue';
import type { VerseEvent } from './news-events';

const ev = (name: string, extra: Partial<VerseEvent> = {}): Pick<VerseEvent, 'name' | 'kind' | 'freeFly' | 'summary'> => ({
  name, kind: 'seasonal', freeFly: false, summary: { en: '', de: '' }, ...extra,
});

describe('eventVenue (feedback #471)', () => {
  it('does not call Luminalia an in-game event: calendar, Twitch Drops and contest are outside the game', () => {
    const news = [
      { title: 'Twitch Drops: Luminalia 2956', summary: 'Earn an in-game sweater by watching Drops-enabled streams.' },
      { title: 'Luminalia 2956 - Glow & Behold', summary: 'Let the ceremonial lamps burn bright.' },
    ];
    expect(eventVenue(ev('Luminalia 2956', { summary: { en: 'Winter festival with a daily gift calendar.', de: '' } }), news)).toBe('online');
  });

  it('places the known families', () => {
    expect(eventVenue(ev('Intergalactic Aerospace Expo 2956', { kind: 'expo', freeFly: true }))).toBe('ingame');
    expect(eventVenue(ev('Invictus Launch Week 2956', { kind: 'expo' }))).toBe('ingame');
    expect(eventVenue(ev('Red Festival 2956'))).toBe('ingame');
    expect(eventVenue(ev('Foundation Festival 2956', { kind: 'community' }))).toBe('ingame');
    expect(eventVenue(ev('Ship Showdown 2956', { kind: 'community' }))).toBe('online');
    expect(eventVenue(ev('CitizenCon 2956', { kind: 'showcase' }))).toBe('stream');
    expect(eventVenue(ev('Free Fly', { kind: 'free-fly', freeFly: true }))).toBe('ingame');
  });

  it('reads the kind when the family is unknown', () => {
    expect(eventVenue(ev('Coramor 2956', { freeFly: true }))).toBe('ingame');
    expect(eventVenue(ev('Some Expo', { kind: 'expo' }))).toBe('ingame');
    expect(eventVenue(ev('Discovery Month', { kind: 'showcase' }))).toBe('stream');
  });

  it('reads the signals in summary and matching posts, in game first', () => {
    expect(eventVenue(ev('Pirate Week 2956', { summary: { en: 'Pirate-themed paints and a treasure hunt in the landing zones.', de: '' } }))).toBe('ingame');
    expect(eventVenue(ev('Alien Week 2956'), [{ title: 'Alien Week 2956: Twitch Drops and more', summary: 'Watch the streams.' }])).toBe('stream');
    expect(eventVenue(ev('Day of the Vara 2956', { summary: { en: 'Halloween-style festival with contests and themed paints.', de: '' } }))).toBe('online');
    // A post about another event never colours this one.
    expect(eventVenue(ev('Stella Fortuna 2956'), [{ title: 'Pirate Week missions', summary: 'in-game' }])).toBeNull();
  });

  it('does not count a Twitch Drops "in-game item" as playing in the game', () => {
    expect(eventVenue(ev('Alien Week 2956'), [{ title: 'Twitch Drops: Alien Week 2956', summary: 'Claim an in-game helmet.' }])).toBe('stream');
  });

  it('stays neutral when nothing says where', () => {
    expect(eventVenue(ev('Stella Fortuna 2956', { summary: { en: 'Green-and-gold festival of luck.', de: '' } }))).toBeNull();
  });
});
