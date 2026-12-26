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
  let hangar: { ships: unknown; error: ReturnType<typeof signal<string | null>>; loadAll: Mock; addShip: Mock; updateShip: Mock };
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
      error: signal<string | null>(null),
      loadAll: vi.fn().mockName('loadAll').mockResolvedValue(undefined),
      addShip: vi.fn().mockName('addShip').mockImplementation(async (slug: string) => ({ id: 'id-' + slug })),
      updateShip: vi.fn().mockName('updateShip').mockResolvedValue(true),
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
    for (let i = 0; i < 50 && !fixture.componentInstance.parseError() && !fixture.componentInstance.loadError() && fixture.componentInstance.entries().length === 0; i++) {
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

    it('waits for the hangar before judging the rows, so an owned ship is not offered as new', async () => {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      hangar.loadAll.mockImplementation(async () => {
        await Promise.resolve();
        ships.set([{ shipClassName: 'ANVL_Carrack' }]);
      });
      await fixture.componentInstance.loadRows([{ name: 'Carrack', ship_code: 'ANVL_Carrack' }]);
      fixture.detectChanges();

      expect(badges()).toEqual(['hangar.add.already']);
    });

    it('shows a retry instead of rows while the hangar cannot be read', async () => {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      hangar.loadAll.mockImplementation(async () => hangar.error.set('errors.offline'));
      await fixture.componentInstance.loadRows([{ name: 'Carrack', ship_code: 'ANVL_Carrack' }]);
      fixture.detectChanges();

      expect(badges()).toEqual([]);
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.err')?.textContent).toContain('errors.offline');

      hangar.loadAll.mockImplementation(async () => hangar.error.set(null));
      Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'errors.retry')!.click();
      await vi.waitFor(() => expect(fixture.componentInstance.entries().length).toBe(1));
      fixture.detectChanges();
      expect(badges()).toEqual(['hangar.import.exact']);
      expect(el.querySelector('.err')).toBeNull();
    });

    it('counts several pledges of one hull as copies of one row', async () => {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      const pledge = { name: 'Carrack', ship_code: 'ANVL_Carrack' };
      await fixture.componentInstance.loadRows([pledge, pledge]);
      fixture.detectChanges();

      expect(badges()).toEqual(['hangar.import.exact']);
      expect(fixture.nativeElement.querySelector('.row .src').textContent).toContain('×2');
      await fixture.componentInstance.runImport();
      expect(hangar.addShip).toHaveBeenCalledTimes(1);
      expect(hangar.addShip).toHaveBeenCalledWith('ANVL_Carrack', 'owned', { qty: 2, customName: null });
      expect(fixture.componentInstance.doneCount()).toBe(2);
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
    it('adds the ship together with its nickname', async () => {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      let imported = -1;
      fixture.componentInstance.imported.subscribe((n) => (imported = n));
      await fixture.componentInstance.loadRows([{ name: 'Carrack', ship_name: 'Big Bertha', ship_code: 'ANVL_Carrack' }]);
      fixture.detectChanges();

      await fixture.componentInstance.runImport();
      fixture.detectChanges();

      expect(hangar.addShip).toHaveBeenCalledWith('ANVL_Carrack', 'owned', { qty: 1, customName: 'Big Bertha' });
      expect(imported).toBe(1);
      expect(badges()).toEqual(['hangar.add.already']);
      expect(analytics.track).toHaveBeenCalled();
    });

    it('does not set a customName when the nickname equals the type name', async () => {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      await fixture.componentInstance.loadRows([{ name: 'Carrack', ship_name: 'carrack', ship_code: 'ANVL_Carrack' }]);
      await fixture.componentInstance.runImport();
      expect(hangar.addShip).toHaveBeenCalledWith('ANVL_Carrack', 'owned', { qty: 1, customName: null });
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

      expect(imported).toBe(0);
      expect(analytics.track).not.toHaveBeenCalled();
      expect(badges()).toEqual(['hangar.import.exact']);
    });
  });
});
