/**
 * One short appointment for the calendars people use (#558): a prefilled page for Google and Outlook,
 * and an iCalendar file that Apple Calendar, Windows and Android open. Pure. The links go to a third
 * party: callers put no topic, name or address of a person in here.
 */
export interface CalendarEvent {
  title: string;
  text: string;
  /** Address back into the app. */
  url: string;
  start: Date;
  minutes: number;
}

const endOf = (e: CalendarEvent): Date => new Date(e.start.getTime() + e.minutes * 60_000);

/** `2026-12-30T15:30:00Z` */
const isoUtc = (d: Date): string => d.toISOString().replace(/\.\d+Z$/, 'Z');
/** `20261230T153000Z` */
const basicUtc = (d: Date): string => isoUtc(d).replace(/[-:]/g, '');

/** Outlook shows a `+` as a plus sign, so blanks go as `%20` (no `URLSearchParams`). */
const query = (params: Record<string, string>): string =>
  Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

export function googleCalendarUrl(e: CalendarEvent): string {
  return `https://calendar.google.com/calendar/render?${query({
    action: 'TEMPLATE', text: e.title, dates: `${basicUtc(e.start)}/${basicUtc(endOf(e))}`, details: `${e.text}\n${e.url}`,
  })}`;
}

export function outlookCalendarUrl(e: CalendarEvent): string {
  return `https://outlook.live.com/calendar/0/action/compose?${query({
    path: '/calendar/action/compose', rru: 'addevent', subject: e.title, startdt: isoUtc(e.start), enddt: isoUtc(endOf(e)), body: `${e.text}\n${e.url}`,
  })}`;
}

const escapeText = (s: string): string => s.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n');

/** RFC 5545 folds a line after 75 octets; the next one starts with a blank. No character is cut in half. */
function fold(line: string): string {
  const bytes = new TextEncoder();
  let out = '';
  let width = 0;
  for (const ch of line) {
    const w = bytes.encode(ch).length;
    if (width + w > 75) {
      out += '\r\n ';
      width = 1;
    }
    out += ch;
    width += w;
  }
  return out;
}

/** The `.ics` file. The UID follows the start, so adding the same time twice gives one appointment. */
export function icsFile(e: CalendarEvent, now: Date): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Verse Companion//Look again//EN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:look-again-${basicUtc(e.start)}@versecompanion`,
    `DTSTAMP:${basicUtc(now)}`,
    `DTSTART:${basicUtc(e.start)}`,
    `DTEND:${basicUtc(endOf(e))}`,
    `SUMMARY:${escapeText(e.title)}`,
    `DESCRIPTION:${escapeText(`${e.text}\n${e.url}`)}`,
    `URL:${e.url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(e.title)}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].map((line) => `${fold(line)}\r\n`).join('');
}
