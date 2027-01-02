import { toErrorKey } from '../core/describe-error';
import { authErrorKey, resetErrorKey } from './auth-error-key';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from './auth.service';
import { stashRedirectQuery } from './oauth-return';
import { consumeAuthReturnError, type AuthReturnError } from './auth-return-error';
import { AccessRequestService } from './access-request.service';
import { ImpersonationService } from './impersonation.service';
import { AnalyticsService } from '../core/analytics.service';
import { ScDatePipe } from '../core/locale/sc-date.pipe';
import { safeRedirectTarget } from '../core/safe-redirect.util';
import { AccountStatusService } from '../social/account-status.service';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { BrandLogoComponent, BrandNameComponent } from '../shell/brand/brand.component';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { LoginSceneComponent } from './login-scene.component';
import { LandingBenefitsComponent } from './landing/landing-benefits.component';
import { LandingStepsComponent } from './landing/landing-steps.component';
import { LandingVisitService } from './landing/landing-visit.service';
import { LandingWindowsComponent } from './landing/landing-windows.component';
import type { BenefitLane } from './landing/landing-benefits';

/** Which panel the console currently shows. */
type Panel = 'signIn' | 'apply' | 'reset';

/** An app that wants to be connected sends its reader here: somebody with an account. */
const APP_CONNECT = /^\/(desktop|apps)\//;

