import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import type { StabilityVerdict } from '../../../news/patch-stability';
import type { VerseNewsItem } from '../../../news/news.service';
import type { VerseChannelInfo } from '../../data/verse.models';
import { ACC_TRANSITION_MS } from './briefing-accordion';
import { BriefingHubComponent } from './briefing-hub.component';
import { daysSince, eventSortAt, hubChannel, hubChannels, hubEntries } from './briefing-hub';
import type { VerseEvent } from '../../../news/news-events';
import { VerseEventsService } from '../../../news/verse-events.service';

const NOW = Date.parse('2026-10-28T12:00:00Z');
const known = ['4.10', '4.9'];
const noVerdict = (): StabilityVerdict | null => null;

const build = (version: string, replies: number, extra: Partial<VerseChannelInfo> = {}): VerseChannelInfo => ({
  version, startedAt: '2026-10-23T12:00:00Z', threadFirstAt: '2026-10-23T12:00:00Z', wave: 1, replies, votes: 0,
  ticketShare: 0.2, ticketVoteShare: 0.1, previous: null, ...extra,
});

describe('Verse hub — channel info (Hotfix / PTU / Evocati)', () => {
  it('daysSince counts whole days and tolerates garbage', () => {
    expect(daysSince('2026-10-23T12:00:00Z', NOW)).toBe(5);
    expect(daysSince('2026-10-28T11:00:00Z', NOW)).toBe(0);
    expect(daysSince('2026-10-30T00:00:00Z', NOW)).toBe(0);
    expect(daysSince(null, NOW)).toBeNull();
    expect(daysSince('nope', NOW)).toBeNull();
  });

  it('compares a build with the previous build of its own channel and takes since + wave from the info', () => {
    const info = {
      ptu: build('4.10.3', 121, {
        wave: 2,
        previous: { version: '4.10.2', startedAt: '2026-09-25T12:00:00Z', threadFirstAt: '2026-09-25T12:00:00Z', wave: null, replies: 382, votes: 0, ticketShare: 0.5, ticketVoteShare: 0.5, endedAt: '2026-10-23T12:00:00Z' },
      }),
    };
    const ptu = hubChannel('ptu', { live: '4.10.2' }, known, noVerdict, info, NOW);
    expect([ptu.version, ptu.line, ptu.sinceDays, ptu.wave]).toEqual(['4.10.3', '4.10', 5, 2]);
    expect(ptu.chip?.previousLabel).toBe('4.10.2 PTU');
    expect(ptu.chip?.percent).not.toBeNull();
    expect(ptu.chip?.previous).not.toBeNull();
    expect(ptu.chip?.early, 'a PTU build is provisional by nature').toBe(true);
    expect(ptu.chip?.finished).toBe(false);
  });

  it('shows "–" for what is missing: no predecessor, too few replies, no ticket data, no wave on a hotfix', () => {
    const lone = hubChannel('evocati', {}, known, noVerdict, { evocati: build('4.11', 40) }, NOW);
    expect(lone.chip, 'Evocati has no chip').toBeNull();
    const first = hubChannel('ptu', {}, known, noVerdict, { ptu: build('4.11', 40) }, NOW);
    expect(first.chip?.previous).toBeNull();
    expect(first.chip?.percent).not.toBeNull();
    const thin = hubChannel('ptu', {}, known, noVerdict, { ptu: build('4.11', 3) }, NOW);
    expect(thin.chip?.percent, 'too few replies → "Zu wenig Daten"').toBeNull();
    const noTickets = hubChannel('ptu', {}, known, noVerdict, { ptu: build('4.11', 80, { ticketShare: null }) }, NOW);
    expect(noTickets.chip?.percent).toBeNull();
    const hot = hubChannel('hotfix', { live: '4.10.2' }, known, noVerdict, { hotfix: build('4.10.2', 339, { wave: 4 }) }, NOW);
    expect(hot.wave).toBeNull();
    expect(hot.sinceDays).toBe(5);
  });

  it('keeps the quiet slot for a channel without info or version, and the old fallback for a digest without channelInfo', () => {
    const rows = hubChannels({ live: '4.10.2', ptu: '4.11.0' }, known, noVerdict, { evocati: build('4.12', 100) }, NOW);
    expect(rows.map((r) => r.version)).toEqual([null, '4.11.0', '4.12']);
    expect(rows[1].sinceDays).toBeNull();
    expect(rows[1].chip?.percent, 'no channelInfo → no number').toBeNull();
    expect(rows[2].chip).toBeNull();
  });
});

