import type { Mock } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { HangarImportComponent } from './hangar-import.component';
import { HangarService } from './hangar.service';
import { CodexListRow, CodexService } from '../codex/codex.service';
import { AnalyticsService } from '../core/analytics.service';

// Audit D16 step 5: the import preview matches file rows against the codex
// (exact ship_code first, name search as fuzzy fallback) and only writes the
// selected, matched rows that are not yet in the hangar.
describe('HangarImportComponent', () => {
  let fixture: ComponentFixture<HangarImportComponent>;
  let ships: ReturnType<typeof signal<{ shipClassName: string }[]>>;
  let codex: { getShipsByClassNames: Mock; listByKind: Mock };
  let hangar: { ships: unknown; addShip: Mock; updateShip: Mock; loadAll: Mock; shipByClassName: Mock };
  let analytics: { track: Mock };

  function row(slug: string, name: string): CodexListRow {
    return { classNameSlug: slug, nameLocalized: name } as CodexListRow;
  }

  function setup(): void {
    ships = signal<{ shipClassName: string }[]>([]);
    codex = {
      getShipsByClassNames: vi.fn().mockName('exact').mockResolvedValue(new Map()),
      listByKind: vi.fn().mockName('fuzzy').mockResolvedValue({ rows: [], count: 0 }),
    };
    hangar = {
      ships,
      addShip: vi.fn().mockName('addShip').mockImplementation(async (slug: string) => ({ id: 'id-' + slug })),
      updateShip: vi.fn().mockName('updateShip').mockResolvedValue(true),
      loadAll: vi.fn().mockName('loadAll').mockResolvedValue(undefined),
      shipByClassName: vi.fn().mockName('shipByClassName').mockReturnValue(null),
    };
    analytics = { track: vi.fn().mockName('track') };
    TestBed.configureTestingModule({
      imports: [HangarImportComponent],
      providers: [
        provideRouter([]),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: CodexService, useValue: codex },
        { provide: HangarService, useValue: hangar },
        { provide: AnalyticsService, useValue: analytics },
      ],
    });
    fixture = TestBed.createComponent(HangarImportComponent);
    fixture.detectChanges();
  }

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const badges = (): string[] =>
    Array.from(fixture.nativeElement.querySelectorAll('.row .badge')).map((e) => (e as HTMLElement).textContent!.trim());

  async function pickFile(text: string): Promise<void> {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type="file"]');
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'x.json', { type: 'application/json' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    // file.text() resolves off the microtask queue: poll until parsing is over
    for (let i = 0; i < 50 && !fixture.componentInstance.parseError() && fixture.componentInstance.entries().length === 0; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    await settle();
  }

  afterEach(() => fixture?.destroy());

  describe('loadRows', () => {
    it('badges an exact ship_code match', async () => {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      await fixture.componentInstance.loadRows([{ name: 'Carrack', ship_code: 'ANVL_Carrack' }]);
      fixture.detectChanges();

      expect(badges()).toEqual(['hangar.import.exact']);
      expect(codex.listByKind).not.toHaveBeenCalled();
    });

    it('falls back to a name search and badges it fuzzy', async () => {
      setup();
      codex.listByKind.mockResolvedValue({ rows: [row('ANVL_Carrack', 'Carrack')], count: 1 });
      await fixture.componentInstance.loadRows([{ name: 'Carak' }]);
      fixture.detectChanges();

      expect(codex.listByKind).toHaveBeenCalledWith('ship', { search: 'Carak', limit: 1 });
      expect(badges()).toEqual(['hangar.import.fuzzy']);
    });

    it('badges a ship already in the hangar and disables its checkbox', async () => {
      setup();
      ships.set([{ shipClassName: 'ANVL_Carrack' }]);
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      await fixture.componentInstance.loadRows([{ name: 'Carrack', ship_code: 'ANVL_Carrack' }]);
      fixture.detectChanges();

      expect(badges()).toEqual(['hangar.add.already']);
      expect((fixture.nativeElement.querySelector('.row input[type="checkbox"]') as HTMLInputElement).disabled).toBe(true);
    });

    it('badges an unmatched row as no match', async () => {
      setup();
      await fixture.componentInstance.loadRows([{ name: 'Nothing' }]);
      fixture.detectChanges();
      expect(badges()).toEqual(['hangar.import.noMatch']);
    });
  });

  describe('file input', () => {
    it('shows errParse for broken JSON', async () => {
      setup();
      await pickFile('{kaputt');
      expect(fixture.nativeElement.querySelector('.err')?.textContent).toContain('hangar.import.errParse');
    });

    it('shows errNoShips for an object instead of a list', async () => {
      setup();
      await pickFile('{}');
      expect(fixture.nativeElement.querySelector('.err')?.textContent).toContain('hangar.import.errNoShips');
    });

    it('shows errNoShips for a list without ships', async () => {
      setup();
      await pickFile('[{"entity_type":"paint","name":"Skin"}]');
      expect(fixture.nativeElement.querySelector('.err')?.textContent).toContain('hangar.import.errNoShips');
    });
  });

  describe('runImport', () => {
    it('adds the ship, then sets the nickname as customName', async () => {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      const order: string[] = [];
      hangar.addShip.mockImplementation(async (slug: string) => (order.push('add'), { id: 'id-' + slug }));
      hangar.updateShip.mockImplementation(async () => (order.push('update'), true));
      let imported = -1;
      fixture.componentInstance.imported.subscribe((n) => (imported = n));
      await fixture.componentInstance.loadRows([{ name: 'Carrack', ship_name: 'Big Bertha', ship_code: 'ANVL_Carrack' }]);
      fixture.detectChanges();

      await fixture.componentInstance.runImport();
      fixture.detectChanges();

      expect(hangar.addShip).toHaveBeenCalledWith('ANVL_Carrack', 'owned');
      expect(hangar.updateShip).toHaveBeenCalledWith('id-ANVL_Carrack', { customName: 'Big Bertha' });
      expect(order).toEqual(['add', 'update']);
      expect(imported).toBe(1);
      expect(badges()).toEqual(['hangar.add.already']);
      expect(analytics.track).toHaveBeenCalled();
    });

    it('does not set a customName when the nickname equals the type name', async () => {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      await fixture.componentInstance.loadRows([{ name: 'Carrack', ship_name: 'carrack', ship_code: 'ANVL_Carrack' }]);
      await fixture.componentInstance.runImport();
      expect(hangar.addShip).toHaveBeenCalled();
      expect(hangar.updateShip).not.toHaveBeenCalled();
    });

    /** Two exact matches; `imported` emissions are collected. */
    async function twoShips(nickname: string | null = null): Promise<number[]> {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(
        new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')], ['RSI_Aurora', row('RSI_Aurora', 'Aurora')]]),
      );
      const emitted: number[] = [];
      fixture.componentInstance.imported.subscribe((n) => emitted.push(n));
      await fixture.componentInstance.loadRows([
        { name: 'Carrack', ship_code: 'ANVL_Carrack' },
        { name: 'Aurora', ship_name: nickname, ship_code: 'RSI_Aurora' },
      ]);
      return emitted;
    }
    const run = async (): Promise<void> => {
      await fixture.componentInstance.runImport();
      fixture.detectChanges();
    };

    it('reports nothing until the failed row is saved, and a retry writes only that one', async () => {
      const emitted = await twoShips();
      hangar.addShip.mockImplementation(async (slug: string) => (slug === 'RSI_Aurora' ? null : { id: slug }));
      await run();

      expect(emitted).toEqual([]);
      expect(badges()).toEqual(['hangar.add.already', 'hangar.import.failed']);
      expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('hangar.import.errSave');
      expect(fixture.nativeElement.querySelector('.actions button').textContent).toContain('hangar.import.retry');

      hangar.addShip.mockClear().mockResolvedValue({ id: 'RSI_Aurora' });
      await run();
      expect(hangar.addShip.mock.calls).toEqual([['RSI_Aurora', 'owned']]);
      expect(emitted).toEqual([2]);
      expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
    });

    it('takes a ship the hangar turns out to hold already as saved', async () => {
      const emitted = await twoShips();
      hangar.addShip.mockResolvedValue(null);
      hangar.shipByClassName.mockImplementation((slug: string) => ({ id: slug, customName: null }));
      await run();
      expect(hangar.loadAll).toHaveBeenCalledTimes(1);
      expect(badges()).toEqual(['hangar.add.already', 'hangar.add.already']);
      expect(emitted).toEqual([2]);
    });

    it('retries only the nickname when the ship itself was saved', async () => {
      const emitted = await twoShips('Rusty');
      hangar.updateShip.mockResolvedValueOnce(false);
      await run();
      expect(emitted).toEqual([]);

      hangar.addShip.mockClear();
      await run();
      expect(hangar.addShip).not.toHaveBeenCalled();
      expect(hangar.updateShip).toHaveBeenLastCalledWith('id-RSI_Aurora', { customName: 'Rusty' });
      expect(emitted).toEqual([2]);
    });

    it('counts only successful writes and leaves failed rows selected', async () => {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      hangar.addShip.mockResolvedValue(null);
      let imported = -1;
      fixture.componentInstance.imported.subscribe((n) => (imported = n));
      await fixture.componentInstance.loadRows([{ name: 'Carrack', ship_code: 'ANVL_Carrack' }]);
      await fixture.componentInstance.runImport();
      fixture.detectChanges();

      expect(imported).toBe(-1); // never emitted
      expect(fixture.componentInstance.selectedCount()).toBe(1);
      expect(analytics.track).not.toHaveBeenCalled();
      expect(badges()).toEqual(['hangar.import.failed']);
    });
  });
});
