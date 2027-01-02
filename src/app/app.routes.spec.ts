import { provideLocationMocks } from '@angular/common/testing';
import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { BetaService } from './core/beta.service';
import { fpsEquipMode, routes } from './app.routes';

const shellOf = () => routes.find((r) => r.path === '' && r.children?.some((c) => c.path === 'hq'));
/** Every route as its full path (children joined to their parent), so a child 'hangar' under 'hq' reads 'hq/hangar'. */
const allPaths = (): string[] => {
  const out: string[] = [];
  const walk = (list: typeof routes, prefix: string) => {
    for (const r of list) {
      const full = [prefix, r.path ?? ''].filter(Boolean).join('/');
      out.push(full);
      if (r.children) walk(r.children, full);
    }
  };
  walk(routes, '');
  return out;
};

describe('codex/fps equip flow (concept 2026-10-29, b3)', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  it('keeps the on-foot list only for the equip flow (no plain-browse redirect any more)', () => {
    const fps = (shellOf()?.children ?? []).filter((c) => c.path === 'codex/fps');
    expect(fps.length).toBe(1);
    expect(fps[0].canMatch).toEqual([fpsEquipMode]);
    expect(fps[0].loadComponent).toBeDefined();
    expect(fps[0].redirectTo).toBeUndefined();
  });

  it('matches the equip route only with equipInto in the url', () => {
    const router = TestBed.inject(Router);
    const nav = (url: string) => ({ extractedUrl: router.parseUrl(url) });
    vi.spyOn(router, 'currentNavigation').mockReturnValueOnce(nav('/codex/fps?equipInto=s1&equipSlot=primary') as never).mockReturnValueOnce(nav('/codex/fps?cat=armor') as never);
    expect(TestBed.runInInjectionContext(() => fpsEquipMode())).toBe(true);
    expect(TestBed.runInInjectionContext(() => fpsEquipMode())).toBe(false);
  });
});

/**
 * Alpha cleanup (concept 2026-10-30): the old aliases are gone and fall
 * through to '**' (the 404 page). Pinned so none of them is quietly re-added.
 */
describe('retired route aliases', () => {
  const retired = [
    'news', 'news/patches', 'news/patches/:line', 'hangar',
    'hangar/ship/:id', 'hangar/loadout/:id', 'codex/set/:id', 'codex/blueprint', 'p4k', 'desktop',
    'desktop/auth', 'admin/integrations', 'konzept/:id', 'companion', 'uploader', 'download',
    'tools/extension', 'hangar/import', 'starscape', 'uploader/auth',
  ];
  for (const path of retired) {
    it(`has no ${path} route`, () => {
      expect(allPaths()).not.toContain(path);
    });
  }

  it('keeps the concept route', () => {
    expect(allPaths()).toContain('concept/:id');
  });
});

describe('apps hub routes (concept 2026-10-30)', () => {
  const paths = () => allPaths();

  it('registers the hub, the three apps and both loopbacks under /apps', () => {
    for (const p of ['apps', 'apps/uploader', 'apps/uploader/auth', 'apps/starscape', 'apps/starscape/connect', 'apps/extension']) {
      expect(paths()).toContain(p);
    }
  });

  it('runs settings and the social pages in the content width', () => {
    const data = (p: string) => shellOf()?.children?.find((c) => c.path === p)?.data;
    expect(data('settings')).toEqual({ layout: 'content' });
    expect(data('social')).toEqual({ layout: 'content' });
    expect(data('social/:who')).toEqual({ layout: 'content' });
  });

  it('redirects /friends to /social and serves the invite link outside the gated shell', () => {
    const friends = shellOf()?.children?.find((c) => c.path === 'friends');
    expect(friends?.redirectTo).toBe('social');
    expect(paths()).toContain('invite/:token');
    expect(shellOf()?.children?.some((c) => c.path === 'invite/:token')).toBe(false);
  });
});

/**
 * The '' -> verse string redirect is RELATIVE, and Angular keeps the incoming
 * query + fragment for a relative redirectTo (only an absolute '/...' target
 * drops them; AUD-144). Pinned with the real route entry. The wildcard is no
 * redirect any more: it is the real 404 page (concept 2026-11-09).
 */
describe('root redirect keeps the query (AUD-144)', () => {
  const rootRedirect = routes.find((r) => r.path === '' && typeof r.redirectTo === 'string');

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([rootRedirect!, { path: 'verse', children: [] }]),
        provideLocationMocks(),
      ],
    });
  });

  it('finds the root redirect, a relative string', () => {
    expect(rootRedirect).toBeDefined();
    expect(typeof rootRedirect!.redirectTo === 'string' && !(rootRedirect!.redirectTo as string).startsWith('/')).toBe(true);
  });

  it('lands / on /verse and keeps query and fragment', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?item=abc#x');
    expect(router.url).toBe('/verse?item=abc#x');
  });
});