describe('BriefingHubComponent — news accordion', () => {
  it('clips the open entry to rounded corners, also its image zoom and gradient', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideTranslateService({})] });
    const fixture = TestBed.createComponent(BriefingHubComponent);
    const item = { id: 'n1', title: 'News', thumbnail: null, publishedAt: new Date(NOW).toISOString() };
    fixture.componentRef.setInput('news', [item] as unknown as VerseNewsItem[]);
    fixture.detectChanges();
    const css = getComputedStyle((fixture.nativeElement as HTMLElement).querySelector('.acc-i.open .acc-a')!);
    expect(css.overflow).toBe('hidden');
    expect(css.borderTopLeftRadius).toBe('6px');
    const img = getComputedStyle((fixture.nativeElement as HTMLElement).querySelector('.acc-i.open .acc-img')!);
    expect(parseFloat(img.top)).toBeGreaterThan(0);
  });

  it('animates for exactly ACC_TRANSITION_MS', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideTranslateService({})] });
    const fixture = TestBed.createComponent(BriefingHubComponent);
    const item = { id: 'n1', title: 'News', thumbnail: null, publishedAt: new Date(NOW).toISOString() };
    fixture.componentRef.setInput('news', [item] as unknown as VerseNewsItem[]);
    fixture.detectChanges();
    const row = (fixture.nativeElement as HTMLElement).querySelector('.acc-i')!;
    expect(parseFloat(getComputedStyle(row).transitionDuration) * 1000).toBe(ACC_TRANSITION_MS);
  });
});

describe('BriefingHubComponent — news markers (feedback #462)', () => {
  it('marks reward posts and pledge-store offers in the accordion, the open entry included', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideTranslateService({})] });
    const fixture = TestBed.createComponent(BriefingHubComponent);
    const at = new Date(NOW).toISOString();
    const news = [
      { id: '21461', title: 'Luminalia 2956 - Glow & Behold', summary: 'Let the ceremonial lamps burn bright.', channel: 'comm-link', reward: 'both', thumbnail: null, publishedAt: at },
      { id: 'spec-1', title: 'Luminalia 2956: Celebrate the Glow Festival With Us!', channel: 'spectrum', thumbnail: null, publishedAt: at },
      { id: '20943', title: 'Monthly Store Bundle 2026', channel: 'comm-link', thumbnail: null, publishedAt: at },
      { id: '1', title: 'RSI Constellation Mk V', channel: 'comm-link', thumbnail: null, publishedAt: at },
    ];
    fixture.componentRef.setInput('news', news as unknown as VerseNewsItem[]);
    fixture.detectChanges();
    const rows = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.acc-i')];
    const kinds = rows.map((r) => r.querySelector('sc-reward-badge')?.getAttribute('data-kind') ?? null);
    // The Spectrum thread over the comm-link never takes its reward badge (feedback #464).
    expect(kinds).toEqual(['reward', null, 'store', null]);
    expect(rows[0].classList.contains('open')).toBe(true);
    // Inside the row's link: nothing focusable may nest in the anchor.
    expect(rows[0].querySelector('sc-reward-badge [tabindex]')).toBeNull();
  });
});

