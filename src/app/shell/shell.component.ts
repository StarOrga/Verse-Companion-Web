import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  Injector,
  NgZone,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChildren,
} from '@angular/core';
import { claimRootAttr, setRootVar } from '../core/root-var';
import { markShipFreeze } from './lane/ship-freeze';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { animate, style, transition, trigger } from '@angular/animations';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { ImpersonationService } from '../auth/impersonation.service';
import { ViewAs } from '../auth/impersonation-policy';
import { ProfileService } from '../auth/profile.service';
import { VerseApiService } from '../verse/data/verse-api.service';
import { KartographCrestComponent } from '../verse/starmap/kartograph-crest.component';
import { rankProgressOf } from '../verse/starmap/starmap.model';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { ScPopupMotionDirective } from '../shared/popup-motion/sc-popup-motion.directive';
import { ScPopupComponent } from '../shared/popup/sc-popup.component';
import { AppsMenuComponent } from './apps-menu.component';
import { HeaderPopoutService } from './header-popout.service';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { SlowNavigationComponent } from './slow-navigation/slow-navigation.component';
import { MerklisteComponent } from './merkliste/merkliste.component';
import { WishCartDialogComponent } from './cart/wish-cart-dialog.component';
import { WishCartService } from './cart/wish-cart.service';
import { RoleService } from '../auth/role.service';
import { isPlainLeftClick } from '../core/modified-click.util';
import { BRAND_NAME } from '../core/brand';
import { SameRouteRefreshService } from '../core/same-route-refresh.service';
import { RouteLoadRecoveryService } from '../core/route-load-recovery.service';
import { FooterComponent } from './footer.component';
import { QuickSearchComponent } from './quick-search.component';
import { skipToMain } from './skip-link';
import { FeedbackFabComponent } from './feedback-fab.component';
import { UserFeedbackFabComponent } from './user-feedback-fab.component';
import { FeedbackDockComponent } from '../feedback/am-ort/feedback-dock.component';
import { FeedbackDockGate } from '../feedback/am-ort/dock-gate';
import { DeferErrorComponent } from '../shared/defer-error/defer-error.component';
import { StarToastComponent } from '../shared/star-toast/star-toast.component';
import { UndoToastComponent } from '../shared/undo-toast/undo-toast.component';
import { VerseStatusChipComponent } from '../news/verse-status-chip.component';
import { FriendsService } from '../social/friends.service';
import { AccountNoticeComponent } from '../social/account-notice.component';
import { CodexSearchBarComponent } from '../codex/search/codex-search-bar.component';
import { FeedbackCaptureComponent } from '../feedback/feedback-capture.component';
import { FeedbackSpotsComponent } from '../feedback/feedback-spots.component';
import { BetaService, betaAreaOf } from '../core/beta.service';
import { BetaFabComponent } from './corners/beta-fab.component';
import { ViewToggleFabComponent } from './corners/view-toggle-fab.component';
import { FabDialComponent } from './corners/fab-dial.component';
import { ViewportModeService } from '../core/viewport-mode';
import { LayoutService } from '../core/layout/layout.service';
import { NgTemplateOutlet } from '@angular/common';
import { FusionBarComponent } from './fusion-bar/fusion-bar.component';
import { ShellSceneComponent } from './scene/shell-scene.component';
import { FireworkDeskComponent } from './scene/fireworks/firework-desk.component';
import { FireworkDeskService } from './scene/fireworks/firework-desk.service';
import { MainHeaderComponent } from './main-header/main-header.component';
import { ADMIN_HUB, isMainHeaderPage } from './fusion-bar/fusion-bar.model';
import { ShellChromeService } from './fusion-bar/shell-chrome.service';
import { peekIntro } from '../verse/pages/briefing/briefing.model';
import { avatarUrlOf } from './avatar-url';

