import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { useAutoRefresh } from '../core/auto-refresh';
import { AuthService } from '../auth/auth.service';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import { FriendsComponent } from './friends.component';
import { FriendsService } from './friends.service';
import { SocialCompareComponent } from './social-compare.component';
import { SocialEinsatzComponent } from './social-einsatz.component';
import { SocialGroupsComponent } from './social-groups.component';
import { SocialTeamsComponent } from './social-teams.component';
import { SocialInviteBoxComponent } from './social-invite-box.component';
import { SocialVisibilityDialogComponent } from './social-visibility-dialog.component';
import { SocialService } from './social.service';
import { DEFAULT_ON_FACETS } from './social.types';
import { ScActionDirective } from '../shared/action/sc-action.directive';

export const SOCIAL_NOTICE_KEY = 'sc.social.visibility-notice.dismissed';

/**
 * The Social page (`/social`, opened from the profile-icon menu; `/friends`
 * redirects here). Requests, friends with an online dot, the invite box,
 * groups, comparison, and the popup that decides what friends see.
 */
@Component({
  selector: 'sc-social',
  standalone: true,
  imports: [
    ScActionDirective,
    TranslatePipe,
    PageHeaderComponent,
    FriendsComponent,
    SocialInviteBoxComponent,
    SocialGroupsComponent,
    SocialTeamsComponent,
    SocialCompareComponent,
    SocialEinsatzComponent,
    SocialVisibilityDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <sc-page-header
        [title]="'social.page.title' | translate"
        [subtitle]="'social.page.subtitle' | translate">
        <button phActions type="button" scAction tier="secondary" (click)="openVisibility()">
          {{ 'social.page.visibilityButton' | translate }}
        </button>
      </sc-page-header>

      @if (showNotice()) {
        <div class="notice" role="note">
          <p>{{ 'social.notice.text' | translate }}</p>
          <div class="notice-actions">
            <button type="button" scAction tier="secondary" (click)="openVisibility()">
              {{ 'social.notice.open' | translate }}
            </button>
            <button type="button" scAction tier="secondary" (click)="dismissNotice()">
              {{ 'social.notice.dismiss' | translate }}
            </button>
          </div>
        </div>
      }

      <!-- Built anew for another account: every section loads its own data and
           keeps picks and half-typed text, neither may outlive the account. -->
      @for (account of [userId()]; track account) {
        <sc-friends (inviteRequested)="invite()?.reveal()" />
        <sc-social-invite-box />
        <sc-social-groups />
        <sc-social-teams />
        <sc-social-einsatz />
        <sc-social-compare />

        @if (visibilityOpen()) {
          <sc-social-visibility-dialog (closed)="visibilityOpen.set(false)" />
        }
      }
    </section>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 20px; }
    .notice {
      padding: 14px 16px; border-radius: 8px; border: 1px solid var(--sc-accent); background: rgba(0, 212, 255, 0.07);
    }
    .notice p { margin: 0 0 10px; color: var(--sc-fg-1); }
    .notice-actions { display: flex; gap: 10px; flex-wrap: wrap; }
  `],
})
export class SocialComponent {
  private readonly auth = inject(AuthService);
  private readonly social = inject(SocialService);
  private readonly friends = inject(FriendsService);

  protected readonly userId = computed(() => this.auth.user()?.id ?? null);

  readonly invite = viewChild(SocialInviteBoxComponent);
  readonly visibilityOpen = signal(false);
  private readonly dismissed = signal(readDismissed());

  /**
   * One-time notice for an account that never changed what friends see: the
   * four facets that start on are on, and no friend has an exception for them.
   * `play` starts off and is not what the notice is about. Loaded state decides, so a failed load
   * shows nothing rather than a wrong promise.
   */
  readonly showNotice = computed(() => {
    const v = this.social.visibility();
    if (!v || this.dismissed()) return false;
    return DEFAULT_ON_FACETS.every((f) => v.general[f] && v.overrides.every((o) => o[f] === null));
  });

  constructor() {
    effect(() => {
      this.userId();
      untracked(() => {
        this.visibilityOpen.set(false);
        void this.social.loadVisibility();
        void this.social.loadOnline();
      });
    });

    // Somebody became or stopped being a friend, here or from their side: what the
    // sections below read from the friendship is out of date with it.
    let known: string | null = null;
    effect(() => {
      const ids = this.friends.loaded() ? this.friends.graph().friends.map((f) => f.user_id).sort().join() : null;
      const changed = ids !== null && known !== null && ids !== known;
      known = ids;
      if (changed) untracked(() => this.reloadShared());
    });

    // "Online" means seen within five minutes; a dot from when the page was opened would claim more.
    useAutoRefresh(() => {
      void this.social.loadOnline();
      void this.friends.refresh();
    }, { intervalMs: 60_000 });
  }

  private reloadShared(): void {
    void this.social.loadCompare();
    void this.social.loadGroups();
    void this.social.loadOnline();
    void this.social.loadSharedEinsaetze();
  }

  openVisibility(): void {
    this.visibilityOpen.set(true);
  }

  dismissNotice(): void {
    this.dismissed.set(true);
    try {
      localStorage.setItem(SOCIAL_NOTICE_KEY, '1');
    } catch {
      // Storage blocked: the notice returns on the next visit, which is harmless.
    }
  }
}

function readDismissed(): boolean {
  try {
    return localStorage.getItem(SOCIAL_NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}
