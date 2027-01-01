import { patchLabel } from '../core/patch-label';
import { rankBySearch } from './codex-search';
import { onScrollTick } from '../core/scroll-tick';
import { CompareIconComponent } from './compare-icon.component';
import { CodexBuildDiffService, NEW_SORT_KINDS } from './codex-build-diff.service';
import { toErrorKey } from '../core/describe-error';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  DestroyRef,
  ElementRef,
  NgZone,
  afterNextRender,
  viewChild,
  computed,
  effect,
  Injector,
  inject,
  input,
  signal,
  untracked,
  TemplateRef,
} from '@angular/core';
import { Location, NgTemplateOutlet } from '@angular/common';
import { PageCornerService } from '../shell/corners/page-corner.service';
import { ShareButtonComponent } from '../shared/share-button/share-button.component';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import {
  CODEX_KINDS,
  CodexFacetValues,
  CodexKind,
  CodexListFilters,
  CodexListRow,
  CodexService,
  FPS_ARMOR_ATTACH_TYPES,
  fpsArmorSlot,
  manufacturerFacetOptions,
  manufacturerLabel,
  pickLocalizedDistinct,
  toLang,
} from './codex.service';
import { UpcomingShip, UpcomingShipsService, upcomingRoleLabel } from './upcoming-ships.service';
import { HoloSilhouette, SilhouetteKind } from './holo-silhouette';
import { OverlayOriginService } from '../shared/overlay-frame/overlay-origin.service';
import { ScPopupComponent } from '../shared/popup/sc-popup.component';
import { popupHistorySettled } from '../shared/popup/popup-history';
import { reloadOnBuildRefresh } from './build-refresh.util';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AnalyticsService } from '../core/analytics.service';
import {
  cleanLocaleValue,
  formatCraftTime,
  humanizeBlueprintCategory,
  humanizeBlueprintName,
  humanizeClassName,
} from './codex-format';
import { CodexCompareTrayComponent } from './codex-compare-tray.component';
import { CodexCategoryIconComponent } from './codex-category-icon.component';
import { ScSegmentedComponent, ScSegmentOption } from '../shared/segmented-control.component';
import { FoldedRow, foldVariantRows } from './codex-variant-fold';
import { SkinGroupedRow, SkinVariantRef, groupSkinRows } from './codex-skin-group';
import { EditionGroupedRow, EditionRef, groupEditionRows } from './codex-edition-group';
import {
  WEAPON_SUPER_GROUPS,
  WeaponFacetRow,
  WeaponSubGroup,
  WeaponSuperGroup,
  countWeaponGroups,
  weaponGroupKey,
  weaponGroupSizes,
  weaponGroupQuery,
  weaponSuperGroup,
} from './codex-weapon-taxonomy';
import { CodexStatusBannerComponent } from './codex-status-banner.component';
import { ItemPathComponent } from '../shared/item-path/item-path.component';
import { PATH_ICONS } from '../shared/item-path/path-icons';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { AuthService } from '../auth/auth.service';
import { ItemPathService } from '../hq/data/item-path.service';
import { HqInventoryService } from '../hq/data/hq-inventory.service';
import { NeuroFieldDirective } from '../core/neuro-field.directive';
import { PageArrival, mirrorQueryParams, onPageArrival, pageAddress } from './codex-url-state';
import {
  FPS_RANGE_DEFS,
  FpsRangeCategory,
  FpsRangeDef,
  FpsRangeKey,
  FpsRanges,
  FpsValues,
  activeRangeCount,
  passesRanges,
  rangeDefsWithData,
  rangesFromQuery,
  rangeTextsFromQuery,
  rangesToQuery,
} from './fps-value-ranges';
import { FpsRangeFieldsComponent, FpsRangeTextChange, FpsRangeTexts, withRangeText } from './fps-range-fields.component';
import { loadFpsRangeValues } from './fps-range-values';
import { logWarn } from '../core/log';
import { ARMOR_CATEGORY, ARMOR_SLOT_IDS, AreaNode, AreaTarget, CodexCategory, UPCOMING_CATEGORY, armorAttachTypeOf, inferWeaponSuperGroup } from './codex-browse-params';
import { FPS_ARMOR_SLOT_ID, fpsArmorWeightKey, fpsWeaponTypeKey } from './fps-labels';
import { ScSelectComponent, ScSelectOption } from '../shared/sc-select.component';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { ScLaneDirective } from '../shell/lane/phone-lane';
import { isPlainLeftClick } from '../core/modified-click.util';
import { CodexDidYouMeanComponent } from './codex-did-you-mean.component';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import { CodexSearchTriggerComponent } from './search/codex-search-trigger.component';
import { CODEX_ROOT_CRUMB, PageCrumb } from '../shared/page-header/nav-origin.service';
import { BarFacet, BarFilterToken, ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { BetaService } from '../core/beta.service';
import { PAGE_MOTION_STYLES } from '../shared/page-motion/page-motion.styles';
import {
  CREW_BANDS,
  CREW_BAND_RANGE,
  CrewBand,
  SHIP_ROLES,
  SHIP_ROLE_CAREERS,
  ShipRole,
  isCrewBand,
  isShipRole,
} from './codex-ship-filters';
import {
  AmmoGroup,
  COMPONENT_TREE_KINDS,
  ITEM_GROUPS,
  NON_USABLE_GROUP,
  SHIP_ITEM_GROUPS,
  ammoGroupQuery,
  isAmmoGroup,
  isItemGroupId,
  itemGroup,
  itemGroupQuery,
} from './codex-area-taxonomy';
import { CodexPrefsService } from './codex-prefs.service';
import { BlueprintGroup, blueprintCategoriesForGroup } from './codex-blueprint-groups';
import { LIST_START, ListCursor, readListPage } from './codex-browse-new-first';
import { BuyOption, UexShopService } from './uex-shop.service';
import { BrowseOffers, OfferRow } from './codex-browse-offers';
import { shopRouteOf } from './shops/data/shop.util';

/**
 * A row of the list: a list row after variant folding, livery grouping (FPS
 * weapons) and edition grouping (ships).
 */
type CodexGridRow = EditionGroupedRow<SkinGroupedRow<FoldedRow<CodexListRow>>>;

const PAGE_SIZE = 60;
/** progressive: rows of the first slice, then rows added per frame. */
const FIRST_SLICE = 6;
const ROW_SLICE = 6;
const SEARCH_DEBOUNCE_MS = 250;
/** Idle time after which a typed search counts as committed (history entry, L33). */
export const SEARCH_COMMIT_MS = 1000;

// Component kinds (from codex.types ComponentKind) used to build a facet when
// the active kind is `component`. Options shown are intersected with the data
// actually present (server seeds only a subset).
const COMPONENT_KINDS = [
  'PowerPlant', 'Shield', 'Cooler', 'QuantumDrive', 'Thruster',
  'FuelTank', 'FuelIntake', 'CargoGrid', 'Radar', 'Other',
] as const;

/**
 * The category strip is a superset of the datamined kinds: `upcoming` is a
 * category of the SAME catalog (ships RSI has announced but our extraction has
 * no record of yet), so it belongs in this bar rather than behind its own
 * sub-tab. It is not a `CodexKind` — no table backs it; the feed comes from the
 * `rsi-upcoming-ships` edge function.
 */
export { UPCOMING_CATEGORY } from './codex-browse-params';
export type { CodexCategory } from './codex-browse-params';
export { ARMOR_CATEGORY, ARMOR_SLOT_IDS, armorAttachTypeOf, fpsToBrowseParams, inferWeaponSuperGroup } from './codex-browse-params';
export type { AreaNode, AreaTarget } from './codex-browse-params';


@Component({
  selector: 'sc-codex-browse',
  standalone: true,
  imports: [ScLaneDirective, ShareButtonComponent,CompareIconComponent, ItemPathComponent, NgTemplateOutlet, NeuroFieldDirective, RouterLink, TranslatePipe, CodexCompareTrayComponent, CodexCategoryIconComponent, CodexStatusBannerComponent, ScSegmentedComponent, ScSelectComponent, ScTooltipDirective, ScActionDirective, CodexDidYouMeanComponent, PageHeaderComponent, CodexSearchTriggerComponent, ScPopupComponent, FpsRangeFieldsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.fit]': 'fit()' },
  template: `
    <section class="browse" [class.pm-on]="enter()" [class.pm-hold]="!go()">
      <!-- Two columns that start at the top (package B, 2026-11-06): title + area tree on the
           left, filter bar + list on the right, so the list is not pushed below the title. -->
      <div class="layout">
        <div class="col-side">
          <sc-page-header
            class="head"
            [crumbs]="crumbs()"
            [eyebrow]="'codex.browse.eyebrow' | translate"
            [title]="areaLabelKey() | translate"
            [level]="headingLevel()"
            [subtitle]="subtitle()" />
          <aside #side class="side" [attr.aria-label]="'codex.browse.areaLabel' | translate">
            <ng-container [ngTemplateOutlet]="treeTpl" />
          </aside>
        </div>

        <div class="results">
          @if (!isUpcoming() || !shellOn()) {
            <div class="filterbar" role="group" [attr.aria-label]="'codex.browse.filtersAria' | translate">
              @if (!isUpcoming()) { <ng-container [ngTemplateOutlet]="filtersTpl" /> }
              @if (!shellOn()) {
                <span class="bar-aside"><sc-codex-search-trigger /><sc-codex-status-banner /></span>
              }
            </div>
          }

          @if (!isUpcoming() && upcomingMatchNames(); as names) {
            <p class="upcoming-hint">
              <span class="soon-badge">{{ 'codex.upcoming.badge' | translate }}</span>
              <span>{{ 'codex.search.upcomingHint' | translate: { names } }}</span>
              <a class="upcoming-link" [routerLink]="['/codex', 'upcoming']" [queryParams]="{ q: searchInput().trim() }">
                {{ 'codex.search.upcomingLink' | translate }}
              </a>
            </p>
          }

          @if (listError(); as err) {
            <div class="sc-card err" role="alert">
              <span><strong>{{ 'codex.error.title' | translate }}:</strong> {{ err | translate }}</span>
              <button type="button" scAction tier="secondary" class="retry" (click)="reload()">{{ 'codex.error.retry' | translate }}</button>
            </div>
          } @else {
            <div class="list sc-card" [style.--pm-delay]="rowBase() + 'ms'">
              <div class="list-head">
                <span class="count" role="status">
                  @if (listLoading() && listLength() === 0) {
                    {{ 'codex.results.loading' | translate }}
                  } @else {
                    {{ (listTotal() === 1 ? 'codex.results.countOne' : 'codex.results.count') | translate: { count: listTotal() } }}
                  }
                </span>
                <!-- Searches only this list: no suggestion dropdown over the results. -->
                <label class="list-search">
                  <span class="sc-sr-only">{{ 'codex.browse.listSearch' | translate: { area: (areaLabelKey() | translate) } }}</span>
                  <svg class="ls-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" />
                  </svg>
                  <input class="ls-input" type="text" autocomplete="off" spellcheck="false" enterkeyhint="search"
                         [value]="listSearchValue()"
                         [placeholder]="'codex.browse.listSearchPh' | translate: { area: (areaLabelKey() | translate) }"
                         (input)="onListSearch($any($event.target).value)"
                         (keydown.escape)="onListSearch('')" />
                  @if (listSearchValue()) {
                    <button type="button" class="ls-clear" (click)="onListSearch('')"
                            [attr.aria-label]="'codex.browse.listSearchClear' | translate"
                            [scTooltip]="'codex.browse.listSearchClear' | translate" scTooltipTier="label">✕</button>
                  }
                </label>
                @if (!isUpcoming()) {
                  @if (freshAvailable()) {
                    <button type="button" class="fresh-toggle" data-fresh="new" [class.on]="patchNew()" [attr.aria-pressed]="patchNew()"
                            (click)="setFreshMode(patchNew() ? null : 'new')">{{ 'codex.browse.newFilter' | translate }}</button>
                    <button type="button" class="fresh-toggle" [class.on]="patchFresh()" [attr.aria-pressed]="patchFresh()"
                            (click)="setPatchFresh(!patchFresh())">{{ 'codex.browse.freshFilter' | translate }}</button>
                  }
                  @if (ownedAvailable()) {
                    <button type="button" class="fresh-toggle" [class.on]="ownedOnly()" [attr.aria-pressed]="ownedOnly()"
                            (click)="setOwnedOnly(!ownedOnly())">{{ 'blueprint.owned.filter' | translate }}</button>
                  }
                  <div class="sort">
                    <sc-select [options]="sortSelect()" [value]="sortNew() ? 'new' : 'name'"
                               [ariaLabel]="'codex.browse.sort.label' | translate"
                               (valueChange)="setSort($event)" />
                  </div>
                }
              </div>

              @if (isPartialKind() && !isUpcoming()) {
                <p class="partial-note">{{ 'codex.empty.partial' | translate }}</p>
              }
              @if (blueprintRecipesMissing()) {
                <p class="partial-note">{{ 'blueprint.recipesMissing' | translate }}</p>
              }
              @if (ownError(); as e) {
                <p class="partial-note own-error" role="alert">{{ e | translate }}</p>
              }

              @if (listLoading() && listLength() === 0) {
                <ul class="rows" role="list">
                  @for (s of skeletons; track s; let i = $index) {
                    <li class="row skel sc-skel-field" scNeuroField [neuroIndex]="i" [style.--sc-skel-i]="i"></li>
                  }
                </ul>
              } @else if (listLength() === 0) {
                <div class="empty">
                  <strong>{{ 'codex.empty.title' | translate }}</strong>
                  @if (hasActiveFilters() || searchInput().trim() || (patchNew() && freshAvailable())) {
                    <p>{{ 'codex.empty.filtered' | translate }}</p>
                    @if (searchInput().trim()) {
                      <sc-codex-did-you-mean [names]="suggestions()" (pick)="searchFor($event)" />
                    }
                    <button type="button" class="reset-all" (click)="resetAll()">{{ 'codex.empty.resetAll' | translate }}</button>
                  } @else {
                    <p>{{ 'codex.empty.kind' | translate: { kind: (areaLabelKey() | translate) } }}</p>
                  }
                </div>
              } @else if (isUpcoming()) {
                <ul class="rows" role="list">
                  @for (s of upcomingRows(); track s.id; let i = $index) {
                    <li class="row" [class.pm-pop]="i < ROW_POPS" [style.--pm-i]="i < ROW_POPS ? i : null">
                      <a class="row-link" [routerLink]="['/codex/upcoming', s.id]" (click)="openUpcoming($event)">
                        <span class="sil icon" aria-hidden="true"><sc-codex-icon kind="ship" /></span>
                        <span class="main">
                          <span class="name">{{ s.name }}</span>
                          @if (upcomingMeta(s); as m) { <span class="meta">{{ m }}</span> }
                        </span>
                        <span class="spec"><span class="soon">{{ 'codex.upcoming.badge' | translate }}</span></span>
                      </a>
                      <span class="acts">
                        <sc-item-path kind="upcoming" [className]="s.id" [name]="s.name" />
                      </span>
                    </li>
                  }
                </ul>
              } @else {
                <ul class="rows" role="list">
                  @for (r of shownRows(); track r.classNameSlug; let i = $index) {
                    <li class="row" [class.pm-pop]="i < ROW_POPS" [style.--pm-i]="i < ROW_POPS ? i : null"
                        [class.acts-open]="actsOpen() === r.classNameSlug">
                      <a class="row-link" [routerLink]="['/codex', kind(), r.classNameSlug]">
                        @if (silhouetteOf(r); as s) {
                          <span class="sil" aria-hidden="true">
                            <svg [attr.viewBox]="s.viewBox" preserveAspectRatio="xMidYMid meet" focusable="false"><path [attr.d]="s.path" />@if (s.edges) { <path class="edges" [attr.d]="s.edges" /> }</svg>
                          </span>
                        } @else {
                          <span class="sil icon" aria-hidden="true"><sc-codex-icon [kind]="kind()" [sub]="iconSub(r)" [attachType]="r.attachType" /></span>
                        }
                        <span class="main">
                          <span class="name">{{ cardName(r) }}</span>
                          @if (kind() === 'ship') {
                            <!-- Fixed columns: maker, then the price right next to it, whatever the maker's name length (#314). -->
                            <span class="meta ship-cols">
                              <span class="c-mfr">{{ rowMeta(r) }}</span>
                              @if (shipOffers().get(r.classNameSlug); as offers) {
                                <span class="price c-price">{{ priceLabel(offers) | translate: { price: auec(offers[0].price) } }}</span>
                              }
                            </span>
                          } @else {
                            <span class="meta">
                              @if (rowMeta(r); as m) { <span>{{ m }}</span> }
                              @if (r.weaponClass) { <span class="wc">{{ ('codex.weaponClass.' + r.weaponClass) | translate }}</span> }
                            </span>
                          }
                        </span>
                        @if (kind() === 'ship') {
                          <!-- The place's own end area: a fixed width, at most two lines, every shop in the tooltip (#314). -->
                          <span class="c-where">
                            @if (shipOffers().get(r.classNameSlug); as offers) {
                              <span class="where-clamp" [scTooltip]="offersTooltip(offers)">
                                <span class="where-name">{{ offerWhere(offers[0]) }}</span>
                                @if (offers.length > 1) { <span class="where-more">{{ 'codex.buy.more' | translate: { count: offers.length - 1 } }}</span> }
                              </span>
                            }
                          </span>
                        }
                        <span class="spec">
                          @if (r.size !== null && r.size !== undefined) { <span class="size">S{{ r.size }}</span> }
                          @if (r.grade) { <span class="grade">{{ 'codex.card.grade' | translate: { grade: r.grade } }}</span> }
                        </span>
                      </a>
                      <span class="acts" [id]="'acts-' + r.classNameSlug">
                        <!-- Phones only (CSS): the row's actions fold behind one toggle, so a row stays one compact line. -->
                        <button type="button" scAction tier="tertiary" class="acts-toggle"
                                [attr.aria-expanded]="actsOpen() === r.classNameSlug"
                                [attr.aria-controls]="'acts-' + r.classNameSlug"
                                [attr.aria-label]="'codex.row.actions' | translate"
                                [scTooltip]="'codex.row.actions' | translate" scTooltipTier="label"
                                (click)="toggleActs(r.classNameSlug)">
                          <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                            <circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" />
                          </svg>
                        </button>
                        @if (ownedAvailable()) {
                          @let owned = isOwned(r.classNameSlug);
                          @let ownLabel = ((owned ? 'blueprint.owned.unmark' : 'blueprint.owned.mark') | translate: { name: cardName(r) });
                          <button type="button" scAction tier="tertiary" class="own" [class.on]="owned"
                                  [attr.aria-pressed]="owned" [busy]="ownBusy().has(r.classNameSlug)"
                                  [attr.aria-label]="ownLabel" [scTooltip]="ownLabel" scTooltipTier="label"
                                  (click)="toggleOwned(r.classNameSlug, cardName(r))">
                            <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                              @for (d of ownedIcon; track $index) { <path [attr.d]="d" /> }
                            </svg>
                          </button>
                        }
                        <sc-item-path [kind]="kind()" [className]="r.classNameSlug" [name]="cardName(r)" />
                        @if (buyable()) {
                          <button type="button" class="act shop" [class.pinned]="buyOpen() === r.classNameSlug"
                                  [attr.aria-expanded]="buyOpen() === r.classNameSlug"
                                  [attr.aria-controls]="'buy-' + r.classNameSlug"
                                  (click)="toggleBuy(r)"
                                  [attr.aria-label]="'codex.buy.open' | translate"
                                  [scTooltip]="'codex.buy.open' | translate" scTooltipTier="label">
                            <svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                              <path d="M3 4h2.5l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.4a1.5 1.5 0 0 0 1.5-1.1L21 8H6.4" />
                              <circle cx="10" cy="19.5" r="1.4" /><circle cx="17" cy="19.5" r="1.4" />
                            </svg>
                          </button>
                        }
                        <button type="button" class="act pin"
                                [class.pinned]="isPinned(r.classNameSlug)"
                                [attr.aria-pressed]="isPinned(r.classNameSlug)"
                                (click)="togglePin(r.classNameSlug)"
                                [attr.aria-label]="(isPinned(r.classNameSlug) ? 'codex.compare.pinned' : 'codex.compare.pin') | translate"
                                [scTooltip]="(isPinned(r.classNameSlug) ? 'codex.compare.pinned' : 'codex.compare.pin') | translate"
                                scTooltipTier="label"><sc-compare-icon [on]="isPinned(r.classNameSlug)" /></button>
                      </span>
                      @if (buyOpen() === r.classNameSlug) {
                        <div class="buy" [id]="'buy-' + r.classNameSlug" role="region"
                             [attr.aria-label]="'codex.buy.title' | translate: { name: cardName(r) }"
                             (keydown.escape)="closeBuy(r.classNameSlug)">
                          @if (buyOffers().get(r.classNameSlug); as offers) {
                            @if (offers.length) {
                              <ul class="offers" role="list">
                                @for (o of offers; track $index) {
                                  <li class="offer">
                                    <span class="o-where">
                                      <strong>{{ o.place || o.location }}</strong>
                                      <span class="o-sub">@if (shopRoute(o); as to) { <a class="o-shop" [routerLink]="to" data-out="shop-link">{{ o.terminal }}</a> } @else { {{ o.terminal }} }@if (o.system) { · {{ o.system }} }</span>
                                    </span>
                                    <span class="o-price">{{ 'codex.buy.price' | translate: { price: auec(o.price) } }}</span>
                                  </li>
                                }
                              </ul>
                            } @else {
                              <p class="buy-note">{{ 'codex.buy.none' | translate }}</p>
                            }
                          } @else if (rowOffers.failed().has(r.classNameSlug)) {
                            <p class="buy-note" role="alert">{{ 'codex.buy.error' | translate }}</p>
                            <button type="button" scAction tier="secondary" class="buy-retry" (click)="loadOffers(r)">{{ 'codex.error.retry' | translate }}</button>
                          } @else {
                            <p class="buy-note" role="status">{{ 'codex.buy.loading' | translate }}</p>
                          }
                          <div class="buy-acts">
                            <!-- The way to the Nachschub is the wishlist (one path: Wunschliste, then Inventar / Hangar / Sammlung). -->
                            <sc-item-path [kind]="kind()" [className]="r.classNameSlug" [name]="cardName(r)"
                                          level="secondary" nextStep="wish" />
                            <a class="to-plan" routerLink="/hq/plan">{{ 'codex.buy.openPlan' | translate }}</a>
                          </div>
                        </div>
                      }
                    </li>
                  }
                </ul>
                @if (hasMore()) {
                  <div class="more-row">
                    <span class="showing">{{ 'codex.results.showingOf' | translate: { shown: rows().length, total: total() } }}</span>
                    <button type="button" class="load-more" [disabled]="loading()" (click)="loadMore()">
                      {{ (loading() ? 'codex.results.loading' : 'codex.results.loadMore') | translate }}
                    </button>
                  </div>
                }
              }
            </div>

            <!-- Hits of the same term in the other areas, under the list (concept 2026-10-29, a-s2). -->
            @if (!isUpcoming() && crossHits().length > 0) {
              <ul class="also" role="list" [attr.aria-label]="'codex.search.alsoIn' | translate">
                @for (h of crossHits(); track h.kind) {
                  <li>
                    <a class="also-link" [attr.href]="categoryHrefs().get(h.kind)" (click)="onCategoryClick($event, h.kind)">
                      {{ (h.count === 1 ? 'codex.browse.alsoInOne' : 'codex.browse.alsoInMany') | translate: { kind: ('codex.kinds.' + h.kind) | translate, count: h.count } }}
                    </a>
                  </li>
                }
              </ul>
            }
          }
        </div>
      </div>

      <!-- Phones: the facets and value ranges live in a panel popup (full screen on phones) behind one button in the page
           row of the phone lane. The beta bar's filter panel opens only on the Codex tool pages (its kind switch), not on
           /codex itself, so the button stays in the beta shell too; only Upcoming leaves it to the bar (r11-oq-phone-filters). -->
      @if (!shellOn() || !isUpcoming()) {
        <button type="button" class="filter-fab" scLane="page" (click)="filtersOpen.set(true)" [attr.aria-expanded]="filtersOpen()">
          {{ 'codex.browse.filterButton' | translate: { count: activeFilterCount() } }}
        </button>
        @if (filtersOpen()) {
          <sc-popup kind="panel" [modal]="true" [eyebrow]="'codex.title' | translate" [title]="'codex.browse.filtersTitle' | translate"
                    (closed)="closeFilters()">
            <div class="sheet-body">
              <ng-container [ngTemplateOutlet]="treeTpl" />
              @if (!isUpcoming()) { <div class="sheet-filters"><ng-container [ngTemplateOutlet]="filtersTpl" /></div> }
            </div>
            <ng-container popupActions>
              <button scAction tier="primary" type="button" (click)="closeFilters()">
                {{ 'codex.browse.showResults' | translate: { count: listTotal() } }}
              </button>
            </ng-container>
          </sc-popup>
        }
      }

      <sc-codex-compare-tray />
      <sc-share-button />
    </section>

    <ng-template #treeTpl>
      <nav class="tree" [attr.aria-label]="'codex.browse.areaLabel' | translate">
        <p class="side-h">{{ 'codex.browse.areaLabel' | translate }}</p>
        <ng-container [ngTemplateOutlet]="nodesTpl" [ngTemplateOutletContext]="{ $implicit: areaTree(), depth: 0 }" />
      </nav>
    </ng-template>

    <ng-template #rangesTpl>
      <sc-fps-range-fields [defs]="rangeDefs()" [texts]="rangeTexts()" (textChange)="setRangeText($event)" />
    </ng-template>

    <ng-template #filtersTpl>
      @if (!isUpcoming()) {
        @if (kind() === 'ship') {
          <div class="facet facet-role">
            <span class="side-h">{{ 'codex.filters.role' | translate }}</span>
            <div class="chips" role="group" [attr.aria-label]="'codex.filters.role' | translate">
              @for (r of shipRoles; track r) {
                <button type="button" class="chip" [class.on]="shipRole() === r" [attr.aria-pressed]="shipRole() === r"
                        (click)="setShipRole(shipRole() === r ? '' : r)">{{ 'codex.shipRole.' + r | translate }}</button>
              }
            </div>
          </div>
          <div class="facet">
            <span class="side-h">{{ 'codex.filters.crew' | translate }}</span>
            <sc-segmented [options]="crewSegments" [value]="crewBand() || 'all'"
                          [ariaLabel]="'codex.filters.crew' | translate"
                          (valueChange)="setCrewBand($event === 'all' ? '' : $event)" />
          </div>
        }
        @if (manufacturerOptions().length > 0) {
          <div class="facet">
            <span class="side-h">{{ 'codex.filters.manufacturer' | translate }}</span>
            <sc-select [options]="manufacturerSelect()" [value]="manufacturer() || null" placeholderKey="codex.filters.all"
                       [ariaLabel]="'codex.filters.manufacturer' | translate"
                       (valueChange)="setManufacturer($event ?? '')" />
          </div>
        }
        @if (sizeOptions().length > 1 || size()) {
          <div class="facet">
            <span class="side-h">{{ 'codex.filters.size' | translate }}</span>
            <sc-segmented [options]="sizeSegments()" [value]="size() || 'all'"
                          [ariaLabel]="'codex.filters.size' | translate"
                          (valueChange)="setSize($event === 'all' ? '' : $event)" />
          </div>
        }
        @if (gradeOptions().length > 1 || grade()) {
          <div class="facet">
            <span class="side-h">{{ 'codex.filters.grade' | translate }}</span>
            <sc-select [options]="gradeSelect()" [value]="grade() || null" placeholderKey="codex.filters.anyGrade"
                       [ariaLabel]="'codex.filters.grade' | translate"
                       (valueChange)="setGrade($event ?? '')" />
          </div>
        }
        <!-- Value ranges (r9-d-filters): FPS weapons and armour only, and only the values the
             loaded category has data for. The same shared fields as the equip-mode FPS list. -->
        @if (rangeDefs().length) {
          <sc-fps-range-fields [defs]="rangeDefs()" [texts]="rangeTexts()" (textChange)="setRangeText($event)" />
        }
        <!-- Component kind and blueprint group/bucket are areas of the tree now (package C). -->
        @if (supportsVariants()) {
          <label class="facet check">
            <input type="checkbox" [checked]="includeVariants()" (change)="onVariantsToggle($event)" />
            <span>{{ 'codex.filters.includeVariants' | translate }}</span>
          </label>
        }
        @if (hasActiveFilters()) {
          <button class="reset" type="button" (click)="resetFilters()">{{ 'codex.filters.reset' | translate }}</button>
        }
      }
    </ng-template>

    <ng-template #nodesTpl let-nodes let-depth="depth">
      <ul class="nodes" role="list" [class.nested]="depth > 0">
        @for (n of nodes; track n.id) {
          <li>
            @let label = n.label ?? (n.labelKey | translate);
            <div class="node-row">
              <a class="node" [class.on]="n.active" [class.current]="n.current"
                 [attr.aria-current]="n.current ? 'page' : null"
                 [attr.href]="n.href" (click)="onAreaClick($event, n)">
                <span class="node-label">{{ label }}</span>
                @if (n.count !== null) { <span class="node-ct">{{ n.count }}</span> }
              </a>
              @if (n.children.length > 0) {
                @let togLabel = (n.open ? 'codex.browse.collapseArea' : 'codex.browse.expandArea') | translate: { name: label };
                <!-- #315: a group folds in and out without leaving the current area. -->
                <button type="button" class="node-tog" [class.open]="n.open" [attr.aria-expanded]="n.open"
                        [attr.aria-label]="togLabel" [scTooltip]="togLabel" scTooltipTier="label"
                        (click)="toggleNode(n)">
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
                </button>
              }
            </div>
            @if (n.open && n.children.length > 0) {
              <ng-container [ngTemplateOutlet]="nodesTpl" [ngTemplateOutletContext]="{ $implicit: n.children, depth: depth + 1 }" />
            }
          </li>
        }
      </ul>
    </ng-template>
  `,
  styles: [PAGE_MOTION_STYLES + `
    :host { display: block; }
    /* ── Index entrance (camera world S4, rounds/05 d5-pb-scroll left/rows): after the header has transformed there is a
       gap, then the sidebar and the role filters arrive, then the rows pop one by one (70 ms apart) with a light edge. The
       whole thing runs once per open (.pm-on is dropped after it); rows loaded later, filtering and scrolling never replay it. ── */
    .pm-on { --pm-side-at: 900ms; }
    /* Held until the entrance starts: a paused animation in its delay phase keeps the hidden start frame. */
    .pm-hold :is(.side, .filterbar, .list-head, .row) { animation-play-state: paused; }
    .pm-on .side { animation: pm-rise 560ms var(--pm-ease) var(--pm-side-at) backwards; }
    .pm-on .filterbar { animation: pm-rise 560ms var(--pm-ease) calc(var(--pm-side-at) + 140ms) backwards; }
    .pm-on .list-head { animation: pm-fade 420ms ease-out calc(var(--pm-side-at) + 260ms) backwards; }
    @media (prefers-reduced-motion: reduce) {
      .pm-on .side, .pm-on .filterbar, .pm-on .list-head { animation: pm-fade 200ms ease-out backwards; }
    }
    .browse { display: flex; flex-direction: column; gap: var(--sc-space-4, 16px); padding-bottom: 80px; }
    .layout { display: grid; grid-template-columns: 256px minmax(0, 1fr); gap: var(--sc-space-4, 16px); align-items: stretch; }
    /* Left column: title, then the sticky area tree under it. */
    .col-side { display: flex; flex-direction: column; gap: var(--sc-space-4, 16px); min-width: 0; }
    .head { min-width: 0; }
    /* #315: the tree parks below the pinned header (the beta's corner row + docked
       subheader, or the classic sticky topbar) and ends above the bottom launcher
       lane / footer row, so its last entry is reachable inside its own scroll.
       Until it sticks (under the title, or lower down the embedded /codex part)
       it starts further down than --_side-top: the component publishes where it
       really starts as --_side-vis-top, so it always ends inside the screen. The
       scroll chains to the page at its ends (no overscroll containment). */
    .side {
      --_side-top: max(
        calc(var(--sc-chrome-top, 24px) + var(--sc-sub-h, 60px) + var(--sc-space-3, 12px)),
        calc(var(--sc-imp-banner-h, 0px) + var(--sc-topbar-h, 0px) + var(--sc-space-3, 12px)));
      --_side-bottom: calc(max(var(--sc-footer-h, 80px), var(--sc-fab-lane, 80px)) + var(--sc-space-3, 12px));
      position: sticky; top: var(--_side-top);
      display: flex; flex-direction: column; gap: var(--sc-space-3, 12px);
      max-height: max(160px, calc(100vh - var(--_side-vis-top, var(--_side-top)) - var(--_side-bottom)));
      max-height: max(160px, calc(100dvh - var(--_side-vis-top, var(--_side-top)) - var(--_side-bottom)));
      overflow-y: auto;
    }
    .side-h { margin: 0 0 8px; font-size: 13px; letter-spacing: .12em; text-transform: uppercase; color: var(--sc-fg-2); }
    .nodes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }
    .nodes.nested { padding-left: 12px; margin: 2px 0 4px 6px; border-left: 1px solid var(--sc-border); }
    .node {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      min-height: max(32px, var(--sc-tap-min, 0px)); padding: 4px 12px; border-radius: 4px;
      color: var(--sc-fg-1); text-decoration: none; font-size: 13px;
    }
    .node-row { display: flex; align-items: stretch; gap: 2px; }
    .node-row > .node { flex: 1 1 auto; min-width: 0; }
    .node-tog {
      flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center;
      width: max(28px, var(--sc-tap-min, 0px)); min-height: max(32px, var(--sc-tap-min, 0px)); padding: 0;
      border: 0; border-radius: 4px; background: transparent; color: var(--sc-fg-2); cursor: pointer; font: inherit;
    }
    .node-tog svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; transition: transform 120ms ease; }
    .node-tog.open svg { transform: rotate(90deg); }
    .node-tog:hover { color: var(--sc-fg-0); background: color-mix(in srgb, var(--sc-accent) 8%, transparent); }
    .node-tog:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    @media (prefers-reduced-motion: reduce) { .node-tog svg { transition: none; } }
    .node:hover { background: color-mix(in srgb, var(--sc-accent) 8%, transparent); }
    .node:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .node.on { color: var(--sc-fg-0); }
    .node.current { background: color-mix(in srgb, var(--sc-accent) 16%, transparent); color: var(--sc-accent); }
    .node-ct { font-size: 13px; color: var(--sc-fg-2); font-variant-numeric: tabular-nums; }
    .facet { display: flex; flex-direction: column; gap: 2px; }
    .facet.check { flex-direction: row; align-items: center; gap: 8px; font-size: 13px; color: var(--sc-fg-1); cursor: pointer; }
    .facet.check input { accent-color: var(--sc-accent); }
    .reset { align-self: flex-start; background: none; border: 0; padding: 4px 0; color: var(--sc-accent); cursor: pointer; font: inherit; font-size: 13px; text-decoration: underline; }
    .reset:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }

    .results { display: flex; flex-direction: column; gap: var(--sc-space-3, 12px); min-width: 0; align-self: start; }
    /* The filter bar fills the space beside the title: the list starts right under it. */
    .filterbar {
      display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 20px;
      padding: 12px 14px; border: 1px solid var(--sc-border); border-radius: 8px;
      background: color-mix(in srgb, var(--sc-bg-1) 70%, transparent);
    }
    .filterbar:empty { display: none; }
    .filterbar .facet { min-width: 150px; }
    .filterbar .facet.check { min-width: 0; align-self: center; }
    .filterbar .reset { align-self: center; }
    .bar-aside { margin-left: auto; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .facet-role { flex: 1 1 100%; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      min-height: max(30px, var(--sc-tap-min, 0px)); padding: 4px 12px; border-radius: 999px;
      border: 1px solid var(--sc-border); background: transparent; color: var(--sc-fg-1);
      font: inherit; font-size: 13px; cursor: pointer; transition: border-color 120ms ease, background 120ms ease, color 120ms ease;
    }
    .chip:hover { border-color: var(--sc-accent); color: var(--sc-fg-0); }
    .chip.on { border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 16%, transparent); color: var(--sc-accent); }
    .chip:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .sheet-filters { display: flex; flex-direction: column; gap: var(--sc-space-3, 12px); }
    /* The range labels take this page's facet label look: .side-h (13px, .12em) and the 2px facet gap + 8px under it, plus the 4px its taller line box adds. */
    .filterbar, .sheet-filters { --sc-range-label-fs: 13px; --sc-range-label-ls: .12em; --sc-range-label-gap: 14px; }
    .list { padding: 0; overflow: hidden; }
    .list-head { display: flex; align-items: center; gap: 12px; padding: 10px 14px; border-bottom: 1px solid var(--sc-border); flex-wrap: wrap; }
    .list-search {
      position: relative; flex: 1 1 220px; display: flex; align-items: center; min-width: 0;
    }
    .ls-icon {
      position: absolute; left: 10px; width: 16px; height: 16px; pointer-events: none;
      fill: none; stroke: var(--sc-fg-2); stroke-width: 2; stroke-linecap: round;
    }
    .ls-input {
      width: 100%; min-height: max(36px, var(--sc-tap-min, 0px)); padding: 6px 34px 6px 34px;
      border: 1px solid var(--sc-border); border-radius: 4px; background: var(--sc-bg-1); color: var(--sc-fg-0);
      font: inherit; font-size: max(13px, var(--sc-fs-input, 0px));
    }
    .ls-input::placeholder { color: var(--sc-fg-2); }
    .ls-input:focus { outline: none; border-color: var(--sc-accent); }
    .ls-clear {
      position: absolute; right: 4px; width: 28px; height: 28px; border: 0; border-radius: 4px;
      background: transparent; color: var(--sc-fg-2); cursor: pointer; font: inherit; font-size: 12px;
    }
    .ls-clear:hover { color: var(--sc-fg-0); }
    .ls-clear:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .count { font-size: 13px; color: var(--sc-fg-1); font-variant-numeric: tabular-nums; }
    .fresh-toggle {
      min-height: var(--sc-tap-min); padding: 0 var(--sc-space-3); border: 1px solid var(--sc-border); border-radius: 999px;
      background: none; color: var(--sc-fg-2); font: inherit; font-size: max(0.78rem, var(--sc-fs-floor)); cursor: pointer;
    }
    .fresh-toggle:hover { color: var(--sc-fg-0); border-color: var(--sc-accent); }
    .fresh-toggle:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .fresh-toggle.on { color: var(--sc-accent); border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 12%, transparent); }
    .own.on { color: var(--sc-accent); }
    .own-error { color: var(--sc-danger); }
    .sort { min-width: 180px; margin-left: auto; }
    .partial-note { margin: 0; padding: 8px 14px; font-size: 13px; color: var(--sc-fg-2); border-bottom: 1px solid var(--sc-border); }
    .rows { list-style: none; margin: 0; padding: 0; }
    .row { position: relative; display: flex; flex-wrap: wrap; align-items: center; border-bottom: 1px solid var(--sc-border); }
    .row:last-child { border-bottom: 0; }
    /* Long lists: rows off screen are skipped by layout/paint until they scroll near. */
    .row { content-visibility: auto; contain-intrinsic-size: auto 72px; }
    .row.skel { height: 64px; }
    /* One bar per row, all the same height (#314): the link starts from a zero basis so the HQ icons
       always share its line (only the buy panel wraps below), and two-line names fit inside it. */
    .row-link {
      flex: 1 1 0; min-width: 0; display: grid; grid-template-columns: 56px minmax(0, 1fr) auto;
      align-items: center; gap: 14px; height: 64px; padding: 6px 14px; color: inherit; text-decoration: none;
    }
    /* Ship rows: name/maker/price take only the width of maker + price (11rem + 12px + 9.5rem), so the
       place follows the price directly; the free space goes after the place, before size and HQ icons (#314). */
    .row-link:has(.c-where) { grid-template-columns: 56px minmax(0, 21.25rem) min(15rem, 30%) minmax(max-content, 1fr); }
    .row-link:has(.c-where) > .spec { justify-self: end; }
    .row:hover, .row:focus-within { background: color-mix(in srgb, var(--sc-accent) 6%, transparent); }
    .row-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }
    .sil { width: 56px; height: 34px; display: inline-flex; align-items: center; justify-content: center; color: var(--sc-accent); }
    .sil svg { width: 100%; height: 100%; overflow: visible; }
    .sil path {
      fill: color-mix(in srgb, var(--sc-accent) 10%, transparent); stroke: currentColor;
      stroke-width: 1.2; vector-effect: non-scaling-stroke; stroke-linejoin: round;
      filter: drop-shadow(0 0 2px color-mix(in srgb, var(--sc-accent) 55%, transparent));
    }
    .sil path.edges { fill: none; stroke-width: 0.7; opacity: 0.5; filter: none; }
    .sil.icon { color: var(--sc-fg-2); }
    .sil.icon sc-codex-icon { width: 22px; height: 22px; }
    .main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .name {
      font-size: 14px; line-height: 18px; color: var(--sc-fg-0); overflow-wrap: anywhere;
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
    }
    .meta { display: flex; flex-wrap: nowrap; align-items: center; gap: 4px 8px; font-size: 13px; line-height: 16px; color: var(--sc-fg-2); min-width: 0; overflow: hidden; }
    .meta > * { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .meta > .wc { flex: none; }
    .wc { flex: none; padding: 0 8px; border: 1px solid var(--sc-border); border-radius: 4px; font-size: 13px; color: var(--sc-fg-1); }
    .spec { display: flex; align-items: baseline; gap: 12px; font-size: 13px; color: var(--sc-fg-1); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .size { color: var(--sc-fg-0); font-weight: 600; }
    .soon { display: inline-flex; align-items: center; min-height: 28px; color: var(--sc-accent); font-size: 13px; letter-spacing: .08em; text-transform: uppercase; }
    .acts { flex: none; display: flex; align-items: center; gap: 4px; padding-right: 10px; }
    /* The path shows its state at all times; only the compare toggle waits for the row. */
    .acts-toggle { display: none; }
    .acts .act { opacity: 0; transition: opacity 120ms ease; }
    .row:hover .acts .act, .row:focus-within .acts .act { opacity: 1; }
    .act {
      display: inline-flex; align-items: center; justify-content: center;
      width: max(32px, var(--sc-tap-min, 0px)); height: max(32px, var(--sc-tap-min, 0px));
      border-radius: 4px; border: 1px solid var(--sc-border); background: var(--sc-bg-1);
      color: var(--sc-fg-1); cursor: pointer; font: inherit; text-decoration: none;
    }
    .act:hover { border-color: var(--sc-accent); color: var(--sc-accent); }
    .act:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .act.pinned { color: var(--sc-accent); border-color: color-mix(in srgb, var(--sc-accent) 45%, transparent); }
    .act .ico { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .act.shop.pinned { background: color-mix(in srgb, var(--sc-accent) 14%, var(--sc-bg-1)); }
    .price { color: var(--sc-fg-1); font-variant-numeric: tabular-nums; }
    /* Ship rows: maker | price in fixed columns under the name, the price close to the maker (#314). */
    .ship-cols { display: grid; grid-template-columns: minmax(0, 11rem) minmax(0, 9.5rem); gap: 0 12px; }
    .c-price { text-align: left; }
    /* The place's end area: fixed width, at most two lines, the full list of shops in the tooltip (#314). */
    .c-where { min-width: 0; font-size: 13px; line-height: 16px; }
    .where-clamp {
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2;
      overflow: hidden; overflow-wrap: anywhere;
    }
    .where-name { color: var(--sc-fg-1); }
    .where-more { margin-left: 6px; color: var(--sc-fg-2); white-space: nowrap; }
    @media (max-width: 640px), (min-width: 768px) and (max-width: 900px) {
      /* Phones, and tablets where the area tree stands beside the list: the HQ icons no longer fit beside the name,
         so every row puts them on a second line the same way; the place moves under maker and price, one line, and the bar keeps one fixed height. */
      .rows .row-link { flex-basis: 100%; }
      .rows .acts { margin-left: auto; padding-bottom: 6px; }
      /* Compact phone row: the actions fold behind one toggle at the row's end (≈56px row instead of ≈120px);
         unfolded they sit on a second line as before. ds-ok: a disclosure toggle, no new action tier. */
      .rows .row-link { padding-inline-end: calc(max(32px, var(--sc-tap-min, 0px)) + 4px); }
      .rows .acts { display: contents; }
      .rows .acts-toggle { display: inline-flex; position: absolute; inset-block-start: 4px; inset-inline-end: 4px; z-index: 1; }
      .rows .row:not(.acts-open) .acts > :not(.acts-toggle) { display: none; }
      .rows .row.acts-open .acts > :not(.acts-toggle) { margin-inline-start: 0; }
      .rows .row.acts-open { padding-inline-end: 12px; }
      .rows .row.acts-open .acts > :first-of-type + * { margin-inline-start: auto; }
      .rows .row-link:has(.c-where) {
        grid-template-columns: 44px minmax(0, 1fr) auto; grid-template-areas: 'sil main spec' 'sil where where';
        row-gap: 0; height: 72px;
      }
      .row-link:has(.c-where) > .sil { grid-area: sil; }
      .row-link:has(.c-where) > .main { grid-area: main; align-self: end; }
      .row-link:has(.c-where) > .spec { grid-area: spec; }
      .row-link:has(.c-where) > .c-where { grid-area: where; align-self: start; }
      .row-link:has(.c-where) .name, .where-clamp { -webkit-line-clamp: 1; line-clamp: 1; }
      .ship-cols { grid-template-columns: minmax(0, 1fr) auto; }
    }
    /* Package D: where to buy, inline under the row (never a floating layer over the list). */
    .buy {
      flex: 1 0 100%; display: flex; flex-direction: column; gap: 10px;
      padding: 10px 14px 14px 84px; border-top: 1px dashed var(--sc-border);
      background: color-mix(in srgb, var(--sc-accent) 4%, transparent);
    }
    .offers { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
    .offer { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; font-size: 13px; }
    .o-where { display: flex; flex-direction: column; min-width: 0; }
    .o-where strong { color: var(--sc-fg-0); font-weight: 600; overflow-wrap: anywhere; }
    .o-sub { font-size: 13px; color: var(--sc-fg-2); overflow-wrap: anywhere; }
    .o-shop { color: var(--sc-accent); text-decoration: none; }
    .o-shop:hover { text-decoration: underline; }
    .o-price { color: var(--sc-fg-0); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .buy-note { margin: 0; font-size: 13px; color: var(--sc-fg-2); }
    .buy-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
    .to-plan { font-size: 13px; color: var(--sc-accent); }
    .to-plan:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .more-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border-top: 1px solid var(--sc-border); }
    .showing { font-size: 13px; color: var(--sc-fg-2); }
    .load-more, .reset-all {
      min-height: max(36px, var(--sc-tap-min, 0px)); padding: 8px 16px; border-radius: 4px; cursor: pointer; font: inherit;
      border: 1px solid var(--sc-accent); background: transparent; color: var(--sc-accent);
    }
    .load-more:hover, .reset-all:hover { background: color-mix(in srgb, var(--sc-accent) 12%, transparent); }
    .load-more:disabled { opacity: .6; cursor: default; }
    .load-more:focus-visible, .reset-all:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .empty { padding: 24px 14px; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; color: var(--sc-fg-1); }
    .empty p { margin: 0; }
    .also { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .also-link {
      display: flex; align-items: center; min-height: max(40px, var(--sc-tap-min, 0px)); padding: 6px 14px;
      border: 1px dashed var(--sc-border); border-radius: 8px; color: var(--sc-accent); text-decoration: none; font-size: 13px;
    }
    .also-link:hover { border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 6%, transparent); }
    .also-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .upcoming-hint { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; color: var(--sc-fg-1); }
    .soon-badge { padding: 1px 6px; border-radius: 4px; border: 1px solid var(--sc-accent); color: var(--sc-accent); font-size: 13px; }
    .upcoming-link { color: var(--sc-accent); }
    .err { color: var(--sc-danger); display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .err .retry { margin-left: auto; }

    /* #481 [fit]: one page in the host's height (the /codex lower part): only the tree and the list scroll, the
       list head sticks inside the list, and a scroll past either end chains to the page. Phones keep the page scroll. */
    @media (min-width: 768px) {
      :host(.fit) { display: flex; flex-direction: column; }
      :host(.fit) .browse { flex: 1 1 auto; min-height: 0; padding-bottom: 0; }
      :host(.fit) .layout { flex: 1 1 auto; min-height: 0; grid-template-rows: minmax(0, 1fr); }
      :host(.fit) :is(.col-side, .results) { min-height: 0; }
      :host(.fit) .side { position: static; flex: 1 1 auto; min-height: 0; max-height: none; }
      :host(.fit) .results { align-self: stretch; }
      :host(.fit) .results > * { flex: none; }
      :host(.fit) .results > .list { flex: 0 1 auto; min-height: 0; overflow-y: auto; }
      :host(.fit) .list-head { position: sticky; top: 0; z-index: 2; background: var(--sc-bg-2); }
    }
    .filter-fab { display: none; }
    .sheet-body { display: flex; flex-direction: column; gap: 14px; }
    @media (pointer: coarse) {
      .acts .act { opacity: 1; }
      .side-h, .node-ct { font-size: 13px; }
    }
    @media (max-width: 767px) {
      .layout { grid-template-columns: minmax(0, 1fr); }
      .side { display: none; }
      .filterbar { display: none; }
      .col-side { gap: 0; }
      .acts .act { opacity: 1; }
      .sil { width: 44px; }
      .row-link { grid-template-columns: 44px minmax(0, 1fr) auto; gap: 10px; padding: 6px 10px; }
      .row-link:has(.c-where) { grid-template-columns: 44px minmax(0, 21.25rem) min(12rem, 32%) minmax(max-content, 1fr); }
      .buy { padding-left: 14px; }
      .filter-fab {
        display: inline-flex; align-items: center; justify-content: center;
        /* The page row of the phone bottom lane (styles.scss "PHONE BOTTOM LANE"): the compare tray stands above it. */
        position: fixed; z-index: 30; left: var(--sc-space-3, 12px); right: max(var(--sc-space-3, 12px), var(--sc-lane-page-end));
        bottom: var(--sc-lane-page-bottom); min-height: 48px; border-radius: 999px;
        border: 1px solid var(--sc-accent); background: var(--sc-bg-1); color: var(--sc-accent); font: inherit; cursor: pointer;
      }
      .filter-fab:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .browse { padding-bottom: calc(var(--sc-fab-clear-block) + 24px); }
      .node { min-height: 44px; }
      .node-tog { width: 44px; min-height: 44px; }
    }
    @media (prefers-reduced-motion: reduce) {
      .acts .act { transition: none; }
    }
  `],
})

export class CodexBrowseComponent implements OnInit {
  /** Beta "shell": kinds + filters move into the Fusion bar. */
  /** 2 when the overview is the lower half of /codex ("Mehr in Codex"): the landing above owns the <h1>. */
  readonly headingLevel = input<1 | 2>(1);
  /**
   * Build the first list in slices (FIRST_SLICE rows, then ROW_SLICE per frame) instead of in
   * one frame. Set by /codex, where the overview is built under the stage right after a camera
   * flight: one frame for all its cards was the flight's longest (concept 20261109-1752, r6).
   */
  readonly progressive = input(false);
  /** The list is what the reader looks at; false while /codex shows its landing above it. */
  readonly inView = input(true);
  /** #481: fill the host's height and scroll the tree and the list inside it (the /codex lower part, from 768px). */
  readonly fit = input(false);
  protected readonly shellOn = inject(BetaService).isEnabled('shell');
  /** How many rows pop in one by one; further rows (and every later load) just appear. */
  protected readonly ROW_POPS = 14;
  /** The entrance of the index is running (shell beta, own page, first fill); dropped once it has played. */
  private readonly entering = signal(true);
  private readonly zone = inject(NgZone);

  /**
   * progressive: the first time rows arrive, render FIRST_SLICE of them and add ROW_SLICE per
   * frame until the list stands. Later loads (filters, load more) render at once. The list sits
   * under the stage, out of view, so the slices are never seen arriving.
   */
  private sliceFirstList(): void {
    let started = false;
    let frame = 0;
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(frame));
    effect(() => {
      const n = this.rows().length;
      if (started || n === 0 || !this.progressive() || typeof requestAnimationFrame !== 'function') return;
      started = true;
      if (n <= FIRST_SLICE) return;
      untracked(() => this.rowCap.set(FIRST_SLICE));
      this.zone.runOutsideAngular(() => {
        const step = (): void => {
          const next = this.rowCap() + ROW_SLICE;
          const done = next >= this.rows().length;
          this.zone.run(() => this.rowCap.set(done ? Infinity : next));
          frame = done ? 0 : requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
      });
    });
  }
  protected readonly enter = computed(() => this.shellOn() && this.entering());
  /** The entrance has started: at once on an own page, when the list first scrolls into view as the lower half of /codex. */
  protected readonly go = signal(false);
  private goAt = 0;
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);
  /** When the first row pops, in ms after the open: later than the sidebar, but never long after the data is there. */
  protected readonly rowBase = signal(1350);
  private entryTimer: ReturnType<typeof setTimeout> | undefined;
  readonly svc = inject(CodexService);
  private readonly t = inject(TranslateService);
  readonly rsi = inject(UpcomingShipsService);
  private readonly overlayOrigin = inject(OverlayOriginService);
  private readonly chrome = inject(ShellChromeService);
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);
  /**
   * `?sort=new` (the Codex landing's "+ N weitere" link): items new in this
   * patch first, in diff order; the rest keeps the server's alphabetical order.
   * Every kind the build diff covers ({@link NEW_SORT_KINDS}).
   */
  readonly sortNew = signal(false);
  /** `?fresh=1` ("all"): what is new or updated in the last patch; `?fresh=new`: only the really new entries. */
  readonly freshMode = signal<'all' | 'new' | null>(null);
  readonly patchFresh = computed(() => this.freshMode() === 'all');
  readonly patchNew = computed(() => this.freshMode() === 'new');
  readonly freshAvailable = computed(() => NEW_SORT_KINDS.includes(this.kind()));
  private readonly auth = inject(AuthService);
  private readonly itemPath = inject(ItemPathService);
  /** `?own=1` (blueprints, signed in): only the blueprints the reader has. */
  readonly ownedOnly = signal(false);
  /** The owned filter and the "Ich habe diese" toggle: blueprint list, signed-in readers only. */
  readonly ownedAvailable = computed(() => this.kind() === 'blueprint' && !!this.auth.user());
  private readonly ownedBlueprints = this.itemPath.ownedBlueprints;
  /** While the owned filter is on, the list follows every mark (a row leaves when it is unmarked). */
  private readonly ownedKey = computed(() => (this.ownedOnly() && this.ownedAvailable() ? 'own:' + [...this.ownedBlueprints()].sort().join('|') : ''));
  /** Case-blind lookup for the row toggle (the item path compares class names the same way). */
  private readonly ownedLower = computed(() => new Set([...this.ownedBlueprints()].map((c) => c.toLowerCase())));
  isOwned(className: string): boolean {
    return this.ownedLower().has(className.toLowerCase());
  }
  readonly ownBusy = signal<ReadonlySet<string>>(new Set());
  /** i18n key of the last failed "Ich habe diese" write. */
  readonly ownError = signal<string | null>(null);
  readonly ownedIcon = PATH_ICONS.owned;
  /** Class names the patch added to one kind, behind the "New" sort. */
  private readonly newNames = signal<{ kind: CodexKind; names: ReadonlySet<string> } | null>(null);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  // Data language tracks the UI language as a SIGNAL so OnPush card titles
  // re-render on a language switch (they previously read t.currentLang
  // directly and stayed stale until the next unrelated CD cycle). (#50)
  private readonly dataLang = signal(toLang(this.t.getCurrentLang()));

  readonly kinds = CODEX_KINDS;
  /** Datamined kinds + the RSI-sourced "upcoming ships" category. */
  readonly categories: readonly CodexCategory[] = [...CODEX_KINDS, ARMOR_CATEGORY, UPCOMING_CATEGORY];
  /** Phones: the facet sheet is open. */
  readonly filtersOpen = signal(false);
  /** `?slot=` — one armour slot id ('helmet'), '' = all armour. */
  readonly armorSlot = signal('');
  /** Records per armour attach type (advisory, for the tree counts). */
  private readonly armorCounts = signal<ReadonlyMap<string, number>>(new Map());
  /** Silhouettes of the rows on screen, by class name (codex_silhouettes). */
  private readonly silhouetteMap = signal<ReadonlyMap<string, HoloSilhouette>>(new Map());
  private readonly silhouetteAsked = new Set<string>();

  /**
   * Where each category link points: that category's list URL with the
   * current search (facets are per category and stay behind), so a middle
   * click or "open in new tab" lands on the list a plain click switches to.
   * A plain href, not routerLink: RouterLink would ALSO navigate on the plain
   * click the handler keeps in place (page view, scroll to top, history entry).
   */
  readonly categoryHrefs = computed(() => {
    const term = this.searchTerm();
    const upcomingTerm = this.rsi.query();
    const hrefs = new Map<CodexCategory, string | null>();
    for (const k of this.categories) {
      const q = (k === UPCOMING_CATEGORY ? upcomingTerm : term) || null;
      try {
        const tree = this.router.createUrlTree(k === UPCOMING_CATEGORY ? ['/codex/upcoming'] : ['/codex/index'], {
          queryParams: k === UPCOMING_CATEGORY ? { q } : { kind: k, q },
        });
        hrefs.set(k, this.location.prepareExternalUrl(this.router.serializeUrl(tree)));
      } catch {
        hrefs.set(k, null); // a view outside the router (tests): the in-place click still works
      }
    }
    return hrefs;
  });
  readonly skeletons = Array.from({ length: 8 }, (_, i) => i);

  /**
   * Kinds whose catalog isn't ingested yet — shown but disabled. (UC-13)
   *
   * Derived from the build manifest, never hardcoded: `blueprint` was pinned to
   * "coming soon" long after the uploader started shipping blueprints, which
   * left 1595 ingested rows unreachable (the tab was disabled and `setKind`
   * refused it, and nothing else in the UI links to /codex/blueprint).
   * Unknown count → enabled; only an explicit 0 disables a kind.
   */
  isComingSoon(k: CodexCategory): boolean {
    // The upcoming category is fed by RSI, not by a build manifest — it is
    // never "coming soon" and never disabled.
    if (k === UPCOMING_CATEGORY) return false;
    if (k === ARMOR_CATEGORY) return this.kindCount('item') === 0;
    return this.kindCount(k) === 0;
  }

  /** Human label for a raw CIG blueprint bucket, translated when we have a key. */
  categoryLabel(c: string): string {
    // Read the language signal so OnPush re-renders labels on a DE/EN switch.
    this.dataLang();
    const key = `blueprint.category.${c}`;
    const translated = this.t.instant(key);
    return translated && translated !== key ? translated : humanizeBlueprintCategory(c);
  }

  /**
   * Sub-category that refines the fallback glyph. `sub_type` ranks ABOVE
   * `weapon_class`: the class is only 'FPS'/'Ship' and refines nothing, while
   * the sub-type is what tells a gadget from a gun — passing the class first
   * put a crosshair on the APX Fire Extinguisher (admin feedback 8cd0aed7).
   */
  iconSub(r: CodexListRow): string | null {
    return r.componentKind || r.subType || r.weaponClass || null;
  }

  /**
   * i18n key for the sub-type badge where the token has a translation — the
   * on-foot weapon types and armour weight classes the FPS page labels too.
   * Other tokens (ship turret shapes …) stay as the catalog spells them.
   */
  subTypeKey(r: CodexListRow): string | null {
    if (r.weaponClass === 'FPS') return fpsWeaponTypeKey(r.subType);
    if (this.kind() === 'item') return fpsArmorWeightKey(r.subType);
    return null;
  }

  /**
   * The row's type in words, or null. Only a TRANSLATED value is shown: a raw
   * token ("UNDEFINED", "Ball") never reaches the list (concept 2026-10-29, u4).
   */
  typeLabel(r: CodexListRow): string | null {
    this.dataLang();
    const tr = (key: string): string | null => {
      const v = this.t.instant(key);
      return typeof v === 'string' && v && v !== key ? v : null;
    };
    if (r.componentKind) return tr('codex.componentKind.' + r.componentKind);
    if (r.blueprintCategory) return this.categoryLabel(r.blueprintCategory);
    if (this.category() === ARMOR_CATEGORY) {
      const slot = FPS_ARMOR_SLOT_ID[fpsArmorSlot(r.attachType) ?? ''];
      if (slot) return tr('codex.landing.paperdoll.' + slot);
    }
    const key = this.subTypeKey(r);
    return key ? tr(key) : null;
  }

  /** "Manufacturer · type" under the row's name; null when neither is known. */
  rowMeta(r: CodexListRow): string | null {
    const parts = [this.cardMfr(r), this.typeLabel(r)].filter((p): p is string => !!p);
    return parts.length ? parts.join(' · ') : null;
  }

  /** The silhouette of a row, or null (the category icon stands in). */
  silhouetteOf(r: CodexListRow): HoloSilhouette | null {
    return this.silhouetteMap().get(r.classNameSlug) ?? null;
  }

  /** Which silhouette table slice a row of the current area reads. */
  private silhouetteKind(): SilhouetteKind | null {
    if (this.category() === ARMOR_CATEGORY) return 'armor';
    const k = this.kind();
    return k === 'ship' || k === 'weapon' || k === 'component' || k === 'item' ? k : null;
  }

  /** Batch-load silhouettes for rows not asked for yet. Advisory: a failure keeps the icons. */
  private async loadSilhouettes(rows: readonly CodexListRow[]): Promise<void> {
    const kind = this.silhouetteKind();
    if (!kind) return;
    const wanted = rows.map((r) => r.classNameSlug).filter((c) => !this.silhouetteAsked.has(kind + ':' + c));
    if (!wanted.length) return;
    wanted.forEach((c) => this.silhouetteAsked.add(kind + ':' + c));
    try {
      const found = await this.svc.silhouettes(kind, wanted);
      if (!found.size) return;
      const next = new Map(this.silhouetteMap());
      for (const [c, s] of found) next.set(c, s);
      this.silhouetteMap.set(next);
    } catch {
      /* the category icon stays */
    }
  }

  /** "Manufacturer · role" of an announced ship. */
  upcomingMeta(s: UpcomingShip): string | null {
    this.dataLang();
    const role = s.type || s.focus ? upcomingRoleLabel(s.type || s.focus, (k) => this.t.instant(k)) : '';
    const parts = [s.manufacturer, role].filter((p): p is string => !!p);
    return parts.length ? parts.join(' · ') : null;
  }

  /** Beta shell: a plain click on an announced ship opens it as an overlay over this list. */
  openUpcoming(ev: MouseEvent): void {
    if (this.shellOn() && isPlainLeftClick(ev)) this.overlayOrigin.fromList();
  }

  /** Announced ships matching the term, concept first. */
  readonly upcomingRows = computed(() => [...this.rsi.concept(), ...this.rsi.flightReadyMissing()]);

  /** What the list renders right now — the catalog rows or the announced ships. */
  readonly listLength = computed(() => (this.isUpcoming() ? this.upcomingRows().length : this.rows().length));
  readonly listTotal = computed(() => (this.isUpcoming() ? this.upcomingRows().length : this.total()));
  readonly listLoading = computed(() => (this.isUpcoming() ? this.rsi.loading() : this.loading()));
  readonly listError = computed(() => (this.isUpcoming() ? this.rsi.error() : this.error()));

  /** i18n key of the area on screen — the page's h1. */
  readonly areaLabelKey = computed(() => {
    const c = this.category();
    if (c === ARMOR_CATEGORY) {
      return this.armorSlot() ? 'codex.landing.paperdoll.' + this.armorSlot() : 'codex.browse.area.armor';
    }
    if (c === 'weapon' && this.weaponGroup()) {
      return this.weaponSubGroup()
        ? 'codex.weaponGroup.' + this.weaponGroup() + '.' + this.weaponSubGroup()
        : 'codex.weaponGroup.super.' + this.weaponGroup();
    }
    if (c === 'item' && this.itemGroup()) return 'codex.itemGroup.' + this.itemGroup();
    if (c === 'ammunition' && this.ammoGroup() === 'vehicle') return 'codex.browse.area.shipAmmo';
    if (c === 'component' && this.componentKind()) return 'codex.componentKind.' + this.componentKind();
    return 'codex.kinds.' + c;
  });

  /** Codex › area › sub area — every crumb a real link. */
  readonly crumbs = computed<readonly PageCrumb[]>(() => {
    const out: PageCrumb[] = [CODEX_ROOT_CRUMB];
    const c = this.category();
    if (c === 'weapon' && this.weaponGroup()) {
      out.push({ labelKey: 'codex.kinds.weapon', link: ['/codex/index'], queryParams: { kind: 'weapon' } });
      if (this.weaponSubGroup()) {
        out.push({
          labelKey: 'codex.weaponGroup.super.' + this.weaponGroup(),
          link: ['/codex/index'],
          queryParams: { kind: 'weapon', wg: this.weaponGroup() },
        });
      }
    } else if (c === ARMOR_CATEGORY && this.armorSlot()) {
      out.push({ labelKey: 'codex.browse.area.armor', link: ['/codex/index'], queryParams: { kind: ARMOR_CATEGORY } });
    }
    return out;
  });

  /** "16 of 1346 weapons · 4.3" — filtered count, the area's size, the patch. */
  readonly subtitle = computed<string | null>(() => {
    this.dataLang();
    const patch = patchLabel(this.svc.build()?.patchVersion);
    if (this.listLoading() && this.listLength() === 0) return patch || null;
    const total = this.isUpcoming() ? (this.rsi.feed()?.ships.length ?? null) : this.categoryCount(this.category());
    const params = { shown: this.listTotal(), total: total ?? this.listTotal(), patch };
    const key = total != null && total !== this.listTotal() ? 'codex.browse.subtitleOf' : 'codex.browse.subtitleAll';
    return this.t.instant(patch ? key : key + 'NoPatch', params) as string;
  });

  /** Number of active facets — the phone button's "(n)". */
  readonly activeFilterCount = computed(
    () =>
      [this.manufacturer(), this.size(), this.grade(), this.componentKind(), this.blueprintCategory(), this.blueprintGroup(), this.shipRole(), this.crewBand()].filter(Boolean)
        .length + (this.includeVariants() ? 1 : 0) + this.activeRanges(),
  );

  readonly sortSelect = computed<ScSelectOption[]>(() => [
    { value: 'name', labelKey: 'codex.browse.sort.name' },
    ...(NEW_SORT_KINDS.includes(this.kind()) ? [{ value: 'new', labelKey: 'codex.browse.sort.new' }] : []),
  ]);

  readonly sizeSegments = computed<ScSegmentOption[]>(() => [
    { value: 'all', labelKey: 'codex.browse.sizeAll' },
    ...this.sizeOptions().map((s) => ({ value: s, label: 'S' + s })),
  ]);

  setSort(v: string | null): void {
    const on = v === 'new' && NEW_SORT_KINDS.includes(this.kind());
    this.sortNew.set(on);
  }

  setPatchFresh(on: boolean): void {
    this.setFreshMode(on ? 'all' : null);
  }

  /** The two patch filters exclude each other: one mode, or null for neither. */
  setFreshMode(mode: 'all' | 'new' | null): void {
    this.freshMode.set(mode);
  }

  setOwnedOnly(on: boolean): void {
    this.ownedOnly.set(on);
  }

  /** "Ich habe diese": a second way besides the SCC App to mark a blueprint as owned (#303). */
  async toggleOwned(className: string, name: string): Promise<void> {
    if (this.ownBusy().has(className)) return;
    const owned = this.isOwned(className);
    this.ownError.set(null);
    this.ownBusy.update((s) => new Set(s).add(className));
    try {
      const res = await this.itemPath.setBlueprintOwned(className, name, !owned);
      if (!res.ok) this.ownError.set(res.key);
    } finally {
      this.ownBusy.update((s) => {
        const next = new Set(s);
        next.delete(className);
        return next;
      });
    }
  }

  onVariantsToggle(ev: Event): void {
    this.setIncludeVariants((ev.target as HTMLInputElement).checked);
  }

  /**
   * The current area as the tree compares it: only the keys that belong to the
   * category. An unset weapon/ammunition group reads as the on-foot one, so
   * "Waffen"/"Munition" stay the current node for an older link without one.
   */
  private readonly areaState = computed(() => {
    const category = this.category();
    return {
      category,
      wg: category === 'weapon' ? this.weaponGroup() || 'fps' : '',
      wsg: category === 'weapon' ? this.weaponSubGroup() : '',
      slot: category === ARMOR_CATEGORY ? this.armorSlot() : '',
      ck: category === 'component' ? this.componentKind() : '',
      ig: category === 'item' ? this.itemGroup() : '',
      ag: category === 'ammunition' ? this.ammoGroup() || 'fps' : '',
      bg: category === 'blueprint' ? this.blueprintGroup() : '',
      bpc: category === 'blueprint' ? this.blueprintCategory() : '',
      mfr: category === 'manufacturer' ? this.manufacturer() : '',
    };
  });

  /** Identity of the current area: hand-set open states only hold while it stays the same. */
  private readonly areaKey = computed(() => JSON.stringify(this.areaState()));
  /**
   * Groups the reader folded in or out by hand (#315), keyed by node id and
   * remembered for the area they did it in — switching areas opens the new
   * path again by default.
   */
  private readonly treeToggles = signal<{ area: string; open: ReadonlyMap<string, boolean> }>({ area: '', open: new Map() });

  private readonly sideEl = viewChild<ElementRef<HTMLElement>>('side');
  private readonly destroyRef = inject(DestroyRef);

  /**
   * #315: the area tree's height follows where it really starts on screen. Its
   * CSS height assumes the stuck position below the header; while it still sits
   * under the title (or lower down the embedded /codex part) that would push its
   * end below the screen edge. Publishes the visible top as `--_side-vis-top`.
   */
  private fitAreaPanel(): void {
    if (typeof window === 'undefined') return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const el = this.sideEl()?.nativeElement;
      if (!el || el.offsetParent === null) return;
      const stuck = parseFloat(getComputedStyle(el).top) || 0;
      const top = Math.max(stuck, Math.round(el.getBoundingClientRect().top));
      const next = top + 'px';
      if (el.style.getPropertyValue('--_side-vis-top') !== next) el.style.setProperty('--_side-vis-top', next);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    afterNextRender(() => {
      measure();
      const offScroll = onScrollTick(measure);
      window.addEventListener('resize', schedule, { passive: true });
      const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
      const el = this.sideEl()?.nativeElement;
      if (ro && el?.parentElement) ro.observe(el.parentElement);
      this.destroyRef.onDestroy(() => {
        offScroll();
        window.removeEventListener('resize', schedule);
        ro?.disconnect();
        if (frame) cancelAnimationFrame(frame);
      });
    }, { injector: this.injector });
  }

  /** Fold a tree group in or out, in place: the list keeps its area. */
  toggleNode(n: AreaNode): void {
    const area = this.areaKey();
    const prev = this.treeToggles();
    const open = new Map(prev.area === area ? prev.open : []);
    open.set(n.id, !n.open);
    this.treeToggles.set({ area, open });
  }

  /** The "Bereich" tree (package C): every area with its count, the current path open. */
  readonly areaTree = computed<AreaNode[]>(() => {
    const st = this.areaState();
    const keys = ['wg', 'wsg', 'slot', 'ck', 'ig', 'ag', 'bg', 'bpc', 'mfr'] as const;
    const isCurrent = (t: AreaTarget) =>
      t.category === st.category && keys.every((k) => (t[k] ?? '') === st[k]);
    const counts = this.areaCounts();
    const toggles = this.treeToggles();
    const manual = toggles.area === this.areaKey() ? toggles.open : null;
    const node = (id: string, labelKey: string, count: number | null, target: AreaTarget, children: AreaNode[] = [], label?: string): AreaNode => {
      const current = isCurrent(target);
      const active = current || children.some((c) => c.active);
      const open = manual?.get(id) ?? active;
      return { id, labelKey, ...(label ? { label } : {}), count, target, active, current, open, children, href: this.areaHref(target) };
    };
    const subs = (groupId: string, category: 'weapon') =>
      (WEAPON_SUPER_GROUPS.find((g) => g.id === groupId)?.subGroups ?? [])
        .filter((sg) => (this.weaponGroupCount(groupId, sg.id) ?? 1) > 0)
        .map((sg) => node(groupId + '-' + sg.id, 'codex.weaponGroup.' + groupId + '.' + sg.id, this.weaponGroupCount(groupId, sg.id), { category, wg: groupId, wsg: sg.id }));
    const out: AreaNode[] = [];
    for (const k of this.categories) {
      if (this.isComingSoon(k)) continue;
      if (k === 'ship') {
        out.push(node('ship', 'codex.kinds.ship', this.categoryCount('ship'), { category: 'ship' }, [
          node('ship-weapons', 'codex.weaponGroup.super.ship', this.weaponGroupCount('ship'), { category: 'weapon', wg: 'ship' }, subs('ship', 'weapon')),
          ...SHIP_ITEM_GROUPS.map((g) => node('ship-' + g.id, 'codex.itemGroup.' + g.id, counts.get('ig-' + g.id) ?? null, { category: 'item', ig: g.id })),
          node('ship-ammo', 'codex.browse.area.shipAmmo', counts.get('ag-vehicle') ?? null, { category: 'ammunition', ag: 'vehicle' }),
        ]));
      } else if (k === 'weapon') {
        out.push(node('weapon', 'codex.kinds.weapon', this.weaponGroupCount('fps'), { category: 'weapon', wg: 'fps' }, subs('fps', 'weapon')));
      } else if (k === 'component') {
        const kinds = COMPONENT_TREE_KINDS.filter((c) => (counts.get('ck-' + c) ?? 1) > 0);
        out.push(node('component', 'codex.kinds.component', this.categoryCount('component'), { category: 'component' },
          kinds.map((c) => node('ck-' + c, 'codex.componentKind.' + c, counts.get('ck-' + c) ?? null, { category: 'component', ck: c }))));
      } else if (k === 'item') {
        const groups = ITEM_GROUPS.filter((g) => (counts.get('ig-' + g.id) ?? 1) > 0)
          .map((g) => node('ig-' + g.id, 'codex.itemGroup.' + g.id, counts.get('ig-' + g.id) ?? null, { category: 'item', ig: g.id }));
        if (this.codexPrefs.showNonUsable()) {
          groups.push(node('ig-' + NON_USABLE_GROUP, 'codex.itemGroup.' + NON_USABLE_GROUP, counts.get('ig-' + NON_USABLE_GROUP) ?? null, { category: 'item', ig: NON_USABLE_GROUP }));
        }
        out.push(node('item', 'codex.kinds.item', counts.get('ig-player') ?? null, { category: 'item' }, groups));
      } else if (k === 'ammunition') {
        out.push(node('ammunition', 'codex.kinds.ammunition', counts.get('ag-fps') ?? null, { category: 'ammunition', ag: 'fps' }));
      } else if (k === 'manufacturer') {
        out.push(node('manufacturer', 'codex.kinds.manufacturer', this.categoryCount('manufacturer'), { category: 'manufacturer' },
          this.shipMakers().map((m) => node('mfr-' + m.code, '', null, { category: 'manufacturer', mfr: m.code }, [], m.label))));
      } else if (k === 'blueprint') {
        const cats = this.blueprintCategoryOptions();
        const group = (g: 'fps' | 'vehicle') =>
          node('bg-' + g, 'blueprint.group.' + g, null, { category: 'blueprint', bg: g },
            blueprintCategoriesForGroup(g, cats).map((c) => node('bpc-' + c, '', null, { category: 'blueprint', bg: g, bpc: c }, [], this.categoryLabel(c))));
        out.push(node('blueprint', 'codex.kinds.blueprint', this.categoryCount('blueprint'), { category: 'blueprint' }, [group('fps'), group('vehicle')]));
      } else if (k === ARMOR_CATEGORY) {
        const armor = this.armorCounts();
        const slots = ARMOR_SLOT_IDS.map((id) => {
          const at = armorAttachTypeOf(id);
          return node('armor-' + id, 'codex.landing.paperdoll.' + id, at ? (armor.get(at) ?? null) : null, { category: ARMOR_CATEGORY, slot: id });
        }).filter((n) => n.count !== 0);
        const total = armor.size ? [...armor.values()].reduce((a, b) => a + b, 0) : null;
        out.push(node('armor', 'codex.browse.area.armor', total, { category: ARMOR_CATEGORY }, slots));
      } else {
        out.push(node(k, 'codex.kinds.' + k, this.categoryCount(k), { category: k }));
      }
    }
    return out;
  });

  /**
   * Head counts for the tree's finer nodes (package C), asked once per build
   * and only for the part of the tree that is open: a closed node shows no
   * children, so their counts would be wasted requests.
   */
  private async loadAreaCounts(category: CodexCategory, showNonUsable: boolean): Promise<void> {
    const buildId = this.svc.build()?.id ?? '';
    if (buildId !== this.areaCountsBuild) {
      this.areaCountsBuild = buildId;
      this.areaCountsAsked.clear();
      this.areaCounts.set(new Map());
    }
    const ask: { id: string; run: () => Promise<number | null> }[] = [];
    const want = (id: string, run: () => Promise<number | null>) => {
      if (!this.areaCountsAsked.has(id)) ask.push({ id, run });
    };
    want('ag-fps', () => this.svc.countByKind('ammunition', ammoGroupQuery('fps')));
    want('ig-player', () => this.svc.countByKind('item', itemGroupQuery('')));
    if (category === 'ship' || category === 'weapon' || category === 'ammunition' || category === 'item') {
      want('ag-vehicle', () => this.svc.countByKind('ammunition', ammoGroupQuery('vehicle')));
      for (const g of SHIP_ITEM_GROUPS) want('ig-' + g.id, () => this.svc.countByKind('item', itemGroupQuery(g.id)));
    }
    if (category === 'item') {
      for (const g of ITEM_GROUPS) want('ig-' + g.id, () => this.svc.countByKind('item', itemGroupQuery(g.id)));
      if (showNonUsable) want('ig-' + NON_USABLE_GROUP, () => this.svc.countByKind('item', itemGroupQuery(NON_USABLE_GROUP)));
    }
    if (category === 'component') {
      for (const c of COMPONENT_TREE_KINDS) want('ck-' + c, () => this.svc.countByKind('component', { componentKind: c }));
    }
    if (!ask.length) return;
    for (const a of ask) this.areaCountsAsked.add(a.id);
    const results = await Promise.all(ask.map(async (a) => [a.id, await a.run().catch(() => null)] as const));
    this.areaCounts.update((m) => {
      const next = new Map(m);
      for (const [id, n] of results) {
        if (n != null) next.set(id, n);
        else this.areaCountsAsked.delete(id); // a failed count is asked again next time
      }
      return next;
    });
  }

  /** Ship manufacturers for the "Hersteller" sub list (facet values of the ship kind). */
  private async loadShipMakers(): Promise<void> {
    try {
      const values = await this.svc.facetValues('ship');
      const lang = this.dataLang();
      this.shipMakers.set(
        (values?.manufacturers ?? [])
          .map((m) => ({ code: m.code, label: manufacturerLabel({ manufacturerCode: m.code, payload: { manufacturer: { name: m.name } } }, lang) ?? m.code }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      );
    } catch {
      this.shipMakers.set([]);
    }
  }

  private areaHref(t: AreaTarget): string | null {
    const q = (t.category === UPCOMING_CATEGORY ? this.rsi.query() : this.searchTerm()) || null;
    const params: Record<string, string | null> =
      t.category === UPCOMING_CATEGORY
        ? { q }
        : {
            kind: t.category, wg: t.wg ?? null, wsg: t.wsg ?? null, slot: t.slot ?? null, ck: t.ck ?? null,
            ig: t.ig ?? null, ag: t.ag ?? null, group: t.bg ?? null, bpc: t.bpc ?? null, mfr: t.mfr ?? null, q,
          };
    try {
      const tree = this.router.createUrlTree(t.category === UPCOMING_CATEGORY ? ['/codex/upcoming'] : ['/codex/index'], { queryParams: params });
      return this.location.prepareExternalUrl(this.router.serializeUrl(tree));
    } catch {
      return null;
    }
  }

  onAreaClick(ev: MouseEvent, n: AreaNode): void {
    if (!isPlainLeftClick(ev)) return;
    ev.preventDefault();
    // #315: a click on an open group folds it in place — the current group, the
    // group the current area sits in, or one opened by hand — and the list keeps
    // its area. A closed current group opens again; a closed other group switches.
    if (n.children.length > 0 && (n.open || n.current)) {
      this.toggleNode(n);
      return;
    }
    this.applyArea(n.target);
    if (this.filtersOpen()) this.closeFilters();
  }

  /** Switch the list to one area of the tree, in place. */
  applyArea(t: AreaTarget): void {
    this.setCategory(t.category);
    if (t.category === 'weapon') {
      this.weaponGroup.set(t.wg ?? '');
      this.weaponSubGroup.set(t.wsg ?? '');
    }
    if (t.category === ARMOR_CATEGORY) this.armorSlot.set(t.slot ?? '');
    if (t.category === 'component') this.componentKind.set(t.ck ?? '');
    if (t.category === 'item') this.itemGroup.set(t.ig ?? '');
    if (t.category === 'ammunition') this.ammoGroup.set(t.ag === 'fps' || t.ag === 'vehicle' ? t.ag : '');
    if (t.category === 'blueprint') {
      this.blueprintGroup.set(t.bg === 'fps' || t.bg === 'vehicle' ? t.bg : '');
      this.blueprintCategory.set(t.bpc ?? '');
    }
    if (t.category === 'manufacturer') this.manufacturer.set(t.mfr ?? '');
  }

  /** Class names of the records folded into this card, for the badge tooltip. */
  foldedNames(r: FoldedRow<CodexListRow>): string {
    return [r.classNameSlug, ...r.foldedClassNames].join(', ');
  }

  /** Livery names grouped into this card, for the badge tooltip. */
  skinNames(r: CodexGridRow): string {
    return r.skinVariants.map((s) => s.liveryName).join(', ');
  }

  /** Edition names grouped into this ship card, for the badge tooltip. */
  editionNames(r: CodexGridRow): string {
    return r.editions.map((e) => e.editionName).join(', ');
  }

  /**
   * Manufacturer badge text — the full name from the extracted payload
   * ("Aegis Dynamics"), falling back to the promoted code when the game data
   * has no resolvable name. See `manufacturerLabel`.
   */
  cardMfr(r: CodexListRow): string | null {
    return manufacturerLabel(r, this.dataLang());
  }

  /**
   * Card title in the app language with EN fallback (UC-08), then the
   * denormalized name, then the raw class name.
   */
  cardName(r: CodexListRow): string {
    const p = r.payload as { name?: { de: string; en: string; key: string } } | undefined;
    // Distinct-pick: DE only when genuinely translated, EN otherwise. (#50)
    const localized = p?.name ? pickLocalizedDistinct(p.name, this.dataLang()) : '';
    const fallback =
      this.kind() === 'blueprint'
        ? humanizeBlueprintName(r.classNameSlug)
        : humanizeClassName(r.classNameSlug);
    return localized || cleanLocaleValue(r.nameLocalized) || fallback;
  }

  /**
   * Active category strip entry. `kind` stays the last DATA kind so the query
   * effect, the compare tray and the facet state survive a detour through the
   * upcoming category unchanged.
   */
  readonly category = signal<CodexCategory>('ship');
  readonly isUpcoming = computed(() => this.category() === UPCOMING_CATEGORY);
  private readonly analytics = inject(AnalyticsService);
  readonly kind = signal<CodexKind>('ship');
  readonly searchInput = signal('');
  private readonly searchTerm = signal('');
  readonly manufacturer = signal('');
  /** `?fits=<item>` — ships whose ports take that piece (search CTA "Passende Schiffe"). Ship list only. */
  readonly fitsItem = signal('');
  /** `?ammo=<ammo>` — weapons that fire that round (search CTA "Passende Waffen"). Weapon list only. */
  readonly ammoOf = signal('');
  /** The display name of the `?fits=` piece, once resolved. */
  private readonly fitsName = signal<string | null>(null);
  private readonly restrictCache = new Map<string, Promise<string[]>>();
  readonly size = signal('');
  readonly grade = signal('');
  readonly componentKind = signal('');
  /**
   * Weapon browse taxonomy (feedback 7897bcb0). `weaponGroup` is the super
   * category ('' = all weapons), `weaponSubGroup` the finer bucket inside it.
   * Together they replace the old flat "weapon class" dropdown — the super
   * category IS that class, just promoted out of a select and given a second
   * level. See codex-weapon-taxonomy for the column mapping.
   */
  readonly weaponGroup = signal('');
  readonly weaponSubGroup = signal('');
  /** Per-category record counts, from the build's weapon facet columns. */
  private readonly weaponFacets = signal<readonly WeaponFacetRow[]>([]);
  readonly includeVariants = signal(false);
  /** Item area group (package C, codex-area-taxonomy), '' = every player item. */
  readonly itemGroup = signal('');
  /** Ammunition area group (package C): 'fps' under Munition, 'vehicle' under Schiffe. */
  readonly ammoGroup = signal<AmmoGroup | ''>('');

  /**
   * Which value ranges the list offers (concept round 9, r9-d-filters): on-foot weapons
   * (`kind=weapon&wg=fps`) and armour; null for every other list (ships, ship weapons …).
   */
  readonly rangeCategory = computed<FpsRangeCategory | null>(() =>
    this.category() === ARMOR_CATEGORY ? 'armor' : this.kind() === 'weapon' && this.weaponGroup() === 'fps' ? 'weapon' : null,
  );
  /** The range fields' text as typed, `<key>.<min|max>` → raw text. */
  readonly rangeTexts = signal<FpsRangeTexts>({});
  /** The text the list and the URL apply: the typed text after a short pause, not one query per keystroke. */
  private readonly appliedRangeTexts = signal<FpsRangeTexts>({});
  private rangeTimer: ReturnType<typeof setTimeout> | null = null;
  /** The compared values per category, once loaded (best effort: a failure hides the ranges). */
  private readonly rangeValueMaps = signal<Partial<Record<FpsRangeCategory, ReadonlyMap<string, FpsValues>>>>({});
  private rangeValuesPending: { category: FpsRangeCategory; buildId: string; promise: Promise<ReadonlyMap<string, FpsValues> | null> } | null = null;
  /** The ranges the loaded category has data for — the only ones offered. */
  readonly rangeDefs = computed<FpsRangeDef[]>(() => {
    const cat = this.rangeCategory();
    const values = cat ? this.rangeValueMaps()[cat] : undefined;
    return cat && values ? rangeDefsWithData(FPS_RANGE_DEFS[cat], values) : [];
  });
  /** The applied bounds of the current category: valid numbers, min ≤ max. */
  readonly ranges = computed<FpsRanges>(() => {
    const cat = this.rangeCategory();
    if (!cat) return {};
    const texts = this.appliedRangeTexts();
    return rangesFromQuery((k) => {
      const m = /^(.*)(Min|Max)$/.exec(k);
      return m ? (texts[`${m[1]}.${m[2].toLowerCase()}`] ?? null) : null;
    }, FPS_RANGE_DEFS[cat]);
  });
  private readonly activeRanges = computed(() => activeRangeCount(this.ranges()));
  private readonly rangesTpl = viewChild<TemplateRef<unknown>>('rangesTpl');
  /** Non-usable records shown (settings opt-in). */
  private readonly codexPrefs = inject(CodexPrefsService);
  /** Tree counts that need their own head query, by node id. */
  private readonly areaCounts = signal<ReadonlyMap<string, number>>(new Map());
  private readonly areaCountsAsked = new Set<string>();
  private areaCountsBuild = '';
  /** Ship manufacturers for the "Hersteller" sub list. */
  private readonly shipMakers = signal<readonly { code: string; label: string }[]>([]);
  /** Package D: in-game offers per row, ships from one shared UEX price table. */
  protected readonly rowOffers = new BrowseOffers(inject(UexShopService));
  /** Offers per ship row that is sold somewhere, cheapest first. */
  readonly shipOffers = computed(() => new Map([...this.rowOffers.ships()].filter(([, o]) => o.length > 0)));
  /** The row whose "where to buy" panel is open. */
  readonly buyOpen = signal<string | null>(null);
  /** The row whose action line is unfolded on a phone (one at a time). */
  readonly actsOpen = signal<string | null>(null);
  toggleActs(slug: string): void {
    this.actsOpen.update((cur) => (cur === slug ? null : slug));
  }
  /** Rows of these kinds can be bought in game (UEX). */
  readonly buyable = computed(() => ['ship', 'weapon', 'component', 'item', 'ammunition'].includes(this.kind()));
  /** Offers per row for the open panel ([] = sold nowhere); absent = loading or failed. */
  readonly buyOffers = computed(() => (this.kind() === 'ship' ? this.rowOffers.ships() : this.rowOffers.entities()));
  private readonly auecFormat = computed(() => new Intl.NumberFormat(this.dataLang() === 'de' ? 'de-DE' : 'en-US', { maximumFractionDigits: 0 }));
  /** Ship-only facet (package B): RSI role, '' = all roles. */
  readonly shipRole = signal<ShipRole | ''>('');
  /** Ship-only facet (package B): crew band, '' = any crew. */
  readonly crewBand = signal<CrewBand | ''>('');
  readonly shipRoles = SHIP_ROLES;
  readonly crewSegments: readonly ScSegmentOption[] = [
    { value: 'all', labelKey: 'codex.crewBand.all' },
    ...CREW_BANDS.map((b) => ({ value: b, labelKey: 'codex.crewBand.' + b })),
  ];
  /** Blueprint-only facet — raw CIG bucket, '' = all. */
  readonly blueprintCategory = signal('');
  /** Buckets actually present in the build (loaded once, data-driven). */
  readonly blueprintCategoryOptions = signal<string[]>([]);
  /**
   * Blueprint-only sub-filter (prio 4): Alle · Zu Fuß · Fahrzeug, above the raw
   * category select. `?group=fps|vehicle` presets it from the AN BORD / IM
   * HANGAR archive links — see codex-landing.component.
   */
  readonly blueprintGroup = signal<BlueprintGroup>('');
  readonly blueprintGroupOptions: readonly ScSegmentOption[] = [
    { value: 'all', labelKey: 'blueprint.group.all' },
    { value: 'fps', labelKey: 'blueprint.group.fps' },
    { value: 'vehicle', labelKey: 'blueprint.group.vehicle' },
  ];
  /**
   * Categories the active group covers. Empty for "Alle" (no extra filter). A
   * single-category select value OUTSIDE the group wins over the group — see
   * `buildFilters`.
   */
  readonly blueprintGroupCategories = computed(() =>
    blueprintCategoriesForGroup(this.blueprintGroup(), this.blueprintCategoryOptions()),
  );

  /** Rows exactly as the server returned them, before display-level folding. */
  private readonly rawRows = signal<CodexListRow[]>([]);
  private readonly serverTotal = signal(0);
  /** Rows the first page brought: the new entries and the rest's first page can be more than PAGE_SIZE. */
  private readonly firstPageSize = signal(PAGE_SIZE);

  /**
   * What the grid renders, after three display-level passes: near-identical
   * variant records collapsed into one card each (admin feedback 8cd0aed7 —
   * see codex-variant-fold), then livery families collapsed into their base
   * record (feedback d5e39f86 — see codex-skin-group), then, for ships,
   * edition families collapsed into theirs (feedback 77ecad2a — see
   * codex-edition-group). The order is load-bearing; both grouping passes need
   * the base name to be unambiguous, which the variant fold is what makes it.
   * Ticking "include variants" — the control that already means "show me the
   * raw records" — turns ALL of them off.
   */
  readonly rows = computed<CodexGridRow[]>(() => {
    if (this.includeVariants()) {
      const raw = this.rawRows().map((r) => ({
        ...r,
        foldedClassNames: [] as readonly string[],
        skinVariants: [] as readonly SkinVariantRef[],
        editions: [] as readonly EditionRef[],
      }));
      return this.newFirst(this.rankFirstPage(raw));
    }
    const grouped = groupSkinRows(foldVariantRows(this.rawRows(), (r) => this.cardName(r)));
    // Edition grouping reads a class-name lineage only the vehicle catalog
    // carries, so it stays off every other kind.
    const rows: CodexGridRow[] =
      this.kind() === 'ship'
        ? groupEditionRows(grouped)
        : grouped.map((r) => ({ ...r, editions: [] as readonly EditionRef[] }));
    // The server answers alphabetically; a search puts the exact and prefix
    // matches first ("gladius" → Gladius before Gladius Valiant before a
    // Pirate edition), the server order breaking ties.
    return this.newFirst(this.rankFirstPage(rows));
  });

  /** Stable: entries new in this patch move to the front in the order they were listed, nothing else moves. */
  private newFirst<T extends CodexGridRow>(rows: T[]): T[] {
    const added = this.newNames();
    if (!this.sortNew() || added?.kind !== this.kind() || !added.names.size) return rows;
    const isNew = (r: T): boolean => added.names.has(r.classNameSlug);
    return [...rows.filter(isNew), ...rows.filter((r) => !isNew(r))];
  }

  /**
   * Relevance order for the FIRST page only; later pages append in server
   * order. Re-ranking everything on "load more" made a page-2 match jump above
   * cards the reader had already scrolled past (redteam R6).
   */
  private rankFirstPage<T extends CodexGridRow>(rows: T[]): T[] {
    const term = this.searchTerm();
    if (!term) return rows;
    const firstPage = new Set(this.rawRows().slice(0, this.firstPageSize()).map((r) => r.classNameSlug));
    const head = rows.filter((r) => firstPage.has(r.classNameSlug));
    const tail = rows.filter((r) => !firstPage.has(r.classNameSlug));
    return [...rankBySearch(term, head, (r) => [this.cardName(r), r.nameLocalized], (r) => [r.classNameSlug]), ...tail];
  }
  /**
   * Result count with the folded-away duplicates subtracted. Only the loaded
   * pages can be folded, so this is a lower bound on the server count, never
   * below what is actually on screen.
   */
  /** Rows in the DOM while the first list is still being built in slices; Infinity once it stands. */
  private readonly rowCap = signal(Infinity);
  readonly shownRows = computed<CodexGridRow[]>(() => {
    const rows = this.rows();
    const cap = this.rowCap();
    return cap >= rows.length ? rows : rows.slice(0, cap);
  });

  readonly total = computed(() =>
    Math.max(this.rows().length, this.serverTotal() - (this.rawRows().length - this.rows().length)),
  );
  /** More pages left on the server — measured on the RAW rows, not the folded ones. */
  readonly hasMore = computed(() => this.rawRows().length < this.serverTotal());
  readonly loading = signal(false);
  /** i18n key, never raw text. */
  readonly error = signal<string | null>(null);
  private cursor: ListCursor = LIST_START;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private loadSeq = 0;

  // Facet options: the complete set from `codex_facet_values` (AUD-063) when it
  // loaded, else the row-derived options from whatever pages happen to be
  // loaded for the active kind (also the fallback while the RPC is in flight,
  // and forever on a build that predates the migration).
  private readonly serverFacets = signal<CodexFacetValues | null>(null);
  /**
   * Manufacturer facet — spelled-out labels over the promoted code as the
   * filter value. See `manufacturerFacetOptions`.
   */
  readonly manufacturerOptions = computed(() => {
    const server = this.serverFacets();
    if (!server) return manufacturerFacetOptions(this.rows(), this.dataLang());
    const lang = this.dataLang();
    return [...server.manufacturers]
      .map((m) => ({ code: m.code, label: manufacturerLabel({ manufacturerCode: m.code, payload: { manufacturer: { name: m.name } } }, lang) ?? m.code }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });
  readonly sizeOptions = computed(() => {
    if (this.kind() === 'weapon' && this.weaponGroup()) {
      const groupSizes = weaponGroupSizes(this.weaponFacets(), this.weaponGroup(), this.weaponSubGroup());
      if (groupSizes.length > 0) return groupSizes;
    }
    const server = this.serverFacets();
    if (server) return server.sizes.map(String);
    return uniqSorted(this.rows().map((r) => (r.size != null ? String(r.size) : null))).sort(
      (a, b) => Number(a) - Number(b),
    );
  });
  readonly gradeOptions = computed(() => {
    const server = this.serverFacets();
    return server ? server.grades : uniqSorted(this.rows().map((r) => r.grade));
  });
  readonly componentKindOptions = computed(() => {
    const server = this.serverFacets();
    if (server) return COMPONENT_KINDS.filter((k) => server.componentKinds.includes(k));
    const present = new Set(this.rows().map((r) => r.componentKind).filter(Boolean));
    return COMPONENT_KINDS.filter((k) => present.has(k));
  });

  /**
   * The facets in the themed select's shape: raw values ride in `label`,
   * translatable ones in `labelKey`. Always includes the currently selected
   * value even when the (server or row-derived) facet list does not carry it
   * — e.g. a URL/route param naming a value outside the loaded pages, or the
   * server facet read still in flight — so `sc-select` never silently reverts
   * a real selection to "None".
   */
  private withSelected(options: ScSelectOption[], selected: string): ScSelectOption[] {
    if (!selected || options.some((o) => o.value === selected)) return options;
    return [...options, { value: selected, labelKey: '', label: selected }];
  }
  readonly manufacturerSelect = computed<ScSelectOption[]>(() =>
    this.withSelected(
      this.manufacturerOptions().map((m) => ({ value: m.code, labelKey: '', label: m.label })),
      this.manufacturer(),
    ),
  );
  readonly sizeSelect = computed<ScSelectOption[]>(() =>
    this.withSelected(
      this.sizeOptions().map((s) => ({ value: s, labelKey: '', label: 'S' + s })),
      this.size(),
    ),
  );
  readonly gradeSelect = computed<ScSelectOption[]>(() =>
    this.withSelected(
      this.gradeOptions().map((g) => ({ value: g, labelKey: '', label: g })),
      this.grade(),
    ),
  );
  readonly componentKindSelect = computed<ScSelectOption[]>(() => {
    const options = this.componentKindOptions().map((c) => ({
      value: c,
      labelKey: 'codex.componentKind.' + c,
    }));
    const selected = this.componentKind();
    if (!selected || options.some((o) => o.value === selected)) return options;
    return [...options, { value: selected, labelKey: 'codex.componentKind.' + selected }];
  });
  // categoryLabel() reads the data language, so this recomputes on a DE/EN switch.
  readonly blueprintCategorySelect = computed<ScSelectOption[]>(() =>
    this.blueprintCategoryOptions().map((c) => ({ value: c, labelKey: '', label: this.categoryLabel(c) })),
  );
  readonly weaponSuperGroups = WEAPON_SUPER_GROUPS;
  /** The rail only makes sense on the weapon category. */
  readonly showsWeaponGroups = computed(() => !this.isUpcoming() && this.kind() === 'weapon');
  /**
   * Counts per bucket, split by the variant toggle so the badge always matches
   * what the query will return. Empty until the facet read lands (and after a
   * failed one) — the template then simply renders a badge-less pill.
   */
  private readonly weaponGroupCounts = computed(() =>
    countWeaponGroups(
      this.includeVariants() ? this.weaponFacets() : this.weaponFacets().filter((r) => !r.isVariant),
    ),
  );
  /**
   * Sub-categories of the active super category, empty buckets dropped, or null
   * when no super category is picked — the template's `@if (…; as subs)` then
   * collapses the second level away entirely.
   */
  readonly activeWeaponSubGroups = computed<readonly WeaponSubGroup[] | null>(() => {
    const sup: WeaponSuperGroup | null = weaponSuperGroup(this.weaponGroup());
    if (!sup) return null;
    const counts = this.weaponGroupCounts();
    // Before the counts arrive there is nothing to prune against, so show the
    // full set rather than an empty rail.
    if (counts.size === 0) return sup.subGroups;
    const present = sup.subGroups.filter((g) => (counts.get(weaponGroupKey(sup.id, g.id)) ?? 0) > 0);
    return present.length > 0 ? present : null;
  });

  readonly supportsVariants = computed(
    () => this.kind() !== 'ammunition' && this.kind() !== 'manufacturer' && this.kind() !== 'blueprint',
  );

  readonly hasActiveFilters = computed(
    () =>
      !!this.manufacturer() ||
      !!this.size() ||
      !!this.grade() ||
      !!this.componentKind() ||
      !!this.weaponGroup() ||
      !!this.blueprintCategory() ||
      !!this.blueprintGroup() ||
      !!this.shipRole() ||
      !!this.crewBand() ||
      this.includeVariants() ||
      this.activeRanges() > 0,
  );

  /**
   * True when the build carries blueprints but zero recipe rows — the list is
   * still useful (names, tiers, craft times) but every detail page will be
   * ingredient-less, so say so instead of looking broken.
   */
  readonly blueprintRecipesMissing = computed(() => {
    if (this.kind() !== 'blueprint') return false;
    const counts = this.svc.build()?.entityCounts as Record<string, unknown> | undefined;
    if (!counts) return false;
    const blueprints = counts['blueprints'];
    const ingredients = counts['blueprint_ingredients'];
    return typeof blueprints === 'number' && blueprints > 0 && ingredients === 0;
  });

  /** Craft-time badge for a blueprint card, or null when unknown. */
  craftTimeLabel(r: CodexListRow): string | null {
    return formatCraftTime(r.craftTimeSec);
  }

  /** The active facets as the shell bar's removable tokens (beta shell, "Satinkante" bar). */
  readonly barTokens = computed<readonly BarFilterToken[]>(() => {
    const out: BarFilterToken[] = [];
    const add = (id: string, labelKey: string, value: string | null, remove: () => void) =>
      out.push({ id, labelKey, value, remove });
    const mfr = this.manufacturer();
    if (mfr) {
      const label = this.manufacturerOptions().find((m) => m.code === mfr)?.label ?? mfr;
      add('manufacturer', 'codex.filters.manufacturer', label, () => this.setManufacturer(''));
    }
    if (this.kind() === 'ship' && this.fitsItem()) {
      add('fits', 'codex.filters.fits', this.fitsName() ?? this.fitsItem(), () => this.fitsItem.set(''));
    }
    if (this.kind() === 'weapon' && this.ammoOf()) add('ammo', 'codex.filters.ammo', this.ammoOf(), () => this.ammoOf.set(''));
    if (this.freshMode() && this.freshAvailable()) {
      add('fresh', this.patchNew() ? 'codex.browse.newFilter' : 'codex.browse.freshFilter', null, () => this.setFreshMode(null));
    }
    if (this.ownedOnly() && this.ownedAvailable()) add('own', 'blueprint.owned.filter', null, () => this.setOwnedOnly(false));
    if (this.size()) add('size', 'codex.filters.size', 'S' + this.size(), () => this.setSize(''));
    if (this.grade()) add('grade', 'codex.filters.grade', this.grade(), () => this.setGrade(''));
    if (this.componentKind()) add('componentKind', 'codex.filters.componentKind', this.componentKind(), () => this.setComponentKind(''));
    if (this.weaponGroup()) {
      add('weaponGroup', 'fusionBar.filter.weaponGroup', this.weaponSubGroup() || this.weaponGroup(), () => {
        this.weaponGroup.set('');
        this.weaponSubGroup.set('');
      });
    }
    if (this.blueprintGroup()) add('blueprintGroup', 'codex.filters.blueprintGroup', this.blueprintGroup(), () => this.setBlueprintGroup(''));
    if (this.blueprintCategory()) add('blueprintCategory', 'blueprint.filters.category', this.blueprintCategory(), () => this.setBlueprintCategory(''));
    if (this.shipRole()) {
      add('role', 'codex.filters.role', this.t.instant('codex.shipRole.' + this.shipRole()) as string, () => this.setShipRole(''));
    }
    if (this.crewBand()) {
      add('crew', 'codex.filters.crew', this.t.instant('codex.crewBand.' + this.crewBand()) as string, () => this.setCrewBand(''));
    }
    if (this.includeVariants()) add('variants', 'fusionBar.filter.variants', null, () => this.setIncludeVariants(false));
    const ranges = this.ranges();
    for (const d of this.rangeDefs()) {
      const b = ranges[d.key];
      if (b) add('range-' + d.key, d.labelKey, rangeTokenValue(b.min, b.max, d.unit), () => this.clearRange(d.key));
    }
    return out;
  });

  /** The bar panel's checkbox columns (beta shell, concept r8 d2-s4): the same facets as the toolbar. */
  readonly barFacets = computed<readonly BarFacet[]>(() => {
    const out: BarFacet[] = [];
    if (this.kind() === 'ship') {
      out.push({
        id: 'role', labelKey: 'codex.filters.role',
        options: SHIP_ROLES.map((r) => ({ value: r, labelKey: 'codex.shipRole.' + r })),
        selected: this.shipRole() || null, set: (v) => this.setShipRole(v ?? ''),
      });
      out.push({
        id: 'crew', labelKey: 'codex.filters.crew',
        options: CREW_BANDS.map((b) => ({ value: b, labelKey: 'codex.crewBand.' + b })),
        selected: this.crewBand() || null, set: (v) => this.setCrewBand(v ?? ''),
      });
    }
    const mfrs = this.manufacturerOptions();
    if (mfrs.length) {
      out.push({
        id: 'manufacturer', labelKey: 'codex.filters.manufacturer',
        options: mfrs.map((m) => ({ value: m.code, label: m.label })),
        selected: this.manufacturer() || null, set: (v) => this.setManufacturer(v ?? ''),
      });
    }
    if (this.sizeOptions().length > 1 || this.size()) {
      out.push({
        id: 'size', labelKey: 'codex.filters.size',
        options: this.sizeOptions().map((s) => ({ value: s, label: 'S' + s })),
        selected: this.size() || null, set: (v) => this.setSize(v ?? ''),
      });
    }
    if (this.gradeOptions().length > 1 || this.grade()) {
      out.push({
        id: 'grade', labelKey: 'codex.filters.grade',
        options: this.gradeOptions().map((g) => ({ value: g, label: g })),
        selected: this.grade() || null, set: (v) => this.setGrade(v ?? ''),
      });
    }
    if (this.kind() === 'component' && this.componentKindOptions().length) {
      out.push({
        id: 'componentKind', labelKey: 'codex.filters.componentKind',
        options: this.componentKindOptions().map((c) => ({ value: c, labelKey: 'codex.componentKind.' + c })),
        selected: this.componentKind() || null, set: (v) => this.setComponentKind(v ?? ''),
      });
    }
    // The "Bereich" tree's deeper levels (weapon groups, armor slots) have no kind-switch row in the
    // bar, so the panel carries them as facets: with the phone sheet gone nothing may get lost (d-filter).
    if (this.kind() === 'weapon') {
      out.push({
        id: 'weaponGroup', labelKey: 'codex.weaponGroup.superAria',
        options: WEAPON_SUPER_GROUPS.map((g) => ({ value: g.id, labelKey: 'codex.weaponGroup.super.' + g.id })),
        selected: this.weaponGroup() || null,
        set: (v) => {
          this.weaponGroup.set(v ?? '');
          this.weaponSubGroup.set('');
        },
      });
      const subs = this.activeWeaponSubGroups();
      if (this.weaponGroup() && subs?.length) {
        out.push({
          id: 'weaponSubGroup', labelKey: 'codex.weaponGroup.subAria',
          options: subs.map((s) => ({ value: s.id, labelKey: 'codex.weaponGroup.' + this.weaponGroup() + '.' + s.id })),
          selected: this.weaponSubGroup() || null, set: (v) => this.weaponSubGroup.set(v ?? ''),
        });
      }
    }
    if (this.category() === ARMOR_CATEGORY) {
      out.push({
        id: 'armorSlot', labelKey: 'fps.filters.armorSlot',
        options: ARMOR_SLOT_IDS.map((id) => ({ value: id, labelKey: 'codex.landing.paperdoll.' + id })),
        selected: this.armorSlot() || null, set: (v) => this.armorSlot.set(v ?? ''),
      });
    }
    if (this.kind() === 'blueprint') {
      out.push({
        id: 'blueprintGroup', labelKey: 'codex.filters.blueprintGroup',
        options: this.blueprintGroupOptions.filter((o) => o.value !== 'all').map((o) => ({ value: o.value, labelKey: o.labelKey })),
        selected: this.blueprintGroup() || null, set: (v) => this.setBlueprintGroup(v ?? ''),
      });
      if (this.blueprintCategoryOptions().length) {
        out.push({
          id: 'blueprintCategory', labelKey: 'blueprint.filters.category',
          options: this.blueprintCategoryOptions().map((c) => ({ value: c, label: this.categoryLabel(c) })),
          selected: this.blueprintCategory() || null, set: (v) => this.setBlueprintCategory(v ?? ''),
        });
      }
    }
    if (this.supportsVariants()) {
      out.push({
        id: 'variants', labelKey: 'fusionBar.filter.options',
        options: [{ value: 'on', labelKey: 'codex.filters.includeVariants' }],
        selected: this.includeVariants() ? 'on' : null, set: (v) => this.setIncludeVariants(v === 'on'),
      });
    }
    return out;
  });

  constructor() {
    // The share button copies this exact view: the filters live in the query string, the anchor in the fragment.
    inject(PageCornerService).setShare({ url: () => globalThis.location.href }, inject(DestroyRef));
    // A filter the reader turned on (not one the URL arrived with): one event per rise of the count.
    let seenFilters: number | null = null;
    effect(() => {
      const n = this.activeFilterCount();
      const kind = this.kind();
      if (seenFilters !== null && n > seenFilters) untracked(() => this.analytics.track('codex:filter_change', { kind, filter_count: n }));
      seenFilters = n;
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.searchTimer) clearTimeout(this.searchTimer);
    });
    this.sliceFirstList();
    // The entrance plays for the first fill of the list only: the rows take their turn after the sidebar (or right away when
    // the data arrived late), and the whole motion class is dropped when the last pop has landed.
    let filled = false;
    effect(() => {
      if (filled || !this.go() || this.listLength() === 0) return;
      filled = true;
      untracked(() => {
        const elapsed = typeof performance !== 'undefined' ? performance.now() - this.goAt : 0;
        const base = Math.max(300, 1350 - elapsed);
        this.rowBase.set(base);
        const end = setTimeout(() => this.entering.set(false), base + this.ROW_POPS * 70 + 900);
        this.entryTimer = end;
      });
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.entryTimer) clearTimeout(this.entryTimer);
    });
    // Starts the entrance: at once when the index is its own page; as the lower half of /codex ("Mehr in Codex") when its top
    // first comes into view, once. Sections appear once: scrolling back up and down never replays it.
    const start = (): void => {
      this.goAt = typeof performance !== 'undefined' ? performance.now() : 0;
      this.go.set(true);
    };
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (!this.enter()) return;
      if (this.headingLevel() === 1 || typeof IntersectionObserver === 'undefined') {
        start();
        return;
      }
      const io = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          io.disconnect();
          start();
        },
        { rootMargin: '0px 0px -35% 0px' },
      );
      io.observe(this.hostEl.nativeElement);
      destroyRef.onDestroy(() => io.disconnect());
    });
    this.fitAreaPanel();
    // Beta shell: kind switch, filter tokens, hit count and the panel footer live in the bar.
    inject(DestroyRef).onDestroy(
      inject(ShellChromeService).registerFilters(this, () => ({
        count: this.isUpcoming() || this.loading() ? null : this.total(),
        kindTotal: this.isUpcoming() ? null : this.kindCount(this.kind()),
        tokens: this.barTokens(),
        facets: this.isUpcoming() ? [] : this.barFacets(),
        extra: !this.isUpcoming() && this.rangeDefs().length ? (this.rangesTpl() ?? null) : null,
        reset: () => this.resetFilters(),
      })),
    );
    // The Fusion bar's typed term filters this list live (concept 2026-10-29, a-s2).
    inject(DestroyRef).onDestroy(
      this.chrome.registerPageSearch(this, (term) => {
        if (this.isUpcoming()) this.rsi.query.set(term.trim());
        else this.onSearchInput(term);
      }),
    );
    // The bar's search knows which list the reader is in (its kind chip); armour is a part of the items.
    effect(() => {
      const c = this.category();
      this.chrome.setCodexKind(this.inView() ? (c === ARMOR_CATEGORY ? 'item' : c) : null);
    });
    inject(DestroyRef).onDestroy(() => this.chrome.setCodexKind(null));
    // Package D: in-game prices for the ship rows on screen.
    effect(() => {
      const rows = this.rows();
      if (this.kind() !== 'ship') return;
      untracked(() => void this.rowOffers.loadShips(rows.map((r) => this.offerRow(r))));
    });
    // Package C: the tree's finer counts for the open part of the tree.
    effect(() => {
      const category = this.category();
      const show = this.codexPrefs.showNonUsable();
      const build = this.svc.build();
      untracked(() => {
        if (!build) return;
        void this.loadAreaCounts(category, show);
      });
    });
    // Silhouettes for the rows on screen (u2), batched per page.
    effect(() => {
      const rows = this.rows();
      this.category();
      untracked(() => void this.loadSilhouettes(rows));
    });
    // A new LIVE build replaced the one on screen (tab came back): reload.
    reloadOnBuildRefresh(this.svc, () => this.runQuery(true));
    // Keep the data language in sync with UI language switches. (#50)
    this.t.onLangChange
      .pipe(takeUntilDestroyed())
      .subscribe((e) => this.dataLang.set(toLang(e.lang)));
    // Re-query whenever kind, search term or any facet changes.
    effect(() => {
      // track dependencies
      this.kind();
      this.category();
      this.armorSlot();
      this.searchTerm();
      this.manufacturer();
      this.fitsItem();
      this.ammoOf();
      this.freshMode();
      this.sortNew();
      this.ownedKey();
      this.size();
      this.grade();
      this.componentKind();
      this.weaponGroup();
      this.weaponSubGroup();
      this.includeVariants();
      this.blueprintCategory();
      this.blueprintGroup();
      this.shipRole();
      this.crewBand();
      this.itemGroup();
      this.ammoGroup();
      this.ranges();
      this.runQuery(true);
    });

    // Mirror the list state into the URL (replaceUrl): Back from a detail page,
    // a reload or a shared link lands on the same list, not on ships again.
    effect(() => {
      const queryParams = this.urlParams();
      if (!this.routeApplied()) return;
      untracked(() => this.writeUrl(queryParams));
    });

    // Other categories' matches for the current search term (feedback #7).
    effect(() => {
      const term = this.searchTerm().trim();
      const active = this.category();
      untracked(() => void this.loadCrossHits(term, active));
    });

    // The values the ranges compare, for FPS weapons and armour only.
    effect(() => {
      const cat = this.rangeCategory();
      const build = this.svc.build();
      untracked(() => {
        if (cat && build) void this.ensureRangeValues(cat);
      });
    });
    // Ranges belong to one category (damage vs mass): leaving it drops them. The route's own
    // ranges are applied before this first looks.
    effect(() => {
      const cat = this.rangeCategory();
      if (!this.routeApplied()) return;
      if (this.rangesOf !== undefined && cat !== this.rangesOf) untracked(() => this.clearRanges());
      this.rangesOf = cat;
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.rangeTimer) clearTimeout(this.rangeTimer);
    });

    // Complete facet values for the active kind's dropdowns (AUD-063) — reread
    // on a kind switch or a build/patch switch; the row-derived fallback keeps
    // the dropdowns usable while this is in flight.
    effect(() => {
      const kind = this.kind();
      const build = this.svc.build();
      untracked(() => void this.loadFacetValues(kind, build?.id));
    });
  }

  private facetValuesSeq = 0;

  /** Loads the complete facet values for one kind; null (server error / not yet deployed) clears to the row-derived fallback. */
  private async loadFacetValues(kind: CodexKind, buildId: string | undefined): Promise<void> {
    if (!buildId) {
      this.serverFacets.set(null);
      return;
    }
    const seq = ++this.facetValuesSeq;
    try {
      const values = await this.svc.facetValues(kind);
      if (seq === this.facetValuesSeq) this.serverFacets.set(values);
    } catch {
      if (seq === this.facetValuesSeq) this.serverFacets.set(null);
    }
  }

  /** The category the current ranges belong to; undefined until the route's state is applied. */
  private rangesOf: FpsRangeCategory | null | undefined;

  /** Set once the route's state is applied — before that the URL is the source, not the target. */
  private readonly routeApplied = signal(false);

  /** Matches for the current search in the OTHER data categories, largest first. */
  readonly crossHits = signal<{ kind: CodexKind; count: number }[]>([]);
  private crossSeq = 0;

  private async loadCrossHits(term: string, active: CodexCategory): Promise<void> {
    const seq = ++this.crossSeq;
    // The previous term's counts must not stay clickable while this one loads.
    this.crossHits.set([]);
    // Three characters: below that the trigram index can't help and every
    // count would scan a whole table.
    if (term.length < 3) return;
    const others = CODEX_KINDS.filter((k) => k !== active && !(active === ARMOR_CATEGORY && k === 'item') && !this.isComingSoon(k));
    try {
      const counts = await this.svc.countSearchMatches(term, others);
      if (seq !== this.crossSeq) return;
      this.crossHits.set(
        [...counts.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count),
      );
    } catch {
      // Advisory only: without the counts the page is exactly what it was.
      if (seq === this.crossSeq) this.crossHits.set([]);
    }
  }

  /** The list state as URL query keys (null drops a key): the URL mirror effect and the phone sheet's close read it. */
  private urlParams(): Record<string, string | null> {
    return {
      kind: this.category(),
      // The upcoming grid owns its own search box (on the RSI feed service).
      q: (this.isUpcoming() ? this.rsi.query() : this.searchTerm()) || null,
      mfr: this.manufacturer() || null,
      fits: this.kind() === 'ship' ? this.fitsItem() || null : null,
      ammo: this.kind() === 'weapon' ? this.ammoOf() || null : null,
      fresh: !this.freshAvailable() ? null : this.patchNew() ? 'new' : this.patchFresh() ? '1' : null,
      sort: this.sortNew() ? 'new' : null,
      own: this.ownedOnly() && this.kind() === 'blueprint' ? '1' : null,
      size: this.size() || null,
      grade: this.grade() || null,
      ck: this.componentKind() || null,
      wg: this.weaponGroup() || null,
      wsg: this.weaponSubGroup() || null,
      bpc: this.blueprintCategory() || null,
      group: this.blueprintGroup() || null,
      ig: this.category() === 'item' ? this.itemGroup() || null : null,
      ag: this.kind() === 'ammunition' ? this.ammoGroup() || null : null,
      role: this.kind() === 'ship' ? this.shipRole() || null : null,
      crew: this.kind() === 'ship' ? this.crewBand() || null : null,
      slot: this.category() === ARMOR_CATEGORY ? this.armorSlot() || null : null,
      v: this.includeVariants() ? '1' : null,
      // Value ranges (r9-d-filters), the keys of /codex/fps: every key of both categories, so
      // a list without ranges (or another category) drops them.
      ...rangesToQuery(this.ranges()),
      // Superseded by wg — a landing link's weaponClass must not linger.
      weaponClass: null,
    };;
  }

  /**
   * Closes the phone filter sheet. A range still in its typing pause applies now, and once the sheet's history
   * entry is gone the list state is mirrored again: while the sheet was open every URL write landed on the sheet's
   * own entry, and its step back restored the URL from before it (r11-oq-phone-filters: lost on reload and sharing).
   */
  /** When the sheet's history step back has landed (a seam for the spec). */
  protected historySettled: () => Promise<void> = popupHistorySettled;

  closeFilters(): void {
    if (this.rangeTimer) {
      clearTimeout(this.rangeTimer);
      this.rangeTimer = null;
      this.appliedRangeTexts.set(this.rangeTexts());
    }
    this.filtersOpen.set(false);
    afterNextRender(
      () => {
        void this.historySettled().then(() => {
          if (this.routeApplied() && !this.filtersOpen()) this.writeUrl(untracked(() => this.urlParams()));
        });
      },
      { injector: this.injector },
    );
  }

  private writeUrl(queryParams: Record<string, string | null>): void {
    // The first q change after a committed search opens a new history entry,
    // so Back returns to the committed query; keystrokes replace it (L33).
    const push = this.pushNextQuery && (queryParams['q'] ?? null) !== this.committedQuery;
    if (push) this.pushNextQuery = false;
    mirrorQueryParams(this.router, this.route, this.location, queryParams, push);
  }

  /** The last search the user committed (Enter or ~1 s idle), null for none. */
  private committedQuery: string | null = null;
  private pushNextQuery = false;
  private commitTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Commit the typed search (Enter, or the idle timer): the term applies now,
   * and the NEXT different query gets its own history entry (audit L33).
   */
  commitSearch(): void {
    if (this.commitTimer) clearTimeout(this.commitTimer);
    this.commitTimer = null;
    const term = this.searchInput().trim();
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTerm.set(term);
    const q = term || null;
    if (q === this.committedQuery) return;
    // Enter within the typing pause: the address still holds the last committed search, which keeps its entry.
    if (this.pushNextQuery) mirrorQueryParams(this.router, this.route, this.location, this.urlParams(), true);
    this.committedQuery = q;
    this.pushNextQuery = q !== null;
  }

  async ngOnInit(): Promise<void> {
    this.applyRoute(pageAddress(this.router, this.route, this.location)?.query ?? this.route.snapshot.queryParamMap);
    this.routeApplied.set(true);
    const arrivals = onPageArrival(this.router, this.route, this.location, (to) => this.onArrival(to));
    this.destroyRef.onDestroy(() => arrivals.unsubscribe());
    // RSI artwork for ship cards + the upcoming badge count. Advisory and
    // silent: a failure just leaves the datamined renders as they were.
    void this.rsi.ensureLoaded();
    await this.svc.loadCurrentBuild();
    void this.loadArmorCounts();
    void this.loadShipMakers();
    await this.loadBlueprintCategories();
    if (this.kind() === 'weapon') await this.loadWeaponFacets();
  }

  private applyRoute(q: ParamMap): void {
    this.applyRouteCategory(q);
    this.applyRouteFacets(q);
    this.applyRouteQuery(q);
    this.applyRouteState(q);
  }

  /**
   * A link or Back/Forward led to this list while it is on screen (the router keeps the component): the
   * list becomes what the address says, and a facet it does not name is off.
   */
  private onArrival({ query, merged }: PageArrival): void {
    const state = this.urlParams();
    if (merged) {
      mirrorQueryParams(this.router, this.route, this.location, state);
      return;
    }
    if (Object.entries(state).every(([key, value]) => (query.get(key) || null) === value)) return;
    this.clearSearch();
    this.rsi.query.set('');
    this.resetFilters();
    for (const facet of [this.fitsItem, this.ammoOf, this.itemGroup, this.ammoGroup]) facet.set('');
    this.setCategory((this.route.snapshot.data['category'] as CodexCategory | undefined) ?? 'ship');
    this.applyRoute(query);
    this.rangesOf = this.rangeCategory();
    // The arrived search is a committed one: the next different search gets its own history entry.
    this.committedQuery = query.get('q')?.trim() || null;
    this.pushNextQuery = this.committedQuery !== null;
  }

  /**
   * Category counts for the weapon rail. Advisory: a failure (or a build with
   * no weapons) just leaves the pills without a badge — the rail itself keeps
   * filtering, because the filter runs on the server, not on these rows.
   */
  private async loadWeaponFacets(): Promise<void> {
    if (this.weaponFacets().length > 0) return;
    try {
      this.weaponFacets.set(await this.svc.weaponFacets());
    } catch {
      this.weaponFacets.set([]);
    }
  }

  /**
   * Preselect a category from the route: `data.category` (the legacy
   * `/codex/upcoming` deep link, kept alive for the Verse-News CTA and any
   * bookmark) or `?kind=` on `/codex/index`. Unknown values are ignored.
   */
  private applyRouteCategory(q: ParamMap): void {
    // An explicit ?kind= wins over the route's preset: /codex/upcoming?kind=ship
    // is a reader who switched to ships there, and Back must bring ships back.
    const wanted = (q.get('kind') ?? this.route.snapshot.data['category'] ?? '') as string;
    const match = this.categories.find((c) => c === wanted);
    if (match) this.setCategory(match);
  }

  /**
   * Presets from the AN BORD / IM HANGAR archive quick-access links (prio 3):
   * `?group=fps|vehicle` narrows the blueprint category to that group,
   * `?weaponClass=Ship|FPS` picks the matching weapon super category. Must
   * run AFTER `applyRouteCategory` — `setKind` resets both facets, and a
   * preset applied before that reset would just be wiped again.
   */
  private applyRouteFacets(q: ParamMap): void {
    if (this.kind() === 'blueprint') {
      const group = q.get('group');
      if (group === 'fps' || group === 'vehicle') this.blueprintGroup.set(group);
    }
    if (this.kind() === 'weapon') {
      const weaponClass = q.get('weaponClass');
      if (weaponClass === 'Ship') this.weaponGroup.set('ship');
      else if (weaponClass === 'FPS') this.weaponGroup.set('fps');
    }
  }

  /**
   * Seed the search box from `?q=`, so a link can point at ONE entry instead of
   * dropping the reader into an unfiltered list. Routed to whichever search box
   * is actually on screen: the upcoming grid owns its own filter (on the shared
   * feed service), every other category uses this component's box.
   *
   * Must run AFTER `applyRouteCategory` — it decides which box that is.
   */
  private applyRouteQuery(params: ParamMap): void {
    const q = (params.get('q') ?? '').trim();
    if (!q) return;
    if (this.isUpcoming()) {
      this.rsi.query.set(q);
      return;
    }
    this.searchInput.set(q);
    this.searchTerm.set(q);
  }

  /**
   * The rest of a list the reader left (see the URL effect in the constructor):
   * facets, weapon rail and the variant switch. Runs after the category is set,
   * because switching the category resets the facets.
   */
  private applyRouteState(q: ParamMap): void {
    const take = (key: string, set: (v: string) => void) => {
      const v = q.get(key);
      if (v) set(v);
    };
    take('mfr', (v) => this.manufacturer.set(v));
    const cls = /^[\w.-]{1,120}$/;
    if (this.kind() === 'ship') take('fits', (v) => cls.test(v) && this.fitsItem.set(v));
    if (this.kind() === 'weapon') take('ammo', (v) => cls.test(v) && this.ammoOf.set(v));
    // A size is a number: `?size=abc` from a typed link used to reach the
    // query as `size=eq.NaN` and put an error card over the list.
    take('size', (v) => /^\d{1,2}$/.test(v) && this.size.set(v));
    take('grade', (v) => this.grade.set(v));
    if (this.kind() === 'component') take('ck', (v) => this.componentKind.set(v));
    if (this.kind() === 'weapon') {
      take('wg', (v) => WEAPON_SUPER_GROUPS.some((g) => g.id === v) && this.weaponGroup.set(v));
      take('wsg', (v) => {
        // Legacy links carry the sub group alone (?wsg=utility): infer its super group.
        if (!this.weaponGroup()) {
          const sup = inferWeaponSuperGroup(v);
          if (!sup) return;
          this.weaponGroup.set(sup);
        }
        if (weaponSuperGroup(this.weaponGroup())?.subGroups.some((s) => s.id === v)) this.weaponSubGroup.set(v);
      });
    }
    if (this.category() === ARMOR_CATEGORY) take('slot', (v) => ARMOR_SLOT_IDS.includes(v) && this.armorSlot.set(v));
    if (this.kind() === 'blueprint') take('bpc', (v) => this.blueprintCategory.set(v));
    if (this.category() === 'item') take('ig', (v) => isItemGroupId(v) && this.itemGroup.set(v));
    if (this.kind() === 'ammunition') take('ag', (v) => isAmmoGroup(v) && this.ammoGroup.set(v));
    if (this.kind() === 'manufacturer') take('mfr', (v) => this.manufacturer.set(v));
    if (this.kind() === 'ship') {
      take('role', (v) => isShipRole(v) && this.shipRole.set(v));
      take('crew', (v) => isCrewBand(v) && this.crewBand.set(v));
    }
    if (q.get('v') === '1') this.includeVariants.set(true);
    // Value ranges of FPS weapons / armour; text and a negative amount are dropped. An inverted pair (min > max)
    // stays in the fields with the warning frame and filters nothing, as when it is typed (rangeTextsFromQuery).
    const rangeCat = this.rangeCategory();
    if (rangeCat) {
      const texts = rangeTextsFromQuery((k) => q.get(k), FPS_RANGE_DEFS[rangeCat]);
      this.rangeTexts.set(texts);
      this.appliedRangeTexts.set(texts);
    }
    const fresh = NEW_SORT_KINDS.includes(this.kind()) ? q.get('fresh') : null;
    this.freshMode.set(fresh === '1' ? 'all' : fresh === 'new' ? 'new' : null);
    this.ownedOnly.set(this.kind() === 'blueprint' && q.get('own') === '1');
    this.sortNew.set(NEW_SORT_KINDS.includes(this.kind()) && q.get('sort') === 'new');
  }

  /** Armour records per slot for the tree. Advisory — a failure leaves the counts off. */
  private async loadArmorCounts(): Promise<void> {
    try {
      this.armorCounts.set(await this.svc.countItemsByAttachType(FPS_ARMOR_ATTACH_TYPES));
    } catch {
      this.armorCounts.set(new Map());
    }
  }

  /** The class names behind the "New" sort, in diff order; [] for any other sort or without a diff. */
  private async addedNames(kind: CodexKind): Promise<string[]> {
    if (!this.sortNew()) return [];
    const names = await this.injector.get(CodexBuildDiffService).addedClassNamesMemo(kind).catch(() => []);
    if (kind === this.kind()) this.newNames.set({ kind, names: new Set(names) });
    return names;
  }

  /** Facet source for the blueprint kind. Advisory — a failure just hides it. */
  private async loadBlueprintCategories(): Promise<void> {
    try {
      this.blueprintCategoryOptions.set(await this.svc.blueprintCategories());
    } catch {
      this.blueprintCategoryOptions.set([]);
    }
  }

  // True when the current build only seeded a subset of this kind (seeded <
  // full extractor count) — surfaces an honest "representative subset" note.
  readonly isPartialKind = computed(() => {
    const counts = this.svc.build()?.entityCounts;
    if (!counts?.seeded) return false;
    const plural = this.kind() === 'ammunition' ? 'ammunition' : `${this.kind()}s`;
    const seeded = counts.seeded[plural];
    const full = counts[plural];
    return typeof seeded === 'number' && typeof full === 'number' && seeded < full;
  });

  kindCount(k: CodexKind): number | null {
    const counts = this.svc.build()?.entityCounts;
    if (!counts) return null;
    // entity_counts uses plural keys (ships/weapons/...) per the manifest.
    const plural = k === 'ammunition' ? 'ammunition' : `${k}s`;
    const seeded = counts.seeded?.[plural];
    const total = counts[plural];
    const v = seeded ?? total;
    return typeof v === 'number' ? v : null;
  }

  /**
   * Announced ships (RSI feed) matching the current SHIP search, capped at
   * three names. `null` — not an empty array — when there is nothing to say, so
   * the template's `@if (...; as names)` collapses the whole hint away.
   *
   * Ships only: the feed is a ship matrix, so offering it while the reader
   * browses weapons would be noise. Reads the loaded feed without triggering a
   * fetch — `ngOnInit` already asked for it, and a feed that never arrives (or
   * errored) simply yields no hint.
   */
  readonly upcomingMatchNames = computed<string | null>(() => {
    if (this.category() !== 'ship') return null;
    const term = this.searchTerm().trim();
    if (!term) return null;
    const hits = this.rsi.searchLoadedShips(term, 3);
    return hits.length > 0 ? hits.map((s) => s.name).join(', ') : null;
  });

  /** Badge count for a strip entry; the upcoming one comes from the RSI feed. */
  categoryCount(k: CodexCategory): number | null {
    if (k === UPCOMING_CATEGORY) return this.rsi.feed()?.ships.length ?? null;
    if (k === ARMOR_CATEGORY) {
      const counts = this.armorCounts();
      return counts.size ? [...counts.values()].reduce((a, b) => a + b, 0) : null;
    }
    return this.kindCount(k);
  }

  /** A plain left click switches in place; a modified one is the browser's (new tab, window …). */
  onCategoryClick(ev: MouseEvent, k: CodexCategory): void {
    if (!isPlainLeftClick(ev)) return;
    ev.preventDefault();
    this.setCategory(k);
  }

  setCategory(k: CodexCategory): void {
    if (k === this.category()) return;
    // A kind the build reports as empty is shown disabled — ignore stray
    // activation (keyboard, deep link). (UC-13)
    if (this.isComingSoon(k)) return;
    const wasArmor = this.category() === ARMOR_CATEGORY;
    this.category.set(k);
    this.armorSlot.set('');
    if (k === UPCOMING_CATEGORY) return;
    const kind: CodexKind = k === ARMOR_CATEGORY ? 'item' : k;
    // Armour ↔ items share the table: the facets still belong to the other list.
    if (kind === this.kind() && (wasArmor || k === ARMOR_CATEGORY)) this.resetFilters();
    this.setKind(kind);
  }

  setKind(k: CodexKind): void {
    if (k === this.kind()) return;
    // A kind the build reports as empty is shown disabled — ignore stray
    // activation (keyboard, deep link). (UC-13)
    if (this.isComingSoon(k)) return;
    // reset facets that don't apply across kinds
    this.manufacturer.set('');
    this.size.set('');
    this.grade.set('');
    this.componentKind.set('');
    this.weaponGroup.set('');
    this.weaponSubGroup.set('');
    this.blueprintCategory.set('');
    this.blueprintGroup.set('');
    this.shipRole.set('');
    this.crewBand.set('');
    this.itemGroup.set('');
    this.ammoGroup.set('');
    if (!NEW_SORT_KINDS.includes(k)) this.sortNew.set(false);
    this.kind.set(k);
    if (k === 'weapon') void this.loadWeaponFacets();
  }

  onSearchInput(value: string): void {
    this.searchInput.set(value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    // Trimmed once here (L28): the URL's q, the ranking and the cross-category
    // counts all read the term, and a stray space must not become "%20" or a miss.
    this.searchTimer = setTimeout(() => this.searchTerm.set(value.trim()), SEARCH_DEBOUNCE_MS);
    if (this.commitTimer) clearTimeout(this.commitTimer);
    this.commitTimer = setTimeout(() => this.commitSearch(), SEARCH_COMMIT_MS);
  }

  clearSearch(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    if (this.commitTimer) clearTimeout(this.commitTimer);
    this.searchInput.set('');
    this.searchTerm.set('');
  }

  setManufacturer(v: string): void { this.manufacturer.set(v); }
  setShipRole(v: string): void { this.shipRole.set(isShipRole(v) ? v : ''); }
  setCrewBand(v: string): void { this.crewBand.set(isCrewBand(v) ? v : ''); }

  /** The list search's value: the RSI feed's term on the upcoming list, else the codex term. */
  readonly listSearchValue = computed(() => (this.isUpcoming() ? this.rsi.query() : this.searchInput()));

  /** The search in the list head (package B): filters this list only, no dropdown over it. */
  onListSearch(value: string): void {
    if (this.isUpcoming()) {
      this.rsi.query.set(value.trim());
      return;
    }
    if (value === '') {
      this.clearSearch();
      return;
    }
    this.onSearchInput(value);
  }
  setSize(v: string): void { this.size.set(v); }
  setGrade(v: string): void { this.grade.set(v); }
  setComponentKind(v: string): void { this.componentKind.set(v); }
  /** Picking a super category always drops the sub-category under the old one. */
  setWeaponGroup(v: string): void {
    if (v === this.weaponGroup()) return;
    this.weaponGroup.set(v);
    this.weaponSubGroup.set('');
  }
  setWeaponSubGroup(v: string): void { this.weaponSubGroup.set(v); }

  /** Badge count for a rail entry, or null while the facet read is pending. */
  weaponGroupCount(superId: string, subId?: string): number | null {
    return this.weaponGroupCounts().get(weaponGroupKey(superId, subId)) ?? null;
  }
  setIncludeVariants(v: boolean): void { this.includeVariants.set(v); }
  setBlueprintCategory(v: string): void { this.blueprintCategory.set(v); }
  /** `sc-segmented` emits 'all' for the no-op choice; the signal stores '' for it. */
  setBlueprintGroup(v: string): void {
    this.blueprintGroup.set(v === 'fps' || v === 'vehicle' ? v : '');
  }

  resetFilters(): void {
    this.manufacturer.set('');
    this.size.set('');
    this.grade.set('');
    this.componentKind.set('');
    this.weaponGroup.set('');
    this.weaponSubGroup.set('');
    this.blueprintCategory.set('');
    this.blueprintGroup.set('');
    this.armorSlot.set('');
    this.shipRole.set('');
    this.crewBand.set('');
    this.includeVariants.set(false);
    this.clearRanges();
  }

  /** One bound typed or cleared: the field shows it at once, the list follows after a short pause. */
  setRangeText(change: FpsRangeTextChange): void {
    this.rangeTexts.update((t) => withRangeText(t, change));
    if (this.rangeTimer) clearTimeout(this.rangeTimer);
    this.rangeTimer = setTimeout(() => {
      this.rangeTimer = null;
      this.appliedRangeTexts.set(this.rangeTexts());
    }, SEARCH_DEBOUNCE_MS);
  }

  /** Drops one range at once (its bar token, a value without data). */
  clearRange(key: FpsRangeKey): void {
    const drop = (t: FpsRangeTexts) => withRangeText(withRangeText(t, { key, bound: 'min', text: '' }), { key, bound: 'max', text: '' });
    this.rangeTexts.update(drop);
    this.appliedRangeTexts.update(drop);
  }

  /** Drops every range at once (reset, a category switch). */
  clearRanges(): void {
    if (this.rangeTimer) clearTimeout(this.rangeTimer);
    this.rangeTimer = null;
    this.rangeTexts.set({});
    this.appliedRangeTexts.set({});
  }

  /**
   * The compared values of one category, once per category and build: the whole on-foot catalog
   * (lean, no variants) and its values (fps-range-values). Null when a read failed: the ranges
   * are hidden then and not applied, the list stays.
   */
  private ensureRangeValues(cat: FpsRangeCategory): Promise<ReadonlyMap<string, FpsValues> | null> {
    const buildId = this.svc.build()?.id ?? '';
    const pending = this.rangeValuesPending;
    if (pending && pending.category === cat && pending.buildId === buildId) return pending.promise;
    const promise = (async (): Promise<ReadonlyMap<string, FpsValues> | null> => {
      try {
        const catalog = await this.svc.listFpsCatalog(cat, false, true);
        const values = await loadFpsRangeValues(this.svc, cat, catalog);
        this.rangeValueMaps.update((m) => ({ ...m, [cat]: values }));
        // A linked range of a value this category has no data for would empty the list without a hint.
        if (this.rangeCategory() === cat) {
          const offered = new Set(rangeDefsWithData(FPS_RANGE_DEFS[cat], values).map((d) => d.key));
          for (const d of FPS_RANGE_DEFS[cat]) if (!offered.has(d.key)) this.clearRange(d.key);
        }
        return values;
      } catch (err) {
        logWarn('codex', 'browse range values failed; ranges hidden', { category: cat, err });
        // The next look may try again.
        const now = this.rangeValuesPending;
        if (now && now.category === cat && now.buildId === buildId) this.rangeValuesPending = null;
        return null;
      }
    })();
    this.rangeValuesPending = { category: cat, buildId, promise };
    return promise;
  }

  /**
   * The class names that pass the applied ranges, or undefined without a range. Resolves to null
   * when the values could not be read: the ranges are not applied then (they are hidden too).
   */
  private rangeRestriction(): Promise<string[] | null> | undefined {
    const cat = this.rangeCategory();
    const ranges = this.ranges();
    if (!cat || activeRangeCount(ranges) === 0) return undefined;
    return this.ensureRangeValues(cat).then((values) =>
      values ? [...values].filter(([, v]) => passesRanges(v, ranges)).map(([name]) => name) : null,
    );
  }

  /** The filtered empty state's way out: the search AND the facets, not the facets alone. */
  resetAll(): void {
    this.freshMode.set(null);
    this.clearSearch();
    this.resetFilters();
  }

  reload(): void {
    this.runQuery(true);
  }

  loadMore(): void {
    this.runQuery(false);
  }

  isPinned(className: string): boolean {
    return this.svc.isPinned(this.kind(), className);
  }

  togglePin(className: string): void {
    this.svc.togglePin(this.kind(), className);
  }

  /** UC-10: size S1–S12 as a 0–100% bar width for at-a-glance scanning. */
  private buildFilters(): CodexListFilters {
    // The single-category select wins when it names a category outside the
    // active group (e.g. group=fps but the reader picked a Vehicle bucket by
    // hand) — the group filter would otherwise silently empty the grid.
    const category = this.blueprintCategory();
    const groupCategories = this.blueprintGroupCategories();
    const blueprintCategoryIn =
      this.kind() === 'blueprint' && this.blueprintGroup() &&
      (!category || groupCategories.includes(category))
        ? groupCategories
        : undefined;
    return {
      search: this.searchTerm() || undefined,
      manufacturer: this.manufacturer() || undefined,
      size: this.size() ? Number(this.size()) : undefined,
      grade: this.grade() || undefined,
      componentKind: this.componentKind() || undefined,
      ...(this.category() === ARMOR_CATEGORY
        ? this.armorSlot() && armorAttachTypeOf(this.armorSlot())
          ? { attachType: armorAttachTypeOf(this.armorSlot())! }
          : { attachTypeIn: [...FPS_ARMOR_ATTACH_TYPES] }
        : {}),
      ...(this.kind() === 'weapon' ? weaponGroupQuery(this.weaponGroup(), this.weaponSubGroup()) : {}),
      category: category || undefined,
      blueprintCategoryIn,
      ...(this.kind() === 'ship' ? this.shipFacetQuery() : {}),
      ...(this.category() === 'item' ? itemGroupQuery(this.visibleItemGroup()) : {}),
      ...(this.kind() === 'ammunition' ? ammoGroupQuery(this.ammoGroup()) : {}),
      includeVariants: this.includeVariants(),
    };
  }

  /** "from <min>" only when the offers really differ in price; one price reads as a plain price (#314). */
  priceLabel(offers: readonly BuyOption[]): string {
    return offers.some((o) => o.price !== offers[0].price) ? 'codex.buy.from' : 'codex.buy.price';
  }

  /** The shop page of an offer (concept round 9, r9-d-shops), null when UEX names no terminal. */
  readonly shopRoute = shopRouteOf;

  /** A shop written out: the place plus the terminal, e.g. "Area18 – Astro Armada". */
  offerWhere(o: BuyOption): string {
    const place = o.place || o.location;
    return o.terminal && o.terminal !== place ? `${place} – ${o.terminal}` : place;
  }

  /** Every shop of a row with its price, for the place column's tooltip. */
  offersTooltip(offers: readonly BuyOption[]): string {
    return offers.map((o) => `${this.offerWhere(o)}: ${this.t.instant('codex.buy.price', { price: this.auec(o.price) })}`).join(' · ');
  }

  /** An aUEC amount in the reader's number format (no currency word; the template adds "aUEC"). */
  auec(n: number): string {
    return this.auecFormat().format(n);
  }

  private offerRow(r: CodexGridRow): OfferRow {
    return { slug: r.classNameSlug, guid: r.guid ?? null, name: r.nameLocalized ?? this.cardName(r) };
  }

  /** The offers of one row: on the panel's first opening, and again after a failed read. */
  loadOffers(r: CodexGridRow): void {
    void this.rowOffers.load(this.kind(), this.offerRow(r));
  }

  /** Open/close a row's "where to buy" panel; non-ship rows fetch their offers on first open. */
  toggleBuy(r: CodexGridRow): void {
    const slug = r.classNameSlug;
    if (this.buyOpen() === slug) {
      this.buyOpen.set(null);
      return;
    }
    this.buyOpen.set(slug);
    this.loadOffers(r);
  }

  closeBuy(slug: string): void {
    if (this.buyOpen() === slug) this.buyOpen.set(null);
  }

  /** The item group the list may show: the hidden bucket only while the setting shows it. */
  private visibleItemGroup(): string {
    const g = this.itemGroup();
    if (g === NON_USABLE_GROUP && !this.codexPrefs.showNonUsable()) return '';
    return g && (g === NON_USABLE_GROUP || itemGroup(g)) ? g : '';
  }

  /** Role + crew band as list filters (career keys, inclusive crew range). */
  private shipFacetQuery(): Pick<CodexListFilters, 'careerIn' | 'crewMin' | 'crewMax'> {
    const role = this.shipRole();
    const band = this.crewBand();
    const range = band ? CREW_BAND_RANGE[band] : null;
    return {
      ...(role ? { careerIn: [...SHIP_ROLE_CAREERS[role]] } : {}),
      ...(range ? { crewMin: range.min, ...(range.max !== null ? { crewMax: range.max } : {}) } : {}),
    };
  }

  /** "Did you mean" names for a search that found nothing in the active kind (L06). */
  readonly suggestions = signal<string[]>([]);

  /** Run a suggested name as the search, in place (the anchor carries the same `?q=`). */
  searchFor(name: string): void {
    this.searchInput.set(name);
    this.commitSearch();
  }

  /** Fire-and-forget: the empty state is already on screen while this loads. */
  private async loadSuggestions(seq: number, kind: CodexKind, term: string): Promise<void> {
    const names = await this.svc.suggestNames(kind, term);
    if (seq !== this.loadSeq) return; // an older term's answer
    this.suggestions.set(names);
  }

  /**
   * The class-name list of `?fits=` (ships) / `?ammo=` (weapons), resolved once
   * per value through the reverse-lookup RPCs; undefined = no restriction.
   * A failed lookup throws into the list's error state (never an unfiltered list).
   */
  private restriction(kind: CodexKind): Promise<string[] | undefined> | undefined {
    const base = this.baseRestriction(kind);
    const range = this.rangeRestriction();
    if (!range) return base;
    // An active value range narrows the server query to the class names that pass it, so the
    // count and "load more" stay true; intersected with any other restriction.
    return Promise.all([base, range]).then(([names, passing]) => {
      if (passing === null) return names;
      if (!names) return passing;
      const keep = new Set(passing);
      return names.filter((n) => keep.has(n));
    });
  }

  private baseRestriction(kind: CodexKind): Promise<string[]> | undefined {
    const lookup = this.ownedRestriction(kind) ?? this.lookupRestriction(kind);
    const mode = this.freshMode();
    if (!mode || !NEW_SORT_KINDS.includes(kind)) return lookup;
    const diff = this.injector.get(CodexBuildDiffService);
    const fresh =
      mode === 'new'
        ? diff.patchNew(kind).then((n) => n.added)
        : Promise.all([diff.patchNew(kind), diff.patchFresh(kind)]).then(([n, f]) => {
            // Without the re-filed records: they are neither new nor updated (#569).
            const dropped = new Set(n.dropped);
            return [...new Set([...f.added, ...f.changed])].filter((cn) => !dropped.has(cn));
          });
    if (!lookup) return fresh;
    return Promise.all([lookup, fresh]).then(([names, f]) => {
      const keep = new Set(f);
      return names.filter((n) => keep.has(n));
    });
  }

  /** `?own=1`: the reader's blueprints; a failed Inventar read throws into the error state. */
  private ownedRestriction(kind: CodexKind): Promise<string[]> | undefined {
    if (kind !== 'blueprint' || !this.ownedOnly() || !this.auth.user()) return undefined;
    return (async () => {
      const inventory = this.injector.get(HqInventoryService);
      if (!inventory.loaded()) {
        await inventory.load();
        const err = inventory.error();
        if (err) throw new Error(err);
      }
      return [...this.ownedBlueprints()];
    })();
  }

  private lookupRestriction(kind: CodexKind): Promise<string[]> | undefined {
    const fits = kind === 'ship' ? this.fitsItem() : '';
    const ammo = kind === 'weapon' ? this.ammoOf() : '';
    if (!fits && !ammo) return undefined;
    const key = fits ? `fits:${fits}` : `ammo:${ammo}`;
    let pending = this.restrictCache.get(key);
    if (!pending) {
      pending = fits
        ? this.svc.shipsFittingItem(fits).then((r) => {
            this.fitsName.set(r?.name ?? null);
            return r?.classNames ?? [];
          })
        : this.svc.weaponsForAmmo(ammo);
      pending.catch(() => this.restrictCache.delete(key));
      this.restrictCache.set(key, pending);
    }
    return pending;
  }

  private async runQuery(reset: boolean): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    if (reset) this.suggestions.set([]);
    const activeKind = this.kind();
    try {
      const [classNameIn, added] = await Promise.all([this.restriction(activeKind), this.addedNames(activeKind)]);
      if (seq !== this.loadSeq) return;
      const filters: CodexListFilters = { ...this.buildFilters(), ...(classNameIn ? { classNameIn } : {}) };
      const res = await readListPage((f) => this.svc.listByKind(activeKind, f), filters, added, reset ? LIST_START : this.cursor, PAGE_SIZE);
      if (seq !== this.loadSeq) return;
      this.cursor = res.next;
      if (reset) this.firstPageSize.set(res.rows.length);
      this.rawRows.set(reset ? res.rows : [...this.rawRows(), ...res.rows]);
      this.serverTotal.set(res.count);
      if (reset && res.rows.length === 0 && filters.search) {
        void this.loadSuggestions(seq, activeKind, filters.search);
      }
    } catch (err) {
      if (seq !== this.loadSeq) return;
      this.error.set(toErrorKey('codex', 'list', err));
      if (reset) {
        this.rawRows.set([]);
        this.serverTotal.set(0);
      }
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }
}

/** A range as its bar token shows it: "30–60", "≥ 30", "≤ 6 kg" (symbols and units, nothing to translate). */
export function rangeTokenValue(min: number | null, max: number | null, unit: string): string {
  const u = unit ? ' ' + unit : '';
  if (min !== null && max !== null) return `${min}–${max}${u}`;
  return min !== null ? `≥ ${min}${u}` : `≤ ${max}${u}`;
}

function uniqSorted(values: (string | null)[]): string[] {
  return Array.from(new Set(values.filter((v): v is string => !!v))).sort((a, b) =>
    a.localeCompare(b),
  );
}