@Component({
  selector: 'sc-shell',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet, TranslatePipe, FooterComponent, QuickSearchComponent, VerseStatusChipComponent, FeedbackFabComponent, UserFeedbackFabComponent, FeedbackDockComponent, DeferErrorComponent, StarToastComponent, UndoToastComponent, AccountNoticeComponent, CodexSearchBarComponent, FeedbackSpotsComponent, FeedbackCaptureComponent, BetaFabComponent, ViewToggleFabComponent, FabDialComponent, NgTemplateOutlet, FusionBarComponent, ShellSceneComponent, FireworkDeskComponent, MainHeaderComponent, ScTooltipDirective, KartographCrestComponent, AppsMenuComponent, MerklisteComponent, ScActionDirective, WishCartDialogComponent, SlowNavigationComponent, ScPopupMotionDirective, ScPopupComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.verse-overlay]': 'verseOverlay()',
    // Layout contract (beta "shell"): the page type of the active route, read by
    // the bar / footer / width tracks (styles.scss, "SHELL TOKENS"). Absent with the β off.
    '[attr.data-layout]': 'shellOn() ? layout.layout() : null',
  },
  // Routed views "develop" into focus as they mount — fade + slight rise, keyed
  // to a per-navigation counter so it replays on every switch. Header/footer are
  // outside .content, so they stay put.
  animations: [
    // A menu switch between two main pages (beta shell) holds the new page back
    // while the scene's camera travels (delay), then lets it rise in.
    // Under the beta shell the reveal is opacity only: a transform on <main> (even mid-animation) makes it the
    // containing block of every position: fixed child (section rail, HQ rail), which then jumps when it ends.
    // The pages' own entrances (page-motion) carry the rise there.
    trigger('routeReveal', [
      transition(
        ':increment',
        [
          style({ opacity: 0, transform: '{{from}}' }),
          animate('{{dur}}ms {{delay}}ms cubic-bezier(0.2, 0.8, 0.2, 1)', style({ opacity: 1, transform: '{{to}}' })),
        ],
        { params: { delay: 0, dur: 320, from: 'translateY(10px) scale(0.994)', to: 'none' } },
      ),
    ]),
  ],
  template: `
    <a class="sc-skip-link" href="#sc-main" (click)="skipToMain($event)">{{ 'nav.skipToContent' | translate }}</a>
    <sc-shell-scene />
    @if (!shellOn()) {
    <header class="topbar">
      <!-- Wordmark: the "alpha" badge is CENTERED UNDER the title, not beside it
           (feedback #79). It is absolutely positioned on purpose — the title's
           own vertical position had to stay exactly where it was, so the badge
           must not take part in the brand row's layout. -->
      <!-- The brand is the "home" control: it points at /news, the app's home
           route. Re-clicking it while already on /news refreshes the feed
           instead of doing nothing (feedback 7532e639). -->
      <a
        class="brand"
        routerLink="/verse"
        [attr.aria-label]="'nav.brandAria' | translate"
        (click)="onNavActivate($event, '/verse')">
        <img class="logo" src="icons/brand/vc-mark.svg" alt="" width="36" height="36" />
        <span class="wordmark">
          <span class="title">{{ brandName }}</span>
          <span class="alpha-badge">{{ 'nav.phaseBadge' | translate }}</span>
        </span>
      </a>

      <nav class="nav">
        <!-- Tapping the ALREADY ACTIVE entry reloads the page's data (feedback
             7532e639) — the router drops a same-URL navigation, so without this
             the second click is a dead control. -->
        <!-- ONE Verse tab (concept 2026-10-08-verse-hub) replaces the former
             Verse News and Starscape entries; the patch centre lives under it.
             While the Starscape entry below is shown, the gallery marks that
             entry, not the Verse tab. -->
        <a routerLink="/verse" routerLinkActive #verseRla="routerLinkActive"
           [class.active]="verseRla.isActive && !(starscapeEntry() && onVerseGallery())"
           (click)="onNavActivate($event, '/verse')">
          {{ 'nav.verse' | translate }}
        </a>
        <a routerLink="/codex" routerLinkActive="active">{{ 'nav.codex' | translate }}</a>
        <!-- HQ — the personal area (concept 2026-10-08) next to the Codex
             (game knowledge). Normal accent: every signed-in user has one.
             Part of the Codex β (the codex/HQ split): with it off the entry
             is hidden, the HQ pages stay reachable through their links. -->
        @if (codexBeta()) {
          <a routerLink="/hq" routerLinkActive="active">{{ 'nav.hq' | translate }}</a>
        }
        <!-- Starscape keeps its own entry while the Verse β is off: only the
             β briefing's gates lead into the gallery, the legacy Verse News
             page does not. With the β on the gates replace this entry. -->
        @if (starscapeEntry()) {
          <a routerLink="/verse/gallery" routerLinkActive="active">{{ 'nav.starscape' | translate }}</a>
        }
        <!-- Data Upload is intentionally NOT a top-level nav entry (admin
             feedback eb9c6ec3): a whole menu slot for a tool only collaborators
             and admins ever open. It now lives as the collapsible
             sc-uploader-access line on the Codex Bridge — the Codex is what it
             feeds — with /uploader still reachable behind it. -->
        <!-- Integrations (formerly "External API") is intentionally NOT a
             top-level nav entry either (admin feedback 85477aaa): a rarely-used
             account-scoped page doesn't earn a permanent nav slot. It moved into
             the profile dropdown below; /admin/api-tokens still resolves. -->
        @if (roles.isAdmin()) {
          <a
            routerLink="/admin"
            routerLinkActive="active"
            [routerLinkActiveOptions]="{ exact: true }"
            class="admin-link admin-inline">
            {{ 'nav.admin' | translate }}
          </a>
          <a routerLink="/admin/telemetry" routerLinkActive="active" class="admin-link admin-inline">
            {{ 'nav.telemetry' | translate }}
          </a>
          <a routerLink="/admin/translations" routerLinkActive="active" class="admin-link admin-inline">
            {{ 'nav.translations' | translate }}
          </a>
          <!-- Between the phone layout and 1600px the admin entries fold
               into this one menu, so the header stays a single row (the CSS
               swaps .admin-inline for .admin-more). Red like the entries it
               holds - elevated access - and it says "Admin" in words too. -->
          <div class="admin-more">
            <button
              type="button"
              class="admin-more-btn"
              [class.active]="adminRoute()"
              aria-haspopup="menu"
              [attr.aria-expanded]="adminMenuOpen()"
              (click)="toggleAdminMenu($event)"
              (keydown)="onAdminButtonKeydown($event)">
              {{ 'nav.adminMenu' | translate }}
              <svg class="caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                   stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            @if (adminMenuOpen()) {
              <div class="dropdown admin-dropdown" role="menu" [attr.aria-label]="'nav.adminMenu' | translate"
                   (keydown)="onAdminMenuKeydown($event)">
                <sc-popup kind="menu" access="admin" [backdrop]="false" initialFocus="container" [title]="'nav.adminMenu' | translate"
                          (closed)="closeAdminMenu(true)">
                <div class="dd-body">
                <a class="dropdown-item elevated" role="menuitem" routerLink="/admin"
                   (click)="onAdminMenuNavigate($event)">
                  <span class="di-label">{{ 'nav.admin' | translate }}</span>
                  <span class="sc-sr-only">{{ 'nav.adminOnly' | translate }}</span>
                </a>
                <a class="dropdown-item elevated" role="menuitem" routerLink="/admin/telemetry"
                   (click)="onAdminMenuNavigate($event)">
                  <span class="di-label">{{ 'nav.telemetry' | translate }}</span>
                  <span class="sc-sr-only">{{ 'nav.adminOnly' | translate }}</span>
                </a>
                <a class="dropdown-item elevated" role="menuitem" routerLink="/admin/translations"
                   (click)="onAdminMenuNavigate($event)">
                  <span class="di-label">{{ 'nav.translations' | translate }}</span>
                  <span class="sc-sr-only">{{ 'nav.adminOnly' | translate }}</span>
                </a>
                </div>
                </sc-popup>
              </div>
            }
          </div>
        }
      </nav>

      <div class="actions">
        <!-- "Is Star Citizen playable" — moved out of the Verse-News page into
             the header, immediately left of the search (feedback #79). -->
        <sc-verse-status-chip />
        <sc-quick-search />

        <!--
          Defect A (dead-code sweep): an "@if (!auth.user())" branch used to
          live here with a sign-in CTA and a redundant "exit-preview" button,
          commented as "the only way back" while signed out. It never
          rendered: every shell child route carries canActivateChild:
          [authGuard, approvedGuard] (app.routes.ts), and authGuard bounces
          to /login before the shell mounts a route at all — including during
          an 'anon' preview, since auth.user()/isAuthenticated() are
          shadowed to null/false in that case too (auth.service.ts), so the
          bounce happens then as well. The shell therefore never renders with
          auth.user() null; the actual (and only) way back during an 'anon'
          preview is ImpersonationBannerComponent, mounted app-level in
          app.component.ts and reachable from every route including /login.
        -->
        <ng-container [ngTemplateOutlet]="accountMenu" />
      </div>
    </header>
    } @else {
      <!-- Beta "shell": header + subheader as ONE capsule (fusion-bar/). The account
           menu is this component's own, projected, so it keeps its styles and handlers. -->
      <!-- The cinematic header stays mounted for the whole beta shell: pinned over the
           scene on the main pages (content scrolls under it), compressed into the bar
           on scroll and on every other page — so main ↔ subpage is a morph, never an
           unmount. On the main pages it owns the account menu. -->
      <!-- Both account menus stay mounted: the header's slides and fades into the bar
           when it compresses (scroll dock and main → subpage alike), the bar's shows
           wherever the bar is docked. The compressed header's copy is inert. -->
      <sc-main-header [class.menu-open]="menuOpen()">
        <div mhAccount class="mh-account"><ng-container [ngTemplateOutlet]="accountMenu" /></div>
      </sc-main-header>
      @if (cineHeader()) {
        <!-- The pinned header is out of flow; this keeps its room above the page. -->
        <div class="cine-spacer" aria-hidden="true"></div>
      }
      <!-- The bar is the subheader. On a main page its search field stands on the
           page's own stage slot under the hero ([scStageSearch]) and docks as the
           subheader once scrolled. Where no main header exists the bar keeps the
           account menu at its far end, so it stays reachable. -->
      <sc-fusion-bar [class.under-cine]="cineHeader()">
        <div barAccount class="bar-account"><ng-container [ngTemplateOutlet]="accountMenu" /></div>
      </sc-fusion-bar>
      @if (cart.isOpen()) {
        <!-- The Warenkorb: any page plus ?cart=1 (own URL), opened from the Schnellzugriff or a link. -->
        <sc-wish-cart />
      }
    }

    <ng-template #accountMenu>
        <sc-merkliste />
        <sc-apps-menu />
        <div class="profile-menu">
          <button
            type="button"
            class="avatar-btn"
            [attr.data-feedback-name]="'nav.profilePicture' | translate"
            (click)="toggleMenu($event)"
            [attr.aria-label]="(requestCount() > 0 ? 'nav.accountMenuRequests' : 'nav.accountMenu') | translate: { count: requestCount() }"
            aria-haspopup="menu"
            [attr.aria-expanded]="menuOpen()"
            [class.has-img]="avatarSrc()">
            @if (avatarSrc(); as src) {
              <img class="avatar-img" [src]="src" alt="" referrerpolicy="no-referrer" (error)="onAvatarError(src)" />
            } @else {
              {{ avatarInitial() }}
            }
          </button>
          @if (requestCount() > 0) {
            <!-- Words are on the button's aria-label; the digit is decoration. -->
            <span class="avatar-badge" aria-hidden="true">{{ requestCount() > 9 ? '9+' : requestCount() }}</span>
          }

          @if (kartographRank(); as kr) {
            <span class="avatar-crest" role="img"
                  [attr.aria-label]="'starmap.badge.caption' | translate: { rank: kr }"
                  [scTooltip]="'starmap.badge.caption' | translate: { rank: kr }" scTooltipTier="label">
              <sc-kartograph-crest [tier]="kr" [size]="18" state="current" />
            </span>
          }

          @if (menuShown()) {
            <div class="dropdown" role="menu" [attr.aria-label]="'nav.accountMenu' | translate" scPopupMotion scPopupMotionItems=".dropdown-item" scPopupMotionOrigin="tr" (keydown)="onMenuKeydown($event)">
              <sc-popup kind="menu" [backdrop]="false" initialFocus="container" [title]="'nav.accountMenu' | translate: { count: 0 }"
                        (closed)="onMenuPopupClosed()">
              <div class="dd-body">
              <div class="dropdown-header">
                <div class="dh-id">
                  <span class="dh-name">{{ displayName() }}</span>
                  @if (auth.user()?.email; as email) {
                    <span class="dh-email">{{ email }}</span>
                  }
                </div>
                <button type="button" scAction tier="tertiary" class="dh-signout"
                        [disabled]="signingOut()" [busy]="signingOut()"
                        [attr.aria-label]="'nav.signOut' | translate" [scTooltip]="'nav.signOut' | translate" scTooltipTier="label"
                        (click)="doSignOut()">
                  <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4.5H5.5v15H10M15 8l4 4-4 4M19 12H9.5" /></svg>
                </button>
              </div>
              <!-- The navigating entries are real anchors, and only the PLAIN
                   left click folds the menu away: a middle/Ctrl/Cmd/Shift
                   click opens the target in a new tab and leaves the user
                   standing here, so closing the menu under them would be a
                   surprise (see onMenuNavigate). -->
              <a
                class="dropdown-item"
                role="menuitem"
                routerLink="/social"
                [attr.aria-label]="requestCount() > 0 ? ('nav.socialRequests' | translate: { count: requestCount() }) : null"
                (click)="onMenuNavigate($event)">
                <span class="di-label">{{ 'nav.social' | translate }}</span>
                @if (requestCount() > 0) {
                  <span class="di-count" aria-hidden="true">{{ requestCount() }}</span>
                }
              </a>
              <a
                class="dropdown-item"
                role="menuitem"
                routerLink="/settings"
                (click)="onMenuNavigate($event)">
                {{ 'nav.settings' | translate }}
              </a>
              @if (roles.isAdmin()) {
                <!-- Group divider: Admin / Integrationen sit apart from Social / Einstellungen. A plain <hr>,
                     not a .dropdown-item, so the roving focus skips it. -->
                <hr class="menu-sep" role="separator" />
              }
              @if (roles.isAdmin() && shellOn()) {
                <!-- The Admin hub: in the beta shell it is NOT in the nav or the header's sub row
                     any more (batch 2026-11-05, d-admin), this menu is its one home, desktop and
                     phone alike. The legacy topbar keeps its own admin links. -->
                <a
                  class="dropdown-item elevated"
                  role="menuitem"
                  [routerLink]="adminHub"
                  (click)="onMenuNavigate($event)">
                  <span class="di-label">{{ 'nav.adminMenu' | translate }}</span>
                  <span class="sc-sr-only">{{ 'nav.adminOnly' | translate }}</span>
                </a>
              }
              @if (roles.isAdmin()) {
                <!-- Admin-gated (roleGuard('admin') on the route) — showing it to
                     everyone would only ever hand out a redirect. Painted in the
                     hot accent for the same reason the header's admin links are
                     (elevated access), with the tag so the colour is never the
                     only carrier of that meaning — admin feedback f8ea96f5. -->
                <a
                  class="dropdown-item elevated"
                  role="menuitem"
                  routerLink="/admin/api-tokens"
                  (click)="onMenuNavigate($event)">
                  <span class="di-label">{{ 'admin.tokens.navLink' | translate }}</span>
                  <span class="sc-sr-only">{{ 'nav.adminOnly' | translate }}</span>
                </a>
              }
              @if (roles.isCollaborator() && !roles.isAdmin()) {
                <!-- The collaborator space (admin feedback #387): only the AI translation
                     cards for now. Copper = admin + collaborator surface; admins reach the
                     cards through their own Admin space. -->
                <hr class="menu-sep" role="separator" />
                <a
                  class="dropdown-item collab"
                  role="menuitem"
                  routerLink="/collab/translations"
                  (click)="onMenuNavigate($event)">
                  <span class="di-label">{{ 'nav.collabMenu' | translate }}</span>
                  <span class="sc-sr-only">{{ 'nav.viewAs.restricted' | translate }}</span>
                </a>
              }

              @if (imp.targets().length > 0 && !imp.active()) {
                <!-- "View as" (client-side, downgrade-only preview — see
                     ImpersonationService). Shown ONLY while NOT already
                     previewing: once a preview is active the dropdown must look
                     exactly like the target role's own menu — a real viewer
                     never sees a "view as" switcher — so the whole section is
                     hidden. The way back to the real role is the exit button in
                     the always-visible ImpersonationBannerComponent (mounted in
                     AppComponent), reachable from every route including /login.
                     The separator is a plain div, deliberately not a
                     .dropdown-item, so the roving ArrowUp/ArrowDown focus in
                     onMenuKeydown() skips over it. -->
                <div class="dropdown-sep collab" role="separator">
                  <span>{{ 'nav.viewAs.title' | translate }}</span>
                  <span class="sc-sr-only">{{ 'nav.viewAs.restricted' | translate }}</span>
                </div>
                @for (target of imp.targets(); track target) {
                  <button
                    type="button"
                    class="dropdown-item collab"
                    role="menuitem"
                    (click)="enterViewAs(target)">
                    {{ ('nav.viewAs.' + target) | translate }}
                  </button>
                }
              }

              @if (imp.active()) {
                <!-- Redundant way back, in addition to the always-visible
                     ImpersonationBannerComponent. #364 moved the exit out of this
                     menu onto the banner alone; a user who opens the account menu
                     looking for it — where it used to live — otherwise finds
                     nothing and feels trapped (reported: "kann nicht mehr
                     zurückschalten"). The role SWITCHER stays hidden during a
                     preview (a real target role never sees it), but a single
                     "back to my role" item is not a fidelity leak: a real
                     viewer/collaborator is never in a preview, so never sees it. -->
                <div class="dropdown-sep collab" role="separator">
                  <span>{{ 'nav.viewAs.title' | translate }}</span>
                  <span class="sc-sr-only">{{ 'nav.viewAs.restricted' | translate }}</span>
                </div>
                <!-- The way OUT of a preview stays inside the red group: it is
                     itself a control only an elevated account can ever reach (a
                     real viewer is never in a preview), and splitting it off in
                     the normal accent would read as "this part is public". Red
                     here means elevated access, not danger — --sc-danger stays
                     reserved for destructive actions. -->
                <button
                  type="button"
                  class="dropdown-item collab"
                  role="menuitem"
                  (click)="exitViewAs()">
                  {{ 'nav.viewAs.exit' | translate }}
                </button>
              }
              </div>
              </sc-popup>
            </div>
          }
        </div>
    </ng-template>

    @if (imp.enterFailed()) {
      <!-- Defect A: enter() used to reload unconditionally even when the
           sessionStorage write was silently dropped (private mode / full
           quota), so picking a target looked like it did nothing. Now the
           service refuses to reload on an unverified write and surfaces
           this instead — dismissible so it doesn't linger past a retry. -->
      <div class="imp-enter-error" role="alert">
        <span>{{ 'impersonation.enterFailed' | translate }}</span>
        <button type="button" class="imp-enter-error__dismiss" (click)="dismissEnterError()">
          {{ 'impersonation.enterFailedDismiss' | translate }}
        </button>
      </div>
    }

    <!-- A route whose lazy chunk would not load, twice (admin feedback
         cdb16d63). RouteLoadRecoveryService already spent its one-shot full
         page load on this URL, so reloading again would loop — the dead click
         is said out loud here instead of staying silent. -->
    @if (routeRecovery.loadFailed()) {
      <div class="route-load-error" role="alert">
        <span>{{ 'nav.loadFailed.message' | translate }}</span>
        <button type="button" class="route-load-error__action" (click)="routeRecovery.reload()">
          {{ 'nav.loadFailed.reload' | translate }}
        </button>
        <button type="button" class="route-load-error__dismiss" (click)="routeRecovery.dismiss()">
          {{ 'nav.loadFailed.dismiss' | translate }}
        </button>
      </div>
    }

    <!-- Navigation "sensor sweep" — only appears once a switch runs past 250ms,
         so it covers the lazy-chunk/guard gap on real waits but never flashes on
         instant/cached routes. -->
    @if (navActive() || routeRecovery.recovering()) {
      <div class="nav-scan" role="status" aria-live="polite">
        <span class="nav-scan__bar"></span>
      </div>
      @if (navPhase() === 'weak') {
        <div class="nav-scan__label">{{ 'nav.loading.weak' | translate }}</div>
      }
    }

    <!-- Moderation banner (feedback cf0ddf7d phase 2). Above the content, not
         inside it: a warning is about the ACCOUNT, not about the page, and a
         mid-session suspension has to be noticed wherever the user happens to
         be standing. Renders nothing when there is nothing to say. -->
    <sc-account-notice />

    <main id="sc-main" tabindex="-1" [class.below-header]="shellOn() && !cineHeader()" [class.content]="!shellOn()" [class.sc-frame]="shellOn()" [class.switch-out]="switchingOut()" [class.switch-in]="switchingIn()" [@.disabled]="reducedMotion" [@routeReveal]="{ value: reveal(), params: revealParams() }">
      <!-- The Codex search on every Codex page below the landing (whose own
           terminal row is the same bar). Ctrl+K, "/", the header button and
           typing on the page bring it forward instead of the overlay. -->
      @if (codexBar()) {
        <sc-codex-search-bar class="codex-bar" variant="compact" />
      }
      <router-outlet (activate)="onRouteActivate()" />
    </main>
    <sc-slow-navigation />

    <sc-footer [overlay]="verseOverlay()" />

    <!-- Two mutually exclusive launchers: the admin board for admins, the slim
         "send feedback" panel for every other signed-in user (feedback
         5920cf8c). Each gates itself on the role, so only ever one renders. -->
    <!-- The one β switch: a small FAB above the feedback launcher, both shells. -->
    <sc-beta-fab [area]="betaArea()" />
    <!-- Ship pages: Klassisch | Holotisch, the lane between the launcher and the β FAB. -->
    <sc-view-toggle-fab />
    <!-- Phone / compact: β, the view switch and the page's actions fold into one Tools dial (the FABs above are hidden there). -->
    <sc-fab-dial [area]="betaArea()" />
    <!-- New Year's: launch the hub's fireworks by hand (scene/fireworks). -->
    @defer (when fireworkDesk.live()) { <sc-firework-desk /> } @error { <sc-defer-error quiet source="shell.fireworkDesk" /> }

    <sc-feedback-fab />
    <sc-user-feedback-fab />
    <!-- "Feedback am Ort" (beta area 'feedback', admins + collaborators): replaces both launchers above for that person.
         @defer: only they load it. Once up it stays, it cleans up after itself when the area is switched off. -->
    @defer (when dockGate.active()) {
      <sc-feedback-dock />
    } @error {
      <sc-defer-error source="shell.feedbackDock" quiet />
    }
    <sc-star-toast />
    <sc-undo-toast />
    <!-- Admin Ctrl+Alt+click capture: points the feedback draft at the clicked element (#243). -->
    <sc-feedback-capture />
    <!-- Reference spots on the page's sections while a user's own panel is open (#243). -->
    <sc-feedback-spots />
  `,
  styles: [`
    :host { display: flex; flex-direction: column; min-height: 100dvh; --sc-verse-footer-h: 0px; }
    /* Verse front page: the footer is a slim frosted strip fixed to the bottom
       (footer.component.ts) and the beta pill sits inside it. The strip height
       is published as --sc-verse-footer-h for the page's own bottom padding.
       Short or phone-sized viewports keep the normal in-flow footer, so the
       var stays 0px there. */
    @media (min-width: 641px) and (min-height: 681px) {
      :host(.verse-overlay) {
        --sc-verse-footer-h: 48px;
      }
    }
    .topbar {
      display: flex;
      align-items: center;
      gap: 24px;
      padding: 14px 28px;
      background: linear-gradient(180deg, var(--sc-bg-2), transparent);
      border-bottom: 1px solid var(--sc-border);
      backdrop-filter: blur(12px);
      /* Sticky on wide displays only — see the 1080px media query further
         down, where the header hands its parked slot to the page's own
         sub-navigation (admin feedback af058ca4 round 4). */
      position: sticky;
      /* Slides down under sc-impersonation-banner while a preview is active —
         see that component's constructor, which owns this var (0px = no-op). */
      top: var(--sc-imp-banner-h, 0px);
      z-index: 10;
      flex-wrap: wrap;
    }
    /* Header rhythm: brand left, nav dead centre, actions right (feedback #79).
       Both flanks run on flex: 1 1 0, so they share the leftover width evenly
       and the nav lands on the header's centre line rather than wherever the
       brand happens to end. */
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      flex: 1 1 0;
      min-width: 200px;
      text-decoration: none;
      color: inherit;
    }
    .brand .logo {
      width: 36px;
      height: 36px;
      filter: drop-shadow(0 0 7px rgba(82, 193, 230, 0.45));
    }
    /* Positioning context for the alpha badge only — the title is the sole item
       in flow here, so the wordmark's box (and the title's baseline) is exactly
       what it was before the badge moved underneath it. */
    .brand .wordmark { position: relative; display: inline-flex; align-items: center; }
    .brand .title {
      font-family: var(--sc-font-display);
      letter-spacing: 0.1em;
      text-transform: uppercase;
      font-weight: 600;
    }
    /* Out of flow (see .wordmark): centred under the title, in a light italic
       script hand so it reads as a hand-written margin note rather than a
       second badge competing with the wordmark. */
    .brand .alpha-badge {
      position: absolute;
      top: 100%;
      left: 50%;
      transform: translate(-50%, 1px);
      pointer-events: none;
      font-family: 'Segoe Script', 'Brush Script MT', 'Snell Roundhand', cursive;
      font-style: italic;
      font-size: max(0.72rem, var(--sc-fs-floor));
      font-weight: 400;
      line-height: 1;
      letter-spacing: 0.06em;
      color: color-mix(in srgb, var(--sc-accent) 85%, transparent);
      text-shadow: 0 0 8px color-mix(in srgb, var(--sc-accent) 30%, transparent);
      white-space: nowrap;
    }
    .nav {
      display: flex;
      gap: 4px;
      flex: 0 1 auto;
      justify-content: center;
      flex-wrap: wrap;
    }
    .nav > a {
      padding: 8px 16px;
      color: var(--sc-fg-1);
      font-family: var(--sc-font-display);
      font-size: 0.8rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      border-radius: 4px;
      transition: all 0.18s ease;
      text-decoration: none;
      &:hover { color: var(--sc-accent); background: rgba(0, 212, 255, 0.08); }
      /* Instant tap acknowledgment — the switch feels pressed before any load. */
      &:active { transform: scale(0.96); }
      &.active {
        color: var(--sc-accent);
        background: rgba(0, 212, 255, 0.14);
        box-shadow: inset 0 -2px 0 var(--sc-accent);
      }
    }

    /* Navigation progress — the "sensor sweep" scan bar, pinned to the very top
       of the viewport above the sticky header (classic top-loading-bar spot). */
    .nav-scan {
      position: fixed; top: var(--sc-imp-banner-h, 0px); left: 0; right: 0; z-index: 50;
      height: 2px; overflow: hidden; pointer-events: none;
      background: color-mix(in srgb, var(--sc-accent) 12%, transparent);
    }
    .nav-scan__bar {
      position: absolute; top: 0; left: 0; height: 100%; width: 38%;
      /* Brand art, not a state: the hot accent in the scan gradient is deliberate (audit D10). */
      background: linear-gradient(90deg, transparent, var(--sc-accent) 45%, var(--sc-accent-hot) 55%, var(--sc-accent) 65%, transparent);
      box-shadow: 0 0 12px var(--sc-accent);
      animation: nav-scan-sweep 1.05s cubic-bezier(0.45, 0, 0.25, 1) infinite;
      will-change: transform;
    }
    @keyframes nav-scan-sweep {
      0% { transform: translateX(-130%); }
      100% { transform: translateX(360%); }
    }
    /* Reassurance for genuinely slow loads (>3s) — a bottom-centre HUD toast,
       matching the app's existing toast placement so it never clashes with the header. */
    .nav-scan__label {
      position: fixed; bottom: var(--sc-lane-transient-bottom); left: var(--sc-mid, 50%); transform: translateX(-50%);
      z-index: 50; pointer-events: none;
      /* Centred, it keeps the feedback launcher's lane free on both sides. */
      max-width: calc(100vw - 2 * var(--sc-fab-clear-inline));
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      padding: 4px 14px; border-radius: 999px;
      background: color-mix(in srgb, var(--sc-bg-2) 93%, transparent);
      border: 1px solid color-mix(in srgb, var(--sc-accent) 40%, transparent);
      font-family: var(--sc-font-display); font-size: max(0.62rem, var(--sc-fs-floor)); letter-spacing: 0.16em;
      text-transform: uppercase; color: var(--sc-accent);
      animation: sc-reveal-in 0.3s ease both;
    }
    @media (prefers-reduced-motion: reduce) {
      .nav-scan__bar { animation: none; width: 100%;
        background: color-mix(in srgb, var(--sc-accent) 40%, transparent); box-shadow: none; }
    }
    .nav > a.admin-link {
      color: var(--sc-accent-hot);
      &:hover { color: var(--sc-accent-hot); background: rgba(255, 87, 34, 0.1); }
      &.active { color: var(--sc-accent-hot); box-shadow: inset 0 -2px 0 var(--sc-accent-hot); }
    }
    /* The folded admin menu - only between the phone layout and 1600px. */
    .admin-more { display: none; position: relative; }
    .admin-more-btn {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 8px 10px; border: 0; border-radius: 4px; background: transparent; cursor: pointer;
      color: var(--sc-accent-hot);
      font-family: var(--sc-font-display); font-size: 0.8rem; letter-spacing: 0.06em; text-transform: uppercase;
      transition: all 0.18s ease;
    }
    .admin-more-btn:hover { background: rgba(255, 87, 34, 0.1); }
    .admin-more-btn:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-hot); }
    .admin-more-btn.active { box-shadow: inset 0 -2px 0 var(--sc-accent-hot); }
    .admin-more-btn .caret { width: 14px; height: 14px; transition: transform 0.16s; }
    .admin-more-btn[aria-expanded='true'] .caret { transform: rotate(180deg); }
    .admin-dropdown { left: 0; right: auto; }
    .actions {
      display: flex;
      gap: 8px;
      align-items: center;
      flex: 1 1 0;
      justify-content: flex-end;
    }
    /* Flex, not block: a block would set the inline-flex avatar on a text line, whose
       descender gap made the box ~45px and lifted the avatar 2–3px above apps and wishlist. */
    .profile-menu { position: relative; display: flex; }
    .avatar-crest { position: absolute; right: -6px; bottom: -6px; z-index: 1; display: inline-flex; line-height: 0; }
    .avatar-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: var(--sc-head-item-h, 40px);
      height: var(--sc-head-item-h, 40px);
      border-radius: 8px;
      border: 1px solid var(--sc-border);
      background: transparent;
      color: var(--sc-accent);
      font-family: var(--sc-font-display);
      font-weight: 700;
      font-size: 1rem;
      letter-spacing: 0;
      cursor: pointer;
      transition: all 0.18s ease;
    }
    .avatar-btn:hover, .avatar-btn[aria-expanded='true'] {
      border-color: var(--sc-accent);
      background: color-mix(in srgb, var(--sc-accent) 10%, transparent);
    }
    .avatar-btn[aria-expanded='true'] { box-shadow: 0 0 0 3px color-mix(in srgb, var(--sc-accent) 18%, transparent); }
    .avatar-btn:focus-visible {
      outline: none;
      border-color: var(--sc-accent);
      box-shadow: 0 0 0 2px rgba(0, 212, 255, 0.35);
    }

    /* Position at the trigger only: frame, width, rail and role edge come from <sc-popup kind="menu">. */
    .dropdown { position: absolute; top: calc(100% + 8px); right: 0; z-index: 30; }
    .dd-body { display: flex; flex-direction: column; }
    .dropdown-header {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 6px 10px 12px;
      margin-bottom: 4px;
      border-bottom: 1px solid var(--sc-border);
    }
    .dropdown-header .dh-id { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
    .dropdown-header .dh-signout { flex: none; }
    .dropdown-header .dh-name {
      font-family: var(--sc-font-display);
      font-weight: 700;
      font-size: 0.9rem;
      color: var(--sc-fg-0);
      overflow-wrap: anywhere;
    }
    .dropdown-header .dh-email {
      font-size: max(0.72rem, var(--sc-fs-floor));
      color: var(--sc-fg-2);
      overflow-wrap: anywhere;
    }
    .dropdown-item {
      display: block;
      width: 100%;
      text-align: left;
      padding: 9px 12px;
      background: transparent;
      border: 0;
      border-radius: 4px;
      color: var(--sc-fg-1);
      font-family: var(--sc-font-display);
      font-size: max(0.78rem, var(--sc-fs-floor));
      letter-spacing: 0.06em;
      text-transform: uppercase;
      text-decoration: none;
      cursor: pointer;
      transition: all 0.16s ease;
    }
    .dropdown-item:hover:not(:disabled),
    .dropdown-item:focus-visible {
      outline: none;
      color: var(--sc-accent);
      background: rgba(0, 212, 255, 0.1);
    }
    .dropdown-item:disabled { opacity: 0.5; cursor: default; }
    /* A .dropdown-item.is-current rule used to paint an account-menu entry in
       the hot accent. Nothing ever set is-current, so it was dead — and
       reviving it would have painted an ungated menu item red, which now means
       "admin only" (admin feedback b8b31f24). Removed rather than recoloured. */
    /* Elevated access inside the account menu (admin feedback f8ea96f5): the
       "Ansehen als" role preview and the admin-only API-tokens entry are
       surfaces a plain viewer never reaches, so they carry the same hot accent
       as the header's admin links — never --sc-danger, which stays reserved for
       errors and destructive actions. Colour alone never carries the meaning:
       the group header and the admin-only entry say it in words too (same
       idiom as .pop-dl.admin-only in app-download-menu.component.ts). */
    .dropdown-item.elevated {
      display: flex;
      align-items: baseline;
      gap: 8px;
      color: var(--sc-accent-hot);
    }
    .dropdown-item.elevated:hover:not(:disabled),
    .dropdown-item.elevated:focus-visible {
      color: var(--sc-accent-hot);
      background: color-mix(in srgb, var(--sc-accent-hot) 12%, transparent);
    }
    /* Open friend requests: the normal accent, never the admin red. */
    .dropdown-item .di-label { flex: 1 1 auto; }
    .dropdown-item:has(.di-count) { display: flex; align-items: center; gap: 8px; }
    .di-count, .avatar-badge {
      min-width: 1.4em;
      padding: 0 5px;
      border-radius: 999px;
      background: var(--sc-accent);
      color: var(--sc-bg-0, #000);
      font-size: max(0.66rem, var(--sc-fs-floor));
      font-weight: 700;
      line-height: 1.5;
      text-align: center;
    }
    .avatar-badge { position: absolute; top: -4px; right: -6px; z-index: 1; pointer-events: none; }
    .dropdown-item.elevated .di-label { flex: 1 1 auto; }
    /* Admin + collaborator surfaces (not a viewer): the muted copper accent. */
    .dropdown-item.collab,
    .dropdown-item.collab:hover:not(:disabled),
    .dropdown-item.collab:focus-visible { color: var(--sc-accent-collab); }
    .dropdown-item.collab:hover:not(:disabled),
    .dropdown-item.collab:focus-visible {
      background: color-mix(in srgb, var(--sc-accent-collab) 12%, transparent);
    }
    /* Deliberately not .dropdown-item — kept out of onMenuKeydown()'s
       ArrowUp/ArrowDown roving-focus query. */
    .dropdown-sep {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 4px 2px 2px;
      /* Text on the items' left edge (.dropdown-item: 12px padding, here 2px margin). */
      padding: 6px 10px 0;
      border-top: 1px solid var(--sc-border);
      font-family: var(--sc-font-display);
      font-size: max(0.66rem, var(--sc-fs-floor));
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--sc-fg-2);
    }
    /* The group header of an elevated-access section — wraps rather than
       widening the menu, since the marker below it is a whole phrase. */
    .dropdown-sep.elevated {
      flex-wrap: wrap;
      color: var(--sc-accent-hot);
      border-top-color: color-mix(in srgb, var(--sc-accent-hot) 45%, var(--sc-border));
    }
    .dropdown-sep.collab {
      color: var(--sc-accent-collab);
      border-top-color: color-mix(in srgb, var(--sc-accent-collab) 45%, var(--sc-border));
    }
    /* C1: groups "Abmelden" apart from everything above it (settings /
       integrations / view-as). Plain <hr>, matching .dropdown-sep's border
       tone rather than a browser-default rule. */
    .menu-sep {
      /* Stretched by the flex column, never width: 100% — with the 2px side margins that
         overflowed the menu by 4px and gave it a horizontal scrollbar. */
      align-self: stretch;
      margin: 6px 2px 4px;
      border: 0;
      border-top: 1px solid var(--sc-border);
    }

    /* Defect A notice: a preview whose sessionStorage write did not
       verifiably stick. Sits as its own strip (not a floating toast) so it
       reads deliberately, not like a transient status message. */
    .imp-enter-error {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 14px;
      padding: 8px 16px;
      background: rgba(248, 113, 113, 0.1);
      border-bottom: 1px solid var(--sc-danger);
      color: var(--sc-danger);
      font-size: max(0.82rem, var(--sc-fs-floor));
      text-align: center;
    }
    .imp-enter-error__dismiss {
      flex: none;
      padding: 4px 10px;
      border-radius: 4px;
      border: 1px solid var(--sc-danger);
      background: transparent;
      color: var(--sc-danger);
      font-size: max(0.76rem, var(--sc-fs-floor));
      cursor: pointer;
    }
    .imp-enter-error__dismiss:hover { background: rgba(248, 113, 113, 0.15); }

    /* Same strip idiom as .imp-enter-error above: a deliberate band under the
       header, not a toast, because the user is standing in front of a control
       that did not work and needs the sentence to stay put. Painted in the
       accent rather than --sc-danger — nothing was destroyed, the app just
       needs a reload. */
    .route-load-error {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 12px;
      padding: 8px 16px;
      background: color-mix(in srgb, var(--sc-accent) 10%, transparent);
      border-bottom: 1px solid var(--sc-accent);
      color: var(--sc-fg-0);
      font-size: max(0.82rem, var(--sc-fs-floor));
      text-align: center;
    }
    .route-load-error__action,
    .route-load-error__dismiss {
      flex: none;
      padding: 4px 10px;
      border-radius: 4px;
      background: transparent;
      font-family: inherit;
      font-size: max(0.76rem, var(--sc-fs-floor));
      cursor: pointer;
    }
    .route-load-error__action {
      border: 1px solid var(--sc-accent);
      color: var(--sc-accent);
    }
    .route-load-error__action:hover { background: rgba(0, 212, 255, 0.15); }
    .route-load-error__dismiss {
      border: 1px solid var(--sc-border);
      color: var(--sc-fg-2);
    }
    .route-load-error__dismiss:hover { color: var(--sc-fg-0); border-color: var(--sc-fg-2); }

    /* The page frame — the one element that sizes every routed page. Width and
       side gutter are the global --sc-page-max / --sc-page-gutter tokens
       (styles.scss, "PAGE FRAME"), shared with the public layout, the footer
       and the account notice, so all of them share one pair of edges. Pages
       never size themselves inside it.
       Head room above a page title, trimmed by ~1/5 (32 → 26px) so the first
       heading is not marooned in empty space (feedback #79, item 5). The
       reclaimed space is reused below the heading by the pages themselves. */
    /* Beta "shell": the account menu rides in the Fusion bar. On a phone the
       bar sits at the bottom, so the menu opens upward and the page keeps
       the bar's stack (capsule + kind chips / drawer) free at its end. */
    .bar-account .avatar-btn { width: var(--sc-head-item-h, 40px); height: var(--sc-head-item-h, 40px); }
    /* The real profile picture fills the round button; the initial stays the fallback. */
    .avatar-btn.has-img { padding: 0; overflow: hidden; }
    .avatar-img { width: 100%; height: 100%; object-fit: cover; border-radius: 7px; display: block; }
    /* Touch floor: 48 px, by pointer like the wishlist trigger. */
    @media (pointer: coarse), (max-width: 749px) { .avatar-btn, .mh-account .avatar-btn, .bar-account .avatar-btn { width: 48px; height: 48px; } }
    .mh-account, .bar-account { display: flex; align-items: center; gap: 8px; }
    .mh-account .avatar-btn {
      width: var(--sc-head-item-h, 40px);
      height: var(--sc-head-item-h, 40px);
    }
    /* Room of the pinned main header (it is position: fixed; MainHeaderComponent
       publishes its row height as --sc-mainhead-h). */
    .cine-spacer {
      flex: none;
      height: var(--sc-mainhead-h, 72px);
    }
    /* A phone on its side: the header is a visible 48px row on EVERY page (the bottom bar is gone), so a page
       that is not a stage under it starts below it. Stage pages keep the spacer above and place their first
       text block with var(--sc-header-h) themselves. */
    @media (orientation: landscape) and (max-height: 500px) {
      main.below-header { margin-top: var(--sc-header-h); }
    }
    /* Menu switch, part one: the old main page sinks away while the camera moves. */
    /* Menu switch out/in: global styles.scss ("MENU SWITCH") — it reaches into the routed page. */
    @media (max-width: 720px) {
      /* The bar's account sits at the top route line on phones: its menu opens downwards. */
      :host([data-layout]) {
        padding-bottom: calc(var(--sc-bar-stack-h, var(--sc-bar-h)) + var(--sc-float-bottom) + var(--sc-space-3));
      }
    }
    .codex-bar { margin-bottom: 18px; }
    /* A page with its own list filter carries the compact trigger in its
       header instead — no slim row, so no gap for one (the bar sets .tucked). */
    .codex-bar.tucked { margin-bottom: 0; }
    .content {
      flex: 1;
      width: 100%;
      padding: 26px var(--sc-page-gutter) 32px;
      max-width: var(--sc-page-max);
      margin: 0 auto;
    }
    /* Below 1080px the header stops sticking.
       Down here brand, nav and actions no longer share a row, so the bar grows
       to 125px on a narrow window and 180-220px on a phone or tablet. Parked,
       that is up to a fifth of the screen permanently spent on chrome, which is
       what the admin objected to (feedback af058ca4 round 4: "warum die menü
       leiste sticky, die kann doch eher nicht sticky ... mach eher die sub menu
       leiste sticky"). So it scrolls away with the page and the page's OWN
       sub-navigation takes the parked slot instead — the settings rail switches
       to its pinned bar at exactly this width. Above 1080px the header is a
       single ~67px row, where sticky costs almost nothing and keeps search and
       the account menu one click away, so it stays. */
    /* One row on a desktop window. The three header groups need ~1340px side
       by side (admin, with its two extra entries), so between the phone layout
       and 1380px the header used to wrap - onto two rows at 1024px, and the
       wordmark onto two lines at 1280px. It condenses in steps instead
       (the quick-search button drops its Ctrl K hint below 1180px itself):
         <1380  tighter gaps, nav padding and wordmark tracking; the flanks
                stop sharing the leftover evenly (that centring is what broke
                the wordmark), the nav takes the space between them;
         <1600  the admin entries (three since telemetry and translations)
                fold into the red "Admin" menu - inline they need ~430px and
                pushed the header 60px past a 1280px window and the actions
                onto a second row at 1440px;
         <1000  the wordmark gives way to logo + badge, as on a phone;
         <820   too narrow for one row: the nav takes a row of its own, as on
                a phone (the header scrolls away here, so the row is cheap). */
    @media (min-width: 721px) and (max-width: 1379px) {
      .topbar { gap: 14px; padding: 12px 20px; flex-wrap: nowrap; }
      .brand { flex: 0 0 auto; min-width: 0; }
      .brand .title { font-size: 0.94em; letter-spacing: 0.06em; white-space: nowrap; }
      .nav { flex: 1 1 auto; flex-wrap: nowrap; gap: 2px; }
      .nav > a { padding: 8px 9px; letter-spacing: 0.06em; white-space: nowrap; }
      .actions { flex: 0 0 auto; }
    }
    @media (min-width: 721px) and (max-width: 1599px) {
      .nav > a.admin-inline { display: none; }
      .admin-more { display: block; }
    }
    @media (min-width: 721px) and (max-width: 999px) {
      .topbar { flex-wrap: wrap; row-gap: 8px; } .actions { margin-left: auto; } .brand .title { display: none; } /* an admin's actions wrap, never leave the screen */
      .brand .alpha-badge { position: static; transform: none; }
    }
    @media (min-width: 721px) and (max-width: 819px) {
      .topbar { flex-wrap: wrap; row-gap: 8px; }
      .nav { order: 3; flex: 1 1 100%; justify-content: flex-start; }
      .actions { flex: 1 1 auto; justify-content: flex-end; }
    }
    @media (max-width: 1079px) {
      .topbar { position: static; }
    }
    @media (max-width: 720px) {
      .topbar { gap: 12px; padding: 10px 16px; }
      .brand { min-width: 0; flex: 0 0 auto; }
      .brand .title { display: none; }
      /* Without the title there is nothing to sit under — the badge goes back
         beside the logo so it does not float over the header edge. */
      .brand .alpha-badge { position: static; transform: none; }
      /* The nav WRAPS down here instead of scrolling sideways.
         It used to be a nowrap strip with overflow-x: auto — but the base
         rule's justify-content: center came along for the ride, and a
         centred overflowing row spills past BOTH edges while a scroll port
         can never scroll back past its start. The entries pushed off the LEFT
         edge were therefore unreachable by any gesture: with the two admin
         entries in the row, "Verse News" — the first entry, and the way home —
         simply could not be got at (admin feedback af058ca4 round 4, "verse
         news kann man gar nicht mehr hin scrollen").
         Wrapping removes the whole failure mode rather than patching the
         alignment: nothing is ever off-screen, so there is nothing to scroll
         to. The extra row costs nothing now that the header scrolls away. */
      .nav {
        flex: 1 1 100%;
        order: 3;
        flex-wrap: wrap;
        justify-content: flex-start;
        gap: 4px;
        margin: 0;
        padding: 0;
      }
      .nav > a { padding: 8px 12px; font-size: max(0.72rem, var(--sc-fs-floor)); white-space: nowrap; flex: 0 0 auto; }
      .actions { flex: 1; justify-content: flex-end; }
      .content { padding: 20px var(--sc-page-gutter); }
    }
    /* Touch baseline: nav entries are the app's primary controls, so they get a
       real finger target rather than the 33px the text padding alone gives. */
    @media (pointer: coarse) {
      .nav > a { display: inline-flex; align-items: center; min-height: 48px; }
    }
    @media (max-width: 400px) {
      .topbar { padding: 8px 12px; }
      /* The content gutter's last step (12px) lives in the --sc-page-gutter
         token, so the page bars that undo it follow it down automatically. */
      /* Anchor the dropdown to the viewport edges so a 180px menu can't push
         the page wider than the screen. */
      .dropdown { right: 0; left: auto; }
    }
  `],
})
export class ShellComponent implements AfterViewInit {
  readonly skipToMain = skipToMain;
  protected readonly brandName = BRAND_NAME;
  readonly auth = inject(AuthService);
  readonly dockGate = inject(FeedbackDockGate);
  protected readonly fireworkDesk = inject(FireworkDeskService);
  readonly roles = inject(RoleService);
  readonly imp = inject(ImpersonationService);
  readonly profile = inject(ProfileService);
  private readonly friends = inject(FriendsService);
  /** Open incoming friend requests (graph is loaded once at app start). */
  readonly requestCount = this.friends.incomingCount;
  private readonly verseApi = inject(VerseApiService);
  /** Kartograph rank for the avatar's corner crest; null until a rank exists (or the star-map state is not loaded). */
  readonly kartographRank = computed<number | null>(() => {
    const tier = rankProgressOf(this.verseApi.explorer()).tier;
    return tier >= 1 ? tier : null;
  });
  /** Signed in under the beta shell → load the star-map state once, so the crest shows on every page. */
  private readonly crestLoad = effect(() => {
    if (this.shellOn() && this.auth.user()) untracked(() => this.verseApi.ensureExplorer());
  });
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sameRoute = inject(SameRouteRefreshService);
  readonly routeRecovery = inject(RouteLoadRecoveryService);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);

  /** A Codex page below the landing — the shell mounts the Codex search bar above it. */
  private readonly onCodexSubpage = signal(isCodexSubpage(this.router.url));
  /**
   * With the shell β on the search lives in the bar (Ctrl+K / "/"), so the
   * extra Codex bar row is gone — and with it the URL check.
   */
  readonly codexBar = computed(() => !this.shellOn() && this.onCodexSubpage());

  readonly signingOut = signal(false);
  /** The Admin hub, the first red entry of the account menu. */
  protected readonly adminHub = ADMIN_HUB;
  readonly menuOpen = signal(false);
  /** The profile menu stays mounted while its close (the open reversed in 60 %) plays. */
  readonly menuShown = signal(false);
  private readonly menuMotions = viewChildren(ScPopupMotionDirective);
  private menuHideTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly popouts = inject(HeaderPopoutService);
  /** The folded admin menu (721-1599px). */
  readonly adminMenuOpen = signal(false);
  /** On /admin or /admin/telemetry - the folded menu's button carries the active mark. */
  readonly adminRoute = signal(isAdminNavRoute(this.router.url));
  private readonly beta = inject(BetaService);
  /** Sets html[data-sc-phone|compact|tablet] (one source for the mobile chrome). */
  private readonly viewport = inject(ViewportModeService);
  protected readonly chrome = inject(ShellChromeService);
  protected readonly cart = inject(WishCartService);
  protected readonly layout = inject(LayoutService);
  /** Beta "shell": the layout contract drives the frame (width tracks, gaps) instead of URL checks. */
  readonly shellOn = this.beta.isEnabled('shell');
  /** The top-level Starscape entry — only while the Verse β is off. */
  readonly starscapeEntry = computed(() => !this.beta.state().verse);
  /** The HQ entry — part of the Codex β (codex/HQ split). */
  readonly codexBeta = this.beta.isEnabled('codex');
  /** The nav item with a β switch the current page belongs to. */
  readonly betaArea = signal(betaAreaOf(this.router.url));
  /** On the Starscape gallery (`/verse/gallery…`). */
  readonly onVerseGallery = signal(isVerseGallery(this.router.url));
  /** On the Verse front page (exactly `/verse`) with the Verse β on: footer becomes an overlay strip. */
  private readonly onVerseHome = signal(isVerseHome(this.router.url));
  private readonly verseBeta = this.beta.isEnabled('verse');
  /** The footer overlay strip of the Verse front page; the shell β replaces it (footer mode follows the layout). */
  readonly verseOverlay = computed(() => !this.shellOn() && this.onVerseHome() && this.verseBeta());

  // Bumped each time a routed view mounts so the [@routeReveal] animation replays.
  readonly reveal = signal(0);
  /** Angular animations ignore the CSS reduced-motion clamp; read the preference once. */
  readonly reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** On a main page (beta shell): the cinematic header stands over the scene. */
  private readonly onMainPage = signal(isMainHeaderPage(this.router.url));
  readonly cineHeader = computed(() => this.shellOn() && this.onMainPage());
  /** Menu switch main page → main page: the old content is on its way out. */
  readonly switchingOut = signal(false);
  /** Menu switch, part two: the new page's content rises in around its title. */
  readonly switchingIn = signal(false);
  private switchInTimer: ReturnType<typeof setTimeout> | null = null;
  /** The next reveal plays as the second half of a menu switch. */
  private switchIn = false;
  readonly revealParams = signal<RevealParams>(REVEAL_PLAIN);

  // Navigation "sensor sweep" state. Gated at 250ms so instant/cached routes
  // never flash a loader; escalates to a "weak signal" label past 3s.
  readonly navActive = signal(false);
  readonly navPhase = signal<'acquiring' | 'weak'>('acquiring');
  private navShowTimer: ReturnType<typeof setTimeout> | null = null;
  private navWeakTimer: ReturnType<typeof setTimeout> | null = null;

  // Header-height probe — see publishTopbarHeight().
  private topbarEl?: HTMLElement;
  private topbarResize?: ResizeObserver;
  private viewportResize?: () => void;
  private topbarHeightPx: number | null = null;

  constructor() {
    this.viewport.start();
    // The layout on <html> too: global rules read html[data-sc-layout], never html:has([data-layout]).
    effect(() => claimRootAttr('data-sc-layout', this, this.shellOn() ? this.layout.layout() : null));
    inject(DestroyRef).onDestroy(() => {
      claimRootAttr('data-sc-layout', this, null);
      markShipFreeze(this, null);
    });
    // Profile menu: mount on open, keep it until its reversed close has played.
    effect(() => {
      const open = this.menuOpen();
      untracked(() => {
        if (this.menuHideTimer !== null) { clearTimeout(this.menuHideTimer); this.menuHideTimer = null; }
        if (open) {
          if (this.menuShown()) this.menuMotions().forEach((m) => m.restart());
          else this.menuShown.set(true);
        } else if (this.menuShown()) {
          const exits = this.menuMotions().map((m) => m.exit());
          if (exits.length === 0) { this.menuShown.set(false); return; }
          void Promise.all(exits).then(() => { if (!this.menuOpen()) this.menuShown.set(false); });
        }
      });
    });
    // Another header popout (wishlist / apps) took the slot: the profile menu folds away.
    effect(() => {
      if (this.popouts.active() !== 'profile' && untracked(() => this.menuOpen())) this.menuOpen.set(false);
    });
    // A first visit to the Verse hub (or a reload) opens with its entrance: the stars,
    // then the app's name, then the chrome. The hub's chunk is still on its way here,
    // so the entrance is announced now — header and search field stand hidden from
    // the first frame instead of showing, vanishing and fading in again (owner
    // feedback 2026-11-04). The hub takes it over (or it is dropped after 8 s).
    const ahead = this.cinemaAhead();
    if (ahead === 'full') inject(ShellChromeService).holdHeroIntro();
    // A reload of the hub: it fades in after the stars, and the scene's HQ outpost waits for it (#371).
    else if (ahead === 'short') inject(ShellChromeService).holdHubCalm();
    this.router.events.pipe(takeUntilDestroyed()).subscribe((e) => {
      if (e instanceof NavigationEnd) {
        markShipFreeze(this, e.urlAfterRedirects);
        this.onCodexSubpage.set(isCodexSubpage(e.urlAfterRedirects));
        this.adminRoute.set(isAdminNavRoute(e.urlAfterRedirects));
        this.onVerseGallery.set(isVerseGallery(e.urlAfterRedirects));
        this.onVerseHome.set(isVerseHome(e.urlAfterRedirects));
        this.betaArea.set(betaAreaOf(e.urlAfterRedirects));
        this.onMainPage.set(isMainHeaderPage(e.urlAfterRedirects));
      }
      if (e instanceof NavigationStart) {
        this.beginMenuSwitch(e.url);
      } else if (e instanceof NavigationCancel || e instanceof NavigationError) {
        this.switchingOut.set(false);
        this.switchIn = false;
      }
      if (e instanceof NavigationStart) {
        this.startNavIndicator();
      } else if (
        e instanceof NavigationEnd ||
        e instanceof NavigationCancel ||
        e instanceof NavigationError
      ) {
        this.stopNavIndicator();
      }
    });
    this.destroyRef.onDestroy(() => {
      this.clearNavTimers();
      if (this.switchInTimer) clearTimeout(this.switchInTimer);
    });
    this.destroyRef.onDestroy(() => this.stopTopbarProbe());
  }

  /** The page opens on the Verse hub with the β stage, motion allowed, and the hub will play its full entrance. */
  /** The hub's opening ahead at boot: its full entrance, a reload's calm fade-in, or none. */
  private cinemaAhead(): 'full' | 'short' | null {
    if (typeof window === 'undefined' || !isVerseHome(location.pathname)) return null;
    if (!this.beta.isEnabled('verse')() || !this.beta.isEnabled('shell')()) return null;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    return peekIntro();
  }

  ngAfterViewInit(): void {
    if (typeof window === 'undefined') return;
    const bar = (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.topbar');
    if (!bar) return;
    this.topbarEl = bar;
    // Pure measurement into a CSS variable — no signal is touched, so this must
    // never drag change detection along with it.
    this.zone.runOutsideAngular(() => {
      this.publishTopbarHeight();
      if (typeof ResizeObserver !== 'undefined') {
        this.topbarResize = new ResizeObserver(() => this.publishTopbarHeight());
        this.topbarResize.observe(bar);
      }
      // A breakpoint can flip the header between sticky and static without
      // changing its height at all, which the ResizeObserver would not see.
      this.viewportResize = () => this.publishTopbarHeight();
      window.addEventListener('resize', this.viewportResize, { passive: true });
      window.addEventListener('orientationchange', this.viewportResize, { passive: true });
    });
  }

  /**
   * Publishes `--sc-topbar-h`: the height the header actually PARKS at.
   *
   * Pages hang their own sticky bars off this (settings' section rail) instead
   * of guessing "about 96px" — a guess that is wrong the moment the header
   * wraps onto a second row. It reads `0px` whenever the header is not sticky
   * (below 1080px — see the media query in this component's styles), because
   * then it parks nowhere and a page bar belongs at the very top of the
   * viewport.
   */
  private publishTopbarHeight(): void {
    const bar = this.topbarEl;
    if (!bar) return;
    const parked = getComputedStyle(bar).position === 'sticky';
    const px = parked ? Math.round(bar.getBoundingClientRect().height) : 0;
    if (px === this.topbarHeightPx) return;
    this.topbarHeightPx = px;
    setRootVar('--sc-topbar-h', `${px}px`);
  }

  private stopTopbarProbe(): void {
    this.topbarResize?.disconnect();
    this.topbarResize = undefined;
    if (this.viewportResize) {
      window.removeEventListener('resize', this.viewportResize);
      window.removeEventListener('orientationchange', this.viewportResize);
      this.viewportResize = undefined;
    }
    this.topbarEl = undefined;
    this.topbarHeightPx = null;
    if (typeof document !== 'undefined') {
      document.documentElement.style.removeProperty('--sc-topbar-h');
    }
  }

  /**
   * A nav anchor was activated. These stay real `<a [routerLink]>` links, so
   * middle click / Ctrl+⌘+Shift+click keep opening a new tab — those never mean
   * "refresh this view" and are handed straight back to the browser. Only the
   * plain left click can be a same-route re-activation, and only then does the
   * routed page get asked to reload its data.
   */
  onNavActivate(event: MouseEvent, path: string): void {
    if (!isPlainLeftClick(event)) return;
    this.sameRoute.request(path);
  }

  /**
   * An account-menu entry that NAVIGATES was clicked. Those entries are real
   * `<a [routerLink]>` too, so a middle click / Ctrl+Cmd+Shift click opens the
   * target in a new tab and the user stays exactly where they are — folding
   * the menu away under them would be the same "my click did something else"
   * surprise the anchor rule exists to prevent. Only the plain left click,
   * which really leaves this view, closes the menu.
   */
  onMenuNavigate(event: MouseEvent): void {
    if (!isPlainLeftClick(event)) return;
    this.closeMenu();
  }

  /** A routed view mounted — replay the content reveal. */
  onRouteActivate(): void {
    const sw = this.switchIn;
    this.switchIn = false;
    this.switchingOut.set(false);
    if (sw) {
      // The title stays: no whole-page reveal, only the content around it rises in.
      if (this.switchInTimer) clearTimeout(this.switchInTimer);
      this.switchingIn.set(true);
      this.switchInTimer = setTimeout(() => this.switchingIn.set(false), REVEAL_SWITCH.delay + REVEAL_SWITCH.dur);
      return;
    }
    this.revealParams.set(this.shellOn() ? REVEAL_FRAME : REVEAL_PLAIN);
    this.reveal.update((n) => n + 1);
  }

  // Show the sweep only after 250ms so a snappy navigation shows nothing at all
  // (a flash-of-loader makes fast apps feel slower); escalate the label past 3s.
  private startNavIndicator(): void {
    this.clearNavTimers();
    this.navShowTimer = setTimeout(() => {
      this.navPhase.set('acquiring');
      this.navActive.set(true);
    }, 250);
    this.navWeakTimer = setTimeout(() => this.navPhase.set('weak'), 3000);
  }

  private stopNavIndicator(): void {
    this.clearNavTimers();
    this.navActive.set(false);
    this.navPhase.set('acquiring');
  }

  private clearNavTimers(): void {
    if (this.navShowTimer) {
      clearTimeout(this.navShowTimer);
      this.navShowTimer = null;
    }
    if (this.navWeakTimer) {
      clearTimeout(this.navWeakTimer);
      this.navWeakTimer = null;
    }
  }

  /**
   * The user's chosen handle is the primary identity (see feedback: "username
   * is how you are first identified"). Fall back to auth metadata, then email.
   */
  readonly displayName = computed(() => {
    const username = this.profile.username();
    if (username) return username;
    const user = this.auth.user();
    const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
    return (
      (meta['full_name'] as string | undefined) ??
      (meta['name'] as string | undefined) ??
      user?.email ??
      ''
    );
  });

  /** Profile picture: Discord first, then the other linked providers; null → the initial. */
  private readonly avatarBroken = signal<string | null>(null);
  readonly avatarSrc = computed(() => {
    const url = avatarUrlOf(this.auth.user());
    return url && url !== this.avatarBroken() ? url : null;
  });

  onAvatarError(src: string): void {
    this.avatarBroken.set(src);
  }

  /**
   * Starts a menu switch when the reader goes from one main page to another
   * (beta shell): the content fades out now, the next reveal waits for the
   * camera. Reduced motion keeps a short fade without the hold.
   */
  private beginMenuSwitch(target: string): void {
    const from = this.router.url;
    const isSwitch =
      this.shellOn() &&
      isMainHeaderPage(from) &&
      isMainHeaderPage(target) &&
      from.split(/[?#]/, 1)[0] !== target.split(/[?#]/, 1)[0];
    this.switchIn = isSwitch && !this.reducedMotion;
    this.switchingOut.set(isSwitch);
  }

  readonly avatarInitial = computed(() => {
    const first = this.displayName().trim().charAt(0);
    return first ? first.toUpperCase() : '?';
  });

  toggleMenu(event: Event) {
    event.stopPropagation();
    this.adminMenuOpen.set(false);
    if (this.menuOpen()) {
      this.closeMenu();
      return;
    }
    // Opening the profile menu closes the wishlist / apps popouts (one header popout at a time).
    this.popouts.claim('profile');
    this.menuOpen.set(true);
  }

  toggleAdminMenu(event: Event) {
    event.stopPropagation();
    this.menuOpen.set(false);
    this.adminMenuOpen.update((open) => !open);
  }

  /** ArrowDown/ArrowUp on the button opens the menu on its first/last entry (menu-button pattern). */
  onAdminButtonKeydown(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    this.menuOpen.set(false);
    this.adminMenuOpen.set(true);
    const last = event.key === 'ArrowUp';
    afterNextRender(
      () => {
        const items = this.adminMenuItems();
        items[last ? items.length - 1 : 0]?.focus();
      },
      { injector: this.injector },
    );
  }

  onAdminMenuKeydown(event: KeyboardEvent) {
    const items = this.adminMenuItems();
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(idx + 1 + items.length) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(idx - 1 + items.length) % items.length].focus();
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      this.closeAdminMenu(true);
    } else if (event.key === 'Tab') {
      this.closeAdminMenu();
    }
  }

  /** Same rule as the account menu: only a plain left click (which leaves the view) folds it away. */
  onAdminMenuNavigate(event: MouseEvent): void {
    if (!isPlainLeftClick(event)) return;
    this.closeAdminMenu();
  }

  closeAdminMenu(returnFocus = false) {
    this.adminMenuOpen.set(false);
    if (returnFocus) {
      (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.admin-more-btn')?.focus();
    }
  }

  private adminMenuItems(): HTMLElement[] {
    return Array.from(
      (this.host.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.admin-dropdown .dropdown-item'),
    );
  }

  closeMenu() {
    this.menuOpen.set(false);
    this.popouts.release('profile');
  }

  // Close on any click outside the profile-menu subtree.
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (this.adminMenuOpen()) {
      const adminEl = (this.host.nativeElement as HTMLElement).querySelector('.admin-more');
      if (adminEl && !adminEl.contains(event.target as Node)) this.closeAdminMenu();
    }
    if (!this.menuOpen()) return;
    // Two account menus can be mounted (header + bar): a click inside either keeps it open.
    const menus = Array.from((this.host.nativeElement as HTMLElement).querySelectorAll('.profile-menu'));
    if (menus.length && !menus.some((m) => m.contains(event.target as Node))) {
      this.closeMenu();
    }
  }

  /**
   * Escape inside the menu's frame never reaches `document` (`[scDialog]` stops it), so the
   * scaffold's `closed` event folds the menu away and gives focus back to its avatar button.
   */
  onMenuPopupClosed() {
    // Two account menus can be mounted (header + bar): the one holding focus is the one that closed.
    const root = this.host.nativeElement as HTMLElement;
    const holder = (document.activeElement as HTMLElement | null)?.closest('.profile-menu') ?? root.querySelector('.profile-menu');
    const trigger = holder?.querySelector<HTMLElement>('.avatar-btn');
    this.closeMenu();
    trigger?.focus({ preventScroll: true });
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.menuOpen()) this.closeMenu();
    if (this.adminMenuOpen()) this.closeAdminMenu();
  }

  onMenuKeydown(event: KeyboardEvent) {
    // Only the menu the key was pressed in (the header's and the bar's can both be mounted).
    const menu = (event.currentTarget as HTMLElement | null) ?? (this.host.nativeElement as HTMLElement);
    const items = Array.from(menu.querySelectorAll<HTMLElement>('.dropdown-item'));
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(idx + 1 + items.length) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(idx - 1 + items.length) % items.length].focus();
    }
  }

  /**
   * Enters a role preview. `ImpersonationService.enter()` is itself a no-op
   * outside `imp.targets()`, but the menu never renders a button for a value
   * outside that list in the first place — this is a second, redundant gate.
   */
  enterViewAs(target: ViewAs) {
    this.closeMenu();
    this.imp.enter(target);
  }

  /**
   * Leaves the active preview — redundant with the always-visible
   * ImpersonationBannerComponent's exit, so the way back is reachable from the
   * account menu too (where users instinctively look for it).
   */
  exitViewAs() {
    this.closeMenu();
    this.imp.exit();
  }

  /** Dismisses the "preview did not persist" notice (defect A) without retrying. */
  dismissEnterError() {
    this.imp.clearEnterFailed();
  }

  async doSignOut() {
    if (this.signingOut()) return;
    this.closeMenu();
    this.signingOut.set(true);
    try {
      await this.auth.signOut();
    } finally {
      this.signingOut.set(false);
    }
  }
}