describe('BriefingHubComponent — channel rows', () => {
  function render(channels: ReturnType<typeof hubChannels>): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideTranslateService({})] });
    const t = TestBed.inject(TranslateService);
    t.setTranslation('en', {
      verse: {
        hub: {
          channel: { hotfix: 'Hotfix', ptu: 'PTU', evocati: 'Evocati' },
          liveSince: 'for {{n}} days', liveSinceOne: 'for 1 day', liveSinceToday: 'since today',
          wave: 'Wave {{n}}', channelOff: 'none running',
        },
      },
    });
    t.use('en');
    const fixture = TestBed.createComponent(BriefingHubComponent);
    fixture.componentRef.setInput('channels', channels);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('prints since-days and wave in the row, "–" when unknown, and keeps the quiet slot', () => {
    const info = { ptu: build('4.10.3', 121, { wave: 2 }) };
    const el = render(hubChannels({ live: '4.10.2', evocati: '4.11' }, known, noVerdict, info, NOW));
    const ptu = el.querySelector('.ch[data-ch="ptu"]')!;
    expect(ptu.querySelector('.ch-id')!.textContent).toContain('for 5 days');
    expect(ptu.querySelector('.ch-id')!.textContent).toContain('Wave 2');
    expect(ptu.querySelector('sc-stability-chip .chip')!.textContent).toMatch(/\d+ %/);
    expect(ptu.querySelector('sc-stability-chip .chip')!.classList.contains('early')).toBe(true);
    const evo = el.querySelector('.ch[data-ch="evocati"]')!;
    expect(evo.querySelector('.ch-id span')!.textContent!.trim()).toBe('–');
    expect(evo.querySelector('sc-stability-chip'), 'Evocati row without chip').toBeNull();
    expect(el.querySelector('.ch.off[data-ch="hotfix"] .quiet')!.textContent).toContain('none running');
  });

  it('sets the right side of a row flush right: the quiet note and the chip end on the row edge', () => {
    const info = { ptu: build('4.10.3', 121, { wave: 2 }) };
    const el = render(hubChannels({ live: '4.10.2', evocati: '4.11' }, known, noVerdict, info, NOW));
    const right = (sel: string) => el.querySelector(sel)!.getBoundingClientRect().right;
    expect(right('.ch.off[data-ch="hotfix"] .quiet')).toBeCloseTo(right('.ch.off[data-ch="hotfix"]'), 0);
    expect(right('.ch[data-ch="ptu"] .ch-chip')).toBeCloseTo(right('.ch[data-ch="ptu"]'), 0);
  });
  it('puts the stability chip of the live patch card flush right', () => {
    // The live chip comes from the stability verdicts, which this fixture has none of: it borrows the chip of a PTU build.
    const { chip: borrowed } = hubChannel('ptu', {}, known, noVerdict, { ptu: build('4.11', 40) }, NOW);
    const live = { ...hubChannel('live', { live: '4.10.2' }, known, noVerdict, undefined, NOW), chip: borrowed };
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideTranslateService({})] });
    const fixture = TestBed.createComponent(BriefingHubComponent);
    fixture.componentRef.setInput('live', live);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const chip = el.querySelector('.feat-h sc-stability-chip')!;
    expect(chip.getBoundingClientRect().right).toBeCloseTo(el.querySelector('.feat-h')!.getBoundingClientRect().right, 0);
  });
});

