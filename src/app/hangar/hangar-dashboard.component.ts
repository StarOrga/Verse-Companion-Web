import { BetaService } from '../core/beta.service';
import { toErrorKey } from '../core/describe-error';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  input,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HqLink, hqHangar, hqListLink, hqSet, ownShipLink, ownVariantLink } from '../hq/hq-routes';
import { HqOwnershipService } from '../hq/hq-ownership.service';
import { SearchWishlistService } from '../codex/search/search-wishlist.service';
import { ItemPathComponent } from '../shared/item-path/item-path.component';
import { PATH_ICONS } from '../shared/item-path/path-icons';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { ScConfirmService } from '../shared/dialog/sc-confirm.service';
import { CodexHoloForkGuard } from '../codex/holo/codex-holo-fork-guard';
import { flagshipFirst } from './flagship-first';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { CodexListRow, CodexService, pickLocalized } from '../codex/codex.service';
import { cleanLocaleValue, humanizeClassName } from '../codex/codex-format';
import { normalizeSearch, rankBySearch } from '../codex/codex-search';
import { CodexCategoryIconComponent } from '../codex/codex-category-icon.component';
import { UpcomingShipsService } from '../codex/upcoming-ships.service';
import { HangarImportComponent } from './hangar-import.component';
import { HangarService } from './hangar.service';
import {
  HangarShipConfig,
  HangarShip,
  ROLE_LOADOUT_ROLES,
  RoleLoadoutItem,
  RoleLoadoutRole,
} from './hangar.types';
import { NeuroFieldDirective } from '../core/neuro-field.directive';
import { LoadoutSharePanelComponent } from '../social/loadout-share-panel.component';
import { LoadoutShareService } from '../social/loadout-share.service';
import { SocialService } from '../social/social.service';
import { friendPath } from '../social/social.types';
import { SharedWithMeRow, shareItems } from '../social/loadout-share.types';
import { ScSelectComponent, ScSelectOption } from '../shared/sc-select.component';
import { ShipTileArtComponent } from '../codex/ship-blueprint/ship-tile-art.component';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';

/** Ships the add-ship search lists. */
const ADD_SHIP_RESULTS = 8;
const SEARCH_DEBOUNCE_MS = 250;

/**
 * "My Hangar" dashboard: pinned top-3 flagship strip, the ship collection
 * (owned + wishlist), inline add-ship search over the codex catalog, and the
 * role-loadout (FPS/mining/salvage/…) section.
 */
