import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, Router, Routes } from '@angular/router';
import { approvedGuard } from './auth/approved.guard';
import { authGuard } from './auth/auth.guard';
import { publicOnlyGuard } from './auth/public-only.guard';
import { roleGuard } from './auth/role.guard';
import { OVERLAY_ROUTE_DATA } from './core/overlay-route-scroll';
import { BetaService } from './core/beta.service';
import { PRELOAD_ROUTE_DATA } from './core/idle-preloading.strategy';
import { shellBetaOn } from './core/layout/shell-beta.guard';
import { HQ_LEGACY_SEGMENT, HQ_PAGE_SEGMENT, hqSpotsInStorage, HQ_STOCK_CAT_PARAM, HQ_STOCK_TAB_PARAM, hqPageHref, hqPageOfFragment, hqStockLink } from './hq/hq-routes';
import { CODEX_MORE_ANCHOR } from './codex/codex-more-anchor';

// Guard policy (access-control design, 2026-08-05, supersedes #131): the app
// is now a login wall by default — fail closed. `canActivateChild` on the
// shell parent below applies authGuard + approvedGuard to EVERY child route,
// so a new route added under the shell is gated automatically without
// remembering to list guards on it. The only reachable pages while signed
// out are `/login` and the small public surface (`/about`, `/legal/privacy`,
// `/legal/imprint`) rendered through PublicLayoutComponent, which is NOT a
// child of the gated shell parent. Existing `roleGuard(...)` constraints on
// individual routes stay as ADDITIONAL constraints on top of the blanket gate.
const PRIVATE = [authGuard, approvedGuard] as const;

/**
 * The set page's equip flow (`equipInto` + `equipSlot`) still needs the
 * on-foot list with its equip controls, so a plain browse is a preset of the Codex browse page (concept 2026-10-29, b3).
 */
export function fpsEquipMode(): boolean {
  const nav = inject(Router).currentNavigation();
  return !!nav?.extractedUrl.queryParamMap.get('equipInto');
}

/**
 * The '' → verse string redirect is RELATIVE on purpose:
 * Angular keeps the incoming query + fragment for a relative `redirectTo`.
 * Never prefix the target with `/` — an absolute string redirect drops the
 * query. Pinned in app.routes.spec.ts (AUD-144). Old aliases (news, hangar,
 * codex/set, tools/extension, ...) are NOT bridged any more (alpha cleanup,
 * concept 2026-10-30): they fall through to '**', the real 404 page. The app bridges (/hangar/import, /starscape,
 * /uploader/auth) went on 2026-11-08: every binary that called them talks to
 * the removed sc-companion host, so they could no longer be reached.
 * /desktop/connect is the exception: installed desktop builds (<= v0.109) still
 * open it on THIS host, so it redirects to /apps/starscape/connect (below).
 */
