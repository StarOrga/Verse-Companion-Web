import { ItemPathService } from '../hq/data/item-path.service';
import { fakeItemPath } from '../shared/item-path/item-path.testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Component } from '@angular/core';

@Component({ standalone: true, template: '' })
class BlankPage {}
import { provideTranslateService } from '@ngx-translate/core';
import { HQ_TABS, HqShellComponent } from './hq-shell.component';
import { HqOpsComponent } from './hq-ops.component';

describe('HqShellComponent', () => {
  function setup() {
    TestBed.configureTestingModule({
      imports: [HqShellComponent],
      providers: [ { provide: ItemPathService, useValue: fakeItemPath() },provideRouter([{ path: '**', component: BlankPage }]), provideTranslateService({ fallbackLang: 'en' })],
    });
    const fixture = TestBed.createComponent(HqShellComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('renders the category tabs as real anchors: Übersicht, Spind, Hangar, Einsätze', () => {
    const el: HTMLElement = setup().nativeElement;
    const hrefs = Array.from(el.querySelectorAll('nav.hq-tabs a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/hq', '/hq/locker', '/hq/hangar', '/hq/ops', '/hq/spots']);
    expect(HQ_TABS.length).toBe(5);
  });

  it('never squeezes a tab below its label on a phone (the strip scrolls)', () => {
    const el: HTMLElement = setup().nativeElement;
    el.style.width = '300px';
    const tabs = Array.from(el.querySelectorAll<HTMLElement>('.hq-tab'));
    // The global touch rule (styles.scss, pointer: coarse).
    for (const t of tabs) t.style.minWidth = '48px';
    expect(tabs.length).toBe(5);
    for (const t of tabs) expect(t.scrollWidth, t.textContent!).toBeLessThanOrEqual(t.clientWidth);
  });

  it('shows the Nachschub link to Planen with the number of active slots (zero without any)', () => {
    const fixture = setup();
    const el: HTMLElement = fixture.nativeElement;
    const link = el.querySelector<HTMLAnchorElement>('a.supplies-btn')!;
    expect(link.querySelector('.supplies-count')?.textContent?.trim()).toBe('0');
    expect(link.getAttribute('href')).toBe('/hq/plan');
    // The old popup is retired here: Nachschub is the slots of Planen.
    expect(el.querySelector('sc-hq-supplies-popup')).toBeNull();
  });

  it('drops the Nachschub link on a hangar ship page only (concept codex-kopf-besitz C6)', async () => {
    const fixture = setup();
    const router = TestBed.inject(Router);
    const el: HTMLElement = fixture.nativeElement;
    await router.navigateByUrl('/hq/hangar/sh1?v=c1');
    fixture.detectChanges();
    expect(fixture.componentInstance.onShipPage()).toBe(true);
    expect(el.querySelector('a.supplies-btn')).toBeNull();
    await router.navigateByUrl('/hq/hangar/import');
    fixture.detectChanges();
    expect(fixture.componentInstance.onShipPage()).toBe(false);
    await router.navigateByUrl('/hq/hangar');
    fixture.detectChanges();
    expect(el.querySelector('a.supplies-btn')).not.toBeNull();
  });
});

describe('HqOpsComponent', () => {
  it('renders the "coming soon" empty state with one h1', () => {
    TestBed.configureTestingModule({
      imports: [HqOpsComponent],
      providers: [provideRouter([]), provideTranslateService({ fallbackLang: 'en' })],
    });
    const fixture = TestBed.createComponent(HqOpsComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('h1').length).toBe(1);
    expect(el.querySelector('[role="status"]')?.textContent).toContain('hq.ops.soon');
  });
});
