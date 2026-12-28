import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * /legal/privacy — public privacy policy.
 *
 * A login-capable site without a reachable privacy policy is a strong
 * phishing-heuristic trigger for URL-reputation scanners (and a GDPR gap).
 * Content is honest and minimal: what is processed, where it lives
 * (Supabase eu-central-1, Vercel hosting), what never happens (ads,
 * tracking, resale). Operator details live on /legal/imprint.
 *
 * Every claim here is derived from the code, so this page has to be
 * re-checked whenever auth or storage changes. The current mapping:
 *  - sign-in methods → `AuthService` (password + Google and Discord OAuth, nothing else),
 *  - account fields → `profiles` (00001 / invite-only / username+lang /
 *    flagship migrations) plus Supabase's own `auth.users` record,
 *  - browser storage → `SupabaseClientProvider` (`storageKey: 'sc.auth'`)
 *    and `ConsentService`'s three categories,
 *  - third parties → the `Content-Security-Policy` in `vercel.json`,
 *  - desktop sync → `hq_live_state` (docs/contracts/hq-live.md) and the `game-telemetry-recordings` bucket,
 *  - duel with a friend → `friend_duel()` over `hq_live_events`, its daily values in `social_duel_daily`, the `play` facet of `social_visibility`,
 *  - access requests → `access_requests.caller`, emptied by the cron job `access-requests-forget-caller` (20261228140500),
 *  - deletion → `supabase/functions/delete-user` (admin-gated today).
 */
@Component({
  selector: 'sc-privacy',
  standalone: true,
  imports: [TranslatePipe, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page sc-card-page">
      <sc-page-header [title]="'legal.privacy.title' | translate" [subtitle]="'legal.privacy.updated' | translate" />

      <div class="sc-card summary wide">
        <h2>{{ 'legal.privacy.summary.title' | translate }}</h2>
        <ul class="list">
          @for (item of ['noAds', 'signIn', 'noTracking', 'minimal', 'euHosting']; track item) {
            <li>{{ 'legal.privacy.summary.' + item | translate }}</li>
          }
        </ul>
      </div>

      <div class="sc-card">
        <h2>{{ 'legal.privacy.hosting.title' | translate }}</h2>
        <p>{{ 'legal.privacy.hosting.p1' | translate }}</p>
        <p>{{ 'legal.privacy.hosting.p2' | translate }}</p>
      </div>

      <div class="sc-card">
        <h2>{{ 'legal.privacy.account.title' | translate }}</h2>
        <p>{{ 'legal.privacy.account.p1' | translate }}</p>
        <p>{{ 'legal.privacy.account.p2' | translate }}</p>
        <p>{{ 'legal.privacy.account.p3' | translate }}</p>
        <p>{{ 'legal.privacy.account.p4' | translate }}</p>
        <p>{{ 'legal.privacy.account.p5' | translate }}</p>
        <p>{{ 'legal.privacy.account.p6' | translate }}</p>
        <p>{{ 'legal.privacy.account.p7' | translate }}</p>
      </div>

      <div class="sc-card">
        <h2>{{ 'legal.privacy.social.title' | translate }}</h2>
        <p>{{ 'legal.privacy.social.p1' | translate }}</p>
        <p>{{ 'legal.privacy.social.p2' | translate }}</p>
        <p>{{ 'legal.privacy.social.p3' | translate }}</p>
        <p>{{ 'legal.privacy.social.p4' | translate }}</p>
        <p>{{ 'legal.privacy.social.p5' | translate }}</p>
      </div>

      <div class="sc-card">
        <h2>{{ 'legal.privacy.google.title' | translate }}</h2>
        <p>{{ 'legal.privacy.google.p1' | translate }}</p>
        <p>{{ 'legal.privacy.google.p2' | translate }}</p>
        <p>{{ 'legal.privacy.google.p3' | translate }}</p>
        <ul class="link-list">
          <li>
            <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">
              {{ 'legal.privacy.google.policyLink' | translate }}
            </a>
          </li>
        </ul>
        <p>{{ 'legal.privacy.google.p4' | translate }}</p>
      </div>

      <div class="sc-card">
        <h2>{{ 'legal.privacy.discord.title' | translate }}</h2>
        <p>{{ 'legal.privacy.discord.p1' | translate }}</p>
        <p>{{ 'legal.privacy.discord.p2' | translate }}</p>
        <p>{{ 'legal.privacy.discord.p3' | translate }}</p>
        <ul class="link-list">
          <li>
            <a href="https://discord.com/privacy" target="_blank" rel="noopener noreferrer">
              {{ 'legal.privacy.discord.policyLink' | translate }}
            </a>
          </li>
        </ul>
        <p>{{ 'legal.privacy.discord.p4' | translate }}</p>
      </div>

      <div class="sc-card">
        <h2>{{ 'legal.privacy.local.title' | translate }}</h2>
        <p>{{ 'legal.privacy.local.p1' | translate }}</p>
        <ul class="list">
          @for (key of ['session', 'lang', 'consent', 'composer', 'verseBeta', 'preferences', 'statistics'];
                track key) {
            <li>{{ 'legal.privacy.local.keys.' + key | translate }}</li>
          }
        </ul>
        <p>{{ 'legal.privacy.local.p2' | translate }}</p>
        <p>{{ 'legal.privacy.local.p3' | translate }}</p>
        <p>{{ 'legal.privacy.local.p4' | translate }}</p>
      </div>

      <div class="sc-card">
        <h2>{{ 'legal.privacy.thirdParty.title' | translate }}</h2>
        <p>{{ 'legal.privacy.thirdParty.p1' | translate }}</p>
        <ul class="list">
          @for (item of ['supabase', 'vercel', 'google', 'discord', 'posthog', 'posthogServer', 'fonts', 'rsiMedia', 'gameApis'];
                track item) {
            <li>{{ 'legal.privacy.thirdParty.' + item | translate }}</li>
          }
        </ul>
      </div>

      <div class="sc-card">
        <h2>{{ 'legal.privacy.rights.title' | translate }}</h2>
        <p>{{ 'legal.privacy.rights.p1' | translate }}</p>
        <p>{{ 'legal.privacy.rights.p2' | translate }}</p>
        <p>{{ 'legal.privacy.rights.p3' | translate }}</p>
      </div>
    </section>
  `,
  styles: [`
    /* Layout: the shared .sc-card-page (styles.scss) — full page frame, the
       sections paired in two columns, the summary across both. */
    h2 {
      margin: 0 0 10px;
      font-size: 1rem;
      font-family: var(--sc-font-display);
      letter-spacing: 0.04em;
    }
    p { line-height: 1.55; margin: 0 0 10px; }
    p:last-child { margin-bottom: 0; }
    .summary { border-color: var(--sc-accent); }
    .list { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; }
    .list li { line-height: 1.5; }
    .link-list {
      margin: 0 0 10px;
      padding-left: 20px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .link-list a { color: var(--sc-accent); }
    @media (pointer: coarse) {
      .link-list a { display: flex; align-items: center; min-height: var(--sc-tap-min); }
    }
  `],
})
export class PrivacyComponent {}