@Component({
  selector: 'sc-hangar-dashboard',
  standalone: true,
  imports: [PageHeaderComponent, 
    NeuroFieldDirective,
    ShipTileArtComponent,
    FormsModule,
    RouterLink,
    TranslatePipe,
    HangarImportComponent,
    CodexCategoryIconComponent,
    LoadoutSharePanelComponent,
    ScSelectComponent,
    ScTooltipDirective,
    ScActionDirective,
    ItemPathComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      @if (!auth.user()) {
        <!-- Signed-out benefits teaser (#131): the hangar is the members-only
             surface — pitch what it does and route to sign-in. -->
        <div class="teaser">
          <h1>{{ 'hangar.teaser.title' | translate }}</h1>
          <p class="hint">{{ 'hangar.teaser.subtitle' | translate }}</p>
          <ul class="benefits">
            @for (b of ['save', 'overview', 'loadouts', 'compare']; track b) {
              <li class="sc-card benefit">
                <strong>{{ 'hangar.teaser.' + b + '.title' | translate }}</strong>
                <span>{{ 'hangar.teaser.' + b + '.text' | translate }}</span>
              </li>
            }
          </ul>
          <a scAction tier="primary" class="cta" routerLink="/login" [queryParams]="{ redirect: hangarLink }">
            {{ 'hangar.teaser.cta' | translate }}
          </a>
        </div>
      } @else {
      <sc-page-header
        [title]="(section() === 'locker' ? 'hq.locker.title' : 'hangar.title') | translate"
        [subtitle]="(section() === 'locker' ? 'hq.locker.subtitle' : 'hangar.subtitle') | translate">
        @if (section() !== 'locker') {
        <div phActions class="counts">
          <div class="count-chip">
            <strong>{{ hangar.loaded() || hangar.ownedCount() ? hangar.ownedCount() : '–' }}</strong>
            <span>{{ 'hangar.counts.owned' | translate }}</span>
          </div>
          <!-- One wishlist: wished ships, announced ones included, live in the popup's wish tab (gw-up = one). -->
          <a class="count-chip" [routerLink]="wishLink.commands" [fragment]="wishLink.fragment" [queryParams]="wishLink.queryParams">
            <strong>{{ wishes.count() }}</strong>
            <span>{{ 'hangar.counts.wishlist' | translate }}</span>
          </a>
          <button type="button" scAction tier="secondary" class="import-btn" (click)="importOpen.set(!importOpen())">
            {{ 'hangar.import.open' | translate }}
          </button>
        </div>
        }
      </sc-page-header>

      @if (hangar.error(); as err) {
        <!-- hangar.error holds an i18n key (describe-error), never raw backend text. -->
        <div class="sc-card err" role="alert">
          <span>{{ err | translate }}</span>
          <button type="button" scAction tier="secondary" tone="danger" class="retry" [busy]="hangar.loading()" (click)="retryLoad()">{{ 'errors.retry' | translate }}</button>
        </div>
      }

      <!-- Import from export file (#136) -->
      @if (importOpen()) {
        <sc-hangar-import (closed)="importOpen.set(false)" />
      }

      @if (section() !== 'locker') {
      <!-- Top 3 pinned -->
      @if (hangar.pinnedShips().length > 0) {
        <div class="pinned-strip">
          @for (s of hangar.pinnedShips(); track s.id) {
            <a class="hero sc-card" [routerLink]="shipLink(s).commands" [queryParams]="shipLink(s).queryParams">
              <span class="rank">#{{ s.pinnedRank }}</span>
              <div class="hero-thumb">
                <sc-ship-tile-art [shipId]="s.shipClassName" [candidates]="thumbs(s)" [alt]="displayName(s)">
                  <sc-codex-icon class="thumb-icon" kind="ship" />
                </sc-ship-tile-art>
              </div>
              <h3>{{ s.customName || displayName(s) }}</h3>
              @if (s.customName) { <span class="hero-sub">{{ displayName(s) }}</span> }
              <div class="badges">
                @if (cardFor(s)?.manufacturerCode; as mfr) { <span class="badge mfr">{{ mfr }}</span> }
                @if (cardFor(s)?.crewSize != null) {
                  <span class="badge">{{ 'codex.card.crew' | translate: { count: $safeNavigationMigration(cardFor(s)?.crewSize) } }}</span>
                }
              </div>
            </a>
          }
        </div>
      }

      <!-- Add ship -->
      <div class="sc-card add-ship">
        <h2>{{ 'hangar.add.title' | translate }}</h2>
        <div class="search-row">
          <input class="search" type="search" [ngModel]="searchInput()"
                 (ngModelChange)="onSearchInput($event)"
                 [attr.placeholder]="'hangar.add.placeholder' | translate"
                 [attr.aria-label]="'hangar.add.placeholder' | translate" />
        </div>
        @if (searching()) {
          <p class="state">{{ 'hangar.picker.loading' | translate }}</p>
        } @else if (searchError(); as err) {
          <!-- A failed catalog search is not "no ship matches". -->
          <div class="state search-err" role="alert">
            <span>{{ 'hangar.add.searchFailed' | translate }} — {{ err | translate }}</span>
            <button type="button" scAction tier="secondary" tone="danger" class="retry" (click)="retrySearch()">{{ 'errors.retry' | translate }}</button>
          </div>
        } @else if (searchInput() && searchResults().length === 0) {
          <p class="state">{{ 'hangar.add.noResults' | translate }}</p>
        } @else if (searchResults().length > 0) {
          <ul class="results">
            @for (r of searchResults(); track r.classNameSlug) {
              <li class="result-row">
                <span class="r-name">{{ shipName(r) }}</span>
                <span class="r-meta">
                  @if (r.manufacturerCode) { <span class="badge mfr">{{ r.manufacturerCode }}</span> }
                  @if (r.crewSize != null) { <span class="badge">{{ 'codex.card.crew' | translate: { count: r.crewSize } }}</span> }
                </span>
                @if (inHangar(r.classNameSlug)) {
                  <span class="already">{{ 'hangar.add.already' | translate }}</span>
                } @else {
                  <sc-item-path kind="ship" [className]="r.classNameSlug" [name]="shipName(r)" level="tertiary" />
                }
              </li>
            }
          </ul>
        }
      </div>

      <!-- Fleet grid -->
      <div class="fleet">
        <h2>{{ 'hangar.fleet.title' | translate }}</h2>
        @if (hangar.loading() && hangar.ships().length === 0) {
          <div class="grid">
            @for (s of skeletons; track s; let i = $index) {
              <div class="card skel sc-skel-field" scNeuroField [neuroIndex]="i" [style.--sc-skel-i]="i"></div>
            }
          </div>
        } @else if (hangar.ships().length === 0) {
          <!-- A failed load is not an empty hangar: then only the error above speaks. -->
          @if (hangar.loaded()) {
            <div class="sc-card empty">
              <strong>{{ 'hangar.fleet.emptyTitle' | translate }}</strong>
              <p>{{ 'hangar.fleet.emptyHint' | translate }}</p>
            </div>
          }
        } @else {
          <div class="grid">
            @for (s of fleet(); track s.id) {
              <!-- The card frame holds the link and, as its siblings, the
                   flagship toggle and the Codex link: no interactive content
                   nested in an <a> (the toggle used to sit inside it). -->
              <div class="card fleet-card">
              <a class="fleet-link" [routerLink]="shipLink(s).commands" [queryParams]="shipLink(s).queryParams">
                <div class="thumb">
                  <sc-ship-tile-art [shipId]="s.shipClassName" [candidates]="thumbs(s)" [alt]="displayName(s)">
                    <sc-codex-icon class="thumb-icon" kind="ship" />
                  </sc-ship-tile-art>
                </div>
                <div class="card-top">
                  <h3 class="name">{{ s.customName || displayName(s) }}</h3>
                  <div class="card-top-right">
                    @if (isFlagship(s)) {
                      <span class="flag-mark">{{ 'hangar.flagship.mark' | translate }}</span>
                    }
                    @if (s.pinnedRank) { <span class="rank-sm">#{{ s.pinnedRank }}</span> }
                  </div>
                </div>
                @if (s.customName) { <p class="card-sub">{{ displayName(s) }}</p> }
                <div class="badges">
                  <span class="badge" [class.wishlist]="s.status === 'wishlist'">
                    {{ ('hangar.status.' + s.status) | translate }}
                  </span>
                  @if (cardFor(s)?.manufacturerCode; as mfr) { <span class="badge mfr">{{ mfr }}</span> }
                  @if (cardFor(s)?.crewSize != null) {
                    <span class="badge">{{ 'codex.card.crew' | translate: { count: $safeNavigationMigration(cardFor(s)?.crewSize) } }}</span>
                  }
                </div>
              </a>
              <div class="fleet-actions">
                <!-- D4: the Hangar row carries the tertiary path (its filled Hangar stop opens the popover). -->
                <sc-item-path kind="ship" [className]="s.shipClassName" [name]="s.customName || displayName(s)" level="tertiary" />
                <a class="codex-link" [routerLink]="['/codex', 'ship', s.shipClassName]">
                  <span>{{ 'hangar.detail.openCodex' | translate }}</span> <span aria-hidden="true">→</span>
                </a>
                <button type="button" scAction tier="tertiary" class="manage-btn" [attr.aria-label]="'hangar.manage.toggle' | translate" [scTooltip]="'hangar.manage.toggle' | translate" scTooltipTier="label" [attr.aria-expanded]="managing() === s.id" (click)="toggleManage(s)">
                  <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true">@for (d of icons.manage; track $index) { <path [attr.d]="d" /> }</svg>
                </button>
              </div>
              @if (managing() === s.id) {
                <div class="manage">
                  <div class="m-row">
                    <input class="m-in" type="text" maxlength="80" [ngModel]="nameDraft()" (ngModelChange)="nameDraft.set($event)"
                           (keyup.enter)="saveName(s)" [attr.aria-label]="'hangar.detail.rename' | translate"
                           [attr.placeholder]="'hangar.detail.rename' | translate" />
                    <button type="button" scAction tier="secondary" (click)="saveName(s)"><span>{{ 'hangar.detail.save' | translate }}</span></button>
                  </div>
                  <div class="m-row">
                    <textarea class="m-in m-notes" rows="3" maxlength="2000" [ngModel]="notesDraft()" (ngModelChange)="notesDraft.set($event)"
                              [attr.aria-label]="'hangar.detail.notes' | translate" [attr.placeholder]="'hangar.detail.notesPlaceholder' | translate"></textarea>
                    <button type="button" scAction tier="secondary" (click)="saveNotes(s)"><span>{{ 'hangar.detail.save' | translate }}</span></button>
                  </div>
                  @if (saveError(); as err) { <p class="state search-err" role="alert">{{ err | translate }}</p> }
                  <div class="m-row">
                    <!-- r2-flag = top: the flagship is marked once (the text mark on the card, first in the list); it is set and unset here. -->
                    <button type="button" scAction tier="secondary" [attr.aria-pressed]="isFlagship(s)" (click)="toggleFlagship($event, s)">
                      <span>{{ (isFlagship(s) ? 'hangar.flagship.unset' : 'hangar.flagship.set') | translate }}</span>
                    </button>
                  </div>
                  <div class="m-row">
                    <span class="m-label">{{ 'hangar.detail.pinLabel' | translate }}</span>
                    <sc-select class="m-pin" [options]="pinOptions" [value]="s.pinnedRank ? '' + s.pinnedRank : null" placeholderLabel="—"
                               [ariaLabel]="'hangar.detail.pinLabel' | translate" (valueChange)="setPin(s, $event)" />
                  </div>
                  <div class="m-variants">
                    <span class="m-label">{{ 'hangar.manage.variants' | translate }}</span>
                    @for (c of variantsOf(s); track c.id) {
                      <div class="m-var">
                        <a class="m-var-name" [routerLink]="variantLink(s, c).commands" [queryParams]="variantLink(s, c).queryParams">{{ c.name }}</a>
                        <span class="badge">{{ 'hangar.roles.' + c.role | translate }}</span>
                        @if (c.isActive) {
                          <span class="badge">{{ 'hangar.manage.active' | translate }}</span>
                        } @else {
                          <button type="button" scAction tier="secondary" (click)="activate(s, c)"><span>{{ 'hangar.configs.activate' | translate }}</span></button>
                        }
                        <button type="button" scAction tier="secondary" tone="danger" (click)="deleteConfig(c)"><span>{{ 'hangar.configs.delete' | translate }}</span></button>
                      </div>
                    } @empty {
                      <p class="hint">{{ 'hangar.manage.noVariants' | translate }}</p>
                    }
                  </div>
                  <div class="m-row">
                    <button type="button" scAction tier="secondary" tone="danger" (click)="removeShip(s)"><span>{{ 'hangar.detail.remove' | translate }}</span></button>
                  </div>
                </div>
              }
              </div>
            }
          </div>
        }
      </div>

      }

      @if (section() !== 'hangar') {
      <!-- Role loadouts -->
      <div class="loadouts">
        <div class="loadouts-head">
          <h2>{{ 'hangar.roleLoadouts.title' | translate }}</h2>
          <div class="new-loadout">
            <sc-select class="role-select" [options]="loadoutRoleOptions()" [value]="newLoadoutRole()"
                       [allowEmpty]="false" [ariaLabel]="'hangar.roleLoadouts.roleLabel' | translate"
                       (valueChange)="onNewLoadoutRoleChange($event)" />
            <input class="ld-name" type="text" [ngModel]="newLoadoutName()" (ngModelChange)="newLoadoutName.set($event)"
                   [attr.placeholder]="'hangar.roleLoadouts.namePlaceholder' | translate"
                   [attr.aria-label]="'hangar.roleLoadouts.namePlaceholder' | translate" />
            <button scAction tier="secondary" type="button" [disabled]="!newLoadoutName().trim() || creatingLoadout()" (click)="createLoadout()">
              {{ 'hangar.roleLoadouts.create' | translate }}
            </button>
          </div>
        </div>
        @if (hangar.roleLoadouts().length === 0) {
          @if (hangar.loaded()) {
            <p class="sc-card hint empty-inline">{{ 'hangar.roleLoadouts.empty' | translate }}</p>
          } @else if (hangar.loading()) {
            <p class="hint" role="status">{{ 'common.loading' | translate }}</p>
          }
        } @else {
          <!--
            The hangar keeps the LIST and the housekeeping (create, rename,
            share, delete); the set's contents are edited on the Codex side
            (admin feedback 34505d70, decision "2A" on issue #411 point 2 —
            "hangar nicht explizit, der ist schon auf der codex startseite
            implizit drin"). So the card opens the Codex set page for this set
            (/hq/locker/:id, the on-foot editor since the 2026-09-20 concept),
            and the standalone editor page is gone.

            The card is no longer one big <a>: the housekeeping controls are
            real actions and must not sit inside the navigation.
          -->
          <div class="grid">
            @for (l of hangar.roleLoadouts(); track l.id) {
              <div class="card loadout-card own-card">
                <a class="ld-open" [routerLink]="setRoute(l.id)">
                  <div class="card-top">
                    <h3 class="name">{{ l.name }}</h3>
                    <span class="badge role-{{ l.role }}">{{ ('hangar.roles.' + l.role) | translate }}</span>
                  </div>
                  <p class="ld-summary">
                    {{ 'hangar.roleLoadouts.itemCount' | translate: { count: filledCount(l.items) } }}
                  </p>
                </a>

                @if (renamingId() === l.id) {
                  <div class="ld-rename">
                    <input class="ld-name" type="text" [ngModel]="renameDraft()"
                           (ngModelChange)="renameDraft.set($event)"
                           (keyup.enter)="saveRename(l.id)" (keyup.escape)="cancelRename()"
                           [attr.aria-label]="'hangar.roleLoadouts.rename' | translate" />
                    <button scAction tier="secondary" type="button" [disabled]="!renameDraft().trim()"
                            (click)="saveRename(l.id)">
                      {{ 'hangar.detail.save' | translate }}
                    </button>
                    <button scAction tier="secondary" type="button" (click)="cancelRename()">
                      {{ 'hangar.roleLoadouts.cancel' | translate }}
                    </button>
                  </div>
                } @else {
                  <div class="ld-actions">
                    <button scAction tier="secondary" type="button" (click)="startRename(l)">
                      {{ 'hangar.roleLoadouts.rename' | translate }}
                    </button>
                    <button scAction tier="secondary" type="button"
                            [attr.aria-expanded]="openOwnShare() === l.id"
                            (click)="toggleOwnShare(l.id)">
                      {{ 'hangar.roleLoadouts.share' | translate }}
                    </button>
                    @if (confirmDeleteId() === l.id) {
                      <button scAction tier="secondary" tone="danger" type="button" (click)="deleteLoadout(l.id)">
                        {{ 'hangar.roleLoadouts.deleteConfirm' | translate }}
                      </button>
                      <button scAction tier="secondary" type="button" (click)="confirmDeleteId.set(null)">
                        {{ 'hangar.roleLoadouts.cancel' | translate }}
                      </button>
                    } @else {
                      <button scAction tier="secondary" tone="danger" type="button" (click)="confirmDeleteId.set(l.id)">
                        {{ 'hangar.configs.delete' | translate }}
                      </button>
                    }
                  </div>
                }

                @if (openOwnShare() === l.id) {
                  <sc-loadout-share-panel [loadoutId]="l.id" />
                }
              </div>
            }
          </div>
        }

        <!--
          Loadouts friends shared with me (feedback cf0ddf7d phase 2). Renders
          only when there is something to show — an empty block here would be
          noise for the majority who have no friends on the platform yet.

          These are NOT navigations: a shared loadout has no page of its own
          (the friend share carries no link token, and minting one would be the
          OWNER's decision, not the recipient's), so the disclosure below is a
          real action and correctly a <button>. The full item list already came
          down with list_loadouts_shared_with_me(), so opening one costs no
          round trip.
        -->
        @if (sharedWithMe().length > 0) {
          <div class="shared-block">
            <h2>{{ 'share.sharedWithMe.title' | translate }}</h2>
            <p class="hint">{{ 'share.sharedWithMe.hint' | translate }}</p>
            <div class="grid">
              @for (s of sharedWithMe(); track s.share_id) {
                <div class="card loadout-card shared-card">
                  <div class="card-top">
                    <h3 class="name">{{ s.name }}</h3>
                    <span class="badge role-{{ s.role }}">{{ ('hangar.roles.' + s.role) | translate }}</span>
                  </div>
                  <p class="ld-summary">
                    {{ 'share.view.by' | translate: { name: '' } }}<a class="owner" [routerLink]="ownerPath(s)">{{ sharedOwnerLabel(s) }}</a>
                    <span class="dot">·</span>
                    {{ 'hangar.roleLoadouts.itemCount' | translate: { count: sharedItems(s).length } }}
                  </p>
                  <button
                    type="button"
                    scAction tier="secondary" class="shared-toggle"
                    [attr.aria-expanded]="openShare() === s.share_id"
                    (click)="toggleShare(s.share_id)">
                    {{ (openShare() === s.share_id ? 'share.sharedWithMe.hide' : 'share.sharedWithMe.show') | translate }}
                  </button>
                  @if (adoptedShares().has(s.share_id)) {
                    <span class="hint" role="status">{{ 'hq.friends.stock.adopted' | translate }}</span>
                  } @else {
                    <button type="button" scAction tier="secondary" class="shared-toggle" [disabled]="social.busy()" (click)="adoptShared(s)">
                      {{ 'hq.friends.stock.adopt' | translate }}
                    </button>
                    @if (adoptFailed(); as f) {
                      @if (f.shareId === s.share_id) { <p class="hint" role="alert">{{ f.key | translate }}</p> }
                    }
                  }
                  @if (openShare() === s.share_id) {
                    @if (sharedItems(s).length === 0) {
                      <p class="hint">{{ 'share.view.emptyLoadout' | translate }}</p>
                    } @else {
                      <ul class="shared-items">
                        <!-- track $index: these items are raw JSONB from a
                             friend's row, and a duplicate slot label would
                             make Angular throw on the duplicate key. -->
                        @for (i of sharedItems(s); track $index) {
                          <li>
                            <span class="si-slot">{{ i.slot }}</span>
                            <span class="si-name">{{ i.className ? itemLabel(i.className) : '—' }}</span>
                          </li>
                        }
                      </ul>
                    }
                  }
                </div>
              }
            </div>
          </div>
        }
      </div>
      }
      }
    </section>
  `,
  styles: [`
    :host { display: block; }
    .page { display: flex; flex-direction: column; gap: 20px; }

    /* Signed-out teaser (#131). Full page frame like the signed-in view
       (styles.scss, "PAGE FRAME"): the benefit cards line up in one row. */
    .teaser { display: flex; flex-direction: column; gap: 16px; }
    .teaser h1 { margin: 0; }
    .teaser .hint { color: var(--sc-fg-2); margin: -8px 0 0; max-width: 60ch; }
    .benefits { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
    .benefit { display: flex; flex-direction: column; gap: 4px; padding: 14px 16px; }
    .benefit strong { font-family: var(--sc-font-display); font-size: 0.9rem;
      letter-spacing: 0.04em; color: var(--sc-accent); }
    .benefit span { color: var(--sc-fg-2); font-size: 0.85rem; line-height: 1.5; }
    .teaser .cta { align-self: flex-start; }
    .counts { display: flex; gap: 8px; }
    a.count-chip { color: inherit; text-decoration: none; }
    a.count-chip:hover, a.count-chip:focus-visible { border-color: var(--sc-accent); outline: none; }
    .count-chip { display: flex; flex-direction: column; align-items: center; padding: 8px 16px; border-radius: 8px; background: var(--sc-bg-1); border: 1px solid var(--sc-border); }
    .count-chip strong { font-family: var(--sc-font-display); font-size: 1.2rem; color: var(--sc-accent); }
    .count-chip span { font-size: max(0.62rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.08em; color: var(--sc-fg-2); }
    .import-btn { align-self: center; }

    .pinned-strip { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
    .hero { position: relative; display: flex; flex-direction: column; gap: 6px; padding: 16px; text-decoration: none; color: inherit; border: 1px solid color-mix(in srgb, var(--sc-accent) 40%, transparent); transition: transform 0.16s, box-shadow 0.16s; }
    .hero:hover { transform: translateY(-2px); box-shadow: 0 6px 20px rgba(0,0,0,0.4), 0 0 18px color-mix(in srgb, var(--sc-accent) 30%, transparent); }
    .hero .rank { position: absolute; top: 10px; right: 12px; font-family: var(--sc-font-display); color: var(--sc-accent); font-size: 1rem; }
    .hero-thumb { height: 110px; display: flex; align-items: center; justify-content: center; border-radius: 8px; background: radial-gradient(circle at 50% 45%, var(--sc-bg-2), var(--sc-bg-0)); }
    /* sc-ship-tile-art owns the <img>; its size crosses the boundary as a var. */
    .hero-thumb { --sc-img-max-h: 100px; }
    .hero-thumb .thumb-icon { --sc-icon-max: 52px; }
    .hero h3 { margin: 0; font-size: 1.05rem; }
    .hero-sub { font-size: max(0.74rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }

    .sc-card h2, .fleet h2, .loadouts h2 { margin: 0 0 10px; font-size: 1rem; }

    .add-ship { display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; }
    .search-row { display: flex; }
    .search { flex: 1; padding: 9px 14px; border-radius: 8px; background: var(--sc-bg-0); border: 1px solid var(--sc-border); color: var(--sc-fg-0); font-family: inherit; font-size: max(0.9rem, var(--sc-fs-input)); }
    .search:focus { outline: none; border-color: var(--sc-accent); }
    .state { margin: 0; color: var(--sc-fg-2); font-size: 0.82rem; }
    .results { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 300px; overflow-y: auto; }
    .result-row { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 8px; background: var(--sc-bg-0); border: 1px solid var(--sc-border); }
    .r-name { flex: 1; font-size: 0.86rem; min-width: 0; overflow-wrap: anywhere; }
    .r-meta { display: flex; gap: 4px; }
    .already { font-size: max(0.7rem, var(--sc-fs-floor)); color: var(--sc-fg-2); font-style: italic; }

    .grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); }
    .card { display: flex; flex-direction: column; gap: 8px; padding: 14px; border-radius: 8px; border: 1px solid var(--sc-border); background: var(--sc-bg-1); color: inherit; text-decoration: none; transition: transform 0.16s, border-color 0.16s, box-shadow 0.16s; }
    .card:hover { transform: translateY(-2px); border-color: var(--sc-accent); box-shadow: 0 6px 20px rgba(0,0,0,0.4), 0 0 14px color-mix(in srgb, var(--sc-accent) 28%, transparent); }
    .card .thumb { height: 90px; display: flex; align-items: center; justify-content: center; border-radius: 8px; background: radial-gradient(circle at 50% 45%, var(--sc-bg-2), var(--sc-bg-0)); }
    .card .thumb { --sc-img-max-h: 82px; }
    /* No render anywhere: the ship glyph, small and quiet - never an empty box. */
    .thumb-icon { width: 100%; height: 100%; --sc-icon-max: 44px; opacity: 0.6; }
    .fleet-link { flex: 1; display: flex; flex-direction: column; gap: 8px; color: inherit; text-decoration: none; border-radius: 4px; }
    .fleet-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .fleet-card:has(.fleet-link:focus-visible) { border-color: var(--sc-accent); }
    .card-sub { margin: 0; font-size: max(0.78rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .fleet-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; min-width: 0; }
    .fleet-actions .manage-btn { margin-inline-start: auto; }
    /* An opened Verwalten panel grows its own card only; the neighbours keep their height. */
    .fleet-card { align-self: start; }
    .codex-link { color: var(--sc-accent); text-decoration: none; font-size: max(0.78rem, var(--sc-fs-floor));
      min-height: var(--sc-tap-min); min-width: 0; display: inline-flex; align-items: center; gap: 4px; }
    .codex-link > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .codex-link:hover { text-decoration: underline; }
    .codex-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
    .card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
    .card .name { margin: 0; font-size: 0.98rem; font-weight: 600; line-height: 1.25; }
    .rank-sm { font-family: var(--sc-font-display); color: var(--sc-accent); font-size: 0.82rem; }
    .card-top-right { display: flex; align-items: center; gap: 6px; }
        .flag-mark { color: var(--sc-warning, #ffc14d); font-size: max(0.75rem, var(--sc-fs-floor)); letter-spacing: 0.04em; text-transform: uppercase; }
    .manage { display: flex; flex-direction: column; gap: var(--sc-space-3, 12px); padding: var(--sc-space-3, 12px); border-top: 1px solid var(--sc-border); }
    .m-row { display: flex; gap: var(--sc-space-2, 8px); align-items: center; flex-wrap: wrap; }
    .m-in { flex: 1 1 12rem; min-width: 0; min-height: 40px; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--sc-border);
      background: var(--sc-bg-1); color: var(--sc-fg-0); font: inherit; }
    .m-in:focus { outline: none; border-color: var(--sc-accent); }
    .m-notes { resize: vertical; }
    .m-label { color: var(--sc-fg-2); font-size: max(0.8rem, var(--sc-fs-floor)); }
    .m-pin { min-width: 6rem; }
    .m-variants { display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); }
    .m-var { display: flex; gap: var(--sc-space-2, 8px); align-items: center; flex-wrap: wrap; }
    .m-var-name { flex: 1 1 8rem; min-width: 0; overflow-wrap: anywhere; color: var(--sc-accent); }
    @media (pointer: coarse) { .m-in { min-height: 48px; } }
    .badges { display: flex; flex-wrap: wrap; gap: 5px; margin-top: auto; }
    .badge { font-size: max(0.64rem, var(--sc-fs-floor)); padding: 2px 7px; border-radius: 999px; background: color-mix(in srgb, var(--sc-accent) 14%, transparent); border: 1px solid color-mix(in srgb, var(--sc-accent) 30%, transparent); }
    /* Neutral: red (--sc-accent-hot) means elevated access (CLAUDE.md). */
    .badge.mfr { background: var(--sc-bg-2); border-color: var(--sc-border); color: var(--sc-fg-1); }
    .badge.wishlist { background: color-mix(in srgb, var(--sc-warning) 16%, transparent); border-color: color-mix(in srgb, var(--sc-warning) 40%, transparent); }
    .badge[class*='role-'] { text-transform: uppercase; letter-spacing: 0.05em; }

    .card.skel { min-height: 140px; }

    .loadouts-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
    .loadouts-head h2 { margin: 0; }
    .new-loadout { display: flex; gap: 8px; flex-wrap: wrap; }
    .ld-name { padding: 8px 12px; border-radius: 8px; background: var(--sc-bg-0); border: 1px solid var(--sc-border); color: var(--sc-fg-0); font-family: inherit; font-size: max(0.84rem, var(--sc-fs-input)); }
    .ld-name:focus { outline: none; border-color: var(--sc-accent); }
    /* The themed select (shared/sc-select) draws itself; this only sizes it. */
    .new-loadout sc-select.role-select { min-width: 150px; font-size: 0.82rem; }
    .loadout-card .ld-summary { margin: 0; font-size: max(0.78rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .own-card { display: flex; flex-direction: column; gap: 10px; cursor: default; }
    .ld-open { display: flex; flex-direction: column; gap: 6px; color: inherit; text-decoration: none; }
    .ld-actions, .ld-rename { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
    .ld-rename .ld-name { flex: 1 1 140px; min-width: 0; }

    .shared-block { margin-top: 22px; }
    .shared-block h2 { margin: 0 0 4px; font-size: 1rem; }
    .shared-block .hint { margin: 0 0 10px; }
    .shared-card { display: flex; flex-direction: column; gap: 8px; cursor: default; }
    .shared-card .dot { margin: 0 5px; }
    .shared-card .owner { color: var(--sc-accent); }
    .shared-toggle { align-self: flex-start; }
    .shared-items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
    .shared-items li { display: flex; gap: 10px; flex-wrap: wrap; font-size: max(0.78rem, var(--sc-fs-floor)); }
    .si-slot { flex: 0 0 92px; color: var(--sc-fg-2); text-transform: uppercase; letter-spacing: 0.06em; font-size: max(0.68rem, var(--sc-fs-floor)); }
    .si-name { flex: 1 1 120px; min-width: 0; overflow-wrap: anywhere; }

    @media (max-width: 560px) {
      .shared-toggle { width: 100%; }
      .si-slot { flex: 1 1 100%; }
    }


    .empty { text-align: center; padding: 36px 20px; color: var(--sc-fg-1); }
    .empty p { color: var(--sc-fg-2); margin: 6px 0 0; }
    .empty-inline { padding: 12px 16px; text-align: center; }
    .err { color: var(--sc-danger); padding: 14px 16px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .search-err { color: var(--sc-danger); display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .err .retry, .search-err .retry { margin-left: auto; }
    .hint { color: var(--sc-fg-2); font-size: 0.84rem; margin: 0; }

    @media (max-width: 720px) {

      .counts { flex-wrap: wrap; }
    }
    @media (max-width: 560px) {
      .grid, .pinned-strip { grid-template-columns: 1fr 1fr; }
      /* Name on its own row, then role + Create side by side (Create used to wrap alone). */
      .new-loadout { width: 100%; }
      .new-loadout .ld-name { flex: 1 1 100%; order: 1; }
      .new-loadout sc-select.role-select { flex: 1 1 0; order: 2; min-width: 0; }
      .new-loadout [scAction] { order: 3; }
    }
    @media (max-width: 400px) {
      .grid, .pinned-strip { grid-template-columns: 1fr; }
      .count-chip strong { font-size: 1.05rem; }
    }
    /* A full-HD browser window (about 950px): a small fleet fits with the footer
       instead of leaving a sliver of scroll. A bigger fleet scrolls on purpose. */
    @media (min-width: 1200px) and (max-height: 1000px) {
      .page { gap: 12px; }
      .card .thumb { height: 72px; --sc-img-max-h: 64px; }
    }
  `],
})
export class HangarDashboardComponent implements OnInit {
  protected readonly icons = PATH_ICONS;
  /**
   * Which HQ section this page renders (route data, concept 2026-10-08):
   * `hangar` = ships, `locker` = the role sets (Spind). `all` keeps both —
   * the default for a host that binds nothing (specs, embeds).
   */
  readonly section = input<'all' | 'hangar' | 'locker'>('all');
  private readonly ownership = inject(HqOwnershipService);
  private readonly shellBeta = inject(BetaService).isEnabled('shell');
  protected readonly wishes = inject(SearchWishlistService);
  protected readonly wishLink = hqListLink('wish');
  private readonly confirmDialog = inject(ScConfirmService);
  private readonly forkGuard = inject(CodexHoloForkGuard);

  /** Flagship first (E6), otherwise the hangar's own order. */
  readonly fleet = computed(() => flagshipFirst(this.hangar.ships(), (c) => this.hangar.isFlagship(c)));

  // The HQ ship row's manage panel: what the old hangar detail page did (D9).
  readonly managing = signal<string | null>(null);
  readonly nameDraft = signal('');
  readonly notesDraft = signal('');
  /** Why the last name or note was not saved, next to the field: the page banner is out of sight further down the fleet. */
  readonly saveError = signal<string | null>(null);
  readonly pinOptions: ScSelectOption[] = [
    { value: '1', labelKey: '', label: '#1' },
    { value: '2', labelKey: '', label: '#2' },
    { value: '3', labelKey: '', label: '#3' },
  ];

  toggleManage(s: HangarShip): void {
    this.saveError.set(null);
    if (this.managing() === s.id) {
      this.managing.set(null);
      return;
    }
    this.nameDraft.set(s.customName ?? '');
    this.notesDraft.set(s.notes ?? '');
    this.managing.set(s.id);
  }

  variantsOf(s: HangarShip): HangarShipConfig[] {
    return this.ownership.configsForShip(s.id);
  }

  variantLink(s: HangarShip, c: HangarShipConfig): HqLink {
    return ownVariantLink(s, c.id, this.shellBeta());
  }

  async saveName(s: HangarShip): Promise<void> {
    await this.saveShip(s, { customName: this.nameDraft().trim() || null });
  }

  async saveNotes(s: HangarShip): Promise<void> {
    await this.saveShip(s, { notes: this.notesDraft().trim() || null });
  }

  /** A refused write leaves the panel and the typed text as they are and says why. */
  private async saveShip(s: HangarShip, patch: { customName: string | null } | { notes: string | null }): Promise<void> {
    this.saveError.set(null);
    const ok = await this.hangar.updateShip(s.id, patch);
    if (!ok && this.managing() === s.id) this.saveError.set(this.hangar.error() ?? 'errors.generic');
  }

  async setPin(s: HangarShip, value: string | null): Promise<void> {
    await this.hangar.pinShip(s.id, value ? (Number(value) as 1 | 2 | 3) : null);
  }

  async activate(s: HangarShip, c: HangarShipConfig): Promise<void> {
    if ((await this.forkGuard.ensureEditable(c)) === 'cancelled') return;
    if (await this.hangar.activateConfig(c.id, s.id)) {
      this.ownership.invalidate();
      void this.ownership.ensureLoaded();
    }
  }

  async deleteConfig(c: HangarShipConfig): Promise<void> {
    const ok = await this.confirmDialog.confirm({
      titleKey: 'hangar.configs.deleteConfirm.title',
      messageKey: 'hangar.configs.deleteConfirm.body',
      params: { name: c.name },
      confirmKey: 'hangar.configs.delete',
      tone: 'danger',
    });
    if (!ok) return;
    if (await this.hangar.deleteConfig(c.id)) {
      this.ownership.invalidate();
      void this.ownership.ensureLoaded();
    }
  }

  async removeShip(s: HangarShip): Promise<void> {
    // Variants hang off the ship with ON DELETE CASCADE: the question names how many go with it.
    const n = this.variantsOf(s).length;
    const ok = await this.confirmDialog.confirm({
      titleKey: 'hangar.detail.removeConfirm.title',
      messageKey: n === 0 ? 'hangar.detail.removeConfirm.bodyNone' : n === 1 ? 'hangar.detail.removeConfirm.bodyOne' : 'hangar.detail.removeConfirm.bodyMany',
      params: { name: s.customName || this.displayName(s), count: n },
      confirmKey: 'hangar.detail.remove',
      tone: 'danger',
    });
    if (!ok) return;
    if (await this.hangar.removeShip(s.id)) {
      if (this.managing() === s.id) this.managing.set(null);
      this.ownership.invalidate();
    }
  }
  readonly hangarLink = hqHangar;

  /** The ship's own page is the personal Codex view (its active variant), not a hangar detail page. */
  shipLink(s: HangarShip): HqLink {
    return ownShipLink(s, this.ownership.configsForShip(s.id), this.shellBeta());
  }

  setRoute(id: string): string[] {
    return hqSet(id);
  }

  private readonly router = inject(Router);
  readonly hangar = inject(HangarService);
  private readonly shares = inject(LoadoutShareService);
  private readonly rsi = inject(UpcomingShipsService);
  readonly auth = inject(AuthService);
  private readonly codex = inject(CodexService);

  readonly loadoutRoles = ROLE_LOADOUT_ROLES;
  readonly loadoutRoleOptions = computed<ScSelectOption[]>(() =>
    this.loadoutRoles.map((r) => ({ value: r, labelKey: 'hangar.roles.' + r })),
  );
  readonly skeletons = Array.from({ length: 4 }, (_, i) => i);

  readonly searchInput = signal('');
  readonly searching = signal(false);
  readonly searchResults = signal<CodexListRow[]>([]);
  /** The catalog search failed. i18n key, never raw text; cleared by the next search. */
  readonly searchError = signal<string | null>(null);
  readonly newLoadoutName = signal('');
  readonly creatingLoadout = signal(false);
  readonly newLoadoutRole = signal<RoleLoadoutRole>('fps');

  /** codex card data per ship class name (preview/manufacturer/crew). */
  private readonly cards = signal<Map<string, CodexListRow>>(new Map());
  /** Ships whose card was asked for: a hull the catalog lacks is not asked for again on every hangar change. */
  private cardsAsked = new Set<string>();
  /** Follows the hangar: a ship that arrives later (import, retry, "one more") gets its name and picture too. */
  private readonly cardsOfNewShips = effect(() => {
    this.hangar.ships();
    untracked(() => void this.loadNewCards());
  });

  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private searchSeq = 0;

  readonly hangarClassNames = computed(
    // A wish is not "in the hangar": it keeps its way to become an owned ship.
    () => new Set(this.hangar.ships().filter((s) => s.status === 'owned').map((s) => s.shipClassName)),
  );

  // ── Loadouts friends shared with me (feedback cf0ddf7d phase 2) ───────────

  readonly sharedWithMe = signal<SharedWithMeRow[]>([]);
  /** share_id of the expanded card, or null. One at a time, like an accordion. */
  readonly openShare = signal<string | null>(null);
  /** Own-set housekeeping state (rename in place, share disclosure, delete confirm). */
  readonly renamingId = signal<string | null>(null);
  readonly renameDraft = signal('');
  readonly openOwnShare = signal<string | null>(null);
  readonly confirmDeleteId = signal<string | null>(null);

  sharedItems(s: SharedWithMeRow): RoleLoadoutItem[] {
    return shareItems(s).filter((i) => i.slot);
  }

  readonly social = inject(SocialService);
  /** The shared set that could not be taken over, and why (i18n key). */
  readonly adoptFailed = signal<{ shareId: string; key: string } | null>(null);
  readonly adoptedShares = signal<ReadonlySet<string>>(new Set());

  ownerPath(s: SharedWithMeRow): string[] {
    return friendPath({ user_id: s.owner_id, username: s.owner_handle });
  }

  /** Makes a copy owned by the reader, then reloads the hangar so it shows in the list above. */
  async adoptShared(s: SharedWithMeRow): Promise<void> {
    this.adoptFailed.set(null);
    if (!(await this.social.adoptLoadout(s.share_id))) {
      this.adoptFailed.set({ shareId: s.share_id, key: this.social.error() ?? 'errors.generic' });
      return;
    }
    this.adoptedShares.update((a) => new Set(a).add(s.share_id));
    await this.hangar.loadAll();
  }

  sharedOwnerLabel(s: SharedWithMeRow): string {
    return s.owner_handle ?? s.owner_name ?? '—';
  }

  itemLabel(className: string): string {
    return humanizeClassName(className);
  }

  toggleShare(shareId: string): void {
    this.openShare.set(this.openShare() === shareId ? null : shareId);
  }

  async ngOnInit(): Promise<void> {
    // Signed-out (#131): the teaser needs no data — and hangar RLS would
    // reject the queries anyway.
    if (!this.auth.user()) return;
    // Fire-and-forget: a friend's shared loadout is a bonus block at the
    // bottom of the page, so a DB that has not had migration 20260904020000
    // applied yet (the app deploys on merge, the migration lands after) must
    // cost the hangar nothing — the service swallows it and the list stays
    // empty.
    void this.shares.listSharedWithMe().then((rows) => this.sharedWithMe.set(rows));
    // The RSI feed is fire-and-forget: it only enriches the ship tiles
    // with artwork and an in-app target, so a dead proxy must not delay (or
    // fail) the hangar itself. One CDN-cached GET, shared with the Codex.
    void this.rsi.ensureLoaded();
    this.wishes.ensureLoaded();
    // Variants saved or adopted in the Codex since the last visit belong on the cards.
    this.ownership.invalidate();
    void this.ownership.ensureLoaded();
    await Promise.all([this.hangar.loadAll(), this.codex.loadCurrentBuild()]);
    await this.loadNewCards();
  }

  cardFor(s: HangarShip): CodexListRow | null {
    return this.cards().get(s.shipClassName) ?? null;
  }

  displayName(s: HangarShip): string {
    const card = this.cardFor(s);
    if (card) return this.shipName(card);
    return humanizeClassName(s.shipClassName);
  }

  shipName(r: CodexListRow): string {
    const p = r.payload as { name?: { de: string; en: string; key: string } } | undefined;
    const en = p?.name ? pickLocalized(p.name, 'en') : '';
    return en || cleanLocaleValue(r.nameLocalized) || humanizeClassName(r.classNameSlug);
  }

  /**
   * Art candidates for a hangar ship, best first - the order the Codex index
   * uses: the RSI store render (matched on the ship name, the key the edge
   * function publishes it under), then our datamined preview. The hangar used
   * to ask for the datamined preview alone, which almost no hull has, so nearly
   * every card rendered without a picture - and without the box at all.
   * sc-ship-tile-art walks the list and falls back to the blueprint drawing,
   * then the ship glyph.
   */
  thumbs(s: HangarShip): string[] {
    const card = this.cardFor(s);
    const out = [...this.rsi.artFor(card?.nameLocalized ?? this.displayName(s))];
    const p = card?.payload as { previewImage?: string | null } | undefined;
    const local = this.codex.previewUrl(p?.previewImage);
    if (local) out.push(local);
    return out;
  }

  inHangar(classNameSlug: string): boolean {
    return this.hangarClassNames().has(classNameSlug);
  }

  onSearchInput(value: string): void {
    this.searchInput.set(value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    if (!value.trim()) {
      this.searchSeq++; // an in-flight search must not land on the cleared field
      this.searchResults.set([]);
      this.searchError.set(null);
      this.searching.set(false);
      return;
    }
    // Nothing was searched yet, so "no results" would be a guess until the answer is there.
    if (this.searchResults().length === 0) this.searching.set(true);
    this.searchTimer = setTimeout(() => void this.runSearch(value.trim()), SEARCH_DEBOUNCE_MS);
  }

  // Import panel visibility (#136).
  readonly importOpen = signal(false);

  onNewLoadoutRoleChange(value: string | null): void {
    if (value) this.newLoadoutRole.set(value as RoleLoadoutRole);
  }

  async createLoadout(): Promise<void> {
    const name = this.newLoadoutName().trim();
    if (!name || this.creatingLoadout()) return; // a second click must not create a second set
    this.creatingLoadout.set(true);
    const created = await this.hangar.createRoleLoadout(name, this.newLoadoutRole()).finally(() => this.creatingLoadout.set(false));
    if (!created) return;
    this.newLoadoutName.set('');
    // A new set is empty — open it, so the next step (pick gear for a slot) is
    // in front of the reader instead of a list row (Codex UX audit L09).
    void this.router.navigate(hqSet(created.id));
  }

  // ── set housekeeping ───────────────────────────────────────────────────────
  // Rename / share / delete moved here when the standalone role-loadout editor
  // was retired (admin feedback 34505d70, decision 2A). They belong next to
  // "create", which already lived on this list; only the set's CONTENTS moved
  // to the Codex.

  startRename(l: { id: string; name: string }): void {
    this.confirmDeleteId.set(null);
    this.renamingId.set(l.id);
    this.renameDraft.set(l.name);
  }

  cancelRename(): void {
    this.renamingId.set(null);
    this.renameDraft.set('');
  }

  async saveRename(id: string): Promise<void> {
    const name = this.renameDraft().trim();
    if (!name) return;
    // A refused write keeps the field open with the typed name, ready for another try.
    if (!(await this.hangar.updateRoleLoadout(id, { name }))) return;
    // Another set's field may have been opened meanwhile: leave that one alone.
    if (this.renamingId() === id) this.cancelRename();
  }

  toggleOwnShare(id: string): void {
    this.openOwnShare.set(this.openOwnShare() === id ? null : id);
  }

  /** Two-step on purpose: the sets sit in a grid, and a stray click is fatal. */
  async deleteLoadout(id: string): Promise<void> {
    this.confirmDeleteId.set(null);
    if (this.openOwnShare() === id) this.openOwnShare.set(null);
    await this.hangar.deleteRoleLoadout(id);
  }

  filledCount(items: { className: string | null }[]): number {
    return items.filter((i) => i.className).length;
  }

  isFlagship(s: HangarShip): boolean {
    return this.hangar.isFlagship(s.shipClassName);
  }

  /** Toggle the flagship from a fleet card. */
  toggleFlagship(ev: Event, s: HangarShip): void {
    ev.preventDefault();
    this.hangar.toggleFlagship(s.shipClassName);
  }

  /** Retry of the banner card: loadAll() parks its failure in hangar.error again. */
  retryLoad(): void {
    this.cardsAsked = new Set(this.cards().keys());
    void this.hangar.loadAll();
  }

  /** Retry of the catalog-search error row. */
  retrySearch(): void {
    const term = this.searchInput().trim();
    if (term) void this.runSearch(term);
  }

  private async runSearch(term: string): Promise<void> {
    const seq = ++this.searchSeq;
    this.searchError.set(null);
    this.searching.set(true);
    try {
      // The Codex search's ranking dialect (codex-search): over-fetch, since
      // the server orders alphabetically, then exact/prefix names first and
      // one row per name — "gladius" leads with the Gladius, not with "Aegis
      // Gladius Blade" because it sorts first.
      const res = await this.codex.listByKind('ship', { search: term, limit: ADD_SHIP_RESULTS * 4 });
      if (seq !== this.searchSeq) return;
      const seen = new Set<string>();
      const ranked = rankBySearch(term, res.rows, (r) => [r.nameLocalized], (r) => [r.classNameSlug]).filter((r) => {
        const key = normalizeSearch(r.nameLocalized ?? r.classNameSlug);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      this.searchResults.set(ranked.slice(0, ADD_SHIP_RESULTS));
    } catch (err) {
      if (seq === this.searchSeq) {
        this.searchResults.set([]);
        this.searchError.set(toErrorKey('hangar', 'catalogSearch', err, { term }));
      }
    } finally {
      if (seq === this.searchSeq) this.searching.set(false);
    }
  }

  private async loadNewCards(): Promise<void> {
    const names = this.hangar.ships().map((s) => s.shipClassName).filter((n) => !this.cardsAsked.has(n));
    if (names.length === 0) return;
    for (const n of names) this.cardsAsked.add(n);
    const found = await this.codex.getShipsByClassNames(names);
    this.cards.update((known) => new Map([...known, ...found]));
  }
}
