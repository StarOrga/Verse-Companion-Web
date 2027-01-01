import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ItemPathService } from '../../hq/data/item-path.service';
import { fakeItemPath } from '../../shared/item-path/item-path.testing';
import { ChangeDetectorRef, Component, input, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, ParamMap, Router, convertToParamMap, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { BehaviorSubject } from 'rxjs';
import { CodexSetComponent, SetBackLink, backLinkFor } from './codex-set.component';
import { CodexService, ResolvedEntity } from '../codex.service';
import { AuthService } from '../../auth/auth.service';
import { HangarService } from '../../hangar/hangar.service';
import { HangarRoleLoadout } from '../../hangar/hangar.types';
import { LoadoutSharePanelComponent } from '../../social/loadout-share-panel.component';
import { ArmorRatingRow, setLensStorageKey } from './set-rating';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { HqInventoryService } from '../../hq/data/hq-inventory.service';
import { HqSuppliesService } from '../../hq/hq-supplies.service';

/** Stands in for the real share panel, which pulls friends + share RPCs. */
@Component({ selector: 'sc-loadout-share-panel', standalone: true, template: '<p class="share-stub">{{ loadoutId() }}</p>' })
class SharePanelStub {
  readonly loadoutId = input.required<string>();
}

const SET_A: HangarRoleLoadout = {
  id: 'set-a',
  name: 'Tech Set',
  role: 'engineering',
  items: [
    { slot: 'helmet', className: 'Test_Helmet', kind: 'item' },
    { slot: 'core', className: 'Test_Torso', kind: 'item' },
    { slot: 'arms', className: null, kind: null },
    { slot: 'legs', className: null, kind: null },
    { slot: 'undersuit', className: null, kind: null },
    { slot: 'backpack', className: null, kind: null },
  ],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

const SET_B: HangarRoleLoadout = {
  ...SET_A,
  id: 'set-b',
  name: 'Medical Set',
  role: 'medical',
  updatedAt: '2026-01-03T00:00:00Z',
};

function makeCodexServiceStub(): Partial<CodexService> {
  return {
    resolveEntities: async () => new Map(),
    getEntityPayloads: async () => new Map(),
    listByKind: async () => ({ rows: [], count: 0 }) as never,
    countItemsByAttachType: async () => new Map(),
    listFpsCatalog: async () => [],
    armorRating: async () => ({ rows: [] }),
    buildRefresh: signal(0),
    liveMovedNotice: signal<string | null>(null),
  };
}

/** The route's param stream — `next()` it to navigate the SAME component instance. */
let params$: BehaviorSubject<ParamMap>;
let loadAllCalls: number;

async function setup(opts: {
  id: string | null;
  loadouts?: HangarRoleLoadout[];
  signedIn?: boolean;
  /** What a fresh `loadAll()` finds on the server (defaults to `loadouts`). */
  serverLoadouts?: HangarRoleLoadout[];
  /** `loadAll()` fails the way the real one does: parked in `error`, never thrown. */
  loadFails?: boolean;
  codex?: Partial<CodexService>;
}): Promise<ComponentFixture<CodexSetComponent>> {
  params$ = new BehaviorSubject(convertToParamMap({ id: opts.id ?? '' }));
  loadAllCalls = 0;
  const roleLoadouts = signal(opts.loadouts ?? []);
  const error = signal<string | null>(null);
  await TestBed.configureTestingModule({
    imports: [CodexSetComponent],
    providers: [
      provideRouter([]),
      { provide: ItemPathService, useValue: fakeItemPath() },
      provideLocationMocks(),
      provideTranslateService({}),
      { provide: CodexService, useValue: opts.codex ?? makeCodexServiceStub() },
      // The "Fehlendes in Nachschub" row: no server behind it here.
      { provide: HqSuppliesService, useValue: { items: signal([]), add: () => true } },
      { provide: HqInventoryService, useValue: { items: signal([]), loaded: signal(true), load: () => Promise.resolve() } },
      {
        provide: ActivatedRoute,
        // The subject itself, so both navigateTo() here and a spec that reaches
        // for TestBed.inject(ActivatedRoute).paramMap can move the route on.
        useValue: { paramMap: params$, snapshot: { paramMap: params$.value } },
      },
      {
        provide: AuthService,
        useValue: { user: signal(opts.signedIn === false ? null : ({ id: 'u1' } as never)) } as Partial<AuthService>,
      },
      {
        provide: HangarService,
        useValue: {
          roleLoadouts,
          recentSets: roleLoadouts,
          error,
          loadAll: async () => {
            loadAllCalls++;
            if (opts.loadFails) {
              error.set('network down');
              return;
            }
            error.set(null);
            if (opts.serverLoadouts) roleLoadouts.set(opts.serverLoadouts);
          },
          markSetPicked: () => undefined,
          setRoleLoadoutSlot: async () => null,
        } as Partial<HangarService>,
      },
    ],
  })
    .overrideComponent(CodexSetComponent, {
      remove: { imports: [LoadoutSharePanelComponent] },
      add: { imports: [SharePanelStub] },
    })
    .compileComponents();
  const fixture = TestBed.createComponent(CodexSetComponent);
  await settle(fixture);
  return fixture;
}

/** Let the page take in what just happened — pushed params, a service answer — and repaint. */
async function settle(fixture: ComponentFixture<CodexSetComponent>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

async function navigateTo(fixture: ComponentFixture<CodexSetComponent>, id: string): Promise<void> {
  params$.next(convertToParamMap({ id }));
  await fixture.whenStable();
  fixture.detectChanges();
}

/** Lens keys this spec may have written — cleared around every spec. */
function clearLenses(): void {
  for (const id of ['set-a', 'set-b', 'set-m', 'set-new', 'missing']) localStorage.removeItem(setLensStorageKey(id));
}

describe('CodexSetComponent', () => {
  beforeEach(clearLenses);
  afterEach(clearLenses);

  it('resolves the requested set and renders one stage with six slot tiles — no second board', async () => {
    const fixture = await setup({ id: 'set-b', loadouts: [SET_A, SET_B] });
    const el: HTMLElement = fixture.nativeElement;
    expect(fixture.componentInstance.activeSet()?.id).toBe('set-b');
    expect(el.querySelector('sc-hangar-picker')).toBeTruthy();
    expect(el.querySelectorAll('.set-hero a.tile').length).toBe(6);
    expect(el.querySelectorAll('sc-codex-board-figure').length).toBe(1);
    expect(el.querySelector('sc-codex-board-panel')).toBeNull();
    expect(el.querySelector('.masthead sc-codex-set-rank-card')).not.toBeNull();
    expect(el.querySelector('sc-codex-set-mission-bar')).not.toBeNull();
  });

  it('switches sets through the stage picker', async () => {
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A, SET_B] });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.componentInstance.onSetPick('set-b');
    expect(navigate).toHaveBeenCalledWith(['/hq/locker', 'set-b']);
  });

  it('loads the rating of the equipped armour for the card and the lens', async () => {
    // A complete row: the rank card and the lens read values and percentiles off it.
    const rows: ArmorRatingRow[] = [
      {
        className: 'Test_Helmet',
        slot: 'helmet',
        itemType: 'Heavy Armor',
        values: { damageReduction: 40, tempMin: -90, tempMax: 115, radCapacity: 26800, radRate: 145.8, gForce: -0.125, mass: 5, carryMicroScu: null },
        pct: { protection: 72, mobility: 1, gForce: 0, heat: 89, cold: 91, radiation: 70, scrub: 16, carry: null },
      },
    ];
    const armorRating = vi.fn().mockName('armorRating').mockResolvedValue({ rows });
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A], codex: { ...makeCodexServiceStub(), armorRating } });
    expect(armorRating).toHaveBeenCalledTimes(1);
    expect([...armorRating.mock.calls[0][0]].sort()).toEqual(['Test_Helmet', 'Test_Torso']);
    expect(fixture.componentInstance.ratingRows()).toBe(rows);
    expect(fixture.componentInstance.ratingLoading()).toBe(false);
    expect(fixture.componentInstance.ratingFailed()).toBe(false);
  });

  it('keeps an honest gap when there is no rating for the build', async () => {
    const fixture = await setup({
      id: 'set-a',
      loadouts: [SET_A],
      codex: { ...makeCodexServiceStub(), armorRating: async () => ({ rows: null }) },
    });
    expect(fixture.componentInstance.ratingRows()).toBeNull();
    expect(fixture.componentInstance.ratingLoading()).toBe(false);
    expect(fixture.componentInstance.ratingFailed()).toBe(false);
  });

  it('shows a failed rating read as failed, and the retry reads only the rating again', async () => {
    const armorRating = vi.fn().mockName('armorRating').mockReturnValueOnce(Promise.resolve({ failed: true, error: new Error('timeout') })).mockReturnValueOnce(Promise.resolve({ rows: [] }));
    const resolveEntities = vi.fn().mockName('resolveEntities').mockResolvedValue(new Map());
    const fixture = await setup({
      id: 'set-a',
      loadouts: [SET_A],
      codex: { ...makeCodexServiceStub(), armorRating, resolveEntities } as Partial<CodexService>,
    });
    const page = fixture.componentInstance;
    expect(page.ratingFailed()).toBe(true);
    expect(page.ratingRows()).toBeNull();

    page.retryRating();
    await fixture.whenStable();
    expect(armorRating).toHaveBeenCalledTimes(2);
    expect(resolveEntities).toHaveBeenCalledTimes(1);
    expect(page.ratingFailed()).toBe(false);
    expect(page.ratingRows()).toEqual([]);
  });

  it('marks the rating failed when the build lookup behind it throws', async () => {
    const fixture = await setup({
      id: 'set-a',
      loadouts: [SET_A],
      codex: { ...makeCodexServiceStub(), armorRating: () => Promise.reject(new Error('build lookup failed')) },
    });
    expect(fixture.componentInstance.ratingFailed()).toBe(true);
  });

  it('remembers the chosen lens per set', async () => {
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A, SET_B] });
    const page = fixture.componentInstance;
    expect(page.lens()).toBe('all');

    page.setLens('env');
    expect(localStorage.getItem(setLensStorageKey('set-a'))).toBe('env');

    await navigateTo(fixture, 'set-b');
    expect(page.lens()).toBe('all');

    await navigateTo(fixture, 'set-a');
    expect(page.lens()).toBe('env');
  });

  it('ignores a stored lens that is unknown or disabled', async () => {
    localStorage.setItem(setLensStorageKey('set-a'), 'stealth');
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A] });
    expect(fixture.componentInstance.lens()).toBe('all');
  });

  it("renders the set's weapon/tool positions below the masthead", async () => {
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A, SET_B] });
    const el: HTMLElement = fixture.nativeElement;
    const gear = el.querySelector('.set-page > sc-codex-set-gear');
    expect(gear).not.toBeNull();
    // SET_A is an engineering set: multitool, repair attachment, tractor.
    const slots = Array.from(gear!.querySelectorAll<HTMLElement>('.gear-slot')).map((e) => e.dataset['slot']);
    expect(slots).toEqual(['multitool', 'repair-attachment', 'tractor']);
    const link = gear!.querySelector('a.gear-tile');
    expect(link?.getAttribute('href')).toBe('/codex/fps?cat=weapon&equipInto=set-a&equipSlot=multitool');
  });

  it('toggles the inline share panel from the share icon button', async () => {
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A, SET_B] });
    const el: HTMLElement = fixture.nativeElement;
    const btn = el.querySelector('button.share-btn') as HTMLButtonElement;
    expect(btn).not.toBeNull();
    expect(btn.closest('a')).toBeNull();
    expect(btn.getAttribute('aria-label')).toBe('codex.set.share');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('sc-loadout-share-panel')).toBeNull();

    btn.click();
    fixture.detectChanges();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('.share-stub')?.textContent).toBe('set-a');

    btn.click();
    fixture.detectChanges();
    expect(el.querySelector('sc-loadout-share-panel')).toBeNull();
  });

  it('closes the share panel when the page moves to another set', async () => {
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A, SET_B] });
    const el: HTMLElement = fixture.nativeElement;
    (el.querySelector('button.share-btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('sc-loadout-share-panel')).not.toBeNull();

    await navigateTo(fixture, 'set-b');
    expect(el.querySelector('sc-loadout-share-panel')).toBeNull();
  });

  it('offers no share button to a signed-out visitor', async () => {
    const fixture = await setup({ id: null, signedIn: false, loadouts: [] });
    expect((fixture.nativeElement as HTMLElement).querySelector('button.share-btn')).toBeNull();
  });

  it('renders a not-found state (h1, line, anchor to the locker) when the requested id does not exist (AUD-L17)', async () => {
    const fixture = await setup({ id: 'missing', loadouts: [SET_A, SET_B] });
    const el: HTMLElement = fixture.nativeElement;
    expect(fixture.componentInstance.notFound()).toBe(true);
    const h1s = el.querySelectorAll('h1');
    expect(h1s.length).toBe(1);
    expect(h1s[0].textContent).toContain('codex.set.notFoundPage.title');
    expect(el.querySelector('a.nf-back')?.getAttribute('href')).toBe('/hq/locker');
    // Never another set's board under the wrong URL, nor a share button for it.
    expect(el.querySelector('sc-codex-set-stage')).toBeNull();
    expect(el.querySelector('button.share-btn')).toBeNull();
  });

  it('a non-uuid id with no sets at all is also not found, not "no sets yet"', async () => {
    const fixture = await setup({ id: 'not-a-uuid', loadouts: [] });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('sc-not-found h1')).not.toBeNull();
    expect(el.textContent).not.toContain('codex.set.noSets');
  });

  it('keeps the error state with retry, not not-found, when the sets could not be read', async () => {
    const fixture = await setup({ id: 'missing', loadouts: [SET_A], loadFails: true });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.load-err .retry')).not.toBeNull();
    expect(el.querySelector('sc-not-found')).toBeNull();
  });

  it('follows an in-place navigation to another set instead of keeping the first one', async () => {
    // The picker navigates /hq/locker/A → /hq/locker/B on the SAME component
    // instance; a snapshot read in ngOnInit kept showing set A under B's URL.
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A, SET_B] });
    expect(fixture.componentInstance.activeSet()?.id).toBe('set-a');

    await navigateTo(fixture, 'set-b');

    expect(fixture.componentInstance.activeSet()?.id).toBe('set-b');
    const title = (fixture.nativeElement as HTMLElement).querySelector('.stage-title');
    expect(title?.textContent).toContain('Medical Set');
  });

  it('has exactly one h1, and it is the visible set name (AUD-187)', async () => {
    const fixture = await setup({ id: 'set-b', loadouts: [SET_A, SET_B] });
    const h1s = (fixture.nativeElement as HTMLElement).querySelectorAll('h1');
    expect(h1s.length).toBe(1);
    expect(h1s[0].classList).toContain('stage-title');
    expect(h1s[0].textContent).toContain('Medical Set');
    expect((fixture.nativeElement as HTMLElement).querySelector('sc-codex-stage[title]'), 'stageTitle, never a native title tooltip').toBeNull();
  });

  it('drops the not-found state once the page navigates to a set that exists', async () => {
    const fixture = await setup({ id: 'missing', loadouts: [SET_A, SET_B] });
    expect(fixture.componentInstance.notFound()).toBe(true);

    await navigateTo(fixture, 'set-a');

    expect(fixture.componentInstance.notFound()).toBe(false);
    expect((fixture.nativeElement as HTMLElement).querySelector('sc-not-found')).toBeNull();
  });

  it('refreshes the sets once before reporting a set created elsewhere as not found', async () => {
    const created: HangarRoleLoadout = { ...SET_A, id: 'set-new', name: 'New Set' };
    const fixture = await setup({
      id: 'set-new',
      loadouts: [SET_A],
      serverLoadouts: [SET_A, created],
    });

    expect(loadAllCalls).toBe(1);
    expect(fixture.componentInstance.activeSet()?.id).toBe('set-new');
    expect(fixture.componentInstance.notFound()).toBe(false);
  });

  it('names a failed read and offers a retry instead of claiming there are no sets', async () => {
    const fixture = await setup({ id: 'set-a', loadouts: [], loadFails: true });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.load-err')).not.toBeNull();
    expect(el.textContent).not.toContain('codex.set.noSets');

    (el.querySelector('.load-err .retry') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(loadAllCalls).toBe(2);
  });

  it('points a reader without sets to the hangar, where sets are created', async () => {
    const fixture = await setup({ id: null, loadouts: [] });
    const link = (fixture.nativeElement as HTMLElement).querySelector('.hint a');
    expect(link?.getAttribute('href')).toBe('/hq/locker');
  });

  it('shows a sign-in hint when the visitor is signed out', async () => {
    const fixture = await setup({ id: null, signedIn: false, loadouts: [] });
    const el: HTMLElement = fixture.nativeElement;
    const link = el.querySelector('.hint a') as HTMLAnchorElement | null;
    expect(link?.getAttribute('href')).toContain('/login');
  });

  // REQ-27: the page outlives the URL it opened on (in-place set switches), so
  // the way back after signing in must be read at render time, not captured once.
  it('sends the sign-in hint back to the URL the page shows now', async () => {
    const fixture = await setup({ id: null, signedIn: false, loadouts: [] });
    let url = '/hq/locker/a';
    vi.spyOn(TestBed.inject(Router), 'url', 'get').mockImplementation(() => url);
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    const link = () => (fixture.nativeElement as HTMLElement).querySelector('.hint a') as HTMLAnchorElement;
    expect(link().getAttribute('href')).toContain('redirect=%2Fhq%2Flocker%2Fa');

    url = '/hq/locker/b';
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    expect(link().getAttribute('href')).toContain('redirect=%2Fhq%2Flocker%2Fb');
  });

  // REQ-19 (AUD-205): the stage eyebrow carries the "n / 6 armour" count on the page itself.
  it('renders the stage eyebrow with the armour count', async () => {
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A, SET_B] });
    const suffix = (fixture.nativeElement as HTMLElement).querySelector('.set-hero .stage-eyebrow__suffix');
    expect(suffix?.textContent).toContain('codex.stage.armorEquipped');
  });

  // REQ-15: one tooltip source per control — the themed [scTooltip], never a native title on top.
  it('labels the share button with exactly one themed tooltip and no title', async () => {
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A, SET_B] });
    const btn = fixture.debugElement.query(By.css('button.share-btn'));
    expect(btn).not.toBeNull();
    expect(btn.injector.get(ScTooltipDirective, null)).not.toBeNull();
    expect(btn.queryAll(By.directive(ScTooltipDirective)).length).toBe(0);
    expect((btn.nativeElement as HTMLElement).hasAttribute('title')).toBe(false);
  });
});

