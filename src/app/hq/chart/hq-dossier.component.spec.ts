import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import type { EinsatzStep } from '../data/hq-einsatz.service';
import { HqInventoryService } from '../data/hq-inventory.service';
import { buildPlaces } from './hq-chart-places';
import { HqDossierComponent } from './hq-dossier.component';
import { HqPlacesService } from './hq-places.service';

const step = (ord: number, location: string): EinsatzStep => ({ ord, kind: 'buy', label: `step ${ord}`, location, system: 'Stanton', qty: null, state: 'todo' }) as unknown as EinsatzStep;

describe('HQ star chart: dossier', () => {
  function mount() {
    const { places, stops } = buildPlaces({
      items: [{ location: 'Area18', name: 'Gold', class_name: null, qty: 1, unit: 'pcs' }], snapshots: [],
      steps: [step(0, 'Area18'), step(1, 'Lorville'), step(2, 'Area18')], refinery: [], here: null, now: 0,
    });
    const picked = signal<string | null>(null);
    const byKey = signal(new Map(places.map((p) => [p.key, p] as const)));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideTranslateService({ fallbackLang: 'en' }),
        {
          provide: HqPlacesService,
          useValue: { places: signal(places), stops: signal(stops), byKey, current: signal(null), selected: computed(() => byKey().get(picked() ?? '') ?? null), select: (k: string | null) => picked.set(k), clock: signal(0) },
        },
        { provide: HqInventoryService, useValue: { items: signal([]), error: signal(null), loading: signal(false) } },
      ],
    });
    const f = TestBed.createComponent(HqDossierComponent);
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement };
  }

  it('numbers each step with its own stop when the route comes back to a place', () => {
    const { f, el } = mount();
    el.querySelector<HTMLButtonElement>('[data-pick="area18"]')!.click();
    f.detectChanges();
    expect(Array.from(el.querySelectorAll('.steps .step')).map((b) => b.textContent)).toEqual(['1', '3']);
  });

  it('keeps the keyboard in the panel: into the place, and back to its row in the list', () => {
    const { f, el } = mount();
    const row = el.querySelector<HTMLButtonElement>('[data-pick="area18"]')!;
    row.focus();
    row.click();
    f.detectChanges();
    expect(document.activeElement).toBe(el.querySelector('.x'));
    el.querySelector<HTMLButtonElement>('.x')!.click();
    f.detectChanges();
    expect((document.activeElement as HTMLElement).dataset['pick']).toBe('area18');
  });
});
