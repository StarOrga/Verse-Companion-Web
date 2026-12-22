import { familyIngame, isIngameEvent } from './event-venue';
import type { VerseEvent } from './news-events';

const ev = (name: string, extra: Partial<VerseEvent> = {}): Pick<VerseEvent, 'name' | 'kind' | 'freeFly' | 'summary'> => ({
  name, kind: 'seasonal', freeFly: false, summary: { en: '', de: '' }, ...extra,
});

describe('isIngameEvent (feedback #471, #535)', () => {
  it('does not call Luminalia an in-game event: calendar, Twitch Drops and contest are outside the game', () => {
    const news = [
      { title: 'Twitch Drops: Luminalia 2956', summary: 'Earn an in-game sweater by watching Drops-enabled streams.' },
      { title: 'Luminalia 2956 - Glow & Behold', summary: 'Let the ceremonial lamps burn bright.' },
    ];
    expect(isIngameEvent(ev('Luminalia 2956', { summary: { en: 'Winter festival with a daily gift calendar.', de: '' } }), news)).toBe(false);
  });

  it('places the known families', () => {
    expect(isIngameEvent(ev('Intergalactic Aerospace Expo 2956', { kind: 'expo', freeFly: true }))).toBe(true);
    expect(isIngameEvent(ev('Invictus Launch Week 2956', { kind: 'expo' }))).toBe(true);
    expect(isIngameEvent(ev('Red Festival 2956'))).toBe(true);
    expect(isIngameEvent(ev('Foundation Festival 2956', { kind: 'community' }))).toBe(true);
    expect(isIngameEvent(ev('Ship Showdown 2956', { kind: 'community' }))).toBe(false);
    expect(isIngameEvent(ev('CitizenCon 2956', { kind: 'showcase' }))).toBe(false);
    expect(isIngameEvent(ev('Free Fly', { kind: 'free-fly', freeFly: true }))).toBe(true);
    // Filed as a showcase, but its contracts and career tracks are played in Stanton (feedback #535).
    expect(isIngameEvent(ev('RSI Discovery Month 2956', { kind: 'showcase' }))).toBe(true);
    expect(familyIngame('RSI Constellation Mk V')).toBeNull();
  });

  it('reads the kind when the family is unknown', () => {
    expect(isIngameEvent(ev('Coramor 2956', { freeFly: true }))).toBe(true);
    expect(isIngameEvent(ev('Some Expo', { kind: 'expo' }))).toBe(true);
    expect(isIngameEvent(ev('Some Showcase', { kind: 'showcase' }))).toBe(false);
  });

  it('reads the signals in summary and matching posts', () => {
    expect(isIngameEvent(ev('Pirate Week 2956', { summary: { en: 'Pirate-themed paints and a treasure hunt in the landing zones.', de: '' } }))).toBe(true);
    expect(isIngameEvent(ev('Alien Week 2956'), [{ title: 'Alien Week 2956: watch the streams', summary: 'Tune in.' }])).toBe(false);
    expect(isIngameEvent(ev('Day of the Vara 2956', { summary: { en: 'Halloween-style festival with contests and themed paints.', de: '' } }))).toBe(false);
    // A post about another event never colours this one.
    expect(isIngameEvent(ev('Stella Fortuna 2956'), [{ title: 'Pirate Week missions', summary: 'in-game' }])).toBe(false);
  });

  it('does not count a Twitch Drops "in-game item" as playing in the game', () => {
    expect(isIngameEvent(ev('Alien Week 2956'), [{ title: 'Twitch Drops: Alien Week 2956', summary: 'Claim an in-game helmet.' }])).toBe(false);
  });
});