/** A set that carries other armour than SET_A, so switching to it has to resolve anew. */
const SET_M: HangarRoleLoadout = {
  ...SET_A,
  id: 'set-m',
  name: 'Medic Set',
  role: 'medical',
  items: [
    { slot: 'helmet', className: 'Medic_Helmet', kind: 'item' },
    { slot: 'core', className: null, kind: null },
    { slot: 'arms', className: null, kind: null },
    { slot: 'legs', className: null, kind: null },
    { slot: 'undersuit', className: null, kind: null },
    { slot: 'backpack', className: null, kind: null },
  ],
};

/** What the name lookup answers for `classNames`: each one named "Resolved <class>". */
function named(classNames: string[]): Map<string, ResolvedEntity> {
  return new Map(
    classNames.map((c): [string, ResolvedEntity] => [
      c,
      { kind: 'item', className: c, nameLocalized: `Resolved ${c}`, manufacturerCode: null, size: null, grade: null },
    ]),
  );
}

/**
 * A codex whose name lookups the spec answers by hand, keyed by the first class
 * name asked for — so they can arrive in any order, as they may over a slow network.
 */
function namesByHand() {
  const waiting = new Map<string, () => void>();
  return {
    codex: {
      ...makeCodexServiceStub(),
      resolveEntities: (classNames: string[]) =>
        new Promise<Map<string, ResolvedEntity>>((resolve) =>
          waiting.set(classNames[0], () => resolve(named(classNames))),
        ),
    } as Partial<CodexService>,
    answer: (className: string) => {
      const release = waiting.get(className);
      if (!release) throw new Error(`the page never asked for ${className}`);
      release();
    },
  };
}

