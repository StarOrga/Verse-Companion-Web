import type { Mock } from 'vitest';
import { signal } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { CodexService } from '../codex/codex.service';
import { CodexBuildDiffService } from '../codex/codex-build-diff.service';
import { HangarService } from '../hangar/hangar.service';
import { CodexSearchHub, isTypeToSearchKey } from '../codex/search/codex-search-hub.service';
import { QuickSearchComponent } from './quick-search.component';
import { SearchOpenService } from './search-open.service';
import { fakeSupabase } from '../testing/fake-supabase';
import { UpcomingShipsService } from '../codex/upcoming-ships.service';
import type { PolySearchHit } from '../codex/codex-poly-search';
import { ItemPathService } from '../hq/data/item-path.service';
import { fakeItemPath } from '../shared/item-path/item-path.testing';

describe('QuickSearchComponent', () => {
  let searchAll: Mock;

  beforeEach(() => {
    searchAll = vi.fn().mockName('searchAll').mockResolvedValue({ hits: [], totals: {} });
    TestBed.configureTestingModule({
      imports: [QuickSearchComponent],
      providers: [
        // Never the real client: opening a result would log search_log_open to the cloud project.
        fakeSupabase().provider,
        provideRouter([]),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: CodexService, useValue: { searchAll, suggestNames: () => Promise.resolve([]), isPinned: () => false } },
        { provide: CodexBuildDiffService, useValue: { addedShipsMemo: () => Promise.resolve([]) } },
        { provide: HangarService, useValue: { ships: signal([]), loadAll: () => Promise.resolve() } },
        { provide: AuthService, useValue: { user: signal(null), isAuthenticated: signal(false) } },
      ],
    });
  });

  afterEach(() => {
    document.querySelectorAll('.cdk-overlay-container').forEach((n) => (n.innerHTML = ''));
  });

  function create() {
    const fixture = TestBed.createComponent(QuickSearchComponent);
    fixture.detectChanges();
    return fixture;
  }

  function press(k: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
    const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(ev);
    return ev;
  }

  it('Ctrl+K and "/" leave an open modal window alone', () => {
    const fixture = create();
    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    try {
      press('k', { ctrlKey: true });
      press('/');
      expect(fixture.componentInstance.visible()).toBe(false);
    } finally {
      modal.remove();
    }
    press('/');
    expect(fixture.componentInstance.visible()).toBe(true);
    fixture.componentInstance.close();
  });

  describe('Ctrl+K routing', () => {
    it('off the Codex (no bar mounted) Ctrl+K opens the overlay', () => {
      const fixture = create();
      const ev = press('k', { ctrlKey: true });
      fixture.detectChanges();

      expect(ev.defaultPrevented).toBe(true);
      expect(fixture.componentInstance.visible()).toBe(true);
      expect(document.querySelector('.cdk-overlay-container .qs-input')).not.toBeNull();
    });

    it('on a Codex page Ctrl+K, "/" and the header button bring the page bar forward, no overlay', () => {
      const fixture = create();
      const bar = { activate: vi.fn().mockName('activate') };
      const unregister = TestBed.inject(CodexSearchHub).register(bar);

      press('k', { metaKey: true });
      press('/');
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.trigger')!.click();
      fixture.detectChanges();

      expect(bar.activate).toHaveBeenCalledTimes(3);
      expect(fixture.componentInstance.visible()).toBe(false);
      expect(document.querySelector('.cdk-overlay-container .qs-input')).toBeNull();
      unregister();
    });

    it('SearchOpenService (the wish action): no bar, the palette opens; a bar on the page is activated instead', () => {
      const fixture = create();
      expect(TestBed.inject(SearchOpenService).open()).toBe(true);
      fixture.detectChanges();
      expect(fixture.componentInstance.visible()).toBe(true);
      fixture.componentInstance.close();
      const bar = { activate: vi.fn().mockName('activate') };
      const unregister = TestBed.inject(CodexSearchHub).register(bar);
      TestBed.inject(SearchOpenService).open();
      expect(bar.activate).toHaveBeenCalledTimes(1);
      expect(fixture.componentInstance.visible()).toBe(false);
      unregister();
    });

    it('once the bar is gone (left the Codex), Ctrl+K falls back to the overlay', () => {
      const fixture = create();
      const unregister = TestBed.inject(CodexSearchHub).register({ activate: () => undefined });
      unregister();
      press('k', { ctrlKey: true });
      fixture.detectChanges();
      expect(fixture.componentInstance.visible()).toBe(true);
    });
  });

  describe('type-to-search', () => {
    it('a letter typed on a Codex page starts the bar with that letter', () => {
      create();
      const bar = { activate: vi.fn().mockName('activate') };
      const unregister = TestBed.inject(CodexSearchHub).register(bar);

      const ev = press('g');

      expect(bar.activate).toHaveBeenCalledTimes(1);
      expect(bar.activate).toHaveBeenCalledWith('g');
      expect(ev.defaultPrevented).toBe(true);
      unregister();
    });

    it('ignores inputs, textareas, contenteditable, chords, digits and pages without a bar', () => {
      create();
      const input = document.createElement('input');
      const area = document.createElement('textarea');
      const editable = document.createElement('div');
      editable.contentEditable = 'true';
      document.body.append(input, area, editable);
      const bar = { activate: vi.fn().mockName('activate') };
      const unregister = TestBed.inject(CodexSearchHub).register(bar);

      press('g', {}, input);
      press('g', {}, area);
      press('g', {}, editable);
      press('g', { altKey: true });
      press('3'); // digits are the pages' own hotkeys
      press(' ');
      expect(bar.activate).not.toHaveBeenCalled();

      unregister();
      press('g');
      expect(bar.activate).not.toHaveBeenCalled();
      input.remove();
      area.remove();
      editable.remove();
    });

    it('stays out of the way while a dialog is open', () => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      document.body.append(dialog);
      const ev = new KeyboardEvent('keydown', { key: 'g' });
      Object.defineProperty(ev, 'target', { value: document.body });
      expect(isTypeToSearchKey(ev)).toBe(false);
      dialog.remove();
      expect(isTypeToSearchKey(ev)).toBe(true);
    });
  });

  it('a failed search shows the error state with retry, not "no results" (AUD-236)', fakeAsync(() => {
    vi.spyOn(console, 'warn').mockReturnValue(undefined as never);
    searchAll.mockRejectedValue(new TypeError('Failed to fetch'));
    const fixture = create();
    fixture.componentInstance.open();
    fixture.detectChanges();
    fixture.componentInstance.engine.setInput('gladius');
    tick(1000);
    fixture.detectChanges();

    const text = document.querySelector('.cdk-overlay-container')?.textContent ?? '';
    expect(text).toContain('codex.search.bar.failed');
    expect(text).not.toContain('codex.search.bar.empty');
    fixture.componentInstance.close();
  }));

  it('a ship row shows the colour RSI render of its hull, an item row keeps its category icon (#402)', fakeAsync(() => {
    const hit = (kind: 'ship' | 'item', slug: string, name: string): PolySearchHit => ({
      kind, classNameSlug: slug, nameLocalized: name, manufacturerCode: null, manufacturerName: null,
      size: null, grade: null, scope: 'equipment',
    });
    searchAll.mockResolvedValue({
      hits: [hit('ship', 'aegs_gladius', 'Gladius'), hit('item', 'gladius_pilot_helmet', 'Gladius Pilot Helmet')],
      totals: { ship: 1, item: 1 },
    });
    // Ship rows carry the HQ path; its own spec covers it.
    TestBed.overrideProvider(ItemPathService, { useValue: fakeItemPath() });
    TestBed.inject(UpcomingShipsService).feed.set({
      ships: [], counts: null, fetchedAt: '2026-11-26T00:00:00Z',
      gameShipArt: { gladius: { name: 'Gladius', rsiUrl: null, thumbnails: ['https://media.example/gladius.jpg'] } },
    });
    const fixture = create();
    fixture.componentInstance.open();
    fixture.componentInstance.engine.setInput('gladius');
    tick(1000);
    fixture.detectChanges();

    const rows = Array.from(document.querySelectorAll<HTMLElement>('.cdk-overlay-container .hit'));
    const ship = rows.find((r) => r.querySelector('.name')?.textContent?.trim() === 'Gladius')!;
    const item = rows.find((r) => r.textContent?.includes('Helmet'))!;
    const img = ship.querySelector<HTMLImageElement>('.icon.art img')!;
    expect(img.getAttribute('src')).toBe('https://media.example/gladius.jpg');
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('width')).toBe('44');
    expect(img.getAttribute('height')).toBe('30');
    expect(img.getAttribute('alt')).toBe('Gladius');
    expect(item.querySelector('.icon.art')).toBeNull();
    expect(item.querySelector('.icon sc-codex-icon')).not.toBeNull();
    fixture.componentInstance.close();
  }));

  it('Escape clears a typed term first and closes on an empty field', fakeAsync(() => {
    const fixture = create();
    fixture.componentInstance.open();
    fixture.componentInstance.engine.setInput('glad');
    fixture.detectChanges();
    const input = document.querySelector<HTMLInputElement>('.cdk-overlay-container .qs-input')!;

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    tick();
    expect(fixture.componentInstance.engine.input()).toBe('');
    expect(fixture.componentInstance.visible()).toBe(true);

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    tick();
    expect(fixture.componentInstance.visible()).toBe(false);
  }));

  it('leaves the keys of an open IME alone', fakeAsync(() => {
    const fixture = create();
    fixture.componentInstance.open();
    fixture.componentInstance.engine.setInput('ぐら');
    fixture.detectChanges();
    const input = document.querySelector<HTMLInputElement>('.cdk-overlay-container .qs-input')!;
    const keys = vi.spyOn(fixture.componentInstance.engine, 'keyAction');

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }));
    tick();
    expect(keys).not.toHaveBeenCalled();
    expect(fixture.componentInstance.visible()).toBe(true);
    fixture.componentInstance.close();
  }));
});