/** The routes behind the header's admin entries (`/admin`, `/admin/telemetry`) - not the account menu's tokens page. */
export function isAdminNavRoute(url: string): boolean {
  const path = url.split(/[?#]/)[0];
  return path === '/admin' || path === '/admin/hub' || path === '/admin/telemetry' || path.startsWith('/admin/telemetry/');
}

export interface RevealParams {
  delay: number;
  dur: number;
  /** Start / end transform of <main>; `none` → `none` animates opacity alone. */
  from: string;
  to: string;
}
/** Reveal of an ordinary navigation (classic shell). */
export const REVEAL_PLAIN: RevealParams = { delay: 0, dur: 320, from: 'translateY(10px) scale(0.994)', to: 'none' };
/** Beta shell: no transform on <main>, so a fixed child (rail) never takes it as its containing block. */
export const REVEAL_FRAME: RevealParams = { delay: 0, dur: 320, from: 'none', to: 'none' };
/** Length of the menu-switch phase (`.switch-in` on <main>). */
const REVEAL_SWITCH = { delay: 420, dur: 520 };

/** True on exactly `/verse` (query and fragment ignored) — not on its sub-pages. */
export function isVerseHome(url: string): boolean {
  return url.split(/[?#]/, 1)[0].replace(/\/+$/, '') === '/verse';
}

/** `/codex/…` but not the landing `/codex` itself (it carries the bar in its terminal row). */
/** True on the Starscape gallery and its sub-pages under the Verse tab. */
export function isVerseGallery(url: string): boolean {
  const path = url.split(/[?#]/)[0];
  return path === '/verse/gallery' || path.startsWith('/verse/gallery/');
}

export function isCodexSubpage(url: string): boolean {
  const path = url.split(/[?#]/)[0];
  return path.startsWith('/codex/');
}
