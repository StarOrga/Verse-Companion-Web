import { Release } from './release-notes.service';
import { excerpt, isoWeek, weekSummary } from './release-week';

const rel = (version: string, date: string, sections: Release['sections']): Release => ({ version, date, sections });
// Saturday of ISO week 51/2026 (Mon 2026-12-14 … Sun 2026-12-20).
const TODAY = new Date(2026, 11, 19, 15, 0);

describe('release-week', () => {
  it('computes ISO weeks across year boundaries', () => {
    expect(isoWeek(TODAY).week).toBe(51);
    expect(isoWeek(new Date(2026, 0, 1)).week).toBe(1);
    expect(isoWeek(new Date(2027, 0, 1)).week).toBe(53);
    expect(isoWeek(new Date(2027, 0, 1)).year).toBe(2026);
  });

  it('returns null when the current week has no entries', () => {
    const releases = [rel('1.0.0', '2026-12-13', [{ category: 'Added', label: '', items: [{ title: '', text: 'Old.' }] }])];
    expect(weekSummary(releases, TODAY)).toBeNull();
  });

  it("ranks the week's topics by weight, keeps general last and quotes the heaviest entry", () => {
    const releases = [
      rel('1.0.4', '2026-12-19', [{ category: 'Fixed', label: '', items: [{ title: '', text: 'News: a fix.', area: 'news', link: '/verse/news' }] }]),
      rel('1.0.3', '2026-12-18', [
        {
          category: 'Fixed',
          label: '',
          items: [
            { title: '', text: 'Infra tweak.' },
            { title: '', text: 'Another infra tweak.' },
            { title: '', text: 'A third.' },
            { title: '', text: 'A fourth.' },
          ],
        },
      ]),
      rel('1.0.2', '2026-12-16', [{ category: 'Added', label: '', items: [{ title: '', text: 'News: a new teaser.', area: 'news' }] }]),
      rel('1.0.1', '2026-12-15', [{ category: 'Changed', label: '', items: [{ title: '', text: 'Search: denser list.', topic: 'Search' }] }]),
      rel('1.0.0', '2026-12-14', [{ category: 'Fixed', label: '', items: [{ title: '', text: 'Data Uploader 1.2: crash fixed.', area: 'uploader' }] }]),
      rel('0.9.9', '2026-12-13', [{ category: 'Added', label: '', items: [{ title: '', text: 'Last week.', area: 'codex' }] }]),
    ];
    const s = weekSummary(releases, TODAY)!;
    expect(s.week).toBe(51);
    expect(s.start).toBe('2026-12-14');
    expect(s.end).toBe('2026-12-20');
    expect(s.entries).toBe(8);
    expect(s.releases).toBe(5);
    expect(s.topics.map((t) => t.key)).toEqual(['area:news', 'topic:search', 'area:uploader']);
    const news = s.topics[0];
    expect(news.score).toBe(4);
    expect(news.entries).toBe(2);
    expect(news.lead.text).toBe('News: a new teaser.');
    expect(news.link).toBe('/verse/news');
  });

  it('cuts a long lead at a word boundary', () => {
    const long = 'word '.repeat(60).trim();
    const cut = excerpt({ title: '', text: long }, 40);
    expect(cut.endsWith(' …')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(42);
    expect(excerpt({ title: 'Head.', text: 'Body.' })).toBe('Head. Body.');
  });
});
