import { CalendarEvent, googleCalendarUrl, icsFile, outlookCalendarUrl } from './calendar-event';

describe('calendar-event (#558)', () => {
  const event: CalendarEvent = {
    title: 'Verse Companion: noch mal reinschauen', text: 'Bald, vielleicht; größer', url: 'https://example.test/admin/feedback',
    // 16:30 in Berlin (UTC+1)
    start: new Date('2026-12-30T16:30:00+01:00'), minutes: 15,
  };

  it('prefills Google with the UTC times', () => {
    const url = new URL(googleCalendarUrl(event));
    expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      action: 'TEMPLATE', text: event.title, dates: '20261230T153000Z/20261230T154500Z', details: `${event.text}\n${event.url}`,
    });
  });

  it('prefills Outlook with the UTC times, blanks as %20', () => {
    const link = outlookCalendarUrl(event);
    const url = new URL(link);
    expect(url.origin + url.pathname).toBe('https://outlook.live.com/calendar/0/action/compose');
    expect([url.searchParams.get('subject'), url.searchParams.get('startdt'), url.searchParams.get('enddt'), url.searchParams.get('rru')])
      .toEqual([event.title, '2026-12-30T15:30:00Z', '2026-12-30T15:45:00Z', 'addevent']);
    expect(link).not.toContain('+');
  });

  it('writes a valid iCalendar file', () => {
    const file = icsFile(event, new Date('2026-12-30T12:00:00.123Z'));
    expect(file.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(file.endsWith('END:VCALENDAR\r\n')).toBe(true);
    const lines = file.split('\r\n');
    expect(lines.slice(0, 2)).toEqual(['BEGIN:VCALENDAR', 'VERSION:2.0']);
    for (const line of ['UID:look-again-20261230T153000Z@versecompanion', 'DTSTAMP:20261230T120000Z', 'DTSTART:20261230T153000Z', 'DTEND:20261230T154500Z', `SUMMARY:${event.title}`]) {
      expect(lines).toContain(line);
    }
  });

  it('escapes text and folds long lines without cutting a character', () => {
    const file = icsFile({ ...event, text: `a\\b;c,d\n${'ü'.repeat(100)}` }, new Date());
    const bytes = (s: string) => new TextEncoder().encode(s).length;
    expect(Math.max(...file.split('\r\n').map(bytes))).toBeLessThanOrEqual(75);
    const unfolded = file.replace(/\r\n /g, '');
    expect(unfolded).toContain(`DESCRIPTION:a\\\\b\\;c\\,d\\n${'ü'.repeat(100)}\\n${event.url}\r\n`);
  });
});