describe('legacy /desktop/connect redirect', () => {
  it('is a top-level relative redirect outside the gated shell', () => {
    const r = routes.find((x) => x.path === 'desktop/connect');
    expect(r?.redirectTo).toBe('apps/starscape/connect');
    expect(routes.indexOf(r!)).toBeLessThan(routes.indexOf(shellOf()!));
  });

  it('keeps cb and state when /desktop/connect redirects to /apps/starscape/connect', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          routes.find((x) => x.path === 'desktop/connect')!,
          { path: 'apps/starscape/connect', children: [] },
        ]),
        provideLocationMocks(),
      ],
    });
    const router = TestBed.inject(Router);
    const cb = 'http://127.0.0.1:61650/scc/callback';
    await router.navigateByUrl(`/desktop/connect?cb=${encodeURIComponent(cb)}&state=abc123`);
    const url = router.parseUrl(router.url);
    expect(url.root.children['primary'].segments.map((s) => s.path)).toEqual(['apps', 'starscape', 'connect']);
    expect(url.queryParams).toEqual({ cb, state: 'abc123' });
  });
});

describe('real 404 page', () => {
  const wildcard = () => shellOf()?.children?.find((c) => c.path === '**');

  it('is the last child of the gated shell and no redirect', () => {
    const kids = shellOf()?.children ?? [];
    expect(kids[kids.length - 1]).toBe(wildcard());
    expect(wildcard()?.redirectTo).toBeUndefined();
    expect(wildcard()?.loadComponent).toBeDefined();
    expect(routes.some((r) => r.path === '**')).toBe(false);
  });

  it('renders the 404 component for an unknown URL, while / still redirects to /verse', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        provideRouter([
          routes.find((r) => r.path === '' && typeof r.redirectTo === 'string')!,
          { path: 'verse', children: [] },
          { path: '**', loadComponent: wildcard()!.loadComponent! },
        ]),
        provideLocationMocks(),
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/gibtsnicht?item=z');
    expect(TestBed.inject(Router).url).toBe('/gibtsnicht?item=z');
    expect(harness.routeNativeElement?.querySelector('h1')).not.toBeNull();
    await harness.navigateByUrl('/');
    expect(TestBed.inject(Router).url).toBe('/verse');
  });
});