/**
 * A params-only navigation to set `id`: the router keeps the page and pushes
 * the new params into its route — the stage's own set picker, back/forward
 * between two set pages.
 */
async function moveTo(fixture: ComponentFixture<CodexSetComponent>, id: string): Promise<void> {
  (TestBed.inject(ActivatedRoute).paramMap as BehaviorSubject<ParamMap>).next(convertToParamMap({ id }));
  await settle(fixture);
}

/** The hero title and the names on the stage's filled slot tiles. */
function shown(fixture: ComponentFixture<CodexSetComponent>): { title: string | null; slots: string[] } {
  const el: HTMLElement = fixture.nativeElement;
  return {
    title: el.querySelector('.set-hero .stage-title')?.textContent?.trim() ?? null,
    slots: Array.from(el.querySelectorAll('.set-hero a.tile:not(.open) .name')).map((s) => s.textContent!.trim()),
  };
}

describe('CodexSetComponent — switching sets', () => {
  it('switches hero and tiles to the set the route moves on to', async () => {
    const fixture = await setup({
      id: 'set-a',
      loadouts: [SET_A, SET_M],
      codex: { ...makeCodexServiceStub(), resolveEntities: async (classNames: string[]) => named(classNames) },
    });
    const tech = shown(fixture);
    expect(tech.title).toBe('Tech Set');
    expect([...tech.slots].sort()).toEqual(['Resolved Test_Helmet', 'Resolved Test_Torso']);

    await moveTo(fixture, 'set-m');

    expect(fixture.componentInstance.activeSet()?.id).toBe('set-m');
    expect(shown(fixture)).toEqual({ title: 'Medic Set', slots: ['Resolved Medic_Helmet'] });
  });

  it('drops a late answer for the set it left', async () => {
    const names = namesByHand();
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A, SET_M], codex: names.codex });
    await moveTo(fixture, 'set-m');

    names.answer('Medic_Helmet');
    await settle(fixture);
    names.answer('Test_Helmet');
    await settle(fixture);

    expect(shown(fixture)).toEqual({ title: 'Medic Set', slots: ['Resolved Medic_Helmet'] });
  });
});