export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'verse',
  },
  {
    path: 'login',
    data: { layout: 'cinematic' },
    canActivate: [publicOnlyGuard],
    loadComponent: () => import('./auth/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'handoff',
    data: { layout: 'plain' },
    loadComponent: () => import('./core/handoff/handoff.component').then((m) => m.HandoffComponent),
  },
  {
    // Public surface — bare chrome (PublicLayoutComponent), reachable
    // signed-out. Legal requirement (imprint/privacy) plus /about (login-card
    // trust link, anti-AV-phishing heuristic). Deliberately NOT nested under
    // the gated shell parent below.
    path: '',
    loadComponent: () =>
      import('./shell/public-layout.component').then((m) => m.PublicLayoutComponent),
    children: [
      {
        path: 'about',
        data: { layout: 'content' },
        loadComponent: () => import('./legal/about.component').then((m) => m.AboutComponent),
      },
      {
        path: 'legal/privacy',
        data: { layout: 'plain' },
        loadComponent: () => import('./legal/privacy.component').then((m) => m.PrivacyComponent),
      },
      {
        path: 'legal/imprint',
        data: { layout: 'plain' },
        loadComponent: () => import('./legal/imprint.component').then((m) => m.ImprintComponent),
      },
      {
        // Where an invite / password-reset mail lands (feedback d93ddb05).
        // Ungated on purpose: the session such a link hands over may not be
        // approved yet, and the page must also render with NO session at all
        // (used-up or expired link) to offer a fresh mail.
        path: 'set-password',
        data: { layout: 'cinematic' },
        loadComponent: () =>
          import('./auth/set-password.component').then((m) => m.SetPasswordComponent),
      },
      {
        // A shared loadout behind its link token (feedback cf0ddf7d phase 2).
        // Public BY DESIGN — "anyone holding the link can view it, including
        // unregistered users" — so it lives on this ungated layout. The token
        // in the URL is the entire authorization; `get_shared_loadout()` is
        // the only thing `anon` can reach in the hangar schema, it projects
        // four fields, and it returns nothing for a revoked link.
        path: 'shared/loadout/:token',
        data: { layout: 'content' },
        loadComponent: () =>
          import('./social/shared-loadout.component').then((m) => m.SharedLoadoutComponent),
      },
      {
        // A personal friend-invite link (C20, D16). Public: a signed-out visitor
        // sees who invited them and signs in, then comes back here. Peek is
        // anon-callable and answers every dead link alike; the request is only
        // filed by an explicit button press while signed in.
        path: 'invite/:token',
        data: { layout: 'content' },
        loadComponent: () =>
          import('./social/social-invite-landing.component').then((m) => m.SocialInviteLandingComponent),
      },
      {
        // A hangar loadout shared via the Holotable "Teilen" popover (concept
        // hg6-*, wave 1.5 user decision 3: peek without login, adopt with
        // login). Same public-by-design reasoning as `shared/loadout/:token`
        // above — the token in the URL is the entire authorization,
        // `peek_shared_loadout()` is the only thing `anon` can reach here.
        // Deliberately NOT under `hangar/...` despite the path segment: those
        // routes sit behind the gated shell's `canActivateChild`, which would
        // bounce a signed-out recipient before this page ever renders.
        path: 'hangar/shared/:token',
        data: { layout: 'content' },
        loadComponent: () =>
          import('./hangar/hangar-shared-loadout.component').then((m) => m.HangarSharedLoadoutComponent),
      },
      {
        // A shared Kartograph badge (Verse star map, friend badge). Public BY
        // DESIGN: rank, patch and star count travel in the query string — no
        // user id, no account lookup — and the constellation shape comes from
        // the public verse_constellations table.
        path: 'badge/kartograph',
        data: { layout: 'cinematic' },
        loadComponent: () =>
          import('./verse/starmap/kartograph-badge.component').then((m) => m.KartographBadgeComponent),
      },
      {
        // Where `approvedGuard` sends a session whose approval it could not
        // read (see that guard + AccessUnavailableComponent). It MUST stay
        // on this ungated layout: gated, it would be bounced by the very
        // guard that routed here, and `/login` is no good either —
        // `publicOnlyGuard` sends an authenticated visitor straight back
        // into the gated routes, i.e. a redirect loop.
        path: 'unavailable',
        data: { layout: 'cinematic' },
        loadComponent: () =>
          import('./auth/access-unavailable.component').then((m) => m.AccessUnavailableComponent),
      },
    ],
  },
  {
    // Legacy entry of the desktop Connect flow: installed builds (<= v0.109)
    // open /desktop/connect?cb=...&state=... . Relative string redirect so the
    // query (cb, state) survives (AUD-144); pinned in app.routes.spec.ts.
    path: 'desktop/connect',
    pathMatch: 'full',
    redirectTo: 'apps/starscape/connect',
  },
  {
    // Read-auth handoff for the SCC Electron app — open to ANY approved,
    // signed-in user. Placed as a top-level sibling to /login, OUTSIDE the
    // gated shell routes and BEFORE the shell, whose '**' would answer it with the 404 (the loopback callback path is /scc/callback, POST).
    // Access-control redesign (2026-08-05): approvedGuard added alongside
    // authGuard — a self-registered-but-unapproved account must not reach a
    // desktop-app auth handoff any more than it can reach the rest of the app.
    path: 'apps/starscape/connect',
    data: { layout: 'cinematic' },
    canActivate: [...PRIVATE],
    loadComponent: () =>
      import('./desktop/desktop-read-auth.component').then((m) => m.DesktopReadAuthComponent),
  },
  {
    // A hosted concept page (admin feedback #224) opens full-screen, never
    // inside the shell (feedback e4428abd): the route only mints the ticket and
    // replaces itself with the static loader /concept-frame/<id>.html. Outside
    // the shell, so it carries the blanket gate itself, plus the admin role.
    path: 'concept/:id',
    data: { layout: 'cinematic' },
    canActivate: [...PRIVATE, roleGuard('admin')],
    loadComponent: () =>
      import('./admin/concepts/concept-page.component').then((m) => m.ConceptPageComponent),
  },
  {
    // The shared shell — gated by default (see PRIVATE / canActivateChild
    // note above). Every child below requires auth + approval unless it
    // moved to the public layout instead.
    path: '',
    loadComponent: () => import('./shell/shell.component').then((m) => m.ShellComponent),
    canActivateChild: [...PRIVATE],
    children: [
      {
        // The Verse hub (concept 2026-10-08-verse-hub): Verse News, the patch
        // centre and the Starscape gallery merged into ONE tab. The whole tab
        // sits behind the Verse β switch (BetaService) — switched off, every
        // area renders the legacy component it replaced; one backend.
        path: 'verse',
        data: { [PRELOAD_ROUTE_DATA]: true },
        loadChildren: () => import('./verse/verse.routes').then((m) => m.VERSE_ROUTES),
      },
      {
        // Codex front door = "the composed depth-field landing": Archive
        // Terminal poly-search + ICH/MEINE-FLOTTE hero panels + WELT lanes.
        path: 'codex',
        data: { layout: 'cinematic', [PRELOAD_ROUTE_DATA]: true, codexPart: 'top' },
        pathMatch: 'full',
        loadComponent: () =>
          import('./codex/codex-page.component').then((m) => m.CodexPageComponent),
      },
      {
        // Index mode — the power-user escape hatch. The original filter-list
        // (kind tabs + all facets + result grid + load-more + compare tray),
        // reachable one click from the Bridge. Static segment placed BEFORE
        // codex/:kind/:className so it is never consumed by the :kind wildcard.
        // "Mehr in Codex": the lower part of the Codex page (landing on top, this
        // overview under it). Admin feedback #319: the page has ONE url — the lower
        // part is the anchor /codex#more, like the Verse hub under its stage. The old
        // links (kind segments, search "more", crumbs) land there, filters kept.
        path: 'codex/index',
        pathMatch: 'full',
        redirectTo: ({ queryParams }) =>
          inject(Router).createUrlTree(['/codex'], { queryParams, fragment: CODEX_MORE_ANCHOR }),
      },
      {
        // Mission (contract) page — target of the global search's mission group.
        path: 'codex/mission/:className',
        data: { layout: 'content' },
        loadComponent: () =>
          import('./codex/mission-detail.component').then((m) => m.MissionDetailComponent),
      },
      {
        path: 'codex/blueprint/:className',
        data: { layout: 'content' },
        loadComponent: () =>
          import('./codex/blueprint-detail.component').then((m) => m.BlueprintDetailComponent),
      },
      {
        // FPS / on-foot equipment Codex section (#251) — curated weapons +
        // armor, each linking to the EXISTING codex/:kind/:className detail.
        // Static segment placed BEFORE codex/:kind/:className so it is never
        // consumed by the :kind wildcard.
        path: 'codex/fps',
        canMatch: [fpsEquipMode],
        data: { layout: 'tool' },
        loadComponent: () =>
          import('./codex/fps-list.component').then((m) => m.FpsListComponent),
      },
      {
        // Keybindings reference — the complete default action profile for the
        // current build. Static segment placed BEFORE codex/:kind so it is not
        // consumed by the :kind wildcard.
        path: 'codex/keybinds',
        data: { layout: 'tool' },
        loadComponent: () =>
          import('./codex/keybinds.component').then((m) => m.KeybindsComponent),
      },
      {
        // Crew-Auftraege reference (concept round 7, r7-d-ref): yield calculator, materials, refining methods and
        // station bonuses as a Codex tool page. Static segment placed BEFORE codex/:kind/:className.
        path: 'codex/refinery',
        data: { layout: 'tool' },
        loadComponent: () =>
          import('./codex/refinery/refinery-reference.component').then((m) => m.RefineryReferenceComponent),
      },
      {
        // Commodity price table (concept round 9, r9-d-table): best place to buy and to sell per commodity, filters
        // in the URL. Static segment placed BEFORE codex/:kind/:className.
        path: 'codex/commodities',
        data: { layout: 'tool' },
        loadComponent: () =>
          import('./codex/commodities/commodities.component').then((m) => m.CommoditiesComponent),
      },
      {
        // Trade route finder (concept round 10, design Routenkarten, r10-d-place = codex): best buy -> sell pairs
        // for a ship, a start place and a budget, inputs in the URL. Static segment placed BEFORE codex/:kind/:className.
        path: 'codex/trade-routes',
        data: { layout: 'tool' },
        loadComponent: () => import('./codex/trade-routes/trade-routes.component').then((m) => m.TradeRoutesComponent),
      },
      {
        // One page per shop or terminal (concept round 9, r9-d-shops): what it buys and sells according to UEX.
        // Route named by `terminalRoute()` (commodity-prices.util.ts). Static segment placed BEFORE codex/:kind/:className.
        path: 'codex/shops/:terminalId',
        data: { layout: 'tool' },
        loadComponent: () => import('./codex/shops/shop.component').then((m) => m.ShopComponent),
      },
      {
        // One page per material of the refinery reference (concept round 9, r9-d-mining): value, best refinery,
        // blueprints that need it. Route named by `materialRoute()` (material-page.util.ts). Static segment placed
        // BEFORE codex/:kind/:className.
        path: 'codex/materials/:materialId',
        data: { layout: 'tool' },
        loadComponent: () => import('./codex/materials/material-page.component').then((m) => m.MaterialPageComponent),
      },
      {
        // Shell beta: the list is the parent and `:id` a routed overlay child
        // (overlay from a card click, page on a direct load). Beta off falls
        // through to the two flat routes below.
        path: 'codex/upcoming',
        canMatch: [shellBetaOn],
        data: { layout: 'tool', category: 'upcoming' },
        loadComponent: () =>
          import('./codex/upcoming-route.component').then((m) => m.UpcomingRouteComponent),
        children: [
          {
            path: ':id',
            data: { layout: 'overlay', [OVERLAY_ROUTE_DATA]: true },
            loadComponent: () =>
              import('./codex/upcoming-detail.component').then((m) => m.UpcomingDetailComponent),
          },
        ],
      },
      {
        // Upcoming Ships — the diff between the public RSI ship-matrix and our
        // datamined game data (edge fn rsi-upcoming-ships). No longer a page of
        // its own: it is a CATEGORY of the Codex index, so this path just opens
        // the index with that category preselected. Kept as a route (not a
        // redirect) so the Verse-News CTA and existing bookmarks keep a stable
        // url. Static segment placed BEFORE codex/:kind/:className so it is not
        // consumed by the :kind wildcard.
        path: 'codex/upcoming',
        data: { layout: 'tool', category: 'upcoming' },
        loadComponent: () =>
          import('./codex/codex-browse.component').then((m) => m.CodexBrowseComponent),
      },
      {
        // One announced ship — the Codex's own page for a hull that has no
        // game data yet (#130). Every "Auf dem Reissbrett" tile lands HERE
        // first; the RSI pledge page is a secondary link on it, not the
        // destination. `:id` is the RSI ship-matrix id from the feed. Sits
        // after the static `codex/upcoming` (a leaf route only matches when it
        // consumes the whole url, so the two never shadow each other) and
        // before `codex/:kind/:className`.
        path: 'codex/upcoming/:id',
        data: { layout: 'overlay' },
        loadComponent: () =>
          import('./codex/upcoming-detail.component').then((m) => m.UpcomingDetailComponent),
      },
      {
        path: 'codex/:kind/:className',
        data: { layout: 'content', [PRELOAD_ROUTE_DATA]: true },
        loadComponent: () =>
          import('./codex/codex-detail.component').then((m) => m.CodexDetailComponent),
      },
      {
        // HQ — the personal area (concept 2026-10-08): Übersicht, Hangar
        // (ships + variants), Spind (FPS role sets), Einsätze (ops, shell).
        // The HqShell renders the category tabs + the Nachschub button around
        // the outlet. Gated by the shell's canActivateChild like every child;
        // all data stays RLS self-only.
        path: 'hq',
        data: { [PRELOAD_ROUTE_DATA]: true },
        loadComponent: () => import('./hq/hq-shell.component').then((m) => m.HqShellComponent),
        children: [
          {
            path: '',
            data: { layout: 'cinematic', [PRELOAD_ROUTE_DATA]: true },
            pathMatch: 'full',
            // Beta shell: Start, the one cinematic HQ page; the other pages are routes below (concept
            // hq-redesign-prototype). An old landing link (/hq#planen, /hq?bestand=hangar#inventar) moves to its
            // route with its query, replacing the history entry. β off: today's overview, unchanged.
            canActivate: [
              (route: ActivatedRouteSnapshot) => {
                if (!inject(BetaService).isEnabled('shell')()) return true;
                const page = hqPageOfFragment(route.fragment);
                if (!page || page === 'start') return true;
                return inject(Router).createUrlTree([hqPageHref(page)], { queryParams: route.queryParams });
              },
            ],
            loadComponent: () => import('./hq/hq-landing.component').then((m) => m.HqLandingComponent),
          },
          {
            // The old tab page (fleet dashboard). With the shell beta it is gone: HQ Bestand ▸ Hangar is the fleet,
            // so /hq/hangar leads there (2026-11-08). β off keeps the page. Redirecting canMatch, see ops below.
            path: 'hangar',
            // 'full': with a prefix match Angular runs this redirecting canMatch for /hq/hangar/:id too
            // (canMatch runs before the unconsumed segments are checked), so every own-ship page and
            // exemplar link landed on the Bestand list.
            pathMatch: 'full',
            data: { layout: 'tool', section: 'hangar' },
            canMatch: [() => (inject(BetaService).isEnabled('shell')() ? inject(Router).createUrlTree(hqStockLink().commands, { queryParams: { [HQ_STOCK_TAB_PARAM]: 'hangar' } }) : true)],
            loadComponent: () =>
              import('./hangar/hangar-dashboard.component').then((m) => m.HangarDashboardComponent),
          },
          {
            // Review/confirm screen for the browser-extension hangar handover
            // (browser-extension/). Static segment BEFORE hangar/:id so
            // "import" is never read as a ship id; the payload arrives via
            // postMessage from the extension's content script.
            path: 'hangar/import',
            data: { layout: 'tool' },
            loadComponent: () =>
              import('./hangar/hangar-import-page.component').then((m) => m.HangarImportPageComponent),
          },
          {
            // One of the reader's own ships. Shell beta: the Codex ship view renders here in place
            // (HQ > Hangar > ship); without it the page sends old links to the personal Codex view.
            path: 'hangar/:id',
            data: { layout: 'content', [PRELOAD_ROUTE_DATA]: true },
            loadComponent: () =>
              import('./hangar/hangar-ship-page.component').then((m) => m.HangarShipPageComponent),
          },
          {
            // Beta: sets are a kind of the Lager (Inventar ▸ Sets), so the old Spind page leads there.
            path: 'locker',
            pathMatch: 'full',
            data: { layout: 'tool', section: 'locker' },
            canMatch: [() => (inject(BetaService).isEnabled('shell')() ? inject(Router).createUrlTree(hqStockLink().commands, { queryParams: { [HQ_STOCK_TAB_PARAM]: 'inventar', [HQ_STOCK_CAT_PARAM]: 'sets' } }) : true)],
            loadComponent: () =>
              import('./hangar/hangar-dashboard.component').then((m) => m.HangarDashboardComponent),
          },
          {
            // The on-foot set editor (T1). The component still lives under
            // codex/set/ — it renders codex data — but the set is personal.
            path: 'locker/:id',
            data: { layout: 'content' },
            loadComponent: () =>
              import('./codex/set/codex-set.component').then((m) => m.CodexSetComponent),
          },
          {
            // Einsätze live in Planen + Jetzt of the beta landing: with β on /hq/ops leads
            // there, β off keeps the old page. One entry with a redirecting canMatch -
            // canMatch next to redirectTo is rejected in dev mode (NG04014).
            path: 'ops',
            data: { layout: 'tool' },
            // Query and fragment ride along: an old /hq/ops?einsatz=<id> link still opens that Einsatz.
            canMatch: [() => {
              if (!inject(BetaService).isEnabled('shell')()) return true;
              const router = inject(Router);
              const from = router.currentNavigation()?.extractedUrl;
              return router.createUrlTree([hqPageHref('planen')], { queryParams: from?.queryParams, fragment: from?.fragment ?? undefined });
            }],
            loadComponent: () => import('./hq/hq-ops.component').then((m) => m.HqOpsComponent),
          },
          {
            // Beta: Spots left the tab strip; the saved places are a place group in Lager's place selection (iteration 3).
            path: 'spots',
            data: { layout: 'tool' },
            canMatch: [() => (inject(BetaService).isEnabled('shell')() ? inject(Router).parseUrl(hqSpotsInStorage()) : true)],
            loadComponent: () => import('./hq/spots/hq-spots.component').then((m) => m.HqSpotsComponent),
          },
          // Crew-Auftraege (crew work orders, Etappe B): pages of the stop Planen (hqPageOfUrl), no own rail stop.
          // Behind the shell's authGuard + approvedGuard like every child; the data is owner-only RLS + friend RPCs.
          {
            path: 'mining',
            pathMatch: 'full',
            data: { layout: 'tool' },
            loadComponent: () => import('./hq/mining/mining-orders.component').then((m) => m.MiningOrdersComponent),
          },
          {
            path: 'mining/new',
            data: { layout: 'tool' },
            loadComponent: () => import('./hq/mining/mining-order-edit.component').then((m) => m.MiningOrderEditComponent),
          },
          // The steps before and beside an order, mining and salvage (industry.ui.ts INDUSTRY_STEPS). Before `mining/:id`.
          { path: 'mining/find', data: { layout: 'tool' }, loadComponent: () => import('./hq/industry/industry-find.component').then((m) => m.IndustryFindComponent) },
          { path: 'mining/rock', data: { layout: 'tool' }, loadComponent: () => import('./hq/industry/industry-rock.component').then((m) => m.IndustryRockComponent) },
          { path: 'mining/worth', data: { layout: 'tool' }, loadComponent: () => import('./hq/industry/industry-worth.component').then((m) => m.IndustryWorthComponent) },
          { path: 'mining/refinery', data: { layout: 'tool' }, loadComponent: () => import('./hq/industry/industry-refinery.component').then((m) => m.IndustryRefineryComponent) },
          { path: 'mining/sell', data: { layout: 'tool' }, loadComponent: () => import('./hq/industry/industry-sell.component').then((m) => m.IndustrySellComponent) },
          { path: 'mining/wreck', data: { layout: 'tool' }, loadComponent: () => import('./hq/industry/industry-wreck.component').then((m) => m.IndustryWreckComponent) },
          { path: 'mining/runs', data: { layout: 'tool' }, loadComponent: () => import('./hq/industry/industry-runs.component').then((m) => m.IndustryRunsComponent) },
          // The shared session (docs/contracts/industry-session.md part B). The invitation code stands behind the `#`.
          { path: 'session', data: { layout: 'tool' }, loadComponent: () => import('./hq/industry/session/crew-sessions.component').then((m) => m.CrewSessionsComponent) },
          { path: 'session/:id', data: { layout: 'tool' }, loadComponent: () => import('./hq/industry/session/crew-session.component').then((m) => m.CrewSessionComponent) },
          {
            path: 'mining/:id/edit',
            data: { layout: 'tool' },
            loadComponent: () => import('./hq/mining/mining-order-edit.component').then((m) => m.MiningOrderEditComponent),
          },
          {
            path: 'mining/:id',
            data: { layout: 'tool' },
            loadComponent: () => import('./hq/mining/mining-order.component').then((m) => m.MiningOrderComponent),
          },
          // The German slugs of the first prototype (/hq/lager, /hq/planen, ...) lead to the English routes, query and fragment kept.
          ...Object.entries(HQ_LEGACY_SEGMENT).map(([seg, page]) => ({
            path: seg,
            pathMatch: 'full' as const,
            redirectTo: ({ queryParams, fragment }: { queryParams: Record<string, string>; fragment: string | null }) =>
              inject(Router).createUrlTree([hqPageHref(page)], { queryParams, fragment: fragment ?? undefined }),
          })),
          // The HQ pages after Start as real routes (beta shell): /hq/storage, /hq/plan, /hq/now, /hq/stats.
          // Without the beta they lead to /hq (the classic overview has no such pages).
          ...(Object.entries(HQ_PAGE_SEGMENT) as [string, string][]).map(([page, seg]) => ({
            path: seg,
            data: { layout: 'tool', page, [PRELOAD_ROUTE_DATA]: true },
            canMatch: [() => (inject(BetaService).isEnabled('shell')() ? true : inject(Router).parseUrl('/hq'))],
            loadComponent: () => import('./hq/hq-page-frame.component').then((m) => m.HqPageFrameComponent),
          })),
        ],
      },
      {
        // Apps hub (concept 2026-10-30): one overview of the three companion
        // apps; each lives under /apps/<name>.
        path: 'apps',
        pathMatch: 'full',
        data: { layout: 'content' },
        loadComponent: () => import('./desktop/apps-hub.component').then((m) => m.AppsHubComponent),
      },
      {
        // Data Upload page (collaborator-gated); bundle history is merged in.
        path: 'apps/uploader',
        data: { layout: 'tool' },
        canActivate: [roleGuard('admin', 'collaborator')],
        loadComponent: () =>
          import('./desktop/desktop-download.component').then((m) => m.DesktopDownloadComponent),
      },
      {
        // Starscape download surface for ANY invited user (viewer+): the
        // channel picker self-hides for viewers -> stable-only.
        path: 'apps/starscape',
        data: { layout: 'content' },
        loadComponent: () =>
          import('./desktop/download.component').then((m) => m.DownloadComponent),
      },
      {
        // OAuth-callback endpoint for the Electron loopback flow. Role-gated
        // INSIDE the component (so unauthenticated users land on /login with a
        // redirect back here, instead of bouncing silently to /news) — the
        // blanket gate above already covers the auth+approval part.
        path: 'apps/uploader/auth',
        data: { layout: 'cinematic' },
        loadComponent: () =>
          import('./desktop/desktop-auth.component').then((m) => m.DesktopAuthComponent),
      },
      {
        path: 'admin',
        data: { layout: 'tool' },
        canActivate: [roleGuard('admin')],
        loadComponent: () => import('./admin/admin.component').then((m) => m.AdminComponent),
      },
      {
        // The admin hub (beta shell): the merged "Admin" main-nav entry lands
        // here — a cinematic main page with tiles to the admin pages.
        path: 'admin/hub',
        data: { layout: 'cinematic' },
        canActivate: [roleGuard('admin')],
        loadComponent: () => import('./admin/admin-hub.component').then((m) => m.AdminHubComponent),
      },
      {
        // The page is presented as "Integrations" since admin feedback 85477aaa
        // (API tokens are just one integration on it). The path stays as-is so
        // existing links/bookmarks keep resolving; /admin/integrations is the
        // name-matching alias.
        path: 'admin/api-tokens',
        data: { layout: 'tool' },
        canActivate: [roleGuard('admin')],
        loadComponent: () =>
          import('./admin/api-tokens/api-tokens.component').then((m) => m.ApiTokensComponent),
      },
      {
        path: 'admin/telemetry',
        data: { layout: 'content' },
        canActivate: [roleGuard('admin')],
        loadComponent: () =>
          import('./admin/telemetry-stats.component').then((m) => m.TelemetryStatsComponent),
      },
      {
        // The collaborator space: only the AI translation cards (admin feedback #387).
        path: 'collab/translations',
        data: { layout: 'content' },
        canActivate: [roleGuard('admin', 'collaborator')],
        loadComponent: () =>
          import('./collab/collab-translations.component').then((m) => m.CollabTranslationsComponent),
      },
      {
        path: 'admin/translations',
        data: { layout: 'content' },
        canActivate: [roleGuard('admin')],
        loadComponent: () =>
          import('./admin/translations/translations.component').then((m) => m.AdminTranslationsComponent),
      },
      {
        path: 'admin/events',
        data: { layout: 'content' },
        canActivate: [roleGuard('admin')],
        loadComponent: () => import('./admin/events/admin-events.component').then((m) => m.AdminEventsComponent),
      },
      {
        path: 'admin/feedback',
        data: { layout: 'tool' },
        canActivate: [roleGuard('admin')],
        loadComponent: () =>
          import('./admin/feedback/admin-feedback.component').then((m) => m.AdminFeedbackComponent),
      },
      {
        path: 'settings',
        data: { layout: 'content' },
        loadComponent: () =>
          import('./settings/settings.component').then((m) => m.SettingsComponent),
      },
      {
        // Social: requests, friends, invites, groups, comparison, and the
        // popup for what friends see. Entered from the profile-icon menu.
        path: 'social',
        data: { layout: 'content' },
        loadComponent: () => import('./social/social.component').then((m) => m.SocialComponent),
      },
      {
        // A friend's page. The segment is a handle or, for the many accounts
        // without one, a user id (friendPath()). Friends only: the RPC answers
        // "missing" for everybody else.
        path: 'social/:who',
        data: { layout: 'content' },
        loadComponent: () =>
          import('./social/social-friend.component').then((m) => m.SocialFriendComponent),
      },
      {
        // The old friends page moved into /social (2026-11-05). Kept so links,
        // bookmarks and the stale service-worker shell still land somewhere.
        path: 'friends',
        redirectTo: 'social',
      },
      {
        // Install + privacy page for the hangar-import browser extension.
        path: 'apps/extension',
        data: { layout: 'content' },
        loadComponent: () =>
          import('./tools/extension-install.component').then((m) => m.ExtensionInstallComponent),
      },
      {
        // "What's New" — release notes from CHANGELOG.md.
        path: 'release-notes',
        data: { layout: 'content' },
        loadComponent: () =>
          import('./release-notes/release-notes.component').then((m) => m.ReleaseNotesComponent),
      },
      {
        // Real 404 (concept 2026-11-09): last child of the gated shell, so a signed-out
        // visitor is sent to the login first, like for every other route here.
        path: '**',
        data: { layout: 'content' },
        loadComponent: () =>
          import('./shell/not-found-page/not-found-page.component').then((m) => m.NotFoundPageComponent),
      },
    ],
  },
];
