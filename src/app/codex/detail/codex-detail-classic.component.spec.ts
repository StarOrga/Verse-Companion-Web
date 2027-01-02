import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, input, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { CodexDetailClassicComponent, type CodexClassicCtx } from './codex-detail-classic.component';
import { CodexPortListComponent } from './codex-port-list.component';
import { providePatchDates } from '../../testing/patch-dates';

/** Stands in for the port list: the fold is the classic view's, not the list's. */
@Component({ selector: 'sc-codex-port-list', standalone: true, template: '<div class="stub-ports"></div>' })
class PortListStub {
  readonly groups = input<unknown>();
  readonly frame = input<unknown>();
  readonly showMap = input<unknown>();
  readonly markers = input<unknown>();
  readonly activePorts = input<unknown>();
  readonly locatablePorts = input<unknown>();
  readonly expandedPort = input<unknown>();
  readonly compat = input<unknown>();
}

/** A page stand-in with only what a weapon's Klassisch view reads; everything else is empty. */
function weaponCtx(over: Record<string, unknown> = {}): CodexClassicCtx {
  const sig = <T>(v: T) => () => v;
  const base: Record<string, unknown> = {
    detail: sig({ kind: 'weapon', classNameSlug: 'klwe_laser_s1', ports: [] }),
    kind: sig('weapon'),
    isMissile: sig(false),
    heroArt: sig([]),
    heroSub: sig(null),
    heroAttachType: sig(null),
    displayName: sig('Test Laser'),
    manufacturerName: sig('Klaus & Werner'),
    missileKeywords: sig([]),
    skinOptions: sig([]),
    editionOptions: sig([]),
    skinPickerOptions: sig([]),
    editionPickerOptions: sig([]),
    currentLivery: sig(null),
    currentEdition: sig(null),
    facts: sig([{ label: 'Größe', value: 'S1', accent: false }]),
    isPinned: sig(false),
    shareFab: sig(true),
    linkCopied: sig(false),
    fpsSetPiece: sig(null),
    itemPackage: sig(null),
    prefersReducedMotion: sig(true),
    description: sig('A laser.'),
    buyLoading: sig(false),
    buyError: sig(false),
    buyOptions: sig([]),
    damage: sig([{ channel: 'energy', value: 100 }]),
    damagePct: () => 50,
    componentStatGroups: sig([]),
    weaponParamGroups: sig([{ purpose: 'offense', rows: [{ key: 'rpm', i18nKey: null, value: '600', unit: 'rpm' }] }]),
    armorStatGroups: sig([]),
    hardpointGroups: sig([]),
    hasLoadoutSection: sig(false),
    recipeView: sig(null),
    usedInBlueprints: sig([]),
    specSections: sig([]),
    showSpec: sig(false),
    showRaw: sig(false),
    rawJson: sig(''),
    provenance: sig(null),
    buildCheckedAt: sig(null),
    fmt: (n: number) => String(n),
    showStatGroupHeaders: () => false,
    togglePin: () => undefined,
    copyShareLink: () => Promise.resolve(),
    toggleSpec: () => undefined,
    toggleRaw: () => undefined,
    ...over,
  };
  return base as unknown as CodexClassicCtx;
}

describe('CodexDetailClassicComponent (frozen Klassisch, non-ship)', () => {
  let fixture: ComponentFixture<CodexDetailClassicComponent>;
  const mount = (ctx: CodexClassicCtx): HTMLElement => {
    fixture = TestBed.createComponent(CodexDetailClassicComponent);
    fixture.componentRef.setInput('ctx', ctx);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CodexDetailClassicComponent],
      providers: [provideRouter([]), provideTranslateService(), providePatchDates()],
    });
  });

  it('renders the classic masthead: hero card with the name, a fact tile and the compare pin', () => {
    const el = mount(weaponCtx());
    expect(el.querySelector('.m-top > .hero-stack > header.hero.sc-card')).toBeTruthy();
    expect(el.querySelector('.hero-body h1')?.textContent).toContain('Test Laser');
    expect(el.querySelector('.hero-body .mfr')?.textContent).toContain('Klaus');
    expect(el.querySelectorAll('.hero-body .facts .fact').length).toBe(1);
    expect(el.querySelector('.hero-actions button.pin')).toBeTruthy();
  });

  it('keeps the empty m-cols spacer and renders the stat blocks in the classic order', () => {
    const el = mount(weaponCtx());
    expect(el.querySelector('.m-cols.single')).toBeTruthy();
    const heads = Array.from(el.querySelectorAll('section.block > h2')).map((h) => h.textContent ?? '');
    expect(heads.length).toBeGreaterThanOrEqual(3);
    expect(el.querySelector('.dmg-list .dmg[data-ch="energy"]')).toBeTruthy();
    expect(el.querySelector('.stat-grid .stat .s-value')?.textContent).toContain('600');
  });

  it('shows no Holotisch pieces: no item stage, no tabs', () => {
    const el = mount(weaponCtx());
    expect(el.querySelector('sc-codex-item-stage, sc-codex-detail-shell, .dt-tabs')).toBeNull();
  });
});

