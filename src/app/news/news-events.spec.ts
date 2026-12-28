import {
  daysUntil, dedupeEvents, eventImageOf, eventPhase, eventProgress, eventSetSignature, eventStem, eventTeaser, isEventNews, topEvents,
  type VerseEvent,
} from './news-events';

const NOW = Date.parse('2026-11-21T14:00:00Z');

function ev(id: string, start: string, end: string, extra: Partial<VerseEvent> = {}): VerseEvent {
  return {
    id, kind: 'expo', name: id, start, end, dateStatus: 'confirmed', freeFly: false, url: '',
    summary: { en: '', de: '' }, image: null, ...extra,
  };
}

describe('news events (feedback #389)', () => {
  it('classifies event posts by their title', () => {
    expect(isEventNews({ title: 'Intergalactic Aerospace Expo 2956 Free Fly', channel: 'comm-link' })).toBe(true);
    expect(isEventNews({ title: 'Luminalia 2956', channel: 'youtube' })).toBe(true);
    expect(isEventNews({ title: 'XenoThreat returns to Stanton', channel: 'spectrum' })).toBe(true);
    expect(isEventNews({ title: 'New dynamic event: Hathor', channel: 'comm-link' })).toBe(true);
    expect(isEventNews({ title: 'This Week in Star Citizen', channel: 'comm-link' })).toBe(false);
    expect(isEventNews({ title: 'Roadmap Roundup: IAE prep', channel: 'comm-link' })).toBe(false);
  });

  it('never counts patch notes or status lines as event posts', () => {
    expect(isEventNews({ title: 'Alpha 4.4 Luminalia Hotfix', channel: 'patch' })).toBe(false);
    expect(isEventNews({ title: 'Free Fly maintenance', channel: 'status' })).toBe(false);
  });

  it('matches a curated timeline name without its year', () => {
    expect(eventStem('Stormfall Gala 2956')).toBe('stormfall gala');
    expect(isEventNews({ title: 'The Stormfall Gala is here', channel: 'comm-link' }, ['stormfall gala'])).toBe(true);
    expect(isEventNews({ title: 'The Stormfall Gala is here', channel: 'comm-link' })).toBe(false);
  });

  it('dates the phases in UTC days, end day inclusive', () => {
    expect(eventPhase(ev('a', '2026-11-20', '2026-11-21'), NOW)).toBe('running');
    expect(eventPhase(ev('b', '2026-11-22', '2026-11-30'), NOW)).toBe('upcoming');
    expect(eventPhase(ev('c', '2026-11-01', '2026-11-20'), NOW)).toBe('past');
    expect(daysUntil('2026-11-24', NOW)).toBe(3);
  });

  it('teases running events ending first and upcoming events soonest first, within the horizon', () => {
    const t = eventTeaser([
      ev('late-run', '2026-11-10', '2026-12-03'),
      ev('soon-end', '2026-11-15', '2026-11-25'),
      ev('next', '2026-12-10', '2026-12-22'),
      ev('first', '2026-11-28', '2026-11-29'),
      ev('far', '2027-08-01', '2027-08-10'),
      ev('over', '2026-10-01', '2026-10-05'),
    ], NOW);
    expect(t.running.map((e) => e.id)).toEqual(['soon-end', 'late-run']);
    expect(t.upcoming.map((e) => e.id)).toEqual(['first', 'next']);
  });

  it('reads the official RSI picture from extra.image and drops anything off RSI (feedback #400)', () => {
    const url = 'https://robertsspaceindustries.com/i/99f7/ADdP/iae2956-schedule-16x9-72dpi.jpg';
    expect(eventImageOf({ image: { url, kind: 'schedule', from: 'https://robertsspaceindustries.com/comm-link/transmission/21389-x' } }))
      .toEqual({ url, kind: 'schedule', from: 'https://robertsspaceindustries.com/comm-link/transmission/21389-x' });
    expect(eventImageOf({ image: { url, kind: 'weird' } })).toEqual({ url, kind: 'hero', from: '' });
    expect(eventImageOf({ image: { url: 'https://evil.example/x.jpg', kind: 'schedule' } })).toBeNull();
    expect(eventImageOf({ image: { url: 'http://robertsspaceindustries.com/x.jpg' } })).toBeNull();
    expect(eventImageOf({})).toBeNull();
    expect(eventImageOf(null)).toBeNull();
  });
});

describe('news notice event selection (admin feedback #513)', () => {
  it('keeps one row per event: same name and overlapping dates, the confirmed row with a link wins', () => {
    const guess = ev('a', '2026-12-10', '2026-12-28', { name: 'Luminalia 2956', dateStatus: 'estimated' });
    const real = ev('b', '2026-12-12', '2026-12-26', { name: 'luminalia  2956', url: 'https://robertsspaceindustries.com/x' });
    const nextYear = ev('c', '2027-12-12', '2027-12-26', { name: 'Luminalia 2956' });
    expect(dedupeEvents([guess, real, nextYear]).map((e) => e.id)).toEqual(['b', 'c']);
    expect(eventTeaser([guess, real], NOW).upcoming.map((e) => e.id)).toEqual(['b']);
  });

  it('leads with a running event that hands out free items, then the one ending first', () => {
    const t = {
      running: [ev('ends-soon', '2026-11-10', '2026-11-22'), ev('free', '2026-11-15', '2026-11-30', { freeFly: true })],
      upcoming: [],
    };
    expect(topEvents(t, NOW).map((e) => e.id)).toEqual(['free', 'ends-soon']);
  });

  it('fills the free slots with what starts within 30 days, confirmed before an estimate of the same week', () => {
    const t = {
      running: [ev('r', '2026-11-10', '2026-11-25')],
      upcoming: [
        ev('guess', '2026-11-24', '2026-11-30', { dateStatus: 'estimated' }),
        ev('sure', '2026-11-26', '2026-11-30'),
        ev('later', '2026-12-10', '2026-12-20'),
        ev('far', '2027-01-30', '2027-02-10'),
      ],
    };
    expect(topEvents(t, NOW).map((e) => e.id)).toEqual(['r', 'sure', 'guess', 'later']);
  });

  it('with nothing soon, names only the next confirmed event, never a far estimate', () => {
    const far = { running: [], upcoming: [ev('guess', '2027-01-10', '2027-01-20', { dateStatus: 'estimated' }), ev('sure', '2027-02-01', '2027-02-10')] };
    expect(topEvents(far, NOW).map((e) => e.id)).toEqual(['sure']);
    expect(topEvents({ running: [], upcoming: [far.upcoming[0]] }, NOW)).toEqual([]);
  });

  it('signs the dismissed set by event and phase, so a starting event brings the notice back', () => {
    const a = ev('a', '2026-11-25', '2026-11-30');
    const before = eventSetSignature([a], NOW);
    expect(eventSetSignature([a], NOW)).toBe(before);
    expect(eventSetSignature([a], Date.parse('2026-11-26T10:00:00Z'))).not.toBe(before);
    expect(eventSetSignature([a, ev('b', '2026-11-28', '2026-11-30')], NOW)).not.toBe(before);
  });

  it('measures how far a running event is through, end day inclusive', () => {
    expect(eventProgress(ev('a', '2026-11-21', '2026-11-30'), NOW)).toBe(0);
    expect(eventProgress(ev('b', '2026-11-16', '2026-11-25'), NOW)).toBeCloseTo(0.5);
    expect(eventProgress(ev('c', '2026-11-01', '2026-11-10'), NOW)).toBe(1);
  });
});
