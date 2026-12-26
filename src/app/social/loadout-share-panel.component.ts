import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScDatePipe } from '../core/locale/sc-date.pipe';
import { ScSelectComponent, ScSelectOption } from '../shared/sc-select.component';
import { FriendsService } from './friends.service';
import { edgeLabel } from './friends.types';
import { LoadoutShareService } from './loadout-share.service';
import { SocialService } from './social.service';
import { friendPath } from './social.types';
import { LoadoutShareRow, isLinkShare, shareLinkFor } from './loadout-share.types';
import { ScActionDirective } from '../shared/action/sc-action.directive';

/**
 * "Share this loadout" — friends and/or a public link (feedback cf0ddf7d
 * phase 2). Drops into any page that owns a role loadout; the editor is the
 * first host.
 *
 * The two share shapes are shown as two separate blocks because they are two
 * different decisions with two different blast radii: a friend share is
 * revocable by un-friending and never leaves the app, a link is readable by
 * anybody who ever sees the URL, signed out included. Collapsing them into
 * one list would hide that difference behind a row of similar-looking chips.
 */
@Component({
  selector: 'sc-loadout-share-panel',
  standalone: true,
  imports: [ScActionDirective, TranslatePipe, ScDatePipe, ScSelectComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sc-card share-card">
      <h2>{{ 'share.title' | translate }}</h2>
      <p class="hint">{{ 'share.hint' | translate }}</p>

      @if (shares.error(); as key) {
        <p class="flash error" role="alert">{{ key | translate }}</p>
      }
      @if (groupError(); as key) {
        <p class="flash error" role="alert">{{ key | translate }}</p>
      }
      @if (loadError(); as key) {
        <div class="flash error load-error" role="alert">
          <span>{{ key | translate }}</span>
          <button type="button" scAction tier="secondary" [busy]="loading()" (click)="loadAll()">{{ 'errors.retry' | translate }}</button>
        </div>
      }
      @if (flash(); as key) {
        <p class="flash success" role="status">{{ key | translate }}</p>
      }

      <!-- Friends -->
      <section class="block">
        <h3>{{ 'share.friends.title' | translate }}</h3>

        @if (loading()) {
          <p class="empty-inline">{{ 'share.loading' | translate }}</p>
        } @else if (friendShares().length === 0) {
          @if (!sharesError()) {
            <p class="empty-inline">{{ 'share.friends.empty' | translate }}</p>
          }
        } @else {
          <ul class="share-list">
            @for (s of friendShares(); track s.id) {
              <li class="share-row">
                <span class="share-main">
                  @if (s.shared_with) {
                    <!-- Every friend name leads to that friend's page (C13/C19). -->
                    <a class="share-name" [routerLink]="pathOf(s)">{{ friendLabel(s) }}</a>
                  } @else {
                    <span class="share-name">{{ friendLabel(s) }}</span>
                  }
                  <span class="share-meta">{{ s.created_at | scDate }}</span>
                </span>
                <button
                  type="button"
                  scAction tier="secondary"
                  [disabled]="shares.busy()"
                  (click)="revoke(s.id)">
                  {{ 'share.revoke' | translate }}
                </button>
              </li>
            }
          </ul>
        }

        @if (shareableFriends().length > 0) {
          <div class="pick-row">
            <sc-select
              class="friend-select"
              [options]="friendOptions()"
              [value]="pickedFriend() || null"
              placeholderKey="share.friends.pick"
              [ariaLabel]="'share.friends.pick' | translate"
              (valueChange)="pickedFriend.set($event ?? '')"
            />
            <button
              type="button"
              scAction tier="primary"
              [disabled]="shares.busy() || !pickedFriend()"
              (click)="shareWithFriend()">
              {{ 'share.friends.share' | translate }}
            </button>
          </div>
        } @else if (loading() || loadError()) {
          <!-- who could still get it is not known -->
        } @else if (friends.friendCount() === 0) {
          <p class="empty-inline">
            {{ 'share.friends.noFriends' | translate }}
            <a class="inline-link" routerLink="/social">{{ 'share.friends.toSocial' | translate }}</a>
          </p>
        } @else {
          <p class="empty-inline">{{ 'share.friends.allShared' | translate }}</p>
        }

        @if (social.groups().length > 0) {
          <!-- Owner-private groups as a recipient picker (R2). It fans out to
               the members of today; the hint says so (D5). -->
          <div class="pick-row">
            <sc-select
              class="friend-select"
              [options]="groupOptions()"
              [value]="pickedGroup() || null"
              placeholderKey="share.groups.pick"
              [ariaLabel]="'share.groups.pick' | translate"
              (valueChange)="pickedGroup.set($event ?? '')"
            />
            <button
              type="button"
              scAction tier="secondary"
              [disabled]="shares.busy() || groupBusy() || !pickedGroup()"
              (click)="shareWithGroup()">
              {{ 'share.groups.share' | translate }}
            </button>
          </div>
          <p class="hint small">{{ 'share.groups.hint' | translate }}</p>
        }
      </section>

      <!-- Public link -->
      <section class="block">
        <h3>{{ 'share.link.title' | translate }}</h3>
        <p class="hint small">{{ 'share.link.warning' | translate }}</p>

        @if (linkShare(); as l) {
          <div class="link-row">
            <input
              class="text-input"
              type="text"
              readonly
              [value]="linkUrl()"
              [attr.aria-label]="'share.link.url' | translate"
              (focus)="selectAll($event)" />
            <button type="button" scAction tier="secondary" (click)="copy()">
              {{ (copied() ? 'share.link.copied' : 'share.link.copy') | translate }}
            </button>
            <!-- A real anchor: middle click and "open in new tab" are browser
                 features that only work on one. -->
            <a scAction tier="secondary" [href]="linkUrl()" target="_blank" rel="noopener noreferrer">
              {{ 'share.link.open' | translate }}
            </a>
            <button
              type="button"
              scAction tier="secondary" tone="danger"
              [disabled]="shares.busy()"
              (click)="revoke(l.id)">
              {{ 'share.link.revoke' | translate }}
            </button>
          </div>
          <p class="share-meta">{{ 'share.link.since' | translate: { date: (l.created_at | scDate) } }}</p>
        } @else if (!loading() && !sharesError()) {
          <button
            type="button"
            scAction tier="secondary"
            [disabled]="shares.busy()"
            (click)="createLink()">
            {{ 'share.link.create' | translate }}
          </button>
        }
      </section>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .share-card h2 { margin: 0 0 6px; font-size: 1rem; }
    .share-card h3 {
      margin: 0 0 6px;
      font-size: max(0.78rem, var(--sc-fs-floor));
      font-family: var(--sc-font-display);
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--sc-fg-2);
    }
    .hint { color: var(--sc-fg-2); margin: 0 0 4px; font-size: 0.86rem; }
    .hint.small { font-size: max(0.74rem, var(--sc-fs-floor)); }
    .block { margin-top: 18px; }
    .block:first-of-type { margin-top: 14px; }
    .empty-inline { color: var(--sc-fg-2); font-style: italic; margin: 8px 0 0; font-size: 0.86rem; }
    .flash {
      margin: 10px 0 0;
      padding: 8px 12px;
      border-radius: 4px;
      font-size: 0.85rem;
    }
    .flash.error { background: rgba(248, 113, 113, 0.1); border: 1px solid var(--sc-danger); color: var(--sc-danger); }
    .load-error { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .flash.success { background: rgba(74, 222, 128, 0.1); border: 1px solid var(--sc-success); color: var(--sc-success); }

    .share-list { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; }
    .share-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      padding: 8px 0;
      border-bottom: 1px solid var(--sc-border);
    }
    .share-row:last-child { border-bottom: 0; }
    .share-main { display: flex; flex-direction: column; gap: 2px; flex: 1 1 160px; min-width: 0; }
    .share-name { overflow-wrap: anywhere; }
    a.share-name, .inline-link { color: var(--sc-accent); text-decoration: none; }
    a.share-name:hover, .inline-link:hover { text-decoration: underline; }
    .share-meta { color: var(--sc-fg-2); font-size: max(0.74rem, var(--sc-fs-floor)); margin: 6px 0 0; }

    .pick-row, .link-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 12px; }
    .text-input {
      padding: 8px 10px;
      background: var(--sc-bg-0);
      color: var(--sc-fg-0);
      border: 1px solid var(--sc-border);
      border-radius: 8px;
      font: inherit;
      font-size: max(0.84rem, var(--sc-fs-input));
    }
    .text-input { flex: 1 1 260px; min-width: 0; }
    .sc-select { flex: 1 1 180px; min-width: 0; }
    .text-input:focus { outline: none; border-color: var(--sc-accent); }

    @media (pointer: coarse) {
      .text-input { min-height: 48px; }
    }
    @media (max-width: 560px) {
      .pick-row, .link-row { flex-direction: column; align-items: stretch; }
      /* The rows turn into COLUMNS here, and flex-basis follows the main
         axis — so the "flex: 1 1 260px" above would become a 260px-TALL
         input. Reset the basis before it becomes a height. */
      .link-row .text-input, .pick-row .sc-select { flex: 0 0 auto; width: 100%; }
      .pick-row .sc-action, .link-row .sc-action { width: 100%; justify-content: center; }
      .share-row .sc-action { width: 100%; justify-content: center; }
    }
  `],
})
export class LoadoutSharePanelComponent implements OnInit {
  /** The role loadout being shared. Owner-only — the RPCs enforce that. */
  readonly loadoutId = input.required<string>();

  readonly shares = inject(LoadoutShareService);
  readonly friends = inject(FriendsService);
  readonly social = inject(SocialService);

  private readonly rows = signal<LoadoutShareRow[]>([]);
  readonly loading = signal(true);
  readonly flash = signal<string | null>(null);
  readonly copied = signal(false);
  readonly pickedFriend = signal('');
  readonly pickedGroup = signal('');
  readonly groupBusy = signal(false);
  readonly groupError = signal<string | null>(null);
  /** Who has the set could not be read: "nobody" would be a guess. */
  readonly sharesError = signal<string | null>(null);
  readonly loadError = computed(() => this.sharesError() ?? this.friends.loadError() ?? this.social.loadErrors().groups ?? null);

  readonly groupOptions = computed<readonly ScSelectOption[]>(() =>
    this.social.groups().map((g) => ({ value: g.id, labelKey: '', label: g.name })),
  );

  readonly friendShares = computed(() => this.rows().filter((r) => !isLinkShare(r)));
  readonly linkShare = computed(() => this.rows().find((r) => isLinkShare(r)) ?? null);
  readonly linkUrl = computed(() => {
    const l = this.linkShare();
    return l?.token ? shareLinkFor(l.token) : '';
  });

  /** Friends who do not already have this loadout — no duplicate offers. */
  readonly shareableFriends = computed(() => {
    const taken = new Set(this.friendShares().map((s) => s.shared_with));
    return this.friends.graph().friends.filter((f) => !taken.has(f.user_id));
  });

  /** Names are data, not translations — so `label`, not a key. */
  readonly friendOptions = computed<readonly ScSelectOption[]>(() =>
    this.shareableFriends().map((f) => ({ value: f.user_id, labelKey: '', label: this.labelOf(f) })),
  );

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async loadAll(): Promise<void> {
    // The friend graph may not have been loaded by this route; loading it here
    // is idempotent and keeps the picker from being empty on a deep link.
    if (this.friends.graph().friends.length === 0 || this.friends.loadError()) await this.friends.load();
    void this.social.loadGroups();
    await this.reload();
  }

  pathOf(s: LoadoutShareRow): string[] {
    return friendPath({ user_id: s.shared_with ?? '', username: s.friend_handle });
  }

  async shareWithGroup(): Promise<void> {
    const groupId = this.pickedGroup();
    if (!groupId) return;
    this.flash.set(null);
    this.groupError.set(null);
    this.groupBusy.set(true);
    const n = await this.social.shareLoadoutWithGroup(this.loadoutId(), groupId);
    this.groupBusy.set(false);
    if (n === null) {
      this.groupError.set(this.social.error());
      return;
    }
    this.pickedGroup.set('');
    this.flash.set('share.flash.groupShared');
    await this.reload();
  }

  labelOf(e: { display_name: string | null; username: string | null }): string {
    return edgeLabel(e);
  }

  friendLabel(s: LoadoutShareRow): string {
    return edgeLabel({ display_name: s.friend_name, username: s.friend_handle });
  }

  selectAll(event: Event): void {
    (event.target as HTMLInputElement).select();
  }

  async shareWithFriend(): Promise<void> {
    const friendId = this.pickedFriend();
    if (!friendId) return;
    this.flash.set(null);
    const result = await this.shares.shareWithFriend(this.loadoutId(), friendId);
    if (!result) return;
    this.pickedFriend.set('');
    this.flash.set(result === 'duplicate' ? 'share.flash.alreadyShared' : 'share.flash.shared');
    await this.reload();
  }

  async createLink(): Promise<void> {
    this.flash.set(null);
    const token = await this.shares.createLink(this.loadoutId());
    if (!token) return;
    this.flash.set('share.flash.linkCreated');
    await this.reload();
  }

  async revoke(shareId: string): Promise<void> {
    this.flash.set(null);
    if (await this.shares.revoke(shareId)) {
      this.flash.set('share.flash.revoked');
      this.copied.set(false);
      await this.reload();
    }
  }

  async copy(): Promise<void> {
    const url = this.linkUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      // No clipboard permission (or no secure context): the URL is already
      // in a focusable, selectable input right next to the button, so there
      // is nothing to recover from — just don't claim it was copied.
      this.copied.set(false);
    }
  }

  private async reload(): Promise<void> {
    this.loading.set(true);
    const rows = await this.shares.listShares(this.loadoutId());
    const error = this.shares.error();
    this.sharesError.set(error);
    if (error) this.shares.error.set(null); // shown once, with the retry
    else this.rows.set(rows);
    this.loading.set(false);
  }
}
