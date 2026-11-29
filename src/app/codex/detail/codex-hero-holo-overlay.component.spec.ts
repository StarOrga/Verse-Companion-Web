import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { CodexHeroHoloOverlayComponent } from './codex-hero-holo-overlay.component';
import { AssetPackageService } from '../asset-package/asset-package.service';
import { ShipSkinsService } from '../ship-skins.service';

@Component({
  standalone: true,
  imports: [CodexHeroHoloOverlayComponent],
  template: `
    <button type="button" class="opener" (click)="open.set(true)">3D</button>
    <div class="pair" style="position: relative; width: 400px; height: 300px">
      @if (open()) {
        <sc-codex-hero-holo-overlay shipClassName="AEGS_Gladius" displayName="Gladius" (closed)="open.set(false)" />
      }
    </div>
    <button type="button" class="beside">beside</button>
  `,
})
class HostComponent {
  readonly open = signal(false);
}

describe('CodexHeroHoloOverlayComponent', () => {
  function setup(known: null | undefined = undefined) {
    const lookups: string[] = [];
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideRouter([]),
        provideTranslateService({ fallbackLang: 'en' }),
        // The lookup never answers: the overlay holds its placeholder and no WebGL scene starts.
        {
          provide: AssetPackageService,
          useValue: {
            knownRow: () => known,
            findRow: (_k: unknown, ship: string) => {
              lookups.push(ship);
              return new Promise(() => undefined);
            },
          },
        },
        // The legacy viewer's skin catalog never answers either: nothing is downloaded.
        { provide: ShipSkinsService, useValue: { listSkins: () => new Promise(() => undefined), assetUrl: () => null } },
      ],
    });
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const overlay = () => el.querySelector('sc-codex-hero-holo-overlay') as HTMLElement | null;
    const open = () => {
      (el.querySelector('.opener') as HTMLButtonElement).click();
      fixture.detectChanges();
    };
    const instance = () =>
      fixture.debugElement.query((d) => d.name === 'sc-codex-hero-holo-overlay').componentInstance as CodexHeroHoloOverlayComponent;
    return { fixture, el, overlay, open, instance, lookups };
  }

  it('asks for the package row when the prefetch has not answered it yet', () => {
    const { open, instance, lookups } = setup();
    open();
    expect(instance().packageRow()).toBeUndefined();
    expect(lookups).toEqual(['AEGS_Gladius']);
  });

  it('uses the row the idle prefetch already answered on the first frame, without a lookup tick (#404)', () => {
    const { open, instance, lookups } = setup(null);
    open();
    expect(instance().packageRow()).toBeNull();
    expect(lookups).toEqual([]);
  });

  it('opens over its box without a scrim and leaves the page usable', () => {
    const { el, overlay, open } = setup();
    expect(overlay()).toBeNull();
    open();
    const o = overlay()!;
    expect(o).not.toBeNull();
    expect(getComputedStyle(o).position).toBe('absolute');
    const box = (el.querySelector('.pair') as HTMLElement).getBoundingClientRect();
    const r = o.getBoundingClientRect();
    expect(Math.round(r.width)).toBe(Math.round(box.width));
    expect(Math.round(r.height)).toBe(Math.round(box.height));
    // Non-modal: nothing outside is made inert.
    expect((el.querySelector('.beside') as HTMLElement).closest('[inert]')).toBeNull();
    expect(o.querySelector('.scp-frame')!.getAttribute('aria-modal')).toBeNull();
  });

  it('keeps its click behaviour: a pick opens the part, a deselect on the model (second click, empty click) closes it', () => {
    const { fixture, open } = setup();
    open();
    const o = fixture.debugElement.query((d) => d.name === 'sc-codex-hero-holo-overlay').componentInstance as CodexHeroHoloOverlayComponent;
    const picks: unknown[] = [];
    o.partPicked.subscribe((v) => picks.push(v ? v.portChain : null));
    o.onSelection({ id: 'hp_shield', portName: 'hp_shield', itemClass: 'S', swappable: false });
    o.onSelection(null);
    expect(picks).toEqual([['hp_shield'], null]);
  });

  it('closes on its X', () => {
    const { fixture, overlay, open } = setup();
    open();
    (overlay()!.querySelector('.scp-x') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(overlay()).toBeNull();
  });

  it('toggles fullscreen, and Escape steps back from fullscreen, then closes', () => {
    const { fixture, overlay, open } = setup();
    open();
    const full = overlay()!.querySelector('.hho-full') as HTMLButtonElement;
    full.click();
    fixture.detectChanges();
    expect(overlay()!.classList.contains('full')).toBe(true);
    expect(getComputedStyle(overlay()!).position).toBe('fixed');
    expect(full.getAttribute('aria-pressed')).toBe('true');

    const section = overlay()!.querySelector('.scp-frame') as HTMLElement;
    section.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(overlay()!.classList.contains('full')).toBe(false);

    section.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(overlay()).toBeNull();
  });
});