@Component({
  selector: 'sc-login',
  standalone: true,
  imports: [ReactiveFormsModule, TranslatePipe, RouterLink, ScDatePipe, ScActionDirective, ScTooltipDirective, LoginSceneComponent, LandingWindowsComponent, LandingBenefitsComponent, LandingStepsComponent, BrandLogoComponent, BrandNameComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.switched]': 'switched()', '[class.docked]': 'docked()', '(keydown.escape)': 'undock()' },
  template: `
    <!--
      The signed-out start page, direction "Bruecke" (concept 20261115-2122) with the windows into
      the club (2027-01-02): the visitor arrives on a ship's bridge above microTech
      (<sc-login-scene>, the full-bleed canopy) and sees three real views of the app float over the
      planet. One message: apply. The sign-in console docks on the right when it is asked for, or at
      once for whoever has an account (startsDocked). The arrival is staged in CSS (motion spec: the
      concept's parity.md, "B3.2 motion spec"); the resting styles are the final frame, so reduced
      motion shows it at once.
    -->
    <div class="lg">
      <sc-login-scene class="lg-scene" [docked]="docked()" />

      <header class="lg-head">
        <span class="lg-brand">
          <sc-brand-logo />
          <sc-brand-name channel="stack" />
        </span>
        <nav class="lg-nav" [attr.aria-label]="'auth.landing.headerNav' | translate">
          <a routerLink="/about">{{ 'footer.links.about' | translate }}</a>
        </nav>
      </header>

      <main class="lg-main">
        <div class="lg-canopy">
          <section class="lg-hero">
            <div class="brand st" style="--i: 0">
              <img src="icons/brand/vc-mark.svg" alt="" width="40" height="40" class="brand-logo" />
              <h1>{{ 'auth.landing.appName' | translate }}</h1>
            </div>

            <p class="join st" style="--i: 1">{{ 'auth.landing.join' | translate }}</p>
            <p class="pitch st" style="--i: 2">{{ 'auth.landing.pitch' | translate }}</p>

            <!-- One message, one main step. With the console open its own button is the main one. -->
            @if (!docked()) {
              <div class="cta st" style="--i: 3">
                <button type="button" scAction tier="primary" class="hero-cta" (click)="showApply()">
                  {{ 'auth.landing.applyCta' | translate }}
                </button>
                <button type="button" scAction tier="secondary" class="hero-sign-in" (click)="showSignIn()">
                  {{ 'auth.signIn' | translate }}
                </button>
              </div>
            }

            <sc-landing-benefits class="st" style="--i: 4" [benefits]="benefits" />
          </section>

          @if (canopySeen()) {
            <sc-landing-windows class="lg-windows" [attr.aria-label]="'auth.landing.windows.aria' | translate" />
          }

          @if (!docked()) {
            <sc-landing-steps class="lg-steps" />
          }
        </div>

        <!-- Closed, the console stays in the page (hidden): the sign-in form is there for a password
             manager and for the signed-in mobile gate, which both look for it on /login. -->
        <section class="lg-panel login-card" [hidden]="!docked()" [attr.aria-label]="'auth.landing.consoleAria' | translate">
          <div class="lg-panel-body">
            <button type="button" scAction tier="tertiary" class="lg-close" (click)="undock()"
                    [scTooltip]="'auth.landing.closeConsole' | translate" scTooltipTier="label"
                    [attr.aria-label]="'auth.landing.closeConsole' | translate">
              <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
            @if (panel() === 'signIn') {
              <h2 class="st" style="--i: 0" tabindex="-1">{{ 'auth.signIn' | translate }}</h2>

              @if (sessionEnded && !denied() && !suspended()) {
                <div class="notice ended" role="status">{{ 'auth.sessionEnded' | translate }}</div>
              }

              @if (denied()) {
                <div class="notice denied" role="alert">
                  <p>{{ 'auth.deniedInvite' | translate }}</p>
                  <button type="button" scAction tier="secondary" (click)="showApply()">
                    {{ 'auth.landing.applyCta' | translate }}
                  </button>
                </div>
              }

              @if (returnError() === 'signup_not_allowed') {
                <div class="notice denied" role="alert">
                  <p>{{ 'auth.deniedSignup' | translate }}</p>
                  <button type="button" scAction tier="secondary" (click)="showApply()">
                    {{ 'auth.landing.applyCta' | translate }}
                  </button>
                </div>
              }

              <!--
                A suspended account (feedback cf0ddf7d phase 2) may still
                authenticate — deliberately, see suspend_user() — so that it
                gets told WHY instead of a generic auth failure. The guard
                drops the session again immediately and lands here. The reason
                is the admin's free text: interpolated, never bound as HTML.
              -->
              @if (suspended()) {
                <div class="notice suspended" role="alert">
                  <p class="suspended__title">{{ 'auth.suspended.title' | translate }}</p>
                  @if (suspensionReason(); as why) {
                    <p class="suspended__reason">{{ why }}</p>
                  }
                  <p class="suspended__body">
                    @if (suspendedUntil(); as until) {
                      {{ 'auth.suspended.until' | translate: { date: (until | scDate: 'datetime') } }}
                    } @else {
                      {{ 'auth.suspended.indefinite' | translate }}
                    }
                  </p>
                </div>
              }

              <!-- A signed-out preview (viewAs 'anon') has no box here any more: the
                   impersonation banner on top is the way out. A sign-in attempt in the
                   preview is still refused (onSubmit / OAuth) and explained in .err. -->
              <form [formGroup]="form" (ngSubmit)="onSubmit()" novalidate>
                <label class="st" style="--i: 1">
                  {{ 'auth.email' | translate }}
                  <input type="email" class="sc-input" formControlName="email" autocomplete="email" />
                </label>

                <label class="st" style="--i: 2">
                  {{ 'auth.password' | translate }}
                  <input type="password" class="sc-input" formControlName="password" autocomplete="current-password" />
                </label>

                @if (errorMsg()) {
                  <div class="err" role="alert">{{ errorMsg()! | translate }}</div>
                }

                <div class="actions st" style="--i: 3">
                  <button type="submit" scAction tier="primary" class="lg-submit" [disabled]="busy()">
                    {{ 'auth.signIn' | translate }}
                  </button>
                  <!-- An action (it sends a mail), not a navigation — stays a
                       <button>. Invited accounts start WITHOUT a password, so
                       this is the way back in, not just a "forgot" case. -->
                  <button type="button" class="linkish forgot" (click)="showReset()">
                    {{ 'auth.forgotPassword' | translate }}
                  </button>
                </div>
              </form>

              <div class="sep st" style="--i: 4"><span>{{ 'auth.or' | translate }}</span></div>

              <!-- Foreign brands: each provider's mark unaltered in its own colours,
                   label / border / hover on app tokens (CLAUDE.md, foreign brands). -->
              <div class="oauth-row st" style="--i: 5">
                <button type="button" scAction tier="secondary" class="oauth" (click)="signInWithGoogle()" [disabled]="busy()">
                  <svg class="brand-mark" viewBox="0 0 48 48" width="18" height="18" aria-hidden="true" focusable="false">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                  </svg>
                  <span>{{ 'auth.continueGoogle' | translate }}</span>
                </button>
                <button type="button" scAction tier="secondary" class="oauth" (click)="signInWithDiscord()" [disabled]="busy()">
                  <svg class="brand-mark" viewBox="0 0 127.14 96.36" width="20" height="16" aria-hidden="true" focusable="false">
                    <path fill="#5865F2" d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,32.65-1.71,56.6.54,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1A105.25,105.25,0,0,0,126.6,80.22h0C129.24,52.84,122.09,29.11,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5-12.74,11.43-12.74S54,46,53.89,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.25,60,73.25,53s5-12.74,11.44-12.74S96.23,46,96.12,53,91.08,65.69,84.69,65.69Z"/>
                  </svg>
                  <span>{{ 'auth.continueDiscord' | translate }}</span>
                </button>
              </div>

              <p class="not-member st" style="--i: 6">
                {{ 'auth.landing.notMember' | translate }}
                <button type="button" class="linkish" (click)="showApply()">
                  {{ 'auth.landing.applyCta' | translate }}
                </button>
              </p>
            } @else if (panel() === 'reset') {
              <h2 tabindex="-1">{{ 'auth.reset.title' | translate }}</h2>

              @if (resetDone()) {
                <div class="notice sent" role="status">{{ 'auth.reset.sent' | translate }}</div>
                <button type="button" scAction tier="secondary" class="back-btn" (click)="showSignIn()">
                  {{ 'auth.landing.backToSignIn' | translate }}
                </button>
              } @else {
                <p class="apply-hint">{{ 'auth.reset.hint' | translate }}</p>

                <form [formGroup]="resetForm" (ngSubmit)="onReset()" novalidate>
                  <label>
                    {{ 'auth.email' | translate }}
                    <input type="email" class="sc-input" formControlName="email" autocomplete="email" />
                  </label>

                  @if (resetError()) {
                    <div class="err" role="alert">{{ resetError()! | translate }}</div>
                  }

                  <div class="actions">
                    <button type="submit" scAction tier="primary"
                            [disabled]="resetBusy() || resetForm.invalid">
                      {{ (resetBusy() ? 'auth.reset.sending' : 'auth.reset.send') | translate }}
                    </button>
                    <button type="button" class="linkish" (click)="showSignIn()">
                      {{ 'auth.landing.backToSignIn' | translate }}
                    </button>
                  </div>
                </form>
              }
            } @else {
              <h2 tabindex="-1">{{ 'auth.apply.title' | translate }}</h2>

              @if (applyDone()) {
                <div class="notice sent" role="status">{{ 'auth.apply.sent' | translate }}</div>
                <button type="button" scAction tier="secondary" class="back-btn" (click)="showSignIn()">
                  {{ 'auth.landing.backToSignIn' | translate }}
                </button>
              } @else {
                <p class="apply-hint">{{ 'auth.apply.hint' | translate }}</p>

                <form [formGroup]="applyForm" (ngSubmit)="onApply()" novalidate>
                  <label>
                    {{ 'auth.email' | translate }}
                    <input type="email" class="sc-input" formControlName="email" autocomplete="email" />
                  </label>

                  <label>
                    {{ 'auth.apply.handle' | translate }}
                    <input type="text" class="sc-input" formControlName="handle" autocomplete="nickname"
                           [placeholder]="'auth.apply.handlePlaceholder' | translate" />
                  </label>

                  <label>
                    {{ 'auth.apply.message' | translate }}
                    <textarea class="sc-input" formControlName="message" rows="3"
                              [placeholder]="'auth.apply.messagePlaceholder' | translate"></textarea>
                  </label>

                  @if (applyError()) {
                    <div class="err" role="alert">{{ applyError()! | translate }}</div>
                  }

                  <div class="actions">
                    <button type="submit" scAction tier="primary"
                            [disabled]="applyBusy()">
                      {{ applyBusy() ? ('auth.apply.sending' | translate) : ('auth.apply.send' | translate) }}
                    </button>
                  </div>
                </form>

                <p class="not-member">
                  {{ 'auth.landing.alreadyMember' | translate }}
                  <button type="button" class="linkish" (click)="showSignIn()">{{ 'auth.signIn' | translate }}</button>
                </p>
              }

              <sc-landing-steps class="console-steps" [sent]="applyDone()" />
            }
          </div>
        </section>
      </main>

      <!-- The login page's own footer (B3.4): fan badge, the full disclaimer with the
           RSI link and the trademarks — open and obvious on the public entry page (CIG
           Fankit, Fandom FAQ), not behind a bubble — and the legal links, laid out like
           the signed-in shell's footer (badge left, links right). -->
      <footer class="lg-foot">
        <p class="fan-notice">
          <img class="fan-badge" src="icons/made-by-community.png" [alt]="'footer.badgeAlt' | translate" width="44" height="44" />
          <span>
            {{ 'footer.disclaimer' | translate }}
            <a href="https://robertsspaceindustries.com" target="_blank" rel="noopener noreferrer">{{ 'footer.rsiLink' | translate }}</a>
            <br />{{ 'footer.trademarks' | translate }}
          </span>
        </p>
        <nav class="lg-foot-links" [attr.aria-label]="'footer.legalNav' | translate">
          <a routerLink="/about">{{ 'footer.links.about' | translate }}</a>
          <span aria-hidden="true">·</span>
          <a routerLink="/legal/privacy">{{ 'footer.links.privacy' | translate }}</a>
          <span aria-hidden="true">·</span>
          <a routerLink="/legal/imprint">{{ 'footer.links.imprint' | translate }}</a>
        </nav>
      </footer>
    </div>
  `,
  styles: [`
    :host {
      display: block;
      --lg-console: clamp(380px, 34vw, 520px);
      --lg-expo: cubic-bezier(0.16, 1, 0.3, 1);
    }
    /* One screen by design: the canopy (scene) is full-bleed behind everything, the console
       docks right between header and footer when it is open. min-height (not height), so short
       viewports scroll instead of clipping the content. */
    .lg {
      position: relative;
      isolation: isolate;
      display: grid;
      grid-template-rows: auto minmax(0, 1fr) auto;
      min-height: calc(100vh - var(--sc-imp-banner-h, 0px));
      min-height: calc(100dvh - var(--sc-imp-banner-h, 0px));
      --ls-console: var(--lg-console);
    }
    .lg-scene { z-index: -1; }

    /* ---- Header: the signed-in shell's brand plate, on the canopy ---- */
    /* The header lies over the top of the main row (same grid row), so the console runs from
       the top edge down instead of starting under a header strip; its links sit at the
       console's head. The shade only darkens the canopy part, never the console. */
    .lg-head {
      grid-row: 1;
      grid-column: 1;
      position: relative;
      z-index: 2;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--sc-space-4, 16px);
      padding: var(--sc-space-4, 16px) var(--sc-page-gutter, 24px);
      background: linear-gradient(180deg, color-mix(in srgb, var(--sc-bg-0) 60%, transparent), transparent) no-repeat;
      background-size: 100% 100%;
    }
    :host(.docked) .lg-head { background-size: calc(100% - var(--ls-console)) 100%; }
    .lg-brand { display: inline-flex; align-items: center; gap: 12px; min-width: 0; }
    .lg-nav { display: flex; gap: var(--sc-space-1, 4px); }
    .lg-nav a {
      position: relative;
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      padding: 0 12px;
      border-radius: 8px;
      font: 500 max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor)) / 1 var(--sc-font-display);
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--sc-fg-1);
      text-decoration: none;
      text-shadow: 0 0 8px var(--sc-bg-0), 0 0 2px var(--sc-bg-0);
      transition: color 0.16s ease;
    }
    .lg-nav a:hover { color: var(--sc-fg-0); }
    .lg-nav a:focus-visible, .lg-foot a:focus-visible {
      outline: 1px solid transparent;
      box-shadow: var(--sc-focus-ring);
      border-radius: 3px;
    }

    /* ---- Main: the canopy's content, the console docked right above it ---- */
    .lg-main {
      grid-row: 1 / 3;
      grid-column: 1;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      min-height: 0;
    }
    .lg-canopy {
      grid-area: 1 / 1;
      display: grid;
      grid-template: minmax(0, 1fr) auto / minmax(0, 5fr) minmax(0, 6fr);
      gap: clamp(16px, 3vh, 32px) clamp(24px, 4vw, 64px);
      box-sizing: border-box;
      width: min(100%, 1600px); /* overlay-size: exception — the page's content width at its widest (--sc-page-max), not an overlay */
      margin-inline: auto;
      padding: 88px clamp(24px, 5vw, 72px) clamp(16px, 3vh, 32px);
    }
    .lg-hero {
      align-self: center;
      min-width: 0;
      text-shadow: 0 1px 12px rgba(2, 8, 14, 0.8);
    }
    .lg-windows {
      align-self: center;
      justify-self: center;
      width: clamp(min(100%, 420px), (100vh - 372px) * 1.14, 100%); /* overlay-size: exception — the stage of the three views, not an overlay */
      width: clamp(min(100%, 420px), (100dvh - 372px) * 1.14, 100%); /* overlay-size: exception — the stage of the three views, not an overlay */
    }
    .lg-steps {
      grid-column: 1 / -1;
      padding-top: clamp(12px, 2vh, 20px);
      border-top: 1px solid color-mix(in srgb, var(--sc-accent) 18%, transparent);
      text-shadow: 0 1px 12px rgba(2, 8, 14, 0.8);
    }
    /* The console covers the windows: they step back, the text keeps its column. */
    :host(.docked) .lg-windows { visibility: hidden; opacity: 0; }

    /* The header carries the brand plate; the word mark stays the page heading for assistive tech. */
    .brand { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    h1 { margin: 0; font-size: 1rem; }
    .join {
      margin: 0;
      font: 600 clamp(2rem, 3.6vw, 3.5rem) / 1.08 var(--sc-font-display);
      color: var(--sc-fg-0);
      text-wrap: balance;
    }
    .pitch { margin: 12px 0 0; color: var(--sc-fg-1); font-size: 1rem; line-height: 1.5; max-width: 46ch; text-wrap: pretty; }
    .cta { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: clamp(16px, 2.6vh, 24px); }
    .hero-cta { min-width: 168px; justify-content: center; }
    sc-landing-benefits { margin-top: clamp(20px, 3.4vh, 32px); max-width: 56ch; }

    .lg-panel {
      grid-area: 1 / 1;
      justify-self: end;
      box-sizing: border-box;
      width: var(--lg-console);
      z-index: 1;
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: center;
      min-width: 0;
      /* The top padding clears the header links that sit at the console's head. */
      padding: max(88px, 9vh) clamp(24px, 3vw, 44px) clamp(20px, 4vh, 40px);
      border-left: 1px solid var(--sc-border);
      background: linear-gradient(180deg, color-mix(in srgb, var(--sc-bg-1, #0a1d2b) 88%, transparent), color-mix(in srgb, var(--sc-bg-0) 94%, transparent));
      backdrop-filter: blur(10px);
      box-shadow: -24px 0 60px rgba(0, 0, 0, 0.35);
    }
    .lg-panel[hidden] { display: none; }
    /* The console's left edge: a hairline of accent light (its scan runs once in the intro). */
    .lg-panel::before {
      content: '';
      position: absolute;
      left: -1px;
      top: 0;
      bottom: 0;
      width: 1px;
      background: linear-gradient(180deg, transparent, color-mix(in srgb, var(--sc-accent) 70%, transparent) 50%, transparent);
      opacity: 0.55;
    }
    .lg-panel-body { position: relative; width: 100%; max-width: var(--sc-ov-s); margin-inline: auto; }
    .lg-close { position: absolute; right: 0; top: -8px; }
    .console-steps { margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--sc-border); }
    .lg-panel h2 {
      margin: 0 48px 20px 0;
      font: 600 1.05rem / 1.2 var(--sc-font-display);
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--sc-fg-0);
    }
    .lg-panel h2:focus { outline: none; }
    .apply-hint {
      margin: 0 0 16px;
      color: var(--sc-fg-2);
      font-size: max(var(--sc-fs-ui-min, 13px), 0.82rem, var(--sc-fs-floor));
      line-height: 1.45;
    }
    .notice { margin-bottom: 18px; padding: 10px 14px; border-radius: 4px; font-size: 0.85rem; line-height: 1.45; }
    .notice p { margin: 0; }
    .notice p + .sc-action { margin-top: 12px; }
    .notice.denied { background: rgba(251, 191, 36, 0.1); border: 1px solid var(--sc-warning); color: var(--sc-warning); }
    /* --sc-danger, not --sc-accent-hot: this is an error state shown to the
       affected user, not an elevated-access surface. */
    .notice.ended { background: var(--sc-bg-1); border: 1px solid var(--sc-border); color: var(--sc-fg-1); }
    .notice.suspended { background: rgba(248, 113, 113, 0.1); border: 1px solid var(--sc-danger); color: var(--sc-fg-0); }
    .suspended__title { margin: 0 0 6px; font-weight: 600; color: var(--sc-danger); }
    .suspended__reason { margin: 0 0 6px; overflow-wrap: anywhere; }
    .suspended__body { margin: 0; color: var(--sc-fg-2); }
    .notice.sent { background: rgba(74, 222, 128, 0.1); border: 1px solid var(--sc-success); color: var(--sc-success); }
    .back-btn { width: 100%; justify-content: center; }
    .not-member {
      margin: 20px 0 0;
      text-align: center;
      color: var(--sc-fg-2);
      font-size: max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor));
      line-height: 1.45;
    }
    /* An in-place panel switch is an action, not a navigation — button, styled
       as a link (CLAUDE.md: anchors are for things that take you somewhere). */
    .linkish {
      background: none;
      border: 0;
      padding: 0;
      font: inherit;
      color: var(--sc-accent);
      cursor: pointer;
      text-decoration: underline;
      text-underline-offset: 2px;
    }
    /* Brighten the normal accent rather than shifting to the hot one — the
       login page is the most public surface there is, and the hot accent is
       reserved for admin-only affordances (admin feedback b8b31f24). */
    .linkish:hover { color: color-mix(in srgb, var(--sc-accent) 78%, #fff); }
    label {
      display: block;
      margin-bottom: 14px;
      color: var(--sc-fg-1);
      font-size: max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor));
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    label .sc-input { margin-top: 6px; }
    textarea.sc-input { resize: vertical; min-height: 68px; }
    .actions { display: flex; gap: 12px; margin-top: 18px; flex-wrap: wrap; }
    .actions .sc-action { flex: 1; justify-content: center; }
    /* The link-styled buttons in an action row centre against the primary
       button instead of stretching like one. */
    .actions .linkish {
      flex: 0 0 auto;
      align-self: center;
      font-size: max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor));
      min-height: 44px;
    }
    .actions .linkish.forgot { margin-inline-start: auto; }
    .err {
      margin-top: 12px;
      padding: 10px 14px;
      background: rgba(248, 113, 113, 0.1);
      border: 1px solid var(--sc-danger);
      color: var(--sc-danger);
      border-radius: 4px;
      font-size: 0.85rem;
    }
    .sep {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 22px 0;
      color: var(--sc-fg-2);
      font-size: max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor));
      letter-spacing: 0.1em;
    }
    .sep::before, .sep::after { content: ''; flex: 1; height: 1px; background: var(--sc-border); }
    .oauth-row { display: grid; gap: 10px; }
    .oauth { width: 100%; justify-content: center; gap: 10px; }
    .brand-mark { flex: none; display: block; }

    /* ---- Footer: like the signed-in shell's (badge left, links right) + the full notice ---- */
    .lg-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--sc-space-4, 16px) clamp(16px, 4vw, 48px);
      padding: var(--sc-space-3, 12px) var(--sc-page-gutter, 24px) calc(var(--sc-space-3, 12px) + var(--sc-safe-bottom, 0px));
      border-top: 1px solid color-mix(in srgb, var(--sc-border) 70%, transparent);
      background: color-mix(in srgb, var(--sc-bg-0) 82%, transparent);
      backdrop-filter: blur(8px);
    }
    .fan-notice {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      margin: 0;
      max-width: 110ch;
      font-size: max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor));
      line-height: 1.45;
      color: var(--sc-fg-2);
    }
    /* Fan Kit "Made By The Community" logo: unaltered, no effects (Fan Kit guidelines p.9). */
    .fan-badge { flex: none; }
    .fan-notice a { color: var(--sc-fg-1); text-decoration: underline; text-underline-offset: 2px; }
    .fan-notice a:hover { color: var(--sc-accent); }
    .lg-foot-links { display: flex; flex: none; gap: 8px; font-size: max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .lg-foot-links a { color: var(--sc-fg-2); text-decoration: none; transition: color 0.16s ease; }
    .lg-foot-links a:hover { color: var(--sc-accent); }

    /* ---- Arrival (motion spec B3.2). Resting styles are the final frame. ---- */
    @media (prefers-reduced-motion: no-preference) {
      .lg-head { animation: lg-drop 0.5s ease-out 0.2s both; }
      .lg-foot { animation: lg-lift 0.5s ease-out 1.3s both; }
      .lg-panel { animation: lg-dock 0.65s cubic-bezier(0.2, 0.8, 0.2, 1) 0.95s both; }
      .lg-panel::before { animation: lg-scan 0.7s ease-out 1.1s both; }
      .lg-hero .st { animation: lg-rise 0.52s var(--lg-expo) calc(1150ms + var(--i, 0) * 80ms) both; }
      .lg-steps { animation: lg-rise 0.52s var(--lg-expo) 1.65s both; }
      .lg-windows { transition: opacity 0.35s ease-out, visibility 0s; }
      :host(.docked) .lg-windows { transition: opacity 0.25s ease-out, visibility 0s 0.25s; }
      :host(:not(.switched)) .lg-panel .st { animation: lg-up 0.38s ease-out calc(1100ms + var(--i, 0) * 55ms) both; }
      :host(:not(.switched)) .lg-submit { animation: lg-settle 0.6s ease-out 1.75s; }
      /* Later changes are quick: a panel switch crossfades, the console and the canopy's texts come without the intro's delays. */
      :host(.switched) .lg-panel-body > * { animation: lg-up 0.22s ease-out both; }
      :host(.switched) .lg-panel { animation: lg-dock 0.4s var(--lg-expo) both; }
      :host(.switched) .lg-panel::before { animation: none; }
      :host(.switched) .lg-hero .st { animation: lg-rise 0.3s var(--lg-expo) both; }
      :host(.switched) .lg-steps { animation: lg-rise 0.3s var(--lg-expo) both; }
    }
    @keyframes lg-drop { from { opacity: 0; transform: translateY(-8px); } }
    @keyframes lg-lift { from { opacity: 0; transform: translateY(8px); } }
    @keyframes lg-dock { from { opacity: 0; transform: translateX(32px); filter: blur(6px); } }
    @keyframes lg-scan {
      from { opacity: 1; clip-path: inset(0 0 100% 0); }
      60% { opacity: 1; }
      to { clip-path: inset(0 0 0 0); }
    }
    @keyframes lg-rise { from { opacity: 0; transform: translateY(12px); } }
    @keyframes lg-up { from { opacity: 0; transform: translateY(8px); } }
    @keyframes lg-settle {
      0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--sc-accent) 0%, transparent); }
      45% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--sc-accent) 35%, transparent), 0 0 24px color-mix(in srgb, var(--sc-accent) 45%, transparent); }
      100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--sc-accent) 0%, transparent); }
    }

    /* Stacked (tablet portrait, phones): the canopy is a band on top with the ship in front of the
       planet. Below it the invitation with its button, the benefits, the steps and the two other
       views. An open console takes the place of all that. */
    @media (max-width: 860px) {
      .lg { --ls-console: 0px; grid-template-rows: auto auto minmax(0, 1fr) auto; --lg-side: var(--sc-page-gutter, 16px); 
        background: linear-gradient(180deg, #02060a 480px, var(--sc-bg-0) 1800px); /* color-literal-ok: the scene's own black, so the band runs on without an edge */ }
      .lg-scene { bottom: auto; height: calc(clamp(150px, 27dvh, 280px) + 96px); }
      .lg-main { grid-row: 2 / 4; display: flex; flex-direction: column; }
      .lg-canopy { display: contents; }
      .lg-windows { --lw-ship-order: 0; --lw-view-order: 4; }
      .lg-hero { order: 1; align-self: stretch; padding: 0 var(--lg-side) 24px; }
      .lg-panel { order: 2; justify-self: stretch; width: auto; }
      .lg-steps { order: 3; margin: 0 var(--lg-side); padding: 24px 0 32px; }
      .join { font-size: clamp(1.9rem, 9vw, 2.6rem); }
      .pitch { max-width: none; }
      .cta .sc-action { flex: 1 1 140px; justify-content: center; }
      .lg-panel { padding-top: clamp(20px, 4vh, 40px); border-left: 0; border-top: 1px solid var(--sc-border); box-shadow: 0 -18px 40px rgba(0, 0, 0, 0.35); justify-content: flex-start; }
      .lg-panel::before { display: none; }
      :host(.docked) .lg-scene { height: calc(clamp(96px, 20dvh, 180px) + 72px); }
      :host(.docked) .lg-windows, :host(.docked) .pitch, :host(.docked) sc-landing-benefits { display: none; }
      :host(.docked) .lg-hero { display: grid; align-content: end; justify-items: start; min-height: clamp(80px, 16dvh, 140px); padding-bottom: 16px; }
      .lg-close { right: -12px; top: -16px; }
      .lg-foot { flex-direction: column; align-items: stretch; }
      .lg-foot-links { justify-content: center; align-items: center; }
      .lg-nav a { color: var(--sc-fg-0); }
    }
    /* Tablets: the two other views side by side. */
    @media (min-width: 620px) and (max-width: 860px) {
      .lg-main { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; }
      .lg-hero, .lg-steps, .lg-panel { grid-area: auto / 1 / auto / -1; }
      .cta .sc-action { flex: 0 1 200px; }
    }
    @media (max-width: 860px) and (prefers-reduced-motion: no-preference) {
      .lg-panel, :host(.switched) .lg-panel { animation-name: lg-panel-up; }
    }
    @keyframes lg-panel-up { from { opacity: 0; transform: translateY(24px); filter: blur(6px); } }
  `],
})
export class LoginComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly analytics = inject(AnalyticsService);
  private readonly accessRequests = inject(AccessRequestService);
  private readonly imp = inject(ImpersonationService);
  private readonly account = inject(AccountStatusService);
  private readonly visit = inject(LandingVisitService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** The three benefits of this visit (landing/landing-benefits.ts). */
  protected readonly benefits = this.visit.next();

  /**
   * True while previewing as the signed-out visitor (defect B). Only `'anon'`
   * matters here — it is the sole preview value that shadows
   * `auth.isAuthenticated()` (see auth.service.ts's `session`/`user`
   * projections); a `'viewer'`/`'collaborator'` preview never blocks a real
   * sign-in. Deliberately NOT auto-exited on load — a visitor preview
   * rendering `/login` exactly as a real visitor sees it is the entire point
   * of the feature. Only the sign-in attempt itself is refused; the way out is
   * the impersonation banner on top (no second exit inside the form, batch #6).
   */
  readonly previewLocked = computed(() => this.imp.viewAs() === 'anon');

  readonly busy = signal(false);
  /** i18n key, never raw text. */
  /**
   * What the OAuth return carried (snapshotted in main.ts before supabase-js
   * cleans the URL). Consumed once, so a reload shows nothing. Only the
   * classification is used — the raw error_description is never rendered.
   */
  readonly returnError = signal<AuthReturnError>(consumeAuthReturnError());
  readonly errorMsg = signal<string | null>(
    this.returnError() === 'other' ? authErrorKey(null, 'oauth return') : null,
  );
  /** Set when the approvedGuard bounced an un-invited account back here. */
  readonly denied = signal(this.route.snapshot.queryParamMap.get('denied') === 'invite');

  /** The session ended without a sign-out on this page (another tab, revoked, expired): say why the login is here. */
  readonly sessionEnded = this.route.snapshot.queryParamMap.get('ended') === '1';

  /**
   * Set when the approvedGuard dropped a SUSPENDED session back here
   * (`?denied=suspended`, feedback cf0ddf7d phase 2). The query param is only
   * the trigger — the reason itself is never put in the URL; it is read from
   * the in-memory notice the guard left behind, which is why it disappears on
   * a reload and the generic wording below carries the rest.
   */
  private readonly deniedSuspended =
    this.route.snapshot.queryParamMap.get('denied') === 'suspended';
  readonly suspended = computed(
    () =>
      this.deniedSuspended ||
      // Not only the query param: the eject can come from the shell's
      // AccountNoticeComponent (a suspension that lands mid-session), whose
      // imperative navigation can lose a race with the guard's own UrlTree
      // and drop the param. The in-memory notice is the more reliable
      // signal, and it is set on every eject path.
      this.account.suspensionNotice() !== null,
  );
  readonly suspensionReason = computed(() => this.account.suspensionNotice()?.reason ?? null);
  readonly suspendedUntil = computed(() => this.account.suspensionNotice()?.until ?? null);

  /** What the console shows. Somebody bounced back (`?denied=…`) retries with the right account first. */
  readonly panel = signal<Panel>('signIn');
  /** The reader switched the panel once: from then on a switch is a quick crossfade, never the intro stagger again. */
  readonly switched = signal(false);

  /** The console is open. Closed, the page is the canopy with its windows. */
  readonly docked = signal(this.startsDocked());
  /** The windows are built with the first look at the canopy, so a plain sign-in never loads their pictures. */
  protected readonly canopySeen = signal(!this.docked());

  readonly applyBusy = signal(false);
  readonly applyDone = signal(false);
  /** i18n key, never raw text. */
  readonly applyError = signal<string | null>(null);

  readonly resetBusy = signal(false);
  readonly resetDone = signal(false);
  /** i18n key, never raw text. */
  readonly resetError = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    // Sign-in only needs *a* password: the length rule belongs to setting one.
    // A minLength here locked out every account whose password Supabase had
    // accepted with fewer characters (its own minimum is 6) — and the signed-in
    // mobile gate with it, whose submit stayed disabled.
    password: ['', [Validators.required]],
  });

  readonly applyForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    handle: [''],
    message: [''],
  });

  readonly resetForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
  });

  constructor() {
    if (this.returnError() !== null) this.stripErrorParams();
    // A suspension can also arrive while the page is already open (AccountNoticeComponent).
    effect(() => {
      if (this.suspended()) untracked(() => this.docked.set(true));
    });
  }

  /**
   * Who already has an account gets the console at once: bounced, suspended, signed out by the server,
   * back from a provider, sent by an app or by the set-password page (`?panel=signin`), or signed in on
   * this browser before. A `redirect` alone says nothing, every guarded address carries one. The
   * signed-out preview shows what a newcomer sees.
   */
  private startsDocked(): boolean {
    const query = this.route.snapshot.queryParamMap;
    return (
      query.has('denied') || this.sessionEnded || this.suspended() || this.returnError() !== null ||
      query.get('panel') === 'signin' || APP_CONNECT.test(query.get('redirect') ?? '') ||
      (this.visit.isMember() && !this.previewLocked())
    );
  }

  /** Drop `error*` params from query and hash, keep the rest of the URL. */
  private stripErrorParams(): void {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const clean = (raw: string): string => {
      const p = new URLSearchParams(raw);
      for (const k of ['error', 'error_code', 'error_description']) p.delete(k);
      return p.toString();
    };
    const search = clean(url.search.replace(/^\?/, ''));
    // A plain anchor ("#section") is no parameter list: leave it as it is.
    const rawHash = url.hash.replace(/^#/, '');
    const hash = /(^|&)error(_code|_description)?=/.test(rawHash) ? clean(rawHash) : rawHash;
    const next = url.pathname + (search ? `?${search}` : '') + (hash ? `#${hash}` : '');
    if (next !== url.pathname + url.search + url.hash) window.history.replaceState(window.history.state, '', next);
  }

  /** The pressed button goes away with its panel; without a new place the focus would fall back to the page's top. */
  private focusHeading(): void {
    afterNextRender(() => {
      const at = document.activeElement;
      if (!at || at === document.body) this.host.nativeElement.querySelector<HTMLElement>('.lg-panel h2')?.focus();
    }, { injector: this.injector });
  }

  private open(panel: Panel): void {
    this.switched.set(true);
    this.panel.set(panel);
    this.docked.set(true);
    this.focusHeading();
  }

  /** Back to the canopy. The focus goes to the button that leads on from there. */
  undock(): void {
    if (!this.docked()) return;
    this.switched.set(true);
    this.canopySeen.set(true);
    this.docked.set(false);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('.hero-cta')?.focus(), { injector: this.injector });
  }

  showApply(): void {
    this.open('apply');
    this.applyError.set(null);
    // Carry over whatever they already typed in the sign-in form.
    const typed = this.form.getRawValue().email;
    if (typed && !this.applyForm.getRawValue().email) {
      this.applyForm.patchValue({ email: typed });
    }
  }

  showSignIn(): void {
    this.open('signIn');
  }

  showReset(): void {
    this.open('reset');
    this.resetError.set(null);
    const typed = this.form.getRawValue().email;
    if (typed && !this.resetForm.getRawValue().email) {
      this.resetForm.patchValue({ email: typed });
    }
  }

  /**
   * Mail a password link. The confirmation is the SAME whether or not the
   * address has an account — Supabase answers identically on purpose, and
   * echoing "no such user" here would turn the login card into a membership
   * oracle (same rule as the apply form's duplicate handling).
   */
  async onReset() {
    if (this.resetForm.invalid) return;
    this.resetBusy.set(true);
    this.resetError.set(null);
    try {
      const { error } = await this.auth.sendPasswordReset(this.resetForm.getRawValue().email);
      const failed = resetErrorKey(error, 'reset');
      if (failed) {
        this.resetError.set(failed);
        return;
      }
      this.resetDone.set(true);
      this.focusHeading();
    } catch (err) {
      this.resetError.set(authErrorKey(err, 'reset'));
    } finally {
      this.resetBusy.set(false);
    }
  }

  /**
   * Read the `?redirect=…` query param the auth guard set when bouncing
   * an unauthenticated user. Delegates the open-redirect check to the
   * shared `safeRedirectTarget()` util — `publicOnlyGuard` reuses the exact
   * same check for the "exit an impersonation preview" flow (Defect B).
   */
  private safeRedirectTarget(): string {
    return safeRedirectTarget(this.route.snapshot.queryParamMap.get('redirect'));
  }

  async onSubmit() {
    // The button stays enabled while the form is empty: a disabled button never says why, and
    // a browser autofill only hands its values to the page on the first user gesture — the
    // click on a disabled button never came. An incomplete form says what is missing instead.
    if (this.form.invalid) {
      const email = this.form.controls.email;
      this.errorMsg.set(email.value.trim() && email.invalid ? 'auth.errors.emailInvalid' : 'auth.errors.missingFields');
      return;
    }
    if (this.previewLocked()) {
      // Defect B: signInWithPassword would succeed against the real client,
      // but navigateByUrl would still be bounced by authGuard back to /login
      // (viewAs() === 'anon' shadows isAuthenticated()) — a silent loop with
      // no feedback. Refuse before attempting it at all.
      this.errorMsg.set('auth.previewLocked.body');
      return;
    }
    this.busy.set(true);
    this.errorMsg.set(null);
    this.analytics.track('auth:provider_select', { provider: 'email' });
    const { email, password } = this.form.getRawValue();
    try {
      const { error } = await this.auth.signInWithPassword(email, password);
      if (error) {
        this.errorMsg.set(authErrorKey(error, 'sign-in'));
      } else {
        this.analytics.track('auth:user_sign_in', { provider: 'email' });
        this.visit.rememberMember();
        // navigateByUrl handles path + query string in one call
        // (router.navigate(['/path?q=1']) treats the whole thing as a single segment).
        await this.router.navigateByUrl(this.safeRedirectTarget());
      }
    } catch (err) {
      this.errorMsg.set(authErrorKey(err, 'sign-in'));
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * File an invite application. A duplicate is reported as success on
   * purpose — see `AccessRequestService`: confirming that an application for
   * a given address already exists would make the form an oracle.
   */
  async onApply() {
    // Like the sign-in button: never greyed out without a word, the click says what is missing.
    if (this.applyForm.invalid) {
      this.applyError.set(this.applyForm.controls.email.value.trim() ? 'auth.errors.emailInvalid' : 'auth.apply.emailMissing');
      this.host.nativeElement.querySelector<HTMLInputElement>('.lg-panel input[type="email"]')?.focus();
      return;
    }
    this.applyBusy.set(true);
    this.applyError.set(null);
    const { email, handle, message } = this.applyForm.getRawValue();
    const result = await this.accessRequests.submit({ email, handle, message });
    this.applyBusy.set(false);

    if (result.kind === 'ok' || result.kind === 'duplicate') {
      this.applyDone.set(true);
      this.focusHeading();
      const perk = (lane: BenefitLane): string => this.benefits.find((b) => b.lane === lane)?.id ?? '';
      this.analytics.track('auth:access_request', {
        duplicate: result.kind === 'duplicate',
        perk_pulse: perk('pulse'), perk_ships: perk('ships'), perk_life: perk('life'),
      });
      return;
    }
    this.applyError.set(
      result.kind === 'rate-limited' ? 'auth.apply.rateLimited' : toErrorKey('auth', 'apply', result.error),
    );
  }

  signInWithGoogle() {
    return this.signInWithOAuthProvider('google');
  }

  signInWithDiscord() {
    return this.signInWithOAuthProvider('discord');
  }

  private async signInWithOAuthProvider(provider: 'google' | 'discord') {
    this.analytics.track('auth:provider_select', { provider });
    if (this.previewLocked()) {
      // Same reasoning as onSubmit(): sc.viewAs is sessionStorage, so it
      // survives the OAuth round trip and would loop back to /login too.
      this.errorMsg.set('auth.previewLocked.body');
      return;
    }
    this.busy.set(true);
    this.errorMsg.set(null);
    // The provider only accepts a bare path; oauth-return.ts brings the query back on the way in.
    const target = stashRedirectQuery(this.safeRedirectTarget());
    const { error } = provider === 'discord'
      ? await this.auth.signInWithDiscord(target)
      : await this.auth.signInWithGoogle(target);
    if (error) {
      this.errorMsg.set(authErrorKey(error, `${provider} sign-in`));
      this.busy.set(false);
    } else {
      this.analytics.track('auth:user_sign_in', { provider });
      this.visit.rememberMember();
    }
  }
}
