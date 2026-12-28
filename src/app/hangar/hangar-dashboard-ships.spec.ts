import { provideNoShipBlueprints } from '../codex/ship-blueprint/ship-blueprint.testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideLocationMocks } from '@angular/common/testing';
import { signal } from '@angular/core';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { AnalyticsService } from '../core/analytics.service';
import { CodexListRow, CodexService } from '../codex/codex.service';
import { UpcomingShipsService } from '../codex/upcoming-ships.service';
import { LoadoutShareService } from '../social/loadout-share.service';
import { FakeCall, FakeResult, fakeSupabase } from '../testing/fake-supabase';
import { ScConfirmService } from '../shared/dialog/sc-confirm.service';
import { HangarService } from './hangar.service';
import { HangarDashboardComponent } from './hangar-dashboard.component';

// What the reader does to ships and shared sets on the hangar page, and what the page says when it fails.
describe('HangarDashboardComponent ship actions', () => {
  const ship = (id: string, cls: string, over: Record<string, unknown> = {}) => ({
    id, user_id: 'u1', ship_class_name: cls, custom_name: null, status: 'owned', pinned_rank: null, selected_skin_id: null, notes: null,
    created_at: '2026-01-01T00:00:00+00:00', updated_at: '2026-01-01T00:00:00+00:00', ...over,
  });
  const forbidden = { code: '42501', message: 'permission denied' };
  const NAMES: Record<string, string> = { AEGS_Gladius: 'Aegis Gladius', ANVL_Carrack: 'Anvil Carrack' };
  const card = (cls: string) =>
    ({ classNameSlug: cls, nameLocalized: NAMES[cls], manufacturerCode: 'AEGS', crewSize: 1, payload: {} }) as unknown as CodexListRow;

  let rows: ReturnType<typeof ship>[];
  let answerWrite: (call: FakeCall) => FakeResult;
  let shared: unknown[];
  let readFails: boolean;
  let listByKind: (kind: string, f: { search: string }) => Promise<unknown>;

  beforeEach(() => {
    localStorage.clear();
    rows = [ship('s1', 'AEGS_Gladius')];
    answerWrite = () => ({ error: forbidden });
    shared = [];
    readFails = false;
    listByKind = () => Promise.resolve({ rows: [], count: 0 });
  });
  afterEach(() => localStorage.clear());

  async function setup() {
    const fake = fakeSupabase({
      answer: (call) => {
        if (call.op === 'rpc' || call.chain.some(([m]) => ['insert', 'update', 'delete'].includes(m))) return answerWrite(call);
        if (readFails && call.target === 'hangar_ships') return { error: forbidden };
        if (call.target === 'hangar_ships') return { data: rows };
        if (call.target === 'profiles') return { data: { flagship_ship_class: null } };
        return { data: [] };
      },
    });
    TestBed.configureTestingModule({
      imports: [HangarDashboardComponent],
      providers: [
        provideNoShipBlueprints(),
        provideRouter([{ path: '**', children: [] }]),
        provideLocationMocks(),
        provideTranslateService({ fallbackLang: 'en' }),
        fake.provider,
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } as unknown as AuthService },
        { provide: AnalyticsService, useValue: { track: vi.fn(), flags: () => ({}) } },
        {
          provide: CodexService,
          useValue: {
            loadCurrentBuild: () => Promise.resolve(),
            getShipsByClassNames: (names: string[]) => Promise.resolve(new Map(names.filter((n) => NAMES[n]).map((n) => [n, card(n)]))),
            listByKind: (kind: string, f: { search: string }) => listByKind(kind, f),
            previewUrl: () => null,
          },
        },
        { provide: UpcomingShipsService, useValue: { ensureLoaded: () => Promise.resolve(), shipByName: () => null, artFor: () => [] } },
        { provide: LoadoutShareService, useValue: { listSharedWithMe: () => Promise.resolve(shared) } },
      ],
    });
    const fixture = TestBed.createComponent(HangarDashboardComponent);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      // Not whenStable(): with the manage panel open it stays pending.
      await new Promise((r) => setTimeout(r, 20));
      fixture.detectChanges();
    };
    await settle();
    return { fixture, el, settle, page: fixture.componentInstance, hangar: TestBed.inject(HangarService) };
  }

  it('does not call the hangar empty when it could not be read', async () => {
    rows = [];
    readFails = true;
    const { el, settle, hangar } = await setup();
    expect(el.querySelector('.err')).not.toBeNull();
    expect(el.querySelector('.fleet .empty, .empty-inline')).toBeNull();
    expect(el.querySelector('.count-chip strong')!.textContent).toBe('–');

    readFails = false;
    await hangar.loadAll();
    await settle();
    expect(el.querySelector('.fleet .empty')).not.toBeNull();
    expect(el.querySelector('.count-chip strong')!.textContent).toBe('0');
  });

  it('keeps the typed ship name and says why when saving it fails', async () => {
    const { el, settle, page } = await setup();
    el.querySelector<HTMLButtonElement>('.manage-btn')!.click();
    await settle();
    const input = el.querySelector<HTMLInputElement>('.manage input.m-in')!;
    input.value = 'Rusty';
    input.dispatchEvent(new Event('input'));
    await page.saveName(page.fleet()[0]);
    await settle();

    expect(el.querySelector<HTMLInputElement>('.manage input.m-in')?.value).toBe('Rusty');
    expect(el.querySelector('.manage [role="alert"]')?.textContent).toContain('errors.forbidden');
  });

  it('names a ship that joins the hangar while the page is open', async () => {
    const { el, settle } = await setup();
    const hangar = TestBed.inject(HangarService);
    answerWrite = () => ({ data: ship('s2', 'ANVL_Carrack') });
    await hangar.addShip('ANVL_Carrack');
    await settle();
    await settle();
    const names = Array.from(el.querySelectorAll('.fleet-card .name')).map((n) => n.textContent?.trim());
    expect(names).toEqual(['Anvil Carrack', 'Aegis Gladius']);
  });

  it('does not call a wished ship "already in the hangar" in the search', async () => {
    rows = [ship('s1', 'AEGS_Gladius', { status: 'wishlist' })];
    const { page } = await setup();
    expect(page.inHangar('AEGS_Gladius')).toBe(false);
  });

  it('does not say "no results" before the search has run', async () => {
    const { page, el, fixture } = await setup();
    page.onSearchInput('glad');
    fixture.detectChanges();
    expect(el.querySelector('.add-ship')?.textContent).not.toContain('hangar.add.noResults');
    expect(el.querySelector('.add-ship')?.textContent).toContain('hangar.picker.loading');
    await vi.waitFor(() => expect(page.searching()).toBe(false));
    fixture.detectChanges();
    expect(el.querySelector('.add-ship')?.textContent).toContain('hangar.add.noResults');
  });

  it('says so when a shared set cannot be taken over', async () => {
    shared = [{ share_id: 'sh1', loadout_id: 'l1', name: 'Recon', role: 'fps', items: [], owner_id: 'u2', owner_name: 'Kes', owner_handle: 'kes' }];
    const { el, settle } = await setup();
    const button = Array.from(el.querySelectorAll<HTMLButtonElement>('.shared-card button')).find((b) => b.textContent?.includes('hq.friends.stock.adopt'))!;
    button.click();
    await settle();
    await settle();
    expect(el.querySelector('.shared-card [role="alert"]')?.textContent?.trim()).toBeTruthy();
  });

  it('asks about a ship by its name, not its class name', async () => {
    const { page } = await setup();
    const confirm = vi.spyOn(TestBed.inject(ScConfirmService), 'confirm').mockResolvedValue(false);
    await page.removeShip(page.fleet()[0]);
    expect(confirm.mock.lastCall![0].params).toEqual({ name: 'Aegis Gladius', count: 0 });
  });
});