describe('CodexSetComponent — flow hint and back link', () => {
  afterEach(() => clearLenses());

  it('explains the slot flow in one line on a brand-new set, and only there', async () => {
    const empty: HangarRoleLoadout = { ...SET_A, id: 'set-new', items: SET_A.items.map((i) => ({ ...i, className: null, kind: null })) };
    const fresh = await setup({ id: 'set-new', loadouts: [empty] });
    const hints = (fresh.nativeElement as HTMLElement).querySelectorAll('.flow-hint');
    expect(hints.length).toBe(1);
    expect(hints[0].textContent?.trim()).toBe('codex.set.flowHint');
    // No second, weapons-only hint further down.
    expect((fresh.nativeElement as HTMLElement).querySelector('.gear-hint')).toBeNull();
    TestBed.resetTestingModule();

    const filled = await setup({ id: 'set-a', loadouts: [SET_A] });
    expect((filled.nativeElement as HTMLElement).querySelector('.flow-hint')).toBeNull();
  });

  it('crumbs the set page into HQ › Inventar ▸ Sets, whatever opened it — real anchors', async () => {
    const fixture = await setup({ id: 'set-a', loadouts: [SET_A] });
    const crumbs = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('nav.crumbs a');
    expect(Array.from(crumbs).map((c) => c.textContent?.trim())).toEqual(['hq.title', 'hq.pages.inventar']);
    expect(crumbs[0].getAttribute('href')).toBe('/hq');
    expect(crumbs[1].getAttribute('href')).toContain('bestand=inventar&cat=sets');
  });

  it('points the back link at the Hangar when the page was opened from there', async () => {
    let seen: SetBackLink | null = null;
    @Component({ standalone: true, template: '' })
    class Blank {}
    @Component({ standalone: true, template: '' })
    class Probe {
      constructor() {
        seen = backLinkFor(TestBedRouter());
      }
    }
    const TestBedRouter = () => TestBed.inject(Router);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'hq/hangar', component: Blank },
          { path: 'codex', component: Blank },
          { path: 'hq/locker/:id', component: Probe },
        ]),
        provideLocationMocks(),
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/hq/hangar');
    await harness.navigateByUrl('/hq/locker/set-a');
    expect(seen).toEqual(expect.objectContaining({ path: '/hq/locker', key: 'codex.set.backToHangar' }));

    await harness.navigateByUrl('/codex');
    await harness.navigateByUrl('/hq/locker/set-a');
    expect(seen).toEqual(expect.objectContaining({ path: '/codex', key: 'codex.set.back' }));
  });
});