describe('Verse hub — in-game events among the news (feedback #466)', () => {
  const DAY = 86_400_000;
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const event = (id: string, start: number, end: number, extra: Partial<VerseEvent> = {}): VerseEvent => ({
    id, kind: 'seasonal', name: id, start: day(start), end: day(end), dateStatus: 'confirmed', freeFly: false,
    url: '', summary: { en: '', de: '' }, image: null, ...extra,
  });
  const post = (id: string, ageDays: number) =>
    ({ id, title: id, channel: 'comm-link', thumbnail: null, publishedAt: new Date(NOW - ageDays * DAY).toISOString() }) as unknown as VerseNewsItem;

  it('a running event ranks as yesterday at the oldest, however long ago it began', () => {
    expect(eventSortAt(event('long', NOW - 30 * DAY, NOW + 5 * DAY), NOW)).toBe(NOW - DAY);
    const fresh = event('fresh', NOW, NOW + 5 * DAY);
    expect(eventSortAt(fresh, NOW)).toBe(Date.parse(`${fresh.start}T00:00:00Z`));
  });

  it('an upcoming event ranks like a post as old as it is far away', () => {
    expect(eventSortAt(event('soon', NOW + 3 * DAY, NOW + 9 * DAY), NOW)).toBe(NOW - 3 * DAY);
  });

  it('sorts events in by that date, caps them at two and the list at four rows', () => {
    const running = [event('fest', NOW - 20 * DAY, NOW + 9 * DAY), event('expo', NOW - 2 * DAY, NOW + 9 * DAY), event('third', NOW - 2 * DAY, NOW + 9 * DAY)];
    const upcoming = [event('later', NOW + 53 * DAY, NOW + 60 * DAY)];
    const rows = hubEntries([post('a', 0.5), post('b', 5), post('c', 6), post('d', 7)], { running, upcoming }, NOW);
    expect(rows.map((r) => r.id)).toEqual(['n:a', 'e:fest', 'e:expo', 'n:b']);
    expect(rows.filter((r) => r.kind === 'event').every((r) => r.kind === 'event' && r.phase === 'running')).toBe(true);
  });

  // Feedback #535, the state of 2026-12-22: fresh posts all day, the calendar two weeks and the Drops three weeks old.
  const LUM = 'https://robertsspaceindustries.com/comm-link/transmission/21461-Luminalia-2956';
  const reward = (id: string, url: string, title: string, ageDays: number, endsIn: number) =>
    ({ ...post(id, ageDays), url, title, reward: 'account', rewardWindow: { start: day(NOW - 12 * DAY), end: day(NOW + endsIn * DAY) } }) as VerseNewsItem;
  const calendar = reward('21461', LUM, 'Luminalia 2956 - Glow & Behold', 14, 0);
  const drops = reward('21470', 'https://robertsspaceindustries.com/comm-link/transmission/21470-Twitch-Drops', 'Twitch Drops: Luminalia 2956', 21, 11);
  const fresh = [post('a', 0.1), post('b', 0.2), post('c', 0.3), post('d', 0.4)];
  const none = { running: [], upcoming: [] };

  it('keeps the gift calendar and the Twitch Drops in the news while they run, also on a busy day', () => {
    const rows = hubEntries(fresh, none, NOW, 4, [...fresh, calendar, drops]);
    expect(rows.map((r) => r.id)).toEqual(['n:a', 'n:b', 'n:21461', 'n:21470']);
    expect(rows.map((r) => (r.kind === 'news' ? r.until : null))).toEqual([null, null, day(NOW), day(NOW + 11 * DAY)]);
    // Their run over: back to the newest posts.
    expect(hubEntries(fresh, none, NOW + 20 * DAY, 4, [...fresh, calendar, drops]).map((r) => r.id)).toEqual(['n:a', 'n:b', 'n:c', 'n:d']);
  });

  it('shows an event and the post it links to as one row', () => {
    const lum = event('lum', NOW - 12 * DAY, NOW, { url: LUM });
    const rows = hubEntries([...fresh.slice(0, 3), calendar], { running: [lum], upcoming: [] }, NOW, 4, [...fresh, calendar, drops]);
    expect(rows.map((r) => r.id)).toEqual(['n:a', 'n:b', 'e:lum', 'n:21470']);
  });

  it('renders an event row with its tags as a real anchor to its RSI post', () => {
    const now = Date.now();
    const ev = event('Luminalia 2956', now - 3 * DAY, now + 10 * DAY, { url: 'https://robertsspaceindustries.com/comm-link/x' });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTranslateService({}),
        { provide: VerseEventsService, useValue: { teaser: () => ({ running: [ev], upcoming: [] }), load: () => Promise.resolve() } },
      ],
    });
    const fixture = TestBed.createComponent(BriefingHubComponent);
    fixture.componentRef.setInput('news', [{ ...post('old', 0), publishedAt: new Date(now - 5 * DAY).toISOString() }]);
    fixture.detectChanges();
    const rows = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.acc-i')];
    expect(rows.map((r) => r.getAttribute('data-kind'))).toEqual(['event', 'news']);
    const a = rows[0].querySelector('a.acc-a')!;
    expect(a.getAttribute('href')).toBe(ev.url);
    expect(a.getAttribute('target')).toBe('_blank');
    // Luminalia is a website calendar, Twitch Drops and a contest: a reward, but no "Ingame" and no counter-tag (feedback #535).
    expect([...a.querySelectorAll('sc-reward-badge')].map((b) => b.getAttribute('data-kind'))).toEqual(['reward']);
    expect((fixture.nativeElement as HTMLElement).querySelector('sc-events-teaser'), 'no separate band any more').toBeNull();
  });
});
