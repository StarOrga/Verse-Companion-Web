import { Location, NgTemplateOutlet } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { CUSTOM_ELEMENTS_SCHEMA, Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslatePipe, provideTranslateService } from '@ngx-translate/core';
import { CodexPageComponent } from './codex-page.component';

@Component({ selector: 'sc-codex-landing', standalone: true, template: '', styles: ':host { display: block; height: 1200px; }' })
class LandingStub {}

@Component({ selector: 'sc-codex-browse', standalone: true, template: '', styles: ':host { display: block; height: 1200px; }' })
class BrowseStub {
  readonly headingLevel = input(1);
  readonly progressive = input(false);
  readonly fit = input(false);
  readonly inView = input(true);
}

describe('Codex page: a navigation to /codex while it is on screen', () => {
  async function open(url: string) {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'codex', component: CodexPageComponent }]), provideLocationMocks(), provideTranslateService({})],
    });
    TestBed.overrideComponent(CodexPageComponent, {
      set: { imports: [LandingStub, BrowseStub, NgTemplateOutlet, TranslatePipe], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    await TestBed.compileComponents();
    window.scrollTo({ top: 0, behavior: 'instant' });
    const harness = await RouterTestingHarness.create();
    const page = await harness.navigateByUrl(url, CodexPageComponent);
    harness.fixture.autoDetectChanges();
    return { page, router: TestBed.inject(Router), location: TestBed.inject(Location) };
  }

  // The shell's frame and footer below the page: without them the document ends before the lower part can park.
  beforeEach(() => void (document.body.style.paddingBottom = '600px'));
  afterEach(() => {
    document.body.style.paddingBottom = '';
    window.scrollTo({ top: 0, behavior: 'instant' });
  });

  it('a link to #more goes down to the overview although only the query changed', async () => {
    const { page, router } = await open('/codex');
    expect(page.part()).toBe('top');
    await router.navigateByUrl('/codex?kind=weapon#more');
    await vi.waitFor(() => expect(page.part()).toBe('docked'), 4000);
    expect(page.view()).toBe('more');
  });

  it('a link to a tool anchor shows that tool in the lower part', async () => {
    const { page, router } = await open('/codex?kind=ship#more');
    await vi.waitFor(() => expect(page.part()).toBe('docked'), 4000);
    await router.navigateByUrl('/codex?kind=ship#refinery');
    expect(page.view()).toBe('refinery');
  });

  it('a link to /codex goes back up to the stage', async () => {
    const { page, router } = await open('/codex?kind=ship#more');
    await vi.waitFor(() => expect(page.part()).toBe('docked'), 4000);
    await router.navigateByUrl('/codex');
    await vi.waitFor(() => expect(page.part()).toBe('top'), 4000);
  });

  it('a merged parameter (the cart) does not move the reader', async () => {
    const { page, router, location } = await open('/codex');
    page.toMore();
    // A smooth scroll takes as many frames as the machine has to spare: a loaded one is still on its way after 4 s.
    await vi.waitFor(() => expect(page.part()).toBe('docked'), { timeout: 15_000, interval: 50 });
    const at = window.scrollY;
    await router.navigate([], { queryParams: { cart: '1' }, queryParamsHandling: 'merge', preserveFragment: true });
    expect(window.scrollY).toBe(at);
    expect(location.path(true)).toContain('#more');
  }, 20_000);
});
