import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { ReleaseNotesService, ReleaseNotes } from './release-notes.service';
import { ScDatePipe } from '../core/locale/sc-date.pipe';
import { ReleaseNotesComponent } from './release-notes.component';

const SAMPLE: ReleaseNotes = {
  generatedFrom: 'CHANGELOG.md',
  current: '0.26.1',
  releases: [
    {
      version: '0.26.1',
      date: '2026-07-07',
      sections: [{ category: 'Changed', label: '', items: [{ title: 'Telemetry.', text: 'Segmented control.' }] }],
    },
    {
      version: '0.25.0',
      date: '2026-07-06',
      sections: [{ category: 'Migrations / infra', label: '', items: [{ title: '', text: 'DB stuff.' }] }],
    },
  ],
};

describe('ReleaseNotesService', () => {
  let svc: ReleaseNotesService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [ReleaseNotesService, provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    svc = TestBed.inject(ReleaseNotesService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('fetches release-notes.json and caches it (single request)', async () => {
    const p1 = svc.load();
    http.expectOne('release-notes.json').flush(SAMPLE);
    expect(await p1).toEqual(SAMPLE);
    expect(svc.notes()?.current).toBe('0.26.1');

    // Second call must not hit the network again.
    const cached = await svc.load();
    http.expectNone('release-notes.json');
    expect(cached).toEqual(SAMPLE);
  });

  it('resolves to null on HTTP error without throwing', async () => {
    const p = svc.load();
    http.expectOne('release-notes.json').error(new ProgressEvent('fail'));
    expect(await p).toBeNull();
    expect(svc.notes()).toBeNull();
  });
});

describe('ReleaseNotesComponent', () => {
  let fixture: ComponentFixture<ReleaseNotesComponent>;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ReleaseNotesComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideTranslateService(), provideRouter([])],
    });
    fixture = TestBed.createComponent(ReleaseNotesComponent);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => TestBed.resetTestingModule());

  it('shows the day the changelog names, not the UTC instant of it', () => {
    fixture.detectChanges();
    http.expectOne('release-notes.json').flush(SAMPLE);
    return vi.waitFor(() => {
      fixture.detectChanges();
      // A Date built from the bare string is UTC midnight: the day before west of Greenwich.
      const spy = vi.spyOn(ScDatePipe.prototype, 'transform');
      fixture.componentInstance.today.set(new Date());
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll('time.date').length).toBe(2);
      expect(spy.mock.calls.map((c) => c[0])).toContain('2026-07-07');
      spy.mockRestore();
    });
  });

  it('maps standard categories to a kind and leaves custom ones unmapped', () => {
    const c = fixture.componentInstance;
    expect(c.kind('Changed')).toBe('changed');
    expect(c.kind('Added')).toBe('added');
    expect(c.kind('Security')).toBe('security');
    expect(c.kind('Migrations / infra')).toBeNull();
    expect(c.kind('Deploy')).toBeNull();
  });

  it('shows an error state with retry instead of the empty state when the load fails, then recovers', async () => {
    fixture.detectChanges();
    http.expectOne('release-notes.json').error(new ProgressEvent('fail'));
    await fixture.whenStable();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelector('.empty')).toBeNull();

    el.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    http.expectOne('release-notes.json').flush(SAMPLE);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelectorAll('.release').length).toBe(2);
  });

  it('renders each version label as an anchor to its own fragment', async () => {
    fixture.detectChanges();
    http.expectOne('release-notes.json').flush(SAMPLE);
    await fixture.whenStable();
    fixture.detectChanges();
    const a = fixture.nativeElement.querySelector('.release a.ver') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toContain('#v0.26.1');
  });

  it('renders one timeline entry per release after load', async () => {
    fixture.detectChanges(); // triggers ngOnInit → load()
    http.expectOne('release-notes.json').flush(SAMPLE);
    await fixture.whenStable();
    fixture.detectChanges();

    const releases = fixture.nativeElement.querySelectorAll('.release');
    expect(releases.length).toBe(2);
    expect(fixture.nativeElement.textContent).toContain('v0.26.1');
    expect(fixture.nativeElement.textContent).toContain('Segmented control.');
  });

  it('renders 5 releases first, loads 5 more per batch, folds all but the newest 3', async () => {
    const many: ReleaseNotes = {
      generatedFrom: 'CHANGELOG.md',
      current: '1.12.0',
      releases: Array.from({ length: 12 }, (_, i) => ({
        version: `1.${12 - i}.0`,
        date: '2026-01-01',
        sections: [{ category: 'Added', label: `Head ${12 - i}`, items: [{ title: '', text: `Body ${12 - i}.` }] }],
      })),
    };
    fixture.detectChanges();
    http.expectOne('release-notes.json').flush(many);
    await fixture.whenStable();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.release').length).toBe(5);
    expect(fixture.componentInstance.hiddenCount()).toBe(7);
    // Newest 3 open (full text), the other 2 folded (headline only).
    expect(el.querySelectorAll('.rel-body').length).toBe(3);
    expect(el.querySelectorAll('.rel-folded').length).toBe(2);
    expect(el.textContent).toContain('Body 12.');
    expect(el.textContent).not.toContain('Body 9.');
    expect(el.textContent).toContain('Head 9');

    // Expanding a folded release reveals its text (aria-expanded flips).
    const buttons = el.querySelectorAll<HTMLButtonElement>('.expander');
    expect(buttons[3].getAttribute('aria-expanded')).toBe('false');
    buttons[3].click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Body 9.');

    // The fallback button loads the next batch, then the rest.
    el.querySelector<HTMLButtonElement>('.load-more')!.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.release').length).toBe(10);
    el.querySelector<HTMLButtonElement>('.load-more')!.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.release').length).toBe(12);
    expect(el.querySelector('.load-more')).toBeNull();
  });

  it('shows the week notice only when the current week has entries', async () => {
    fixture.componentInstance.today.set(new Date(2026, 6, 8));
    fixture.detectChanges();
    http.expectOne('release-notes.json').flush(SAMPLE);
    await fixture.whenStable();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('sc-release-week')).not.toBeNull();
    expect(el.querySelectorAll('sc-release-week .topic').length).toBe(1);

    fixture.componentInstance.today.set(new Date(2026, 7, 20));
    fixture.detectChanges();
    expect(el.querySelector('sc-release-week')).toBeNull();
  });

  it('opens with the release tally, whose numbers count up to their final values', async () => {
    fixture.detectChanges();
    http.expectOne('release-notes.json').flush(SAMPLE);
    await fixture.whenStable();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const stats = el.querySelector('sc-release-stats');
    expect(stats).not.toBeNull();
    expect(stats!.compareDocumentPosition(el.querySelector('.timeline')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(stats!.querySelectorAll('.tile').length).toBe(3);
    // Two web releases one day apart: 2 so far, one minor, no major yet, the record day holds one.
    await vi.waitFor(
      () => {
        fixture.detectChanges();
        const big = [...stats!.querySelectorAll('.big')].map((b) => b.textContent?.trim());
        expect(big).toEqual(['2', '1']);
      },
      { timeout: 4000, interval: 100 },
    );
    expect(stats!.textContent).toContain('releaseNotes.stats.noMajor');
    expect(stats!.textContent).toContain('releaseNotes.stats.everyDay');
  });

  it('renders an entry link as a real anchor and tags entries of the other apps', async () => {
    const notes: ReleaseNotes = {
      generatedFrom: 'CHANGELOG.md',
      current: '2.0.0',
      releases: [
        {
          version: '2.0.0',
          date: '2026-01-01',
          sections: [
            {
              category: 'Added',
              label: '',
              items: [
                { title: '', text: 'News teaser.', area: 'news', link: '/verse/news?filter=events#top' },
                { title: '', text: 'Data Uploader 1.0: faster.', area: 'uploader' },
              ],
            },
          ],
        },
      ],
    };
    fixture.detectChanges();
    http.expectOne('release-notes.json').flush(notes);
    await fixture.whenStable();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const links = el.querySelectorAll<HTMLAnchorElement>('.items a.item-link');
    expect(links.length).toBe(1);
    expect(links[0].getAttribute('href')).toBe('/verse/news?filter=events#top');
    const tags = el.querySelectorAll('.items .app-tag');
    expect(tags.length).toBe(1);
    expect(tags[0].textContent).toContain('releaseNotes.area.uploader');
  });
});
