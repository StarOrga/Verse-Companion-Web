import { Component, TemplateRef, computed, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { ItemPathService } from '../hq/data/item-path.service';
import { fakeItemPath } from '../shared/item-path/item-path.testing';
import { CodexHardpointLayoutComponent, LayoutSection, LayoutSlot } from './codex-hardpoint-layout.component';

// #1310: on phones each Analyse card renders right after the last loadout
// block it belongs to, so Offensive stands under Weapons/Missiles and
// Verteidigung under the shields.

function slot(port: string): LayoutSlot {
  return { port, className: null, kind: null, name: null, size: null, grade: null, manufacturerCode: null };
}

@Component({
  standalone: true,
  imports: [CodexHardpointLayoutComponent],
  template: `
    <ng-template #off><p class="card" data-card="offense">O</p></ng-template>
    <ng-template #def><p class="card" data-card="defense">D</p></ng-template>
    <ng-template #shp><p class="card" data-card="ship">S</p></ng-template>
    <sc-codex-hardpoint-layout [sections]="sections()" [trailingCards]="cards()" />
  `,
})
class HostComponent {
  readonly sections = signal<LayoutSection[]>([]);
  readonly on = signal(true);
  private readonly off = viewChild.required<TemplateRef<unknown>>('off');
  private readonly def = viewChild.required<TemplateRef<unknown>>('def');
  private readonly shp = viewChild.required<TemplateRef<unknown>>('shp');
  readonly cards = computed(() => (this.on() ? { offense: this.off(), defense: this.def(), ship: this.shp() } : null));
}

/** The top-level blocks and cards in document order. */
function order(el: HTMLElement): string[] {
  return Array.from(el.querySelectorAll<HTMLElement>('.layout > .mod-sec, .layout > .an-after .card')).map((n) =>
    n.classList.contains('card') ? `card:${n.dataset['card']}` : `sec:${n.dataset['sec']}`,
  );
}

describe('CodexHardpointLayoutComponent: Analyse cards under their blocks (#1310)', () => {
  function setup(sections: LayoutSection[], on = true) {
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: ItemPathService, useValue: fakeItemPath() }, provideRouter([]), provideTranslateService({})],
    });
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.sections.set(sections);
    fixture.componentInstance.on.set(on);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('puts Offensive after the missiles and Verteidigung after the shields', () => {
    const el = setup([
      { section: 'weapons', slots: [slot('w1')] },
      { section: 'missiles', slots: [slot('m1')] },
      { section: 'shields', slots: [slot('s1')] },
    ]);
    const o = order(el);
    expect(o.indexOf('card:offense')).toBe(o.indexOf('sec:missiles') + 1);
    expect(o.indexOf('card:defense')).toBe(o.indexOf('sec:shields') + 1);
  });

  it('keeps Verteidigung under the shields when another block splits its run', () => {
    const el = setup([
      { section: 'shields', slots: [slot('s1')] },
      { section: 'powerPlants', slots: [slot('p1')] },
      { section: 'countermeasures', slots: [slot('c1')] },
    ]);
    const o = order(el);
    expect(o.indexOf('card:defense')).toBe(o.indexOf('sec:shields') + 1);
    expect(o.filter((x) => x === 'card:defense').length).toBe(1);
  });

  it('a card whose blocks are absent goes to the end, every card once', () => {
    const el = setup([{ section: 'weapons', slots: [slot('w1')] }]);
    const o = order(el);
    expect(o.indexOf('card:offense')).toBe(o.indexOf('sec:weapons') + 1);
    expect(o.filter((x) => x.startsWith('card:')).sort()).toEqual(['card:defense', 'card:offense', 'card:ship']);
    expect(o.slice(-2).sort()).toEqual(['card:defense', 'card:ship']);
  });

  it('renders no card without trailing cards (desktop, Holotable)', () => {
    const el = setup([{ section: 'weapons', slots: [slot('w1')] }], false);
    expect(el.querySelectorAll('.an-after').length).toBe(0);
  });
});
