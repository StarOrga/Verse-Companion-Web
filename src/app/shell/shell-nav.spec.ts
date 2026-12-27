import type { Mock } from 'vitest';
import { Component, signal, ChangeDetectionStrategy, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';

import { AuthService } from '../auth/auth.service';
import { ProfileService } from '../auth/profile.service';
import { RoleService } from '../auth/role.service';
import { SameRouteRefreshService } from '../core/same-route-refresh.service';
import { BetaService } from '../core/beta.service';
import { VerseStatusChipComponent } from '../news/verse-status-chip.component';
import { FeedbackFabComponent } from './feedback-fab.component';
import { FooterComponent } from './footer.component';
import { QuickSearchComponent } from './quick-search.component';
import { ShellComponent, isVerseGallery } from './shell.component';
import { UserFeedbackFabComponent } from './user-feedback-fab.component';

// The header's neighbours pull in Supabase-backed services of their own; the
// nav contract under test doesn't involve them.
@Component({ selector: 'sc-quick-search', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class QuickSearchStub {}
@Component({ selector: 'sc-verse-status-chip', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class VerseStatusChipStub {}
@Component({ selector: 'sc-feedback-fab', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class FeedbackFabStub {}
@Component({ selector: 'sc-user-feedback-fab', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class UserFeedbackFabStub {}
@Component({ selector: 'sc-footer', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class FooterStub { readonly overlay = input(false); }

/**
 * Dispatch a click without letting the test page follow the anchor: for a
 * modified click RouterLink deliberately does NOT preventDefault (that is the
 * whole point — the browser opens a new tab), which inside the test runner
 * would navigate the harness away.
 */
function click(el: HTMLElement, init: MouseEventInit = {}): void {
  const swallow = (ev: Event) => ev.preventDefault();
  el.addEventListener('click', swallow);
  el.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true, cancelable: true, ...init }));
  el.removeEventListener('click', swallow);
}

/**
 * The header's two "home" affordances (feedback 7532e639): the brand logo has to
 * be a real link to the home route, and re-clicking either it or the active
 * "Verse News" entry has to ask the page to reload — but only on a plain left
 * click, so Ctrl/⌘/middle click keep opening a new tab.
 */
describe('ShellComponent navigation', () => {
  let request: Mock;
  const betaState = signal({ verse: false, codex: true });

  async function setup() {
    request = vi.fn().mockName('request').mockReturnValue(true);
    TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideTranslateService(),
        // Links the specs click land somewhere: an unmatched route throws after the
        // test, which Vitest counts as a failed run (Karma only logged it).
        provideRouter([{ path: '**', children: [] }]),
        provideNoopAnimations(),
        { provide: SameRouteRefreshService, useValue: { request } },
        { provide: AuthService, useValue: { ready: () => false, realUser: () => null, user: signal(null), isAuthenticated: signal(false), signOut: () => Promise.resolve() } },
        { provide: RoleService, useValue: { isAdmin: signal(false), isCollaborator: signal(false) } },
        { provide: ProfileService, useValue: { username: signal(null) } },
        {
          provide: BetaService,
          useValue: {
            state: betaState, locked: signal({ verse: false, codex: false }), toggle: () => undefined,
            isEnabled: (a: 'verse' | 'codex') => () => betaState()[a],
          },
        },
      ],
    });
    TestBed.overrideComponent(ShellComponent, {
      remove: {
        imports: [
          QuickSearchComponent,
          VerseStatusChipComponent,
          FeedbackFabComponent,
          UserFeedbackFabComponent,
          FooterComponent,
        ],
      },
      add: {
        imports: [QuickSearchStub, VerseStatusChipStub, FeedbackFabStub, UserFeedbackFabStub, FooterStub],
      },
    });
    await TestBed.compileComponents(); // @defer dependencies resolve asynchronously
    const fixture = TestBed.createComponent(ShellComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('renders the brand logo inside a real anchor pointing at the home route', async () => {
    const fixture = await setup();
    const brand = fixture.nativeElement.querySelector('a.brand') as HTMLAnchorElement | null;

    expect(brand, 'brand must be an <a>, not a div/button').toBeTruthy();
    expect(brand!.getAttribute('href')).toBe('/verse');
    expect(brand!.querySelector('img.logo')).toBeTruthy();
    expect(brand!.getAttribute('aria-label')).toBeTruthy();
  });

  it('asks the current page to reload when the logo is left-clicked', async () => {
    const fixture = await setup();
    const brand = fixture.nativeElement.querySelector('a.brand') as HTMLAnchorElement;

    click(brand);

    expect(request).toHaveBeenCalledWith('/verse');
  });

  it('asks the current page to reload when the Verse News entry is re-clicked', async () => {
    const fixture = await setup();
    const newsLink = fixture.nativeElement.querySelector('nav.nav a[href="/verse"]') as HTMLAnchorElement;

    click(newsLink);

    expect(request).toHaveBeenCalledWith('/verse');
  });

  it('leaves modified and middle clicks to the browser', async () => {
    const fixture = await setup();
    const brand = fixture.nativeElement.querySelector('a.brand') as HTMLAnchorElement;

    click(brand, { ctrlKey: true });
    click(brand, { metaKey: true });
    click(brand, { shiftKey: true });
    click(brand, { button: 1 });

    expect(request).not.toHaveBeenCalled();
  });

  /**
   * Concept 2026-10-08: the personal area is HQ, a top-level entry next to
   * the Codex; the hangar is one of its tabs, not a nav slot of its own. Pin
   * the count so a future add has to be deliberate.
   */
  it('renders exactly three top-level nav entries with the Verse β on: Verse, Codex, HQ', async () => {
    betaState.set({ verse: true, codex: true });
    const fixture = await setup();
    betaState.set({ verse: false, codex: true });
    const links = Array.from(
      fixture.nativeElement.querySelectorAll('nav.nav > a'),
    ) as HTMLAnchorElement[];

    expect(links.length).toBe(3);
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/verse', '/codex', '/hq']);
  });

  it('hides only the HQ entry with the Codex β off', async () => {
    betaState.set({ verse: true, codex: false });
    const fixture = await setup();
    betaState.set({ verse: false, codex: true });
    const hrefs = (Array.from(fixture.nativeElement.querySelectorAll('nav.nav > a')) as HTMLAnchorElement[])
      .map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/verse', '/codex']);
  });

  /**
   * With the briefing β off, /verse is the legacy Verse News list, which has no
   * way into the Starscape gallery — so Starscape keeps its own entry, and on
   * the gallery that entry is the active one, not the Verse tab.
   */
  it('adds a Starscape entry to the gallery while the briefing β is off', async () => {
    const fixture = await setup();
    const links = Array.from(fixture.nativeElement.querySelectorAll('nav.nav > a')) as HTMLAnchorElement[];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/verse', '/codex', '/hq', '/verse/gallery']);
    expect(links[3].classList.contains('admin-link')).toBe(false);
  });

  it('marks only the Starscape entry on the gallery', () => {
    expect(isVerseGallery('/verse/gallery?image=x')).toBe(true);
    expect(isVerseGallery('/verse/gallery/constellations')).toBe(true);
    expect(isVerseGallery('/verse/galleryx')).toBe(false);
    expect(isVerseGallery('/verse/news')).toBe(false);
  });

  it('reaches the hangar only through HQ, never as its own top-level entry', async () => {
    const fixture = await setup();
    expect(fixture.nativeElement.querySelector('nav.nav a[href="/hangar"]')).toBeNull();
    const hq = fixture.nativeElement.querySelector('nav.nav > a[href="/hq"]') as HTMLAnchorElement | null;
    expect(hq).not.toBeNull();
    // Every user has an HQ: normal accent, never the red elevated-access style.
    expect(hq?.classList.contains('admin-link')).toBe(false);
  });

  /**
   * Pages hang their own pinned bars off `--sc-topbar-h` (the settings section
   * rail does). It has to be the height the header actually PARKS at — so a
   * real number while the header is sticky, and 0px while it scrolls away with
   * the page, which is what it does below 1080px (admin feedback af058ca4
   * round 4). Whichever side of that line the test window is on, the property
   * must exist and must agree with the header's computed position.
   */
  it('publishes the height the header parks at as --sc-topbar-h', async () => {
    const fixture = await setup();
    const bar = fixture.nativeElement.querySelector('.topbar') as HTMLElement;
    const published = document.documentElement.style.getPropertyValue('--sc-topbar-h');

    expect(published).toMatch(/^\d+px$/);
    const sticky = getComputedStyle(bar).position === 'sticky';
    if (sticky) {
      expect(parseFloat(published)).toBeCloseTo(bar.getBoundingClientRect().height, 0);
    } else {
      // Nothing is parked, so nothing may be reserved for it.
      expect(published).toBe('0px');
    }
  });

  it('takes --sc-topbar-h back down when the shell goes away', async () => {
    const fixture = await setup();
    expect(document.documentElement.style.getPropertyValue('--sc-topbar-h')).toMatch(/px$/);

    fixture.destroy();

    expect(document.documentElement.style.getPropertyValue('--sc-topbar-h')).toBe('');
  });
});
