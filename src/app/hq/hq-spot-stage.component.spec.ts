import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { CodexService } from '../codex/codex.service';
import { UpcomingShipsService } from '../codex/upcoming-ships.service';
import { HangarService } from '../hangar/hangar.service';
import { HangarRoleLoadout } from '../hangar/hangar.types';
import { HqSpotStageComponent } from './hq-spot-stage.component';

describe('HqSpotStageComponent', () => {
  async function setup(opts: { sets?: HangarRoleLoadout[] } = {}) {
    const hangar = {
      ships: signal([]),
      recentSets: signal(opts.sets ?? []),
      recentShips: signal([]),
      roleLoadouts: signal(opts.sets ?? []),
      flagshipClassName: signal<string | null>(null),
      loading: signal(false),
      error: signal<string | null>(null),
      loadAll: vi.fn().mockName('loadAll').mockResolvedValue(undefined),
      markShipPicked: vi.fn().mockName('markShipPicked'),
      markSetPicked: vi.fn().mockName('markSetPicked'),
    };
    const codex = {
      build: signal(null),
      loadCurrentBuild: vi.fn().mockName('loadCurrentBuild').mockResolvedValue(undefined),
      getShipsByClassNames: vi.fn().mockName('getShipsByClassNames').mockResolvedValue(new Map()),
      previewUrl: () => null,
    };
    TestBed.configureTestingModule({
      imports: [HqSpotStageComponent],
      providers: [
        provideRouter([]),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
        { provide: HangarService, useValue: hangar },
        { provide: CodexService, useValue: codex },
        {
          provide: UpcomingShipsService,
          useValue: { ensureLoaded: () => Promise.resolve(), stageArtFor: () => ({ src: null, fallbacks: [] }) },
        },
      ],
    });
    const fixture = TestBed.createComponent(HqSpotStageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, codex, el: fixture.nativeElement as HTMLElement };
  }

  it('loads the current build and renders both stages', async () => {
    const { el, codex } = await setup();
    expect(codex.loadCurrentBuild).toHaveBeenCalled();
    expect(el.querySelectorAll('sc-codex-stage').length).toBe(2);
  });

  it('shows empty-state CTAs as real anchors into hangar, locker and codex', async () => {
    const { el } = await setup();
    const hrefs = Array.from(el.querySelectorAll('a.stage-cta')).map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/hq/hangar', '/codex', '/hq/locker']);
  });

  it('keeps the archive line on one row in a narrow stage, clear of the title above it', async () => {
    const { el, fixture } = await setup();
    el.style.width = '320px';
    fixture.detectChanges();
    const line = el.querySelector<HTMLElement>('.archive-line')!;
    const links = Array.from(line.querySelectorAll('a'));
    expect(line.scrollWidth).toBeGreaterThan(line.clientWidth);
    const lineBox = line.getBoundingClientRect();
    for (const a of links) {
      const r = a.getBoundingClientRect();
      expect(r.top + r.height / 2).toBeGreaterThanOrEqual(lineBox.top);
      expect(r.top).toBeLessThan(links[0].getBoundingClientRect().bottom);
    }
  });

  it('keeps the archive quick-access links', async () => {
    const { el } = await setup();
    const hrefs = Array.from(el.querySelectorAll('a.archive-line__link')).map((a) => a.getAttribute('href') ?? '');
    expect(hrefs.some((h) => h.startsWith('/codex/index?kind=ship'))).toBe(true);
    expect(hrefs.some((h) => h.startsWith('/codex/index?kind=armor'))).toBe(true);
  });
});
