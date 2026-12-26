import type { Mock } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { HangarImportComponent } from './hangar-import.component';
import { HangarService } from './hangar.service';
import { HangarShip } from './hangar.types';
import { WishlistStore } from '../hq/data/wishlist.store';
import { CodexListRow, CodexService } from '../codex/codex.service';
import { AnalyticsService } from '../core/analytics.service';

// Audit D16 step 5: the import preview matches file rows against the codex
// (exact ship_code first, name search as fuzzy fallback) and only writes the
// selected, matched rows that are not yet in the hangar.
describe('HangarImportComponent', () => {
  let fixture: ComponentFixture<HangarImportComponent>;
  let ships: ReturnType<typeof signal<Partial<HangarShip>[]>>;
  let codex: { getShipsByClassNames: Mock; listByKind: Mock };
  let hangar: { ships: unknown; error: ReturnType<typeof signal<string | null>>; loadAll: Mock; addShip: Mock; updateShip: Mock; shipByClassName: Mock };
  let wishes: { ensureLoaded: Mock; loaded: Mock; qtyOf: Mock; setQty: Mock };
  let analytics: { track: Mock };

  function row(slug: string, name: string): CodexListRow {
    return { classNameSlug: slug, nameLocalized: name } as CodexListRow;
  }

  function setup(): void {
    ships = signal<Partial<HangarShip>[]>([]);
    codex = {
      getShipsByClassNames: vi.fn().mockName('exact').mockResolvedValue(new Map()),
      listByKind: vi.fn().mockName('fuzzy').mockResolvedValue({ rows: [], count: 0 }),
    };
    hangar = {
      ships,
      error: signal<string | null>(null),
      loadAll: vi.fn().mockName('loadAll').mockResolvedValue(undefined),
      addShip: vi.fn().mockName('addShip').mockImplementation(async (slug: string, _s: string, extra?: { qty?: number }) => ({ id: 'id-' + slug, qty: extra?.qty ?? 1 })),
      updateShip: vi.fn().mockName('updateShip').mockResolvedValue(true),
      shipByClassName: vi.fn().mockName('shipByClassName').mockImplementation((slug: string) => ships().find((s) => s.shipClassName === slug) ?? null),
    };
    wishes = {
      ensureLoaded: vi.fn().mockResolvedValue(undefined),
      loaded: vi.fn().mockReturnValue(true),
      qtyOf: vi.fn().mockReturnValue(0),
      setQty: vi.fn().mockName('setWishQty').mockResolvedValue(true),
    };
    analytics = { track: vi.fn().mockName('track') };
    TestBed.configureTestingModule({
      imports: [HangarImportComponent],
      providers: [
        provideRouter([]),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: CodexService, useValue: codex },
        { provide: HangarService, useValue: hangar },
        { provide: WishlistStore, useValue: wishes },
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

    it('falls back to a name search; a guess is shown but not preselected', async () => {
      setup();
      codex.listByKind.mockResolvedValue({ rows: [row('ANVL_Carrack', 'Carrack')], count: 1 });
      await fixture.componentInstance.loadRows([{ name: 'Carak' }]);
      fixture.detectChanges();

      expect(badges()).toEqual(['hangar.import.fuzzy']);
      const box = fixture.nativeElement.querySelector('.row input[type="checkbox"]') as HTMLInputElement;
      expect(box.checked).toBe(false);
      expect(box.disabled).toBe(false);
    });

    it('picks the exact name over an alphabetically earlier hit', async () => {
      setup();
      const aegis = { manufacturerCode: 'AEGS', payload: { manufacturer: { name: { en: 'Aegis Dynamics', de: 'Aegis Dynamics' } } } };
      const rsi = { manufacturerCode: 'RSI', payload: { manufacturer: { name: { en: 'Roberts Space Industries', de: '' } } } };
      const catalog = [
        { ...row('AEGS_Gladius_Blade', 'Aegis Gladius Blade'), ...aegis },
        { ...row('AEGS_Gladius', 'Aegis Gladius'), ...aegis },
        { ...row('RSI_Aurora_MR', 'RSI Aurora MR'), ...rsi },
      ];
      codex.listByKind.mockImplementation(async (_kind: string, f: { search: string; limit: number }) => {
        const rows = catalog.filter((r) => r.nameLocalized!.toLowerCase().includes(f.search.toLowerCase()));
        return { rows: rows.slice(0, f.limit), count: rows.length };
      });
      await fixture.componentInstance.loadRows([{ name: 'gladius' }, { name: 'Aurora MR' }]);

      const picked = fixture.componentInstance.entries().map((e) => [e.match?.classNameSlug, e.matchKind, e.selected]);
      expect(picked).toEqual([['AEGS_Gladius', 'exact', true], ['RSI_Aurora_MR', 'exact', true]]);
    });

    it('a failed name search is an error with a retry, not a missing ship', async () => {
      setup();
      codex.listByKind.mockRejectedValue(new TypeError('Failed to fetch'));
      await fixture.componentInstance.loadRows([{ name: 'Carrack' }]);
      fixture.detectChanges();

      expect(badges()).toEqual([]);
      expect(fixture.nativeElement.querySelector('.err')?.textContent).toContain('errors.');
    });

    it('badges a ship already in the hangar and disables its checkbox', async () => {
      setup();
      ships.set([{ shipClassName: 'ANVL_Carrack', status: 'owned' }]);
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
        ships.set([{ shipClassName: 'ANVL_Carrack', status: 'owned' }]);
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
      expect(hangar.addShip).toHaveBeenCalledWith('ANVL_Carrack', 'owned', { qty: 2 });
      expect(fixture.componentInstance.doneCount()).toBe(2);
    });

    it('badges an unmatched row as no match', async () => {
      setup();
      await fixture.componentInstance.loadRows([{ name: 'Nothing' }]);
      fixture.detectChanges();
      expect(badges()).toEqual(['hangar.import.noMatch']);
    });
  });

  it('takes every row the extension may send (500), and searches each name once', async () => {
    setup();
    codex.listByKind.mockImplementation(async (_k: string, f: { search: string }) => ({ rows: [row('S_' + f.search, f.search)], count: 1 }));
    const list = Array.from({ length: 500 }, (_, i) => ({ name: 'Ship ' + (i % 250) }));
    await fixture.componentInstance.loadRows(list);
    expect(fixture.componentInstance.selectedCount()).toBe(500);
    expect(codex.listByKind).toHaveBeenCalledTimes(250);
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
      let imported = -1;
      fixture.componentInstance.imported.subscribe((n) => (imported = n));
      await pickFile(JSON.stringify([{ name: 'Carrack', ship_name: 'Big Bertha', ship_code: 'ANVL_Carrack' }]));
      fixture.detectChanges();

      await fixture.componentInstance.runImport();
      fixture.detectChanges();

      expect(hangar.addShip).toHaveBeenCalledWith('ANVL_Carrack', 'owned');
      expect(hangar.updateShip).toHaveBeenCalledWith('id-ANVL_Carrack', { customName: 'Big Bertha' });
      expect(imported).toBe(1);
      expect(badges()).toEqual(['hangar.add.already']);
      expect(analytics.track).toHaveBeenCalled();
    });

    it("never takes the extension's pledge label for a nickname", async () => {
      setup();
      codex.listByKind.mockResolvedValue({ rows: [row('ANVL_Carrack', 'Carrack')], count: 1 });
      await fixture.componentInstance.loadRows([
        { name: 'Carrack', ship_name: 'Standalone Ship - Carrack', ship_code: null, entity_type: 'ship' },
      ]);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.row .nick')).toBeNull();
      await fixture.componentInstance.runImport();
      expect(hangar.addShip).toHaveBeenCalledWith('ANVL_Carrack', 'owned');
      expect(hangar.updateShip).not.toHaveBeenCalled();
    });

    it('does not set a customName when the nickname equals the type name', async () => {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      await pickFile(JSON.stringify([{ name: 'Carrack', ship_name: 'carrack', ship_code: 'ANVL_Carrack' }]));
      await fixture.componentInstance.runImport();
      expect(hangar.addShip).toHaveBeenCalledWith('ANVL_Carrack', 'owned');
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
      // A file: only there `ship_name` is a nickname.
      await pickFile(JSON.stringify([
        { name: 'Carrack', ship_code: 'ANVL_Carrack' },
        { name: 'Aurora', ship_name: nickname, ship_code: 'RSI_Aurora' },
      ]));
      hangar.loadAll.mockClear();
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

    it('adds up a ticked guess with the row that already names the same hull', async () => {
      setup();
      codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
      codex.listByKind.mockResolvedValue({ rows: [row('ANVL_Carrack', 'Carrack')], count: 1 });
      await fixture.componentInstance.loadRows([{ name: 'Carrack', ship_code: 'ANVL_Carrack' }, { name: 'Carak' }]);
      fixture.componentInstance.toggle(1);
      await run();
      expect(hangar.addShip.mock.calls).toEqual([['ANVL_Carrack', 'owned', { qty: 2 }]]);
      expect(fixture.componentInstance.doneCount()).toBe(2);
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

    describe('a ship already owned', () => {
      async function load(have: number, listed: number): Promise<void> {
        setup();
        ships.set([{ id: 'o1', shipClassName: 'ANVL_Carrack', status: 'owned', qty: have, customName: null }]);
        codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
        await fixture.componentInstance.loadRows(Array.from({ length: listed }, () => ({ name: 'Carrack', ship_code: 'ANVL_Carrack' })));
        fixture.detectChanges();
      }

      it('gets the listed number of copies when it has fewer', async () => {
        await load(1, 3);
        expect(badges()).toEqual(['hangar.import.raise']);
        expect(fixture.componentInstance.selectedCount()).toBe(2);
        await fixture.componentInstance.runImport();
        expect(hangar.updateShip.mock.calls).toEqual([['o1', { qty: 3 }]]);
        expect(hangar.addShip).not.toHaveBeenCalled();
        expect(fixture.componentInstance.doneCount()).toBe(2);
      });

      it('keeps the row for a retry when raising fails', async () => {
        await load(1, 3);
        hangar.updateShip.mockResolvedValue(false);
        await fixture.componentInstance.runImport();
        fixture.detectChanges();
        expect(badges()).toEqual(['hangar.import.failed']);
        expect(fixture.componentInstance.doneCount()).toBe(0);
      });

      it('never loses copies the list does not name', async () => {
        await load(4, 2);
        expect(badges()).toEqual(['hangar.add.already']);
        await fixture.componentInstance.runImport();
        expect(hangar.updateShip).not.toHaveBeenCalled();
      });
    });

    describe('a wished ship that was bought', () => {
      const wish = (qty: number): Partial<HangarShip> => ({
        id: 'w1', shipClassName: 'ANVL_Carrack', status: 'wishlist', qty, customName: null,
      });

      async function load(qty: number): Promise<void> {
        setup();
        ships.set([wish(qty)]);
        codex.getShipsByClassNames.mockResolvedValue(new Map([['ANVL_Carrack', row('ANVL_Carrack', 'Carrack')]]));
        await fixture.componentInstance.loadRows([{ name: 'Carrack', ship_code: 'ANVL_Carrack' }]);
        fixture.detectChanges();
      }

      it('is offered, and its row turns into an owned ship', async () => {
        await load(1);
        expect(badges()).toEqual(['hangar.import.exact']);
        await fixture.componentInstance.runImport();
        fixture.detectChanges();

        expect(hangar.addShip).not.toHaveBeenCalled();
        expect(hangar.updateShip).toHaveBeenCalledWith('w1', { status: 'owned', qty: 1 });
        expect(wishes.setQty).not.toHaveBeenCalled();
        expect(badges()).toEqual(['hangar.add.already']);
      });

      it('keeps the copies that are still wished', async () => {
        await load(3);
        await fixture.componentInstance.runImport();
        expect(wishes.setQty.mock.calls.map((c) => c[1])).toEqual([2]);
        expect(hangar.updateShip).toHaveBeenCalledWith('w1', { status: 'owned', qty: 1 });
      });

      it('leaves the wish as it was when a write fails', async () => {
        await load(3);
        hangar.updateShip.mockResolvedValue(false);
        await fixture.componentInstance.runImport();
        expect(wishes.setQty.mock.calls.map((c) => c[1])).toEqual([2, 0]);
        expect(fixture.componentInstance.entries()[0].selected).toBe(true);

        wishes.setQty.mockResolvedValue(false);
        hangar.updateShip.mockClear();
        await fixture.componentInstance.runImport();
        expect(hangar.updateShip).not.toHaveBeenCalled();
      });
    });
  });
});