describe('CodexDetailClassicComponent (frozen Klassisch, ship hardpoints fold)', () => {
  const shipCtx = (): CodexClassicCtx => weaponCtx({
    detail: () => ({ kind: 'ship', classNameSlug: 'aegs_idris_m', ports: [{}, {}, {}] }),
    kind: () => 'ship',
    hardpointGroups: () => [{ key: 'weapons', ports: [] }],
    hardpointFrame: () => null,
    hardpointMarkers: () => [],
    activePorts: () => [],
    locatablePorts: () => [],
    expandedPort: () => null,
    compatByPort: () => new Map(),
    togglePort: () => undefined,
    setActivePorts: () => undefined,
  });
  let fixture: ComponentFixture<CodexDetailClassicComponent>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [CodexDetailClassicComponent],
      providers: [provideRouter([]), provideTranslateService(), providePatchDates()],
    });
    TestBed.overrideComponent(CodexDetailClassicComponent, {
      remove: { imports: [CodexPortListComponent] },
      add: { imports: [PortListStub] },
    });
    // The override recompiles a component with @defer blocks: their
    // dependencies resolve asynchronously, so createComponent must wait.
    await TestBed.compileComponents();
    fixture = TestBed.createComponent(CodexDetailClassicComponent);
    fixture.componentRef.setInput('ctx', shipCtx());
    fixture.detectChanges();
  });

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const tog = (): HTMLButtonElement => el().querySelector('section.block > h2 > button.fold-tog') as HTMLButtonElement;

  it('starts folded: only the heading row stands, a real button that controls the port list', () => {
    expect(tog()).toBeTruthy();
    expect(tog().getAttribute('aria-expanded')).toBe('false');
    const body = el().querySelector('#' + tog().getAttribute('aria-controls')) as HTMLElement;
    expect(body).toBeTruthy();
    expect(body.hidden).toBe(true);
    expect(el().querySelector('sc-codex-port-list')).toBeNull();
    expect(tog().querySelector('.ct')).toBeNull();
    expect(el().querySelector('section.block p.hint')).toBeNull();
  });

  it('unfolds on click with count, hint and list, and folds back to the heading alone', () => {
    tog().click();
    fixture.detectChanges();
    expect(tog().getAttribute('aria-expanded')).toBe('true');
    expect((el().querySelector('#' + tog().getAttribute('aria-controls')) as HTMLElement).hidden).toBe(false);
    expect(el().querySelector('sc-codex-port-list')).toBeTruthy();
    expect(tog().querySelector('.ct')?.textContent?.trim()).toBe('3');
    expect(el().querySelector('section.block p.hint')).toBeTruthy();

    tog().click();
    fixture.detectChanges();
    expect(tog().getAttribute('aria-expanded')).toBe('false');
    expect(el().querySelector('sc-codex-port-list')).toBeNull();
    expect(tog().querySelector('.ct')).toBeNull();
  });

  it('stands right before the data sheet, after the other cards', () => {
    const sections = Array.from(el().querySelectorAll('section.block, sc-codex-spec-sheet'));
    const hp = tog().closest('section')!;
    const sheet = el().querySelector('sc-codex-spec-sheet')!;
    expect(sections.indexOf(sheet)).toBe(sections.indexOf(hp) + 1);
  });
});
