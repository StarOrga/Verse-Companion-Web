import de from '../../../../../public/i18n/de.json';
import en from '../../../../../public/i18n/en.json';
import { ACTS } from './firework-acts';
import { HOLIDAYS, HolidayId, LUNAR_NEW_YEAR, easterSunday, holidayOn, seasonOf } from './holidays';

/** The days of a year on which a holiday runs, as month * 100 + day. */
const daysOf = (year: number, holiday: HolidayId): number[] => {
  const out: number[] = [];
  for (const d = new Date(year, 0, 1, 12); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    if (holidayOn(d) === holiday) out.push((d.getMonth() + 1) * 100 + d.getDate());
  }
  return out;
};

describe('the holidays', () => {
  it('run through their whole days, from midnight to midnight', () => {
    expect(holidayOn(new Date(2026, 11, 30, 23, 59))).toBeNull();
    expect(holidayOn(new Date(2026, 11, 31, 0, 0))).toBe('newYear');
    expect(holidayOn(new Date(2027, 0, 1, 23, 59))).toBe('newYear');
    expect(holidayOn(new Date(2027, 0, 2, 0, 0))).toBeNull();
    expect(holidayOn(new Date(2027, 11, 23, 23, 59))).toBeNull();
    expect(holidayOn(new Date(2027, 11, 24, 0, 0))).toBe('christmas');
    expect(holidayOn(new Date(2027, 11, 26, 23, 59))).toBe('christmas');
    expect(holidayOn(new Date(2027, 11, 27, 0, 0))).toBeNull();
    // The clocks change on Easter Sunday 2027 in Europe.
    expect(holidayOn(new Date(2027, 2, 25, 23, 59))).toBeNull();
    expect(holidayOn(new Date(2027, 2, 26, 0, 0))).toBe('easter');
    expect(holidayOn(new Date(2027, 2, 29, 23, 59))).toBe('easter');
    expect(holidayOn(new Date(2027, 2, 30, 0, 0))).toBeNull();
  });

  it('fall on the days of 2027', () => {
    expect(daysOf(2027, 'newYear')).toEqual([101, 1231]);
    expect(daysOf(2027, 'lunar')).toEqual([205, 206]);
    expect(daysOf(2027, 'valentine')).toEqual([214]);
    expect(daysOf(2027, 'patrick')).toEqual([317]);
    expect(daysOf(2027, 'easter')).toEqual([326, 327, 328, 329]);
    expect(daysOf(2027, 'halloween')).toEqual([1031]);
    expect(daysOf(2027, 'christmas')).toEqual([1224, 1225, 1226]);
  });

  it('come back every year', () => {
    for (let year = 2027; year <= 2050; year++) {
      for (const h of HOLIDAYS) expect(daysOf(year, h).length, `${h} ${year}`).toBeGreaterThan(0);
      expect(daysOf(year, 'easter').length).toBe(4);
      expect(daysOf(year, 'valentine')).toEqual([214]);
    }
  });

  it('know the Easter Sundays, the earliest and the latest among them', () => {
    const known: Record<number, [number, number]> = { 2008: [3, 23], 2024: [3, 31], 2025: [4, 20], 2026: [4, 5], 2027: [3, 28], 2030: [4, 21], 2038: [4, 25] };
    for (const [year, [m, d]] of Object.entries(known)) expect(easterSunday(+year)).toEqual(new Date(+year, m - 1, d));
  });

  it('keep the lunar new year between 21 January and 20 February, never more than a day from the browser\'s calendar', () => {
    const fmt = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric' });
    for (const [year, v] of Object.entries(LUNAR_NEW_YEAR)) {
      expect(v >= 121 && v <= 220, year).toBe(true);
      const near = [-1, 0, 1].some((off) => {
        const parts = fmt.formatToParts(new Date(+year, Math.floor(v / 100) - 1, (v % 100) + off, 12));
        return parts.find((p) => p.type === 'month')?.value === '1' && parts.find((p) => p.type === 'day')?.value === '1';
      });
      expect(near, year).toBe(true);
    }
  });

  it('share one season across the turn of the year only', () => {
    expect(seasonOf('newYear', new Date(2026, 11, 31))).toBe(seasonOf('newYear', new Date(2027, 0, 1)));
    expect(seasonOf('christmas', new Date(2027, 11, 24))).not.toBe(seasonOf('christmas', new Date(2028, 11, 24)));
    expect(seasonOf('christmas', new Date(2027, 11, 24))).not.toBe(seasonOf('easter', new Date(2027, 2, 28)));
  });

  it('have all their words in both languages', () => {
    for (const table of [de, en]) {
      const words = table.fireworks as unknown as Record<string, Record<string, unknown>>;
      for (const h of HOLIDAYS) {
        for (const k of ['day', 'title', 'open']) expect(words[h][k], `${h}.${k}`).toBeTruthy();
        for (const act of ACTS) for (const k of ['launch', 'name']) expect((words[h][k] as Record<string, string>)[act], `${h}.${k}.${act}`).toBeTruthy();
      }
    }
  });
});