/** HQ (concept 2026-10-08): the personal area lives under /hq, English paths since 2026-10-30. */
describe('HQ routes', () => {
  const hq = shellOf()?.children?.find((c) => c.path === 'hq');

  it('registers overview, hangar, import, ship, locker, set, ops and spots under /hq', () => {
    expect(hq?.loadComponent).toBeDefined();
    const paths = (hq?.children ?? []).map((c) => c.path);
    // spots: beta redirects into Lager's place selection (canMatch), else the classic page; then the German legacy slugs (redirects) and the routed HQ pages (beta only)
    expect(paths).toEqual(['', 'hangar', 'hangar/import', 'hangar/:id', 'locker', 'locker/:id', 'ops', 'spots', 'mining', 'mining/new', 'mining/find', 'mining/rock', 'mining/worth', 'mining/refinery', 'mining/sell', 'mining/wreck', 'mining/runs', 'session', 'session/:id', 'mining/:id/edit', 'mining/:id', 'lager', 'planen', 'jetzt', 'statistik', 'storage', 'plan', 'now', 'stats']);
    // the crew work order pages (Crew-Auftraege, concept round 7): 'new' and ':id/edit' before ':id'
    // ops: with the shell beta on its canMatch redirects to /hq/plan, else today's page
    // import before :id, so "import" is never read as a ship id
    expect(paths.indexOf('hangar/import')).toBeLessThan(paths.indexOf('hangar/:id'));
  });

  it('sends /hq/hangar to HQ Bestand > Hangar with the shell beta, keeps the page without it', () => {
    const hangar = hq?.children?.find((c) => c.path === 'hangar');
    const guard = hangar?.canMatch?.[0] as () => unknown;
    for (const on of [true, false]) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideRouter([]), { provide: BetaService, useValue: { isEnabled: () => () => on } }],
      });
      const out = TestBed.runInInjectionContext(() => guard());
      if (on) expect(TestBed.inject(Router).serializeUrl(out as UrlTree)).toBe('/hq/storage?bestand=hangar');
      else expect(out).toBe(true);
    }
  });

  it('sends an old /hq/ops?einsatz=<id> link to Planen with the query, so it still opens that Einsatz', () => {
    const guard = hq?.children?.find((c) => c.path === 'ops')?.canMatch?.[0] as () => unknown;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: BetaService, useValue: { isEnabled: () => () => true } }],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'currentNavigation').mockReturnValue({ extractedUrl: router.parseUrl('/hq/ops?einsatz=e1#crew') } as never);
    const out = TestBed.runInInjectionContext(() => guard());
    expect(router.serializeUrl(out as UrlTree)).toBe('/hq/plan?einsatz=e1#crew');
  });

  it('matches the redirecting /hq/hangar only in full, so /hq/hangar/:id (own ship, exemplar links) is never redirected', () => {
    expect(hq?.children?.find((c) => c.path === 'hangar')?.pathMatch).toBe('full');
  });

  it('hands the dashboard its section through route data', () => {
    const data = (p: string) => hq?.children?.find((c) => c.path === p)?.data;
    expect(data('hangar')).toEqual({ layout: 'tool', section: 'hangar' });
    expect(data('locker')).toEqual({ layout: 'tool', section: 'locker' });
  });

  it('iteration 3: the German prototype slugs redirect to the English routes (query + fragment kept), /hq/spots to Lager place selection', () => {
    for (const [seg, to] of [['lager', '/hq/storage'], ['planen', '/hq/plan'], ['jetzt', '/hq/now'], ['statistik', '/hq/stats']]) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: BetaService, useValue: { isEnabled: () => () => true } }] });
      const r = hq?.children?.find((c) => c.path === seg);
      const redirect = r?.redirectTo as (a: unknown) => UrlTree;
      const out = TestBed.runInInjectionContext(() => redirect({ queryParams: { cart: '1' }, fragment: null }));
      expect(TestBed.inject(Router).serializeUrl(out)).toBe(`${to}?cart=1`);
    }
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: BetaService, useValue: { isEnabled: () => () => true } }] });
    const spots = hq?.children?.find((c) => c.path === 'spots')?.canMatch?.[0] as () => unknown;
    const out = TestBed.runInInjectionContext(() => spots());
    expect(TestBed.inject(Router).serializeUrl(out as UrlTree)).toBe('/hq/storage?bestand=inventar&spots=1');
  });

  it('beta: /hq/locker leads to Lager > Inventar > Sets, an old /hq#planen link to /hq/plan with its query', () => {
    const locker = hq?.children?.find((c) => c.path === 'locker')?.canMatch?.[0] as () => unknown;
    const start = hq?.children?.find((c) => c.path === '')?.canActivate?.[0] as (r: unknown) => unknown;
    for (const on of [true, false]) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideRouter([]), { provide: BetaService, useValue: { isEnabled: () => () => on } }],
      });
      const router = TestBed.inject(Router);
      const out = TestBed.runInInjectionContext(() => locker());
      const old = TestBed.runInInjectionContext(() => start({ fragment: 'planen', queryParams: { cart: '1' } }));
      const plain = TestBed.runInInjectionContext(() => start({ fragment: null, queryParams: {} }));
      if (on) {
        expect(router.serializeUrl(out as UrlTree)).toBe('/hq/storage?bestand=inventar&cat=sets');
        expect(router.serializeUrl(old as UrlTree)).toBe('/hq/plan?cart=1');
      } else {
        expect(out).toBe(true);
        expect(old).toBe(true);
      }
      expect(plain).toBe(true);
    }
  });

  it('keeps the public shared-loadout pages off the gated shell', () => {
    const pub = routes.find((r) => r.path === '' && r.children?.some((c) => c.path === 'about'));
    const paths = (pub?.children ?? []).map((c) => c.path);
    expect(paths).toContain('hangar/shared/:token');
    expect(paths).toContain('shared/loadout/:token');
  });
});

describe('codex/refinery (Crew-Auftraege reference, concept round 7)', () => {
  const children = () => shellOf()?.children ?? [];
  const indexOf = (path: string) => children().findIndex((c) => c.path === path);

  it('is a static Codex tool page placed before the codex/:kind/:className wildcard', () => {
    const at = indexOf('codex/refinery');
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(indexOf('codex/:kind/:className'));
    expect(children()[at].data?.['layout']).toBe('tool');
  });

  it('leaves the ship detail and every other kind detail to the wildcard: only the one-segment path matches', () => {
    // A static two-segment-free path never consumes /codex/ship/<id> or /codex/<kind>/<id>.
    expect(children()[indexOf('codex/refinery')].path!.split('/')).toEqual(['codex', 'refinery']);
    expect(allPaths().filter((p) => p.startsWith('codex/refinery'))).toEqual(['codex/refinery']);
    expect(children()[indexOf('codex/:kind/:className')].loadComponent).toBeDefined();
  });

  it('resolves /codex/ship/AEGS_Gladius to the detail route and /codex/refinery to the reference', () => {
    const router = TestBed.configureTestingModule({ providers: [provideRouter([])] }).inject(Router);
    const match = (url: string) => {
      const segs = router.parseUrl(url).root.children['primary'].segments.map((s) => s.path);
      return children().find((c) => {
        const parts = (c.path ?? '').split('/');
        return parts.length === segs.length && parts.every((p, i) => p.startsWith(':') || p === segs[i]) && !c.canMatch;
      })?.path;
    };
    expect(match('/codex/refinery')).toBe('codex/refinery');
    expect(match('/codex/ship/AEGS_Gladius')).toBe('codex/:kind/:className');
    expect(match('/codex/weapon/VNCL_LaserCannon_S1')).toBe('codex/:kind/:className');
  });
});
