import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Location, PlatformLocation } from '@angular/common';
import { MockPlatformLocation } from '@angular/common/testing';
import { TestBed } from '@angular/core/testing';
import { ActivationStart, Router, provideRouter } from '@angular/router';
import { NavOriginService, originCrumb, withoutRepeats } from './nav-origin.service';

@Component({ standalone: true, changeDetection: ChangeDetectionStrategy.OnPush, template: '' })
class Blank {}

describe('NavOriginService', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        { provide: PlatformLocation, useClass: MockPlatformLocation },
      ],
    });
  });

  it('keeps every query param a list mirrored into the url without a router navigation', async () => {
    const origin = TestBed.inject(NavOriginService);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/codex/index?kind=ship&v=1');
    // The Codex index writes its filters with Location.replaceState (mirrorQueryParams).
    TestBed.inject(Location).replaceState('/codex/index?kind=ship&v=1&mfr=AEG');
    await router.navigateByUrl('/codex/ship/AEGS_Avenger');
    expect(origin.previous()).toEqual({ path: '/codex/index', queryParams: { kind: 'ship', v: '1', mfr: 'AEG' } });
    const crumb = originCrumb(origin, null);
    expect(crumb?.link).toBe('/codex/index');
    expect(crumb?.queryParams).toEqual({ kind: 'ship', v: '1', mfr: 'AEG' });
  });

  it('does not let a url change on another path rewrite the last entry', async () => {
    const origin = TestBed.inject(NavOriginService);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/codex/index?kind=weapon');
    await router.navigateByUrl('/codex/fps');
    TestBed.inject(Location).replaceState('/codex/fps?q=p4');
    await router.navigateByUrl('/codex/item/X');
    expect(origin.previous()?.path).toBe('/codex/fps');
    expect(origin.previous()?.queryParams).toEqual({ q: 'p4' });
  });

  it('leads a material page back to the refinery reference, and a blueprint back to the material page (r9-d-mining)', async () => {
    const origin = TestBed.inject(NavOriginService);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/codex/refinery');
    await router.navigateByUrl('/codex/materials/gold');
    expect(originCrumb(origin, null)).toEqual({ labelKey: 'mining.ref.title', link: '/codex/refinery', queryParams: null });
    origin.rememberTitle('/codex/materials/gold', 'Gold');
    await router.navigateByUrl('/codex/blueprint/BP_CRAFT_X');
    expect(originCrumb(origin, null)).toEqual({ label: 'Gold', link: '/codex/materials/gold', queryParams: null });
  });

  it('leads a crew work order opened from HQ Planen back to Planen, with what Planen showed', async () => {
    const origin = TestBed.inject(NavOriginService);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/hq/plan?einsatz=e1');
    await router.navigateByUrl('/hq/mining/o1');
    const crumb = originCrumb(origin, { labelKey: 'mining.list.title', link: '/hq/mining' });
    expect(crumb).toEqual({ labelKey: 'hq.pages.planen', link: '/hq/plan', queryParams: { einsatz: 'e1' } });
    // The order page's fixed row (HQ, Planen, origin) keeps one Planen step: the one with the query.
    const row = withoutRepeats([{ labelKey: 'hq.title', link: '/hq' }, { labelKey: 'hq.pages.planen', link: '/hq/plan' }, crumb!]);
    expect(row.map((c) => c.link)).toEqual(['/hq', '/hq/plan']);
    expect(row[1].queryParams).toEqual({ einsatz: 'e1' });
  });

  it('knows the origin while the next page is still being activated (crumbs built in a field initializer)', async () => {
    const origin = TestBed.inject(NavOriginService);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/hq/plan?einsatz=e2');
    let seen: ReturnType<typeof originCrumb> = null;
    const sub = router.events.subscribe((e) => {
      if (e instanceof ActivationStart) seen = originCrumb(origin, null);
    });
    await router.navigateByUrl('/hq/mining/o1');
    sub.unsubscribe();
    expect(seen).toEqual({ labelKey: 'hq.pages.planen', link: '/hq/plan', queryParams: { einsatz: 'e2' } });
  });

  it('keeps the list as the parent of an order opened from the list', async () => {
    const origin = TestBed.inject(NavOriginService);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/hq/plan');
    await router.navigateByUrl('/hq/mining');
    await router.navigateByUrl('/hq/mining/o1');
    const fallback = { labelKey: 'mining.list.title', link: '/hq/mining' };
    expect(originCrumb(origin, fallback)).toBe(fallback);
  });
});
