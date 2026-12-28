import { Release } from './release-notes.service';
import { interval, releaseStats } from './release-stats';

const rel = (version: string, date: string, ...texts: string[]): Release => ({
  version,
  date,
  sections: [{ category: 'Fixed', label: '', items: texts.map((text) => ({ title: '', text })) }],
});

describe('release-stats', () => {
  it('returns null without a dated web release', () => {
    expect(releaseStats([])).toBeNull();
    expect(releaseStats([rel('desktop-0.4.5', '2026-05-28', 'Tool.')])).toBeNull();
  });

  it('counts web releases, prefixed headings and app versions named in entries once each', () => {
    const stats = releaseStats([
      rel('0.3.0', '2026-05-30', 'Data Uploader 0.88.1: tooltips wait.', 'Browser extension 0.1.5: new host.'),
      rel('0.2.1', '2026-05-29', 'Data Uploader 0.88.1 again.', 'Ships wallpaper-app 0.4.2.', 'Starscape 0.12.0 needed.'),
      rel('desktop-0.4.5', '2026-05-28', 'Desktop-Tool v0.4.5 note.'),
      rel('0.2.0', '2026-05-28', 'hub published desktop-v0.1.3-dev; extensions up to 0.1.3 still talk.'),
      rel('0.1.0', '2026-05-27', 'Start.'),
    ])!;
    expect(stats.apps).toEqual([
      { app: 'web', count: 4 },
      { app: 'uploader', count: 2 },
      { app: 'starscape', count: 2 },
      { app: 'extension', count: 1 },
    ]);
    expect(stats.total).toBe(9);
  });

  it('averages each kind of bump over the span of the web releases', () => {
    const stats = releaseStats([
      rel('0.3.1', '2026-01-11'),
      rel('0.3.0', '2026-01-09'),
      rel('0.2.2', '2026-01-05'),
      rel('0.2.1', '2026-01-03'),
      rel('0.2.0', '2026-01-02'),
      rel('0.1.0', '2026-01-01'),
    ])!;
    // 10 days, 2 minors (0.2.0, 0.3.0), 3 patches; the first release counts as none.
    expect(stats.minor).toEqual({ count: 2, days: 5 });
    expect(stats.patch?.count).toBe(3);
    expect(stats.patch?.days).toBeCloseTo(10 / 3, 5);
    expect(stats.major).toBeNull();
    expect(stats.currentMajor).toBe(0);
  });

  it('counts a raised major as a major, not a minor', () => {
    const stats = releaseStats([rel('1.0.0', '2026-03-01'), rel('0.9.0', '2026-02-01'), rel('0.8.0', '2026-01-01')])!;
    expect(stats.major).toEqual({ count: 1, days: 59 });
    expect(stats.minor?.count).toBe(1);
    expect(stats.patch).toBeNull();
    expect(stats.currentMajor).toBe(1);
  });

  it('picks the busiest day, newest on a tie', () => {
    const stats = releaseStats([
      rel('0.1.4', '2026-02-03'),
      rel('0.1.3', '2026-02-03'),
      rel('0.1.2', '2026-02-01'),
      rel('0.1.1', '2026-02-01'),
      rel('0.1.0', '2026-01-30'),
    ])!;
    expect(stats.record).toEqual({ date: '2026-02-03', count: 2 });
  });

  it('expresses an interval in hours under a day and in days from there', () => {
    expect(interval(0.41)).toEqual({ unit: 'hours', value: 10, digits: 0 });
    expect(interval(1 / 24)).toEqual({ unit: 'hour', value: 1, digits: 0 });
    expect(interval(0.001)).toEqual({ unit: 'hour', value: 1, digits: 0 });
    expect(interval(1.02)).toEqual({ unit: 'day', value: 1, digits: 0 });
    expect(interval(2.46)).toEqual({ unit: 'days', value: 2.5, digits: 1 });
    expect(interval(14.6)).toEqual({ unit: 'days', value: 15, digits: 0 });
  });
});
