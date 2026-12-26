import type { Mock } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { HangarImportPageComponent } from './hangar-import-page.component';
import { HangarImportComponent } from './hangar-import.component';
import { ExtensionBridgeService } from './extension-bridge.service';
import { AnalyticsService } from '../core/analytics.service';
import { LocaleService } from '../core/locale/locale.service';
import { CodexService } from '../codex/codex.service';
import { HangarService } from './hangar.service';
import { WishlistStore } from '../hq/data/wishlist.store';

// Smoke for /hangar/import: waits for the extension, hands the rows to the
// shared import UI, and shows the empty state when nothing arrives.
describe('HangarImportPageComponent', () => {
  let fixture: ComponentFixture<HangarImportPageComponent>;
  let bridge: { waitForExtension: Mock; requestPayload: Mock; confirmImported: Mock; discard: Mock };

  let hangar: { ships: unknown; error: unknown; loadAll: Mock; addShip: Mock; updateShip: Mock; shipByClassName: Mock };

  const SHIPS = [{ name: 'Carrack', ship_name: null, ship_code: 'ANVL_Carrack', entity_type: 'ship' }];

  async function setup(payload: unknown, addShip: Mock = vi.fn()): Promise<void> {
    bridge = {
      waitForExtension: vi.fn().mockResolvedValue(true),
      requestPayload: vi.fn().mockResolvedValue(payload),
      confirmImported: vi.fn(),
      discard: vi.fn(),
    };
    hangar = {
      ships: signal([]),
      error: signal<string | null>(null),
      loadAll: vi.fn().mockResolvedValue(undefined),
      addShip,
      updateShip: vi.fn(),
      shipByClassName: vi.fn().mockReturnValue(null),
    };
    TestBed.configureTestingModule({
      imports: [HangarImportPageComponent],
      providers: [
        provideRouter([]),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ExtensionBridgeService, useValue: bridge },
        { provide: AnalyticsService, useValue: { track: vi.fn(), flags: () => ({}) } },
        { provide: LocaleService, useValue: { language: () => 'en', region: () => 'DE' } },
        {
          provide: CodexService,
          useValue: {
            getShipsByClassNames: vi.fn().mockResolvedValue(new Map([['ANVL_Carrack', { classNameSlug: 'ANVL_Carrack' }], ['RSI_Aurora', { classNameSlug: 'RSI_Aurora' }]])),
            listByKind: vi.fn().mockResolvedValue({ rows: [], count: 0 }),
          },
        },
        { provide: WishlistStore, useValue: {} },
        { provide: HangarService, useValue: hangar },
      ],
    });
    fixture = TestBed.createComponent(HangarImportPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => fixture?.destroy());

  it('hands the received ships to the embedded import', async () => {
    await setup({ version: 1, source: 'rsi', capturedAt: 1700000000000, fingerprint: 'fp', ships: SHIPS });
    const importEl = fixture.nativeElement.querySelector('sc-hangar-import');
    expect(importEl).toBeTruthy();
    const child = fixture.debugElement.children
      .flatMap((c) => c.queryAll((d) => d.componentInstance instanceof HangarImportComponent))[0]
      .componentInstance as HangarImportComponent;
    expect(child.preloadedRows()).toEqual(SHIPS);
    expect(child.embedded()).toBe(true);
  });

  it('shows the empty state when the extension sends nothing', async () => {
    await setup(null);
    expect(fixture.nativeElement.querySelector('sc-hangar-import')).toBeNull();
    expect(fixture.nativeElement.querySelector('.state.empty')).toBeTruthy();
  });

  it('stays on the review and tells the extension nothing while a ship is not saved', async () => {
    const addShip = vi.fn().mockResolvedValueOnce(null).mockResolvedValue({ id: 'x' });
    await setup({ version: 1, source: 'rsi', capturedAt: 1700000000000, fingerprint: 'fp', ships: SHIPS }, addShip);
    const click = async (): Promise<void> => {
      (fixture.nativeElement.querySelector('sc-hangar-import .actions button') as HTMLButtonElement).click();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('sc-hangar-import .actions button')).toBeTruthy();
    });
    await click();
    await vi.waitFor(() => expect(addShip).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeTruthy();
    });
    expect(bridge.confirmImported).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('.state.done')).toBeNull();

    await click();
    await vi.waitFor(() => expect(bridge.confirmImported).toHaveBeenCalledWith('fp', 1));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.state.done')).toBeTruthy();
  });

  it('finishes without a ship that keeps failing, and does not confirm the fleet', async () => {
    const addShip = vi.fn().mockImplementation(async (slug: string) => (slug === 'ANVL_Carrack' ? { id: 'x' } : null));
    const ships = [...SHIPS, { name: 'Aurora', ship_name: null, ship_code: 'RSI_Aurora', entity_type: 'ship' }];
    await setup({ version: 1, source: 'rsi', capturedAt: 1700000000000, fingerprint: 'fp', ships }, addShip);
    const button = (key: string) =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('sc-hangar-import .actions button'))
        .find((b) => b.textContent?.trim() === key);
    const clickWhenThere = (key: string) =>
      vi.waitFor(() => {
        fixture.detectChanges();
        const b = button(key);
        expect(b).toBeTruthy();
        b!.click();
      });
    await clickWhenThere('hangar.import.confirm');
    await clickWhenThere('hangar.import.finishWithout');
    fixture.detectChanges();

    expect(bridge.discard).toHaveBeenCalledTimes(1);
    expect(bridge.confirmImported).not.toHaveBeenCalled();
    expect(fixture.componentInstance.importedCount()).toBe(1);
    expect(fixture.nativeElement.querySelector('.state.done').textContent).toContain('done.textPartly');
  });

  it('cancel discards the stash and shows the empty state', async () => {
    await setup({ version: 1, source: 'rsi', capturedAt: 1700000000000, fingerprint: 'fp', ships: SHIPS });
    (fixture.nativeElement.querySelector('.review .cancel') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(bridge.discard).toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('.state.empty')).toBeTruthy();
  });
});
