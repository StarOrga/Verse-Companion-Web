import { ScPatchPipe } from '../core/patch-label';
import { ShipArrivalComponent } from './ship-arrival/ship-arrival.component';
import { PATH_ICONS } from '../shared/item-path/path-icons';
import { SilThumbsService } from '../shared/sil-thumb/sil-thumbs.service';
import { SILHOUETTE_HOLD_MS, arrivalThumbOf, uprightThumb } from './ship-arrival/arrival-thumb';
import { StarTriggerService } from '../verse/starmap/star-trigger.service';
import { PageModesService } from '../core/page-modes.service';
import { PageCornerService, type PageShare, type PageViewToggle } from '../shell/corners/page-corner.service';
import { CodexOwnStationsComponent } from './detail/codex-own-stations.component';
import { CodexHoloShareComponent } from './holo/codex-holo-share.component';
import { ScDialogDirective } from '../shared/dialog/sc-dialog.directive';
import { CodexOwnSegmentComponent } from './detail/codex-own-segment.component';
import { noteOpenedPage } from '../shell/merkliste/merkliste-opened';
import { CompareIconComponent } from './compare-icon.component';
import { ingredientTokenOfCrate } from '../hq/stock/hq-stock-ref';
import { logWarn } from '../core/log';
import { normalizeLanguage } from '../core/locale/region.data';
import type { AppLanguage } from '../core/locale/locale.types';
import { DescriptionTranslations } from './description-translations';
import { onRecentHistoryCleared } from '../core/recent-history.service';
import { pushRecentShip } from './recent-ships';
import { defaultMissionForClass } from './holo/codex-holo-columns';
import { AnalyticsService } from '../core/analytics.service';
import { toErrorKey } from '../core/describe-error';
import { AccountPrefsService } from '../core/account-prefs.service';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
  TemplateRef,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { SHIP_SOURCE_FRAGMENT } from './search/search-cta';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import {
  BaseEntityPayload,
  CodexBlueprintIngredient,
  CodexItemPort,
  ComponentPayload,
  Dimensions,
  ItemPayload,
  ItemPort,
  Lang,
  LoadoutEntry,
  ShipDeck,
  ShipPayload,
  WeaponPayload,
} from './codex.types';
import {
  BlueprintRef,
  CODEX_KINDS,
  CodexDetail,
  CodexKind,
  CodexService,
  ResolvedEntity,
  pickLocalized,
  toLang,
} from './codex.service';
import { AddToSetComponent } from './set/add-to-set.component';
import { roleSlotForAttachType } from './codex-landing-kpi';
import { HangarService } from '../hangar/hangar.service';
import { ConfigLoadoutEntry, HangarShipConfig, PeekedSharedLoadout, ShipConfigRole } from '../hangar/hangar.types';
import type { PathResult } from '../hq/data/item-path.service';
import { HqOwnershipService } from '../hq/hq-ownership.service';
import { HQ_MINE_PARAM, HQ_ROOT, HQ_VARIANT_PARAM, hqHangar, hqShipLink, personalShipLink } from '../hq/hq-routes';
import { CodexModeSwitchComponent, CodexPersonalUsesComponent } from './detail/codex-personal-mode.component';
import { BetaService } from '../core/beta.service';
import { SharedLoadoutAdopter } from '../hangar/shared-loadout-adopter.service';
import { HangarPickerComponent, HangarPickerItem } from './stage/hangar-picker.component';
import { InfoNoteComponent } from '../shared/info-note.component';
import { HintTipComponent } from '../shared/hint-tip/hint-tip.component';
import { ShareButtonComponent } from '../shared/share-button/share-button.component';
import { ScEntryDirective } from '../shared/entry-motion/entry-motion';
import { NachschubService } from '../hq/nachschub/nachschub.service';
import { CodexItemStageComponent } from './detail/codex-item-stage.component';
import { diffItemPayloads, type ItemChange } from './codex-item-changes';
import { CodexDetailHeadComponent } from './detail/codex-detail-head.component';
import { CodexDetailShellComponent } from './detail/codex-detail-shell.component';
import { detailProfileFor, type DetailProfile, type DetailTabId } from './detail/codex-detail-profile';
import { DisplayStatGroup, toDisplayStatGroups } from './detail/stat-labels';
import { CodexShipPicturesComponent } from './detail/codex-ship-pictures.component';
import { shipPictures } from './detail/ship-pictures';
import { CodexShipStageComponent } from './detail/codex-ship-stage.component';
import { CodexHeroHoloOverlayComponent } from './detail/codex-hero-holo-overlay.component';
import { CodexHeroPartPopupComponent, resolveHeroPart, type HeroPartPick } from './detail/codex-hero-part-popup.component';
import { CodexVariantPickerComponent } from './detail/codex-variant-picker.component';
import { CodexShipActionsComponent } from './detail/codex-ship-actions.component';
import { CodexShipLinkFormComponent } from './detail/codex-ship-link-form.component';
import { CodexPortListComponent } from './detail/codex-port-list.component';
import { CodexSpecSheetComponent } from './detail/codex-spec-sheet.component';
import { CodexRecipeCardComponent, RecipeView } from './detail/codex-recipe-card.component';
import {
  HeroChip,
  Translate,
  ammoRangeOf,
  buildHeroChips,
  buildHeroFacts,
  buildShipFactGroups,
  buildStageCounts,
  fmtGm,
  shipDeckNames,
  shipDecksDerived,
} from './detail/codex-detail-facts';
import { ShipLinkFormStore } from './detail/ship-link-form.store';
import { CodexBuySourcesComponent } from './detail/codex-buy-sources.component';
import { CodexExtraStatsComponent } from './detail/codex-extra-stats.component';
import { withoutExtraStatKeys, withoutMiningKeys } from './detail/codex-extra-stats';
import { CodexLoadoutDraftStore } from './detail/codex-loadout-draft.store';
import {
  computeLoadoutStats,
  findStat,
  type ResolvedLoadoutLine,
} from '../hangar/loadout-stats';
import {
  DamageRow,
  HARDPOINT_CATEGORY_ORDER,
  HardpointCategory,
  SpecSection,
  StatRow,
  ammoDamage,
  categorizePort,
  cleanLocaleValue,
  curateComponentStats,
  flattenSpec,
  groupStatRows,
  humanizeClassName,
  formatCraftTime,
  formatNumber,
  formatQuality,
  formatQuantity,
  hasQualityRequirement,
  humanizePortType,
  ingredientRoleLabel,
  meaningfulRows,
  unescapeText,
} from './codex-format';
import { weaponBallisticRows } from './codex-weapon-ballistics';
import {
  ammoClassNameFor,
  ammoClassNamesFor,
  damageChannelsOf,
  equippedStats,
  statsFingerprint,
  equippedStatsNoteKey,
  equippedTypeLabel,
  isWeaponMountPort,
  separateMixedDrafts,
  weaponStatsUnavailable,
} from './codex-equipped-stats';
import { remoteTurretGroupKey, remoteTurretNameKey, remoteTurretRole, sortRemoteTurrets } from './remote-turrets';
import {
  ShipModuleSection,
  TAIL_SHIP_SECTIONS,
  classifyShipModule,
  shipModuleGroupOf,
  isConfigurableSection,
  shipPortFamily,
  classNamePositionFamily,
} from './ship-module-sections';

import {
  EmptyFit,
  Fact,
  GearRecipe,
  LoadoutItem,
  PortCompat,
  PortFit,
  PortGroup,
  ShipTechStats,
  StageCountChip,
} from './detail/codex-detail.types';
import { SkinOption, resolveSkinGroup } from './codex-skin-group';
import { EditionOption, ModelVariantOption, resolveEditionGroup, resolveModelVariants } from './codex-edition-group';
import { AKTE_STANDARD_LIVERY, AkteEdition, AkteFact, AkteLivery, CodexHoloAkteComponent } from './holo/codex-holo-akte.component';
import { CodexHoloHangarMenuComponent, HangarExemplar, HangarMenuLink } from './holo/codex-holo-hangar-menu.component';
import { ShipSkinsService } from './ship-skins.service';
import { ExemplarAiService, ExemplarPartChange } from '../hangar/exemplar-ai.service';
import { ItemPathService } from '../hq/data/item-path.service';
import { ScConfirmService } from '../shared/dialog/sc-confirm.service';
import { UndoToastService } from '../shared/undo-toast/undo-toast.service';
import { SummaryOccupant } from './ship-summary-panels';
import { CodexCompareTrayComponent } from './codex-compare-tray.component';
import { CodexLoadoutSaveBarComponent } from './codex-loadout-save-bar.component';
import { CodexSavedLoadoutsComponent } from './saved-loadouts/codex-saved-loadouts.component';
import { SavedLoadout } from './saved-loadouts/saved-loadouts.service';
import {
  CapabilityPort,
  MissionId,
  detectShipCapabilities,
  resolveShipCapabilities,
  foldedSectionsFor,
  loadStoredMission,
  missionById,
  storeMission,
} from './codex-mission';
import {
  KpiShipInput,
  type KpiSheet,
  armorSignalMultipliers,
  buildDefensivePanel,
  buildOffensivePanel,
  computeKpiSheet,
  crossSectionAxes,
  findArmorPayload,
  quantumRangeGm,
} from './codex-loadout-stats';
import { CodexKpiBandComponent } from './codex-kpi-band.component';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import type { RankCardCopy, RankCardScope } from './codex-rank-card.component';
import {
  MissileRecord,
  hasCombatMetrics,
  isMissileRow,
  missileKeywords,
  missileRecordOf,
  missileStatGroups,
  missileFieldKind,
  rankMissile,
} from './codex-missile';
import { ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { AnalysisScrollSyncDirective } from './analysis-scroll-sync';
import { HeightVarDirective } from '../shared/height-var.directive';
import type { DockPosition } from './codex-power';
import { CodexMissionBarComponent } from './codex-mission-bar.component';
import { buildKpiStrip, buildKpiStripForKeys, KpiStripCell } from './codex-kpi-sets';
import { applyPowerToOccupants, poweredPayloadQueues } from './codex-power-effects';
import type { CodexBuild } from './codex.types';
import { CodexCraftDialogComponent, CraftDialogEntry } from './codex-craft-dialog.component';
import { dismantleView } from './detail/codex-dismantle';
import { scrapInfo } from '../hq/data/scrap-info';
import { CraftRecipe, applyCraftMultipliers, craftMultipliers, parseCraftRecipe } from './codex-crafting';
import { CraftQualityStore, craftKey } from './detail/codex-craft-quality.store';
import { withReserveShields } from './codex-power';
import { defaultKpiSheet, defaultPoweredOccupants, isPassiveShieldPort, stockSideOfBuild } from './codex-stock-sheet';
import { isPassiveShield, withPowerSignature } from './codex-power';
import { groupOccupants } from './codex-fold-preview';
import type { PowerSheet } from './codex-power';
import { CodexEnergyDockComponent } from './codex-energy-dock.component';
import { CodexRankCardComponent } from './codex-rank-card.component';
import { type ItemRankRecord, defaultItemScope, itemRankKindOf, itemRankRecordOf, rankItem } from './codex-item-rank';
import { CodexDetailClassicComponent, type CodexClassicCtx } from './detail/codex-detail-classic.component';
import {
  RankProfileId,
  RankResult,
  RankScope,
  RankShipInput,
  RANK_SCOPE_ACCOUNT_KEY,
  parseRankScopePref,
  rankClassOfCareer,
  rankProfileDisabledReason,
  rankTargetShipInput,
  RankClassId,
  filterCohort,
  narrowestRankScope,
  readRankScopePref,
  rankShip,
  rankMissionNoteKey,
  resolveCareerLabel,
  writeRankScopePref,
} from './codex-rank';
import { CodexPrefsService } from './codex-prefs.service';
import { ItemArtPrefsService } from './item-art-prefs.service';
import {
  CodexDefensivePanelComponent,
  CodexOffensivePanelComponent,
  CodexShipPanelComponent,
  ShipFactGroup,
} from './codex-analysis-panels.component';
import {
  carriedByPort,
  carriedSlots,
  isUnarmedMount,
  nestedCarriedClassNames,
  stockLoadoutClassNames,
} from './stock-loadout';
import {
  CodexHardpointLayoutComponent,
  LayoutChild,
  LayoutSection,
  LayoutSlot,
  LayoutTarget,
  SectionNote,
} from './codex-hardpoint-layout.component';
import {
  CodexComponentModalComponent,
  ComponentInspectEntry,
} from './codex-component-modal.component';
import { CodexSwapPickerComponent, SwapPick, SwapTarget } from './codex-swap-picker.component';
import { carriedWithDraft } from './detail/carried-draft';
import { CodexWeaponDetailComponent, ShipSignature, WeaponDetailEntry } from './codex-weapon-detail.component';
import { borrowedCountermeasureNameKey } from './codex-countermeasure';
import { ShipDeckPlanComponent } from './ship-deck-plan.component';
import {
  HardpointFrame,
  HardpointMarker,
  HardpointMarkerInput,
  HardpointTransform,
  buildHardpointMarkers,
  readHardpointFrame,
  readHardpointTransforms,
} from './hardpoint-map';
import { ShipSkinViewerComponent } from './ship-skin-viewer.component';
import type { HardpointPortRef } from './hardpoint-port-ref';
import { UpcomingShipsService } from './upcoming-ships.service';
import { ShipLinkService } from './ship-link.service';
import { AuthService } from '../auth/auth.service';
import { BuyOption, UexShopService } from './uex-shop.service';
import { shopRouteOf } from './shops/data/shop.util';
import { priceAge } from './price-age';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NeuroFieldDirective } from '../core/neuro-field.directive';
import { HoloSilhouette } from './holo-silhouette';
import { CodexHoloStageComponent, HoloSharedBanner } from './holo/codex-holo-stage.component';
import { AssetPackageViewerComponent } from './asset-package/asset-package-viewer.component';
import { AssetPackageService } from './asset-package/asset-package.service';
import { ShipPrefetchService } from './ship-prefetch.service';
import type { AssetPackageKind, AssetPackageRow } from './asset-package/asset-package.model';
import { ALL_KPI_KEYS } from './codex-build-compare';
import type { BuildRef, PortOccupantMap } from './codex-build-compare';
import type { HoloPatchComparisonSide } from './holo/codex-holo-patch.component';
import { NotFoundComponent } from '../shared/not-found/not-found.component';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import { ScSkeletonComponent } from '../shared/skeleton/skeleton.component';
import { HANGAR_ROOT_CRUMB, NavOriginService, PageCrumb, originTrail } from '../shared/page-header/nav-origin.service';
import { ClassChipComponent } from '../shared/class-chip/class-chip.component';
import { FeedbackSpotDirective } from '../feedback/feedback-spot.directive';
import { DeferErrorComponent } from '../shared/defer-error/defer-error.component';

// Engine placeholders that identify no attach type — never build a fit on them.
/** Which stored loadout the URL puts on the table (#646): a shared link
 * wins over the legacy one-shot `?config=`, which wins over the personal
 * variant `?v=`; none = codex mode (stock, or the anonymous draft mirror). */
function loadoutSourceKey(q: ParamMap): string | null {
  const token = q.get('shared')?.trim();
  if (token) return `shared:${token}`;
  const config = q.get('config')?.trim();
  if (config) return `config:${config}`;
  const variant = q.get(HQ_VARIANT_PARAM)?.trim();
  return variant ? `v:${variant}` : null;
}

/** Below this width the Analyse cards move under their loadout blocks (#1310). */
const INLINE_ANALYSIS_MQ = '(max-width: 767px)';
const PLACEHOLDER_ATTACH_TYPE = new Set(['undefined', 'unknown', 'none', 'other']);
/** Unique ids for the Hardpoints fold's aria-controls when several detail pages mount. */
let shipHardpointsSeq = 0;

@Component({
  selector: 'sc-codex-detail',
  standalone: true,
  imports: [ScPatchPipe, CodexExtraStatsComponent, ScSkeletonComponent, DeferErrorComponent,ShipArrivalComponent, CompareIconComponent, FeedbackSpotDirective, PageHeaderComponent, NeuroFieldDirective, RouterLink, TranslatePipe, CodexCompareTrayComponent, CodexHardpointLayoutComponent, CodexComponentModalComponent, CodexSwapPickerComponent, CodexWeaponDetailComponent, ShipDeckPlanComponent, ShipSkinViewerComponent, CodexLoadoutSaveBarComponent, CodexSavedLoadoutsComponent, CodexKpiBandComponent, ScTooltipDirective, ScActionDirective, CodexMissionBarComponent, CodexOffensivePanelComponent, CodexDefensivePanelComponent, CodexShipPanelComponent, CodexRankCardComponent, CodexEnergyDockComponent, InfoNoteComponent, CodexHoloStageComponent, CodexShipStageComponent, CodexShipPicturesComponent, CodexHeroHoloOverlayComponent, CodexHeroPartPopupComponent, CodexVariantPickerComponent, CodexShipActionsComponent, CodexShipLinkFormComponent, CodexPortListComponent, CodexSpecSheetComponent, CodexRecipeCardComponent, AssetPackageViewerComponent, NgTemplateOutlet, AddToSetComponent, ClassChipComponent, CodexModeSwitchComponent, CodexPersonalUsesComponent, HangarPickerComponent, CodexHoloShareComponent, ScDialogDirective, NotFoundComponent, CodexOwnSegmentComponent, CodexOwnStationsComponent, ShareButtonComponent, HeightVarDirective, AnalysisScrollSyncDirective, ScEntryDirective, CodexItemStageComponent, CodexDetailClassicComponent, CodexHoloAkteComponent, CodexHoloHangarMenuComponent, CodexDetailHeadComponent, CodexDetailShellComponent, HintTipComponent, CodexCraftDialogComponent, CodexBuySourcesComponent],
  providers: [ShipLinkFormStore, CodexLoadoutDraftStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="detail-page" [class.reserve]="kind() !== 'ship'">
      <sc-page-header class="crumbrow" [class.holo-on]="holoStageOn()" [class.ship-classic]="kind() === 'ship' && !holoStageOn()" [crumbs]="crumbs()" [rememberAs]="detail() ? displayName() : null">
        <!-- The head strip [Patch | Besitz] (concept codex-kopf-besitz C1) sits on the title's line: the
             Holotable's title row, the classic ship head row (.c-head), the item name. Items keep the
             old [Codex | Meine] switch here outside the shell beta. -->
        @if (!holoStageOn()) {
          <div phAside class="crumb-aside">
            @if (kind() !== 'ship' && showModeSwitch()) {
              <sc-codex-mode-switch [kind]="kind()!" [className]="detail()!.classNameSlug" [personal]="personalMode()"
                [variants]="myVariants()" [activeVariantId]="activeVariantId()" [hangarShipId]="hqShipId()" />
            }
          </div>
        }
      </sc-page-header>

      @if (foreignVariant()) {
        <p class="foreign-note sc-card" role="status">{{ 'codex.personal.foreignVariant' | translate }}</p>
      }
      @if (detail() && kind() !== 'ship' && !shellBeta()) {
        <sc-codex-personal-uses class="personal-uses" [ownership]="myOwnership()" [personal]="personalMode()" />
      }

      @if (loading() && !holdStage() && skeletonStage()) {
        <!-- Holodeck skeleton: the page frame + header are already up; the stage's own lock ring and scan line
             run until the ship arrives and the real stage replaces this box in place (same min-height). One box
             for the whole wait: once the build's silhouette is known the ring widens around it and the hull's
             real outline materialises inside, so the loader grows into the hologram instead of being swapped. -->
        <div class="sc-card skel-stage" [class.arrival]="!!arrivalThumb()" [class.bare]="shellBeta()" animate.leave="skel-leave" role="status" [attr.aria-label]="'codex.detail.loadingStage' | translate">
          <i class="skel-ring" aria-hidden="true"></i>
          <i class="skel-scan" aria-hidden="true"></i>
          @if (arrivalThumb(); as arrival) {
            <sc-ship-arrival [thumb]="arrival" />
          }
        </div>
      } @else if (loading() && requestKind() !== 'ship') {
        <!-- Item page: reserved boxes of the final panel heights, so the late shell does not push what follows. -->
        <sc-skeleton class="item-skel" h="168px" [lines]="4" />
      } @else if (loading() && !holdStage()) {
        <div class="sc-card skel-card sc-skel-field" scNeuroField></div>
      } @else if (error() === invalidRouteKey) {
        <sc-not-found titleKey="codex.detail.notFoundPage.title" bodyKey="codex.detail.invalidRoute" [back]="notFoundBack()" />
      } @else if (error(); as err) {
        <div class="sc-card err" role="alert">
          <span><strong>{{ 'codex.error.title' | translate }}:</strong> {{ err | translate }}</span>
          @if (canRetry()) {
            <button type="button" class="retry" (click)="retryLoad()">{{ 'codex.error.retry' | translate }}</button>
          }
        </div>
      } @else if (!detail()) {
        <!-- The read worked and found no row (a failed read is the error state above, with retry). -->
        <sc-not-found titleKey="codex.detail.notFoundPage.title" bodyKey="codex.detail.notFound" [back]="notFoundBack()" />
      } @else {
        <!-- Classic view. The Holotable view is the separate branch below;
             whatever both show (pickers, ship actions, link form, fixed
             systems, description, hardpoints, recipe, spec/raw) is a shared
             sub-component in detail/ or a shared ng-template at the end of
             this template, rendered in both branches (D17). -->
        @if (!(kind() === 'ship' && holoView())) {
        @if (itemStage()) {
        <!-- ── Item page (weapon, component, FPS gear, iron, water …): the one beta detail shell (concept
             batch-holotisch-kopf-vorlage T1–T4) — the ship's head band, the stage, the panel with its tab pill,
             switched by the kind's profile (detail/codex-detail-profile.ts). Focus order of the entry (--ce):
             the name first, then the stage, the path control, the tabs, the values. ── -->
        <sc-codex-detail-shell class="item-page flow" [scEntry]="'codex-detail'" [class.hq]="fromHq()"
          [profile]="itemProfile()" [activeTab]="activeItemTab()" (tabChange)="selectItemTab($event)">
          <sc-codex-detail-head class="ce" style="--ce: 0" [scFeedbackSpot]="'feedbackSpot.headline'"
            [name]="displayName()" [kicker]="manufacturerName()" [scan]="shellBeta() && !prefersReducedMotion()">
            <div headExtra class="it-name">
              <span class="kind-tag">{{ ('codex.kindSingular.' + detail()!.kind) | translate }}</span>
              <sc-class-chip class="cls" [value]="detail()!.classNameSlug" />
              @if (missileKeywords().length > 0) {
                <ul class="mchips" [attr.aria-label]="'codex.missile.keywordsLabel' | translate">
                  @for (k of missileKeywords(); track k.id) {
                    <li class="mchip" tabindex="0" [scTooltip]="k.tipKey | translate">{{ k.labelKey | translate }}</li>
                  }
                </ul>
              }
              @if (fromHq() && holdingNachschub(); as h) {
                <p class="hq-note" role="status">
                  <svg viewBox="0 0 24 24" aria-hidden="true">@for (d of nachschubIcon; track $index) { <path [attr.d]="d" /> }</svg>
                  {{ 'itemStage.inNachschub' | translate: { name: h.name } }}
                </p>
              }
            </div>
            <div headOwn class="it-strip"><ng-container [ngTemplateOutlet]="headStrip" /></div>
          </sc-codex-detail-head>
          <sc-codex-item-stage shellStage class="it-stage ce" style="--ce: 1"
            [kind]="detail()!.kind" [className]="detail()!.classNameSlug" [displayName]="displayName()"
            [heroArt]="heroArt()" [heroSub]="heroSub()" [heroAttachType]="heroAttachType()" [package]="itemPackage()"
            [render]="itemRenderUrl()" [still]="prefersReducedMotion()">
            @if (!shareFab()) {
              <button stageTools type="button" class="tt-share" (click)="copyShareLink()">
                ↗ {{ 'codex.detail.actionCopyLink' | translate }}
                @if (linkCopied()) { <span class="copy-toast" role="status">{{ 'codex.detail.linkCopied' | translate }}</span> }
              </button>
            }
            <div stageFoot class="it-foot">
              @if (skinOptions().length > 1) {
                <sc-codex-variant-picker variant="skin" [kind]="detail()!.kind" [currentSlug]="detail()!.classNameSlug"
                  [options]="skinPickerOptions()" [current]="currentLivery()" />
              }
              @if (editionOptions().length > 1) {
                <sc-codex-variant-picker variant="edition" [kind]="detail()!.kind" [currentSlug]="detail()!.classNameSlug"
                  [options]="editionPickerOptions()" [current]="currentEdition()" />
              }
              @if (fpsSetPiece(); as piece) {
                <sc-add-to-set [className]="piece.className" [kind]="piece.kind" [subType]="piece.subType"
                               [attachType]="piece.attachType" [itemName]="displayName()" />
              }
            </div>
          </sc-codex-item-stage>
          <div shellPath class="it-path ce" style="--ce: 1"><ng-container [ngTemplateOutlet]="ownCard" [ngTemplateOutletContext]="{ layout: 'stacked' }" /></div>
          @if (activeItemTab() === 'werte' && facts().length > 0) {
            <ul class="facts it-facts">
              @for (f of facts(); track f.label) {
                <li class="fact" [class.accent]="f.accent">
                  <span class="f-label">{{ f.label }}</span>
                  <span class="f-value">{{ f.value }}</span>
                </li>
              }
            </ul>
          }
          @if (activeItemTab() === 'verbaut' && personalCount() > 0) {
            <sc-codex-personal-uses class="personal-uses" [ownership]="myOwnership()" [personal]="true" />
          }
          <ng-container [ngTemplateOutlet]="infoBlocks" />
        </sc-codex-detail-shell>
        } @else if (kind() !== 'ship') {
        <!-- Klassisch for every non-ship: the frozen view in detail/codex-detail-classic.component.ts. -->
        <sc-codex-detail-classic [ctx]="classicCtx">
          <!-- R5 (G4): the same two stations under the head of the classic item page. -->
          <ng-container [ngTemplateOutlet]="ownCard" [ngTemplateOutletContext]="{ layout: 'auto' }" />
        </sc-codex-detail-classic>
        } @else {
        <!-- ── Masthead: hero | Einordnung, 1fr 1fr (MASTER §1/§3) ── -->
        @if (kind() === 'ship') {
          <!-- Classic head row (concept codex-kopf-besitz d1-s3): the same head as the Holotable - title
               block left, the strip on its baseline right. The title left the picture for it. -->
          <header class="c-head">
            <div class="c-tt">
              @if (heroEyebrow(); as eb) { <p class="c-eyebrow">{{ eb }}</p> }
              <h1 class="c-name">{{ displayName() }}</h1>
            </div>
            <ng-container [ngTemplateOutlet]="headStrip" />
          </header>
        }
        @if (kind() === 'ship' && !shellBeta()) {
          <!-- The hangar control sits ABOVE the picture (#239: "Hangar im
               Bild raus, dafür gibt es über dem Bild einen Button") — the
               same docked HangarPicker the Holotable carries in its table
               head: the button opens the hangar, its chain switches to one
               of the three recently chosen hulls. Nothing it offered inside
               the picture is lost. It is a row of its own ABOVE the masthead
               grid (#335): inside the left column it pushed only the picture
               down, out of line with the Einordnung beside it. -->
          <div class="stage-top">
            <sc-hangar-picker kind="ship" [docked]="true" [items]="shipPickerItems()"
              (pick)="onShipPickerPick($event)" (open)="onHangarPickerOpen()" />
          </div>
        }
        <div class="m-top" [class.ship-mode]="kind() === 'ship'" [class.missile-mode]="isMissile()" [scFeedbackSpot]="'feedbackSpot.headline'">
        <div class="hero-stack">
        <!-- ── Hero ───────────────────────────────────────────────────
             A ship gets the concept's BÜHNE (§2): the art fills the card, the
             manufacturer and the name sit on it top-left, the chips and the
             four frequent actions bottom-right. Everything that is not "which
             ship am I looking at?" — Ausführung, Lackierung, Port-Übersicht and
             the rarer actions — moved under the picture into its action row; the
             fact tiles moved into the Analyse card, quantum fuel and hydrogen
             included (they existed nowhere else on the page).
             Every other codex kind keeps the two-column hero it always had: it
             has no analysis card to move its facts into. ── -->
        <!-- The picture and the ownership card are one positioned box, so the
             3D overlay (#334) covers exactly the two of them and nothing else. -->
        <div class="hero-pair">
        <header class="hero sc-card" data-energy-dock-anchor [class.bay]="kind() === 'ship'" [class.stage]="kind() === 'ship'" [class.missile]="isMissile()">
          @if (kind() === 'ship') {
            <!-- Extracted to keep this file's component-style budget under the
                 Angular build budget (AUD-062) — same DOM, classes and
                 bindings as before, now behind sc-codex-ship-stage's own
                 inputs/outputs (see that component for detail). -->
            <sc-codex-ship-stage
              [kind]="detail()!.kind"
              [heroSub]="heroSub()"
              [heroArt]="heroArt()"
              [displayName]="displayName()"
              [heroView3d]="false"
              [shipClassName]="shipClassName()"
              [hardpointPortRefs]="hardpointPortRefs()"
              [activePorts]="activePorts()"
              [has3dView]="has3dView()"
              [heroEyebrow]="heroEyebrow()"
              [showIdent]="false"
              [heroChips]="heroChips()"
              [stageCounts]="stageCounts()"
              (hovered)="setActivePorts($event)"
              (locatable)="glbLocatablePorts.set($event)"
              (artAvailable)="onArtAvailable($event)"
              (viewToggle)="toggleHeroView()"
              (picturesOpen)="openShipPictures($event)" />
          }
        </header>

        @if (kind() === 'ship') {
          <!-- The ownership card (C5) sits directly under the picture (#323:
               it had no business in the headline's side column). It takes its
               own height; the stretching stage above gives up the room. -->
          <div class="hero-own"><ng-container [ngTemplateOutlet]="ownCard" [ngTemplateOutletContext]="{ layout: 'auto' }" /></div>
          <!-- "Zur 3D-Ansicht wechseln" (#334): the Holotisch's 3D view as a
               non-modal panel over the picture and the card — no scrim, the
               page around it stays usable; "Vollbild" enlarges it. -->
          @if (heroView3d() && shipClassName(); as cls) {
            <sc-codex-hero-holo-overlay
              [shipClassName]="cls"
              [displayName]="displayName()"
              [still]="prefersReducedMotion()"
              [hardpointPortRefs]="hardpointPortRefs()"
              [activePorts]="activePorts()"
              (hovered)="setActivePorts($event)"
              [selectedPart]="heroPart()?.id ?? null"
              (partPicked)="heroPart.set($event)"
              (fullChange)="heroFull.set($event)"
              (locatable)="glbLocatablePorts.set($event)"
              (closed)="closeHero3d()" />
          }
        }
        </div>

        @if (kind() === 'ship') {

          <!-- ── One action row directly under the picture ─────────────────
               The four frequent actions sat on the art until feedback 140dfb7e
               asked for every clickable thing except the 2D/3D switch to leave
               the image. Ausfuehrung, Lackierung and the rarer actions used to
               follow in a separate Werkzeugzeile with its own rule line; #321
               ("Weg mit der Leiste") folded that strip into this row, so the
               pickers stay one click away and the rarer actions sit at its end.
               Wraps on a phone. ── -->
          <div class="stage-actions">
            <button type="button" scAction tier="secondary" [class.on]="isPinned()" [attr.aria-pressed]="isPinned()" (click)="togglePin()">
              <sc-compare-icon [on]="isPinned()" />
              {{ (isPinned() ? 'codex.compare.pinned' : 'codex.detail.actionCompare') | translate }}
            </button>
            @if (!shareFab()) {
              <button type="button" scAction tier="secondary" class="copy" (click)="copyShareLink()">
                {{ 'codex.detail.actionCopyLink' | translate }}
                @if (linkCopied()) {
                  <span class="copy-toast" role="status">{{ 'codex.detail.linkCopied' | translate }}</span>
                }
              </button>
            }
            <!-- Navigates, so it is an anchor and never a button (§2). -->
            <a scAction tier="secondary" [routerLink]="['/codex']" [queryParams]="{ kind: 'ship' }">
              {{ 'codex.detail.actionSwitchShip' | translate }} <span aria-hidden="true">⇄</span>
            </a>
            <!-- The RSI link and the pledge-link action sit with the other buttons, right after
                 "Schiff wechseln" (#374: not beside the name, not pushed to the row's end). -->
            <sc-codex-ship-actions [classNameSlug]="detail()!.classNameSlug" [showClass]="false" />
            @if (editionOptions().length > 1) {
              <sc-codex-variant-picker class="in-toolrow" variant="edition" [kind]="detail()!.kind" [currentSlug]="detail()!.classNameSlug"
                [options]="editionPickerOptions()" [current]="currentEdition()" />
            }
            @if (skinOptions().length > 1) {
              <sc-codex-variant-picker class="in-toolrow" variant="skin" [kind]="detail()!.kind" [currentSlug]="detail()!.classNameSlug"
                [options]="skinPickerOptions()" [current]="currentLivery()" />
            }
            <sc-codex-ship-actions [classNameSlug]="detail()!.classNameSlug" [spacer]="true" [showLinks]="false" />
          </div>

          <!-- Pin your own RSI pledge link (feedback f7d3bd9a), opened from the action row above.
               Private to you; an admin can publish one for everyone, never automatic. -->
          @if (shipLinkForm.open()) {
            <div class="c-link-form"><sc-codex-ship-link-form /></div>
          }
        }
        </div>

        @if (kind() === 'ship') {
          <!-- The side column: the Einordnung (the ownership card moved under the picture, #323). -->
          <div class="m-side">
          <!-- A hotspot picked in the 3D overlay (#334): its part in a small popup over the Einordnung, no scrim. -->
          @if (heroView3d() && heroPartFocus(); as part) {
            <sc-codex-hero-part-popup [part]="part" [still]="prefersReducedMotion()" [overFull]="heroFull()"
              (closed)="heroPart.set(null)" />
          }
          <sc-codex-rank-card
            [shipName]="displayName()"
            [sizeClass]="null"
            [result]="rankResult()"
            [loading]="rankCohortLoading()"
            [profile]="rankProfile()"
            [scope]="rankScope()"
            [disabledReasons]="rankDisabledReasons()"
            [holoContent]="true"
            [shipClass]="rankShipClass()"
            [roleName]="rankRoleName()"
            [missionNoteKey]="rankMissionNote()"
            (profileChange)="rankProfile.set($event)"
            (scopeChange)="setRankScope($event)" />
          </div>
        }
        </div>



        <!-- ── Ships: KPI band + mission bar (PR C) ─────────────────
             Six headline numbers for the active mission, plus the profile
             chips that reorder/fold the loadout and analysis columns below.
             Supersedes the old three-panel "Kampfübersicht" (461288f9) — the
             new analysis column says the same things without duplicating
             the page. ───────────────────────────────────────────── -->
        @if (kind() === 'ship') {
          <sc-codex-kpi-band [cells]="kpiCells()" [scFeedbackSpot]="'codex.kpi.bandLabel'" scHeightVar="--_kpi-h" scHeightVarOn="parent" />
          <div class="mission-draft-bar" [scFeedbackSpot]="'codex.mission.label'">
            <sc-codex-mission-bar
              [active]="activeMissionId()"
              [capabilities]="shipCapabilities()"
              [changed]="draftChangedCount()"
              (missionChange)="setMission($event)" />
            <!-- #322: the layout controls replaced the separate ENTWURF box here.
                 One dropdown (Neu + this ship's layouts), save icon with the
                 "not saved" dot, share link, cart icon — narrow, so the
                 mission chips beside them keep their size. Discarding is the
                 reset icon in the Loadout heading (#345); the stage row's
                 "Werksausstattung" button doubled it and went with #373. -->
            <div class="draft-side">
              @if (personalMode()) {
                <!-- A hangar variant still saves into the hangar: only its
                     save control stays, without the box. -->
                <sc-codex-loadout-save-bar
                  class="draft-controls"
                  [compact]="true"
                  [changed]="draftStore.unsavedCount()"
                  [saveable]="draftStore.saveableCount()"
                  [saving]="saving()"
                  [error]="saveError()"
                  [inHangar]="true"
                  (save)="saveLoadoutDraft()"
                  (discard)="discardLoadoutDraft()"
                  (addAndSave)="addToHangar()" />
              }
              @if (detail(); as d) {
                <sc-codex-saved-loadouts
                  class="saved-loadouts"
                  [shipClassName]="d.classNameSlug"
                  [buildId]="build()?.id ?? null"
                  [draft]="draft()"
                  [changed]="draftChangedCount()"
                  [readOnly]="draftReadOnly()"
                  (recall)="recallSavedLoadout($event)" />
              }
            </div>
          </div>
        }

        <!-- The old "Rumpf, Groesse und Flugeigenschaften" block stood here
             and is gone (decision 3, Variante A). It was a strict subset of the
             Analyse card's Schiff panel, which additionally explains every gap
             — and it was the wrong one: it summed the mass of the WERKS loadout
             while the card sums the mass of the ENTWURF, so after any swap the
             same page showed two different masses. One source now. -->

        <!-- ── Loadout | Analyse: two-column split (MASTER §1/§6/§7) ── -->
        <div class="m-cols" [class.single]="kind() !== 'ship' || moduleCount() < 4">
          <!-- ── Ship modules, configurable blocks first (461288f9), now
               mission-ordered/folded (PR C) ── -->
          @if (primaryModuleSections().length > 0) {
            <!-- No outer card (#332): like the Analyse column beside it, the
                 heading stands bare above the area boxes (Bewaffnung, Raketen,
                 Türme, …), which keep their own boxes and backgrounds. -->
            <section class="col-loadout col-stick" scHeightVar="--_h" [scFeedbackSpot]="'codex.detail.columnLoadout'">
              <h2 class="col-head">
                <span class="label">{{ 'codex.detail.columnLoadout' | translate }}</span>
                <span class="n">{{ moduleCount() }}</span>
                <!-- "What even IS a hardpoint?" — two paragraphs that used to
                     stand permanently between the heading and the modules
                     themselves. They answer a question you ask once, so they
                     moved behind the heading's own ⓘ (feedback dbdb2ffe:
                     *"Beschreibung oben in Loadout bitte als Tooltip
                     einfügen"*). sc-info-note is a real button with an Escape
                     and an outside-click dismiss, so the note is reachable by
                     keyboard and by touch — not a hover-only title. -->
                <sc-info-note class="head-note" [label]="'codex.detail.loadoutExplainerLabel' | translate">
                  <p>{{ 'codex.detail.hardpointExplainer' | translate }}</p>
                  <p>{{ 'codex.detail.moduleOrderHint' | translate }}</p>
                </sc-info-note>
                <span class="rule" aria-hidden="true"></span>
                <!-- #345: the whole loadout back to stock, right at its heading,
                     only while something differs from it. Each slot keeps its
                     own reset icon in the rows below. Its slot is held open
                     even while there is nothing to reset, so the icon coming
                     and going never moves the heading (#345 follow-up). -->
                @if (!draftReadOnly()) {
                  <span class="head-reset-slot">
                    @if (draftChangedCount() > 0) {
                      <button type="button" scAction tier="tertiary" class="head-reset"
                              [attr.aria-label]="'codex.loadout.resetAll' | translate"
                              [scTooltip]="'codex.loadout.resetAll' | translate" scTooltipTier="label"
                              (click)="resetWholeLoadout()">
                        <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.35-5.65M4 4v4.5h4.5" /></svg>
                      </button>
                    }
                  </span>
                }
              </h2>
              <!-- The "no stock guns in this extract" disclosure used to sit here,
                   far above the block it is about. It now rides on the Weapons
                   section itself (1add86a4) — see moduleSections below. -->
              <!-- The "Position an der Hülle" map (#137 part 3) used to stand
                   here and is gone from the classic view: two silhouettes ate
                   most of the card's first screen for something the 3D viewer
                   and the Holotable already show. The Holotable keeps it. -->
              <sc-codex-hardpoint-layout
                [sections]="primaryModuleSections()"
                [sectionOrder]="moduleSectionOrder()"
                [foldedSections]="foldedModuleSections()"
              [expandAll]="expandAllModules()"
                [occupantsBySection]="occupantsBySection()"
                [locatablePorts]="locatablePorts()"
                [activePorts]="activePorts()"
                (reverted)="onRevertPaths($event)"
                (hovered)="setActivePorts($event)"
                (inspected)="openInspect($event)"
                (swapRequested)="openSwapPicker($event)"
              [extraStats]="true"
              [craftable]="craftable()"
              [craftQualities]="craftQualities()"
              (craftRequested)="openCraft($event)"
                (swapWarm)="prepareSwapPicker($event)"
                [trailingCards]="inlineAnalysisCards()"
                [fuelQuantum]="shipFuelQuantum()" />
            </section>
          }

          <!-- ── Analyse: offensive / defensive / ship facts (PR C) ── -->
          <!-- #1310: on phones the cards stand inside the loadout column, each
               right under its own blocks (inlineAnalysisCards), so this column
               is not drawn there. -->
          @if (kind() === 'ship' && !(inlineAnalysisCards() && primaryModuleSections().length > 0)) {
            <!-- col-stick (both columns): whichever column is SHORTER stays
                 on screen while the longer one scrolls on — it parks under
                 the KPI strip, or, when taller than the viewport, with its
                 bottom at the viewport edge, so it never runs out to an
                 empty column. The energy dock can sit in here at a slot the
                 pilot picks (position "Analyse"). -->
            <!-- #409: on desktop each card also follows its own loadout
                 blocks (scAnalysisScrollSync): Offensive stays until the
                 missiles end, Verteidigung starts at the shield generators,
                 Schiff at Antrieb & Systeme. Each slot is the rail of its
                 card's range and its .an-stick sticks natively inside it
                 (#459); an energy dock rides in the slot of the card it
                 stands before (or, at the end, after). -->
            <div class="analysis-col col-analyse col-stick" scHeightVar="--_h" scAnalysisScrollSync [scFeedbackSpot]="'codex.detail.columnAnalysis'">
              <h2 class="col-head">
                <span class="label">{{ 'codex.detail.columnAnalysis' | translate }}</span>
                <span class="n">3</span>
                <span class="rule" aria-hidden="true"></span>
              </h2>
              <div class="an-slot" data-an-anchor="offense"><div class="an-stick"><ng-container [ngTemplateOutlet]="anOffense" /></div></div>
              <div class="an-slot" data-an-anchor="defense"><div class="an-stick"><ng-container [ngTemplateOutlet]="anDefense" /></div></div>
              <div class="an-slot" data-an-anchor="ship"><div class="an-stick"><ng-container [ngTemplateOutlet]="anShip" /></div></div>
            </div>
          }
        </div>
        <!-- The three Analyse cards, drawn either in the Analyse column
             (desktop, tablet) or under their loadout blocks (phones, #1310). -->
        <ng-template #anOffense>
          @if (dockInAnalysis(0)) { <ng-container [ngTemplateOutlet]="energyDock" /> }
          <sc-codex-offensive-panel [panel]="offensivePanel()" [startCollapsed]="offensiveStartsCollapsed()" />
        </ng-template>
        <ng-template #anDefense>
          @if (dockInAnalysis(1)) { <ng-container [ngTemplateOutlet]="energyDock" /> }
          <sc-codex-defensive-panel [panel]="defensivePanel()" />
        </ng-template>
        <ng-template #anShip>
          @if (dockInAnalysis(2)) { <ng-container [ngTemplateOutlet]="energyDock" /> }
          <sc-codex-ship-panel [groups]="shipFactGroups()" />
          @if (dockInAnalysis(3)) { <ng-container [ngTemplateOutlet]="energyDock" /> }
        </ng-template>

        <!-- ── Below the concept skeleton ─────────────────────────
             The concept draws exactly crumbrow › m-top › m-kpis ›
             m-mission › m-cols › mini-dock (#t1, confirmed by #f1/#h1).
             Everything this app adds on top lives BELOW that skeleton,
             so the KPI strip is the third block on the page and starts
             sticking near the top instead of a thousand pixels down. -->
        <!-- ── Ship liveries — always-on 3D view at hero level (#137 part 2) ──
             Moved directly beneath the hero so the interactive 3D model stays
             on-screen (RSI-site feel) instead of being buried below the spec
             sheet. The viewer itself keeps its deliberate lazy-load: expanded
             by default on desktop (the ~3 MB glb loads immediately), collapsed
             by default on mobile (opened on demand to spare cellular data).
             Comparison is intentionally NOT duplicated here — the existing
             floating compare tray (<sc-codex-compare-tray/>, pinned via the hero
             ★ action) is the single comparison surface.
             Placement is unchanged (decision 4, Variante C). The one thing
             that moves it is the hero's own 2D/3D switch: while the stage shows
             the model, this section steps aside so the ~3 MB glb is never
             loaded twice, and it comes straight back on the way to 2D. -->
        <!-- @defer makes the viewer (model-viewer + three, ~470 kB) its own
             chunk that only a ship page loads (AUD-048). No sized placeholder:
             the viewer itself renders nothing until its skin list arrives, so
             a reserved height would only add a jump for a ship without skins. -->
        @if (shipClassName(); as cls) {
          @if (!heroView3d()) {
            @defer (on immediate) {
              <sc-ship-skin-viewer
                [shipId]="cls"
                [hardpointPorts]="hardpointPortRefs()"
                [activePorts]="activePorts()"
                (hovered)="setActivePorts($event)"
                (locatable)="glbLocatablePorts.set($event)"
                (available)="onArtAvailable($event)" />
            } @error {
              <sc-defer-error source="codex.skinViewer" />
            }
          }
        }

        <!-- 2D deck plan (#797): renders nothing until the uploader emitted rooms. -->
        @if (shipDecks(); as decks) {
          @defer (on viewport) {
            <sc-ship-deck-plan [decks]="decks" [lang]="deckPlanLang()" />
          } @placeholder {
            <div aria-hidden="true"></div>
          } @error {
            <sc-defer-error source="codex.deckPlan" messageKey="common.deferError.deckPlan" />
          }
        }
        <ng-container [ngTemplateOutlet]="infoBlocks" />

        <!-- #447: the reference blocks close the page, in this order — Hardpoints, Feste Hardpoints,
             Datenblatt — so the primary information comes first. -->
        @if (hardpointGroups().length > 0) {
          <!-- The whole Hardpoints card folds from its heading (#447). Starts folded; folded, only the
               heading row stands (no count, no hint, no list). Remembered for this page visit only. -->
          <section class="sc-card block hp-card" [class.folded]="!hardpointsOpen()">
            <h2 class="fold-h">
              <button type="button" class="fold-tog" [class.open]="hardpointsOpen()"
                      [attr.aria-expanded]="hardpointsOpen()" [attr.aria-controls]="hardpointsBodyId"
                      (click)="toggleHardpoints()">
                <span class="fold-label">{{ 'codex.detail.hardpoints' | translate }}</span>
                @if (hardpointsOpen()) { <span class="ct">{{ detail()!.ports.length }}</span> }
                <span class="caret">
                  <span aria-hidden="true">{{ hardpointsOpen() ? '▴' : '▾' }}</span>
                  {{ (hardpointsOpen() ? 'codex.module.caretCollapse' : 'codex.module.caretExpand') | translate }}
                </span>
              </button>
              @if (hardpointsOpen()) {
                <sc-hint-tip class="h2-tip" [text]="'codex.detail.hardpointsHint' | translate" />
              }
            </h2>
            <div class="fold-body" [id]="hardpointsBodyId" [hidden]="!hardpointsOpen()">
              @if (hardpointsOpen()) {
                <sc-codex-port-list
                  [groups]="hardpointGroups()"
                  [frame]="hardpointFrame()"
                  [showMap]="!hasLoadoutSection()"
                  [markers]="hardpointMarkers()"
                  [activePorts]="activePorts()"
                  [locatablePorts]="locatablePorts()"
                  [expandedPort]="expandedPort()"
                  [compat]="compatByPort()"
                  (portToggle)="togglePort($event)"
                  (hovered)="setActivePorts($event)" />
              }
            </div>
          </section>
        }
        <ng-container [ngTemplateOutlet]="tailLoadout" [ngTemplateOutletContext]="{ fold: true }" />
        <sc-codex-spec-sheet
          [sections]="specSections()"
          [showSpec]="showSpec()"
          [showRaw]="showRaw()"
          [rawJson]="rawJson()"
          [provenance]="provenance()"
          (toggleSpec)="toggleSpec()"
          (toggleRaw)="toggleRaw()" />
        }
        } @else {
          <!-- The ship page sits in the same detail shell as every item page: the ship profile projects the
               holotable as the shell's stage (head band and tab pill are the shared components inside it). -->
          <sc-codex-detail-shell class="ship-shell" animate.enter="view-in" [profile]="shipProfile" activeTab="einordnung">
          <sc-codex-holo-stage shellStage
            [holding]="holdDim()"
            [detail]="detail()!"
            [displayName]="displayName()"
            [manufacturerName]="manufacturerName()"
            [stageCounts]="stageCounts()"
            [activePorts]="activePorts()"
            [locatablePorts]="locatablePorts()"
            [primaryModuleSections]="primaryModuleSections()"
            [tailModuleSections]="tailModuleSections()"
            [occupantsBySection]="occupantsBySection()"
            [foldedModuleSections]="foldedModuleSections()"
            [silhouette]="shipSilhouette()"
            [kpiCells]="kpiCells()"
            [activeMissionId]="activeMissionId()"
            [shipCapabilities]="shipCapabilities()"
            [draftChangedCount]="draftStore.unsavedCount()"
            [rankResult]="rankResult()"
            [rankLoading]="rankCohortLoading()"
            [rankFailed]="rankCohortFailed()"
            (retryRank)="retryRankCohort()"
            [rankProfile]="rankProfile()"
            [rankScope]="rankScope()"
            [rankShipClass]="rankShipClass()"
            [rankDisabledReasons]="rankDisabledReasons()"
            [offensivePanel]="offensivePanel()"
            [defensivePanel]="defensivePanel()"
            [shipFactGroups]="shipFactGroups()"
            [factoryOffensivePanel]="factoryOffensivePanel()"
            [factoryDefensivePanel]="factoryDefensivePanel()"
            [factoryOccupants]="factorySummaryOccupants()"
            [savedOccupants]="savedSummaryOccupants()"
            [savedKpiSheet]="savedKpiSheet()"
            [reducedMotion]="prefersReducedMotion()"
            [seenThisSession]="holoSeenThisSession()"
            [rankCohort]="rankCohort()"
            [holoCohort]="holoCohort()"
            [kpiShip]="kpiShipInput()"
            [recentlyViewedShips]="recentlyViewedShips()"
            [hardpointPortRefs]="hardpointPortRefs()"
            [hardpointFrame]="hardpointFrame()"
            [hardpointMarkers]="hardpointMarkers()"
            [shipClassName]="shipClassName()"
            [saveableCount]="draftStore.saveableCount()"
            [saving]="saving()"
            [saveError]="saveError()"
            [inHangar]="personalMode()"
            [buildRef]="patchActiveBuild()"
            [channel]="build()?.channel ?? 'LIVE'"
            [activeKpiSheet]="stockKpiSheet()"
            [activeOccupants]="patchActiveOccupants()"
            [resolveComparisonSide]="resolvePatchComparisonSide"
            [occupants]="draftSummaryOccupants()"
            [shipStats]="shipPayload()?.stats ?? null"
            [schemaVersion]="build()?.schemaVersion ?? null"
            [userId]="currentUserId()"
            [crossSection]="crossSectionMax()"
            [heroChips]="heroChips()"
            [hangarPickerItems]="shipPickerItems()"
            (hangarPick)="onShipPickerPick($event)"
            (hangarOpen)="onHangarPickerOpen()"
            [allKpiCells]="allKpiCells()"
            [heroArt]="heroArt()"
            [previewSilhouette]="previewSilhouetteUrl()"
            [decks]="shipDecks()"
            [deckLang]="deckPlanLang()"
            (hovered)="setActivePorts($event)"
            (inspected)="openInspect($event)"
            (swapRequested)="onHoloSwapRequested($event)"
            (reverted)="onRevertPaths($event)"
            [readOnly]="draftReadOnly()"
            [savedPorts]="draftSavedPaths()"
            [autosaving]="draftStore.autosave()"
            [sharedBanner]="sharedDraft()"
            [adoptingShared]="adoptingShared()"
            (adoptShared)="adoptSharedDraft()"
            (exitShared)="exitSharedDraft()"
            (retryShared)="retrySharedDraft()"
            (missionChange)="setMission($event)"
            (rankProfileChange)="rankProfile.set($event)"
            (rankScopeChange)="setRankScope($event)"
            (saveDraft)="onHoloSaveDraft()"
            (discardDraft)="discardLoadoutDraft()"
            (locatable)="glbLocatablePorts.set($event)"
            (sheetChange)="powerSheet.set($event)"
            (arrivedShip)="onHoloArrived($event)"
            [openDetails]="sourceLinkRequested()">
            <!-- Concept holotisch-feinschliff r4 d1: the models under the name (C3), the one hangar
                 button (C5/C22), the Akte over the table (C20/C21). Ownership lives only in the button. -->
            @if (modelOptions().length > 1) {
              <nav htModels class="ho-models" [attr.aria-label]="'codex.holo.akte.modelsAria' | translate">
                @for (m of modelOptions(); track m.classNameSlug; let last = $last) {
                  <a [routerLink]="['/codex', 'ship', m.classNameSlug]" [class.on]="m.classNameSlug === detail()!.classNameSlug"
                     [attr.aria-current]="m.classNameSlug === detail()!.classNameSlug ? 'page' : null">{{ m.label ?? ('codex.holo.akte.standard' | translate) }}</a>
                  @if (!last) { <i aria-hidden="true">·</i> }
                }
              </nav>
            }
            <sc-codex-holo-hangar-menu htOwn
              [shipName]="displayName()"
              [className]="detail()!.classNameSlug"
              [count]="hangarQty()"
              [signedIn]="!!currentUserId()"
              [forceOwned]="hqHosted()"
              [exemplars]="hangarExemplars()"
              [wishes]="hangarWishes()"
              [activeId]="activeVariantId()"
              [werkLink]="werkLink()"
              [werkChanged]="activeVariantId() === null ? draftChangedCount() : 0"
              [pinned]="(cardShip()?.pinnedRank ?? null) !== null"
              [busy]="menuBusy()"
              [errorKey]="menuError()"
              (rename)="renameExemplar($event)"
              (note)="noteExemplar()"
              (pin)="pinExemplarShip()"
              (remove)="removeExemplar($event)"
              (copyExemplar)="copyExemplar($event)"
              (newFromWerk)="newExemplarFromWerk()"
              (saveAsExemplar)="saveWerkAsExemplar()"
              (addCopy)="addHangarCopy()"
              (addWish)="addHangarWish()" />
            <sc-codex-holo-akte holoAkte [attr.id]="shipSourceFragment" [openBuy]="sourceLinkRequested()"
              [description]="description()"
              [facts]="akteFacts()"
              [heroArt]="heroArt()"
              [previewSilhouette]="previewSilhouetteUrl()"
              [liveries]="akteLiveries()"
              [editions]="akteEditions()"
              [currentSlug]="detail()!.classNameSlug"
              [rsiHref]="shipLinkForm.pledgeLink() ?? rsiShipsUrl"
              [buyOptions]="buyOptions()" [buyLoading]="buyLoading()" [buyError]="buyError()"
              [itemName]="displayName()" [wikelo]="isWikeloRecord()"
              (buyRetry)="retryWhereToBuy()">
              <button type="button" class="pin ak-pin" [class.pinned]="isPinned()" [attr.aria-pressed]="isPinned()" (click)="togglePin()">
                <sc-compare-icon [on]="isPinned()" /> {{ (isPinned() ? 'codex.compare.pinned' : 'codex.compare.pin') | translate }}
              </button>
            </sc-codex-holo-akte>
            <ng-container [ngTemplateOutlet]="tailLoadout" />
            @if (recipeView(); as rv) {
              <sc-codex-recipe-card [recipe]="rv" />
            }
            @if (hardpointGroups().length > 0) {
              <section class="sc-card block">
                <h2>{{ 'codex.detail.hardpoints' | translate }} <span class="ct">{{ detail()!.ports.length }}</span><sc-hint-tip class="h2-tip" [text]="'codex.detail.hardpointsHint' | translate" /></h2>
                <sc-codex-port-list
                  [groups]="hardpointGroups()"
                  [frame]="hardpointFrame()"
                  [showMap]="!hasLoadoutSection()"
                  [markers]="hardpointMarkers()"
                  [activePorts]="activePorts()"
                  [locatablePorts]="locatablePorts()"
                  [expandedPort]="expandedPort()"
                  [compat]="compatByPort()"
                  (portToggle)="togglePort($event)"
                  (hovered)="setActivePorts($event)" />
              </section>
            }
            <sc-codex-spec-sheet
              [sections]="specSections()"
              [showSpec]="showSpec()"
              [showRaw]="showRaw()"
              [rawJson]="rawJson()"
              [provenance]="provenance()"
              (toggleSpec)="toggleSpec()"
              (toggleRaw)="toggleRaw()" />
          </sc-codex-holo-stage>
          </sc-codex-detail-shell>
        }
        <!-- The dock is the LAST element, as the concept places it
             (#f1/#h1: mini-dock closes m-wrap). It is position:sticky,
             so wherever it sits it keeps that much space in the flow —
             placed early that space is a hole between the mission bar
             and the columns; placed last there is nothing to hollow. -->
        @if (kind() === 'ship' && !holoView() && !dockInAnalysis()) {
          <ng-container [ngTemplateOutlet]="energyDock" />
        }
      }

      <sc-codex-compare-tray />

      <!-- Full stat sheet for one clicked module (461288f9). Rendered last so
           its fixed-position backdrop sits above everything on the page. -->
      <sc-codex-component-modal [entry]="inspected()" (closed)="closeInspect()" />
      @if (picturesFrom(); as url) {
        <sc-codex-ship-pictures [pictures]="shipPictures()" [startUrl]="url" (closed)="picturesFrom.set(null)" />
      }
      <sc-codex-craft-dialog [entry]="craftDialog()" (apply)="applyCraft($event)" (resetToStock)="resetCraft()" (closed)="craftTarget.set(null)" />
      <sc-codex-swap-picker #swapPicker [target]="swapTarget()" (closed)="swapTarget.set(null)" (picked)="onSwapPicked($event)" />
      <sc-codex-weapon-detail [entry]="weaponDetail()" [shipSignature]="shipSignature()" (closed)="closeWeaponDetail()" />

      <ng-template #infoBlocks>
    <!-- ── Description ───────────────────────────────────────── -->
    @if (showTab('werte')) { <ng-container [ngTemplateOutlet]="descriptionCard" /> }

    <!-- ── Where to buy (#254/#255): UEX Corp purchase locations for FPS
         armor pieces and personal weapons. Best-effort — the section only
         appears for the relevant kinds and quietly shows "no data" rather
         than an error state for anything unmatched. ───────────────── -->
    @if (!itemStage() && !isMissile() && itemPackage(); as pkg) {
      <section class="sc-card block pkg-block">
        <h2>{{ 'codex.assetPackage.title' | translate }}</h2>
        @defer (on viewport) {
          <sc-asset-package-viewer class="pkg-viewer" [row]="pkg" [still]="prefersReducedMotion()" />
        } @placeholder {
          <div class="pkg-viewer" aria-hidden="true"></div>
        } @error {
          <sc-defer-error class="pkg-viewer" source="codex.assetPackage" />
        }
      </section>
    }

    @if (showTab('bezug')) { <ng-container [ngTemplateOutlet]="whereToBuy" /> }

    <!-- ── Missile: its own stat groups, then where it ranks among all missiles (item stage only; the classic page renders both above) ── -->
    @if (itemStage() && isMissile() && showTab('werte')) {
      @if (missileStats().length > 0) {
        <section class="sc-card block" style="order: 1" [scFeedbackSpot]="'codex.missile.data.title'">
          <h2>{{ 'codex.missile.data.title' | translate }}</h2>
          @for (g of missileStats(); track g.id) {
            <h3 class="sg-head">{{ ('codex.missile.group.' + g.id) | translate }}</h3>
            <div class="stat-grid">
              @for (s of g.rows; track s.key) {
                <div class="stat"><span class="s-label">{{ s.labelKey | translate }}</span><span class="s-value">@if (s.valueKey) { {{ s.valueKey | translate }} } @else { {{ fmt(s.value!) }} }@if (s.unit) {<span class="s-unit"> {{ s.unit }}</span>}</span></div>
              }
            </div>
          }
          @if (missileCombatMissing()) {
            <p class="hint">{{ 'codex.missile.data.combatMissing' | translate }}</p>
          }
        </section>
      }
      <sc-codex-rank-card
        [shipName]="displayName()"
        [sizeClass]="missileRecord()?.size ?? null"
        [result]="missileRank()"
        [loading]="missileCohortLoading()"
        [profiles]="[]"
        [scopes]="missileRankScopes()"
        [copy]="missileRankCopy"
        [gapKey]="missileRankGapKey()"
        [scope]="missileRankScope()"
        (scopeChange)="missileScopeChoice.set($event)" />
    }

    <!-- ── Weapons and components (Holotisch only): where this record ranks among its peers, with the graphs the
         missile has. Values the payload lacks are not drawn (codex-item-rank.ts). ── -->
    @if (itemStage() && itemRankKind() && showTab('einordnung')) {
      <sc-codex-rank-card
        [shipName]="displayName()"
        [sizeClass]="itemRankRecord()?.size ?? null"
        [result]="itemRank()"
        [loading]="itemRankLoading()"
        [profiles]="[]"
        [scopes]="itemRankScopes"
        [copy]="itemRankCopy"
        [gapKey]="itemRankGapKey()"
        [scope]="itemRankScope()"
        (scopeChange)="itemScopeChoice.set($event)" />
    }

    <!-- ── Ammunition: damage + ballistics ───────────────────── -->
    @if (showTab('werte') && damage().length > 0) {
      <section class="sc-card block">
        <h2>{{ 'codex.detail.damage' | translate }}</h2>
        <div class="dmg-list">
          @for (row of damage(); track row.channel) {
            <div class="dmg" [attr.data-ch]="row.channel">
              <span class="dmg-label">{{ ('codex.damage.' + row.channel) | translate }}</span>
              <span class="dmg-bar"><span class="dmg-fill" [style.width.%]="damagePct(row)"></span></span>
              <span class="dmg-val">{{ fmt(row.value) }}</span>
            </div>
          }
        </div>
      </section>
    }

    <!-- ── Component key stats, grouped by purpose ───────────── -->
    @if (showTab('werte') && componentStatGroups().length > 0) {
      <section class="sc-card block">
        <h2>{{ 'codex.detail.keyStats' | translate }}</h2>
        @for (g of componentStatGroups(); track g.purpose) {
          @if (showStatGroupHeaders(componentStatGroups())) {
            <h3 class="sg-head" [attr.data-purpose]="g.purpose">{{ ('codex.statGroup.' + g.purpose) | translate }}</h3>
          }
          <div class="stat-grid">
            @for (s of g.rows; track s.key) {
              <div class="stat"><span class="s-label">{{ s.i18nKey ? (s.i18nKey | translate) : s.key }}</span><span class="s-value">{{ s.value }}@if (s.unit) {<span class="s-unit"> {{ s.unit }}</span>}</span></div>
            }
          </div>
        }
      </section>
    }

    <!-- ── Weapon parameters, grouped by purpose ─────────────── -->
    @if (showTab('werte') && weaponParamGroups().length > 0) {
      <section class="sc-card block">
        <h2>{{ 'codex.detail.weaponParams' | translate }}</h2>
        @for (g of weaponParamGroups(); track g.purpose) {
          @if (showStatGroupHeaders(weaponParamGroups())) {
            <h3 class="sg-head" [attr.data-purpose]="g.purpose">{{ ('codex.statGroup.' + g.purpose) | translate }}</h3>
          }
          <div class="stat-grid">
            @for (s of g.rows; track s.key) {
              <div class="stat"><span class="s-label">{{ s.i18nKey ? (s.i18nKey | translate) : s.key }}</span><span class="s-value">{{ s.value }}@if (s.unit) {<span class="s-unit"> {{ s.unit }}</span>}</span></div>
            }
          </div>
        }
      </section>
    }

    <!-- ── Armor / undersuit stats, grouped by purpose ───────── -->
    @if (showTab('werte') && armorStatGroups().length > 0) {
      <section class="sc-card block">
        <h2>{{ 'codex.detail.armorStats' | translate }}</h2>
        @for (g of armorStatGroups(); track g.purpose) {
          @if (showStatGroupHeaders(armorStatGroups())) {
            <h3 class="sg-head" [attr.data-purpose]="g.purpose">{{ ('codex.statGroup.' + g.purpose) | translate }}</h3>
          }
          <div class="stat-grid">
            @for (s of g.rows; track s.key) {
              <div class="stat"><span class="s-label">{{ s.i18nKey ? (s.i18nKey | translate) : s.key }}</span><span class="s-value">{{ s.value }}@if (s.unit) {<span class="s-unit"> {{ s.unit }}</span>}</span></div>
            }
          </div>
        }
      </section>
    }

    <!-- ── Schema-9 values (Etappe D): armour + shield resistances, fire modes, mining laser and module.
         Item stage only: the classic item view and the ship page keep their own blocks. Each block renders
         only when its keys are in the payload. ── -->
    @if (itemStage() && showTab('werte')) {
      <sc-codex-extra-stats [kind]="detail()!.kind" [payload]="detail()!.payload" />
    }

    <!-- ── Hardpoints, grouped by category (a ship's classic page draws its own foldable card at the end, #447) ── -->
    @if (showTab('werte') && kind() !== 'ship' && hardpointGroups().length > 0) {
      <section class="sc-card block">
        <h2>{{ 'codex.detail.hardpoints' | translate }} <span class="ct">{{ detail()!.ports.length }}</span><sc-hint-tip class="h2-tip" [text]="'codex.detail.hardpointsHint' | translate" /></h2>
        <sc-codex-port-list
          [groups]="hardpointGroups()"
          [frame]="hardpointFrame()"
          [showMap]="!hasLoadoutSection()"
          [markers]="hardpointMarkers()"
          [activePorts]="activePorts()"
          [locatablePorts]="locatablePorts()"
          [expandedPort]="expandedPort()"
          [compat]="compatByPort()"
          (portToggle)="togglePort($event)"
          (hovered)="setActivePorts($event)" />
      </section>
    }

    <!-- ── Crafting recipe: what this item costs to make (#187) ─ -->
    @if (showTab('bezug') && recipeView(); as rv) {
      <sc-codex-recipe-card [recipe]="rv" />
    }

    <!-- ── Used in crafting blueprints (reverse ingredient lookup) ─ -->
    @if (showTab('verbaut') && usedInBlueprints().length > 0) {
      <section class="sc-card block">
        <h2>{{ 'codex.detail.usedInBlueprints' | translate }} <span class="ct">{{ usedInBlueprints().length }}</span></h2>
        <p class="hint">{{ 'codex.detail.usedInBlueprintsHint' | translate }}</p>
        <ul class="compat-list">
          @for (b of usedInBlueprints(); track b.classNameSlug) {
            <li>
              <a class="compat-link" [routerLink]="['/codex', 'blueprint', b.classNameSlug]">
                {{ b.nameLocalized || humanizeName(b.classNameSlug) }}
              </a>
              <span class="compat-meta">
                @if (b.tier != null) { <span class="chip">T{{ b.tier }}</span> }
                @if (b.craftTimeSec != null) { <span class="chip">{{ fmtCraft(b.craftTimeSec) }}</span> }
              </span>
            </li>
          }
        </ul>
      </section>
    }

    <!-- ── Patch changes of this record (items; the ship's own tab lives in the holotable) ── -->
    @if (itemStage() && showTab('aenderungen')) {
      <section class="sc-card block item-changes">
        <h2>{{ 'codex.detail.changes.title' | translate: { patch: itemChangesFrom() } }} <span class="ct">{{ itemChanges().length }}</span></h2>
        <ul class="chg-list">
          @for (c of itemChanges(); track c.path) {
            <li class="chg-row" [attr.data-tone]="c.tone">
              <span class="chg-label">{{ c.labelKey | translate }}</span>
              <span class="chg-vals mono">{{ fmt(c.from) }} → {{ fmt(c.to) }}@if (c.unit) { {{ c.unit }} }</span>
              @if (c.tone === 'worse') { <span class="sc-sr-only">{{ 'codex.detail.changes.worse' | translate }}</span> }
            </li>
          }
        </ul>
      </section>
    }

    <!-- ── Full spec sheet (Manifest, collapsed) + raw payload (a ship's classic page draws it last, #447) ── -->
    @if (showTab('werte') && kind() !== 'ship') {
      <sc-codex-spec-sheet
      [sections]="specSections()"
      [showSpec]="showSpec()"
      [showRaw]="showRaw()"
      [rawJson]="rawJson()"
      [provenance]="provenance()"
      (toggleSpec)="toggleSpec()"
      (toggleRaw)="toggleRaw()" />
    }
      </ng-template>

      <!-- Head strip (concept codex-kopf-besitz, d1 "Kennleiste"): [Patch 4.10.2-LIVE | Besitz]. The build's
           full stamp is for the admin data uploads only (C3): the strip names the short patch. -->
      <ng-template #headStrip>
        <!-- Klassisch and the item page show the patch as a label, not a chooser: the comparison paints
             the Holotable's KPI ghosts and port pins and has nothing to paint here. -->
        <div class="sc-head-strip" role="group" [attr.aria-label]="'codex.head.stripAria' | translate">
          @if (patchActiveBuild(); as b) {
            <span class="sc-head-strip__seg mono"><em>{{ 'codex.head.patch' | translate }}</em>
              {{ 'codex.holo.patch.trigger.idle' | translate: { active: (b.patchVersion | scPatch), channel: build()?.channel ?? 'LIVE' } }}</span>
          }
          <ng-container [ngTemplateOutlet]="ownSegment" />
        </div>
      </ng-template>
      <ng-template #ownSegment>
        @if (detail(); as d) {
          <sc-codex-own-segment [kind]="d.kind" [className]="d.classNameSlug" [name]="displayName()"
            [showVariant]="d.kind === 'ship' && showModeSwitch()" [variants]="myVariants()" [activeVariantId]="activeVariantId()"
            [personal]="personalMode()" [hangarShipId]="hqShipId()" [forceOwned]="hqHosted()" (jump)="revealOwnCard()" />
        }
      </ng-template>
      <!-- R5 "Zwei Kästen": the wish and ownership stations of sc-item-path in place of the former ownership card. -->
      <ng-template #ownCard let-layout="layout">
        @if (detail(); as d) {
          <sc-codex-own-stations [kind]="d.kind" [className]="d.classNameSlug" [name]="displayName()" [layout]="layout ?? 'auto'"
            [ship]="cardShip()" [forceOwned]="hqHosted()" [nachschubName]="d.kind === 'ship' ? (holdingNachschub()?.name ?? null) : null" />
        }
      </ng-template>

      <ng-template #whereToBuy>
        @if (kind() === 'item' || kind() === 'weapon' || kind() === 'ship') {
          <section class="sc-card block" [attr.id]="kind() === 'ship' ? shipSourceFragment : null">
            <h2>{{ 'codex.detail.whereToBuy' | translate }}</h2>
            @if (buyLoading()) {
              <p class="muted">{{ 'codex.detail.whereToBuyLoading' | translate }}</p>
            } @else if (buyError()) {
              <p class="err-inline">{{ 'codex.detail.whereToBuyError' | translate }}</p>
            } @else if (buyOptions().length === 0) {
              <p class="muted">{{ 'codex.detail.whereToBuyEmpty' | translate }}</p>
            } @else {
              <table class="buy-table">
                <thead>
                  <tr>
                    <th>{{ 'codex.detail.whereToBuyPrice' | translate }}</th>
                    <th>{{ 'codex.detail.whereToBuyTerminal' | translate }}</th>
                    <th>{{ 'codex.detail.whereToBuyLocation' | translate }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (opt of buyOptions(); track opt.terminal + opt.price) {
                    <tr [class.buy-stale]="kind() !== 'ship' && buyAge(opt)?.stale">
                      <td class="buy-price">{{ fmt(opt.price) }} aUEC
                        @if (kind() !== 'ship' && buyAge(opt); as age) {
                          <small class="buy-age" [scTooltip]="(age.stale ? 'codex.detail.whereToBuyStale' : 'codex.detail.whereToBuyAgeHint') | translate">{{ age.text }}</small>
                        }
                      </td>
                      <td>@if (shopRoute(opt); as to) { <a class="buy-shop" [routerLink]="to" data-out="shop-link">{{ opt.terminal }}</a> } @else { {{ opt.terminal }} }</td>
                      <td class="muted">{{ opt.location }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
            <p class="hint buy-attribution">{{ 'codex.detail.whereToBuyAttribution' | translate }}</p>
            <!-- #452: RSI pledge store and the Wikelo trade with its guide, beside the in-game shops. -->
            @if (kind() === 'ship') {
              <sc-codex-buy-sources [classNameSlug]="detail()!.classNameSlug" [name]="displayName()" [rsiHref]="shipLinkForm.pledgeLink() ?? rsiShipsUrl" />
            }
          </section>
        }
      </ng-template>

      <!-- Shared by the classic view and the Holotable drawer, which renders
           them into its projected details (same view, so these rules stay
           in this component's style block). -->
      <!-- ── Zelle & feste Systeme — BELOW the paints block (feedback #236:
           the airframe is not a decision; see TAIL_SHIP_SECTIONS in
           ship-module-sections.ts — the countermeasures moved back up into
           the loadout card with #237, now that their rounds carry values).
           Same layout component as the loadout card above, fed the tail
           sections instead. Card heading "Feste Hardpoints" (#448): the
           block is part of the ship's hardpoints, and its one section
           already reads "Zelle & feste Systeme", so the card no longer repeats it.
           On the classic page it stands between the Hardpoints card and the data sheet at the page end (#447)
           and folds from its heading exactly like the Hardpoints card (context "fold"): starts folded, folded
           only the heading row stands (no count, no empty-port toggle, no list). -->
      <ng-template #tailLoadout let-fold="fold">
        @if (tailModuleSections().length > 0) {
          <section class="sc-card block col-loadout col-loadout-tail" [class.folded]="fold && !fixedHardpointsOpen()">
            <h2 class="col-head" [class.fold-h]="fold">
              @if (fold) {
                <button type="button" class="fold-tog" [class.open]="fixedHardpointsOpen()"
                        [attr.aria-expanded]="fixedHardpointsOpen()" [attr.aria-controls]="fixedHardpointsBodyId"
                        (click)="toggleFixedHardpoints()">
                  <span class="label">{{ 'codex.detail.fixedHardpoints' | translate }}</span>
                  @if (fixedHardpointsOpen()) { <span class="n">{{ tailModuleCount() }}</span> }
                  <span class="caret">
                    <span aria-hidden="true">{{ fixedHardpointsOpen() ? '▴' : '▾' }}</span>
                    {{ (fixedHardpointsOpen() ? 'codex.module.caretCollapse' : 'codex.module.caretExpand') | translate }}
                  </span>
                </button>
              } @else {
                <span class="label">{{ 'codex.detail.fixedHardpoints' | translate }}</span>
                <span class="n">{{ tailModuleCount() }}</span>
                <span class="rule" aria-hidden="true"></span>
              }
              @if (hiddenEmptyCount() > 0 && (!fold || fixedHardpointsOpen())) {
                <button type="button" class="ghost-toggle" (click)="toggleEmptyLoadout()">
                  {{ (showEmptyLoadout() ? 'codex.detail.hideEmptyPorts' : 'codex.detail.showEmptyPorts') | translate: { count: hiddenEmptyCount() } }}
                </button>
              }
            </h2>
            @if (fold) {
              <div class="fold-body" [id]="fixedHardpointsBodyId" [hidden]="!fixedHardpointsOpen()">
                @if (fixedHardpointsOpen()) {
                  <ng-container [ngTemplateOutlet]="tailLayout" />
                }
              </div>
            } @else {
              <ng-container [ngTemplateOutlet]="tailLayout" />
            }
          </section>
        }
      </ng-template>
      <ng-template #tailLayout>
            <sc-codex-hardpoint-layout
              [sections]="tailModuleSections()"
              [sectionOrder]="moduleSectionOrder()"
              [foldedSections]="foldedModuleSections()"
              [expandAll]="expandAllModules()"
              [occupantsBySection]="occupantsBySection()"
              [locatablePorts]="locatablePorts()"
              [activePorts]="activePorts()"
              (reverted)="onRevertPaths($event)"
              (hovered)="setActivePorts($event)"
              (inspected)="openInspect($event)"
              (swapRequested)="openSwapPicker($event)"
              [extraStats]="true"
              [craftable]="craftable()"
              [craftQualities]="craftQualities()"
              (craftRequested)="openCraft($event)"
                (swapWarm)="prepareSwapPicker($event)" />
      </ng-template>
      <!-- One dock, rendered where its position puts it: the end of the page,
           or a slot in the Analyse column. -->
      <ng-template #energyDock>
        <sc-codex-energy-dock
          [scFeedbackSpot]="'codex.energy.title'"
          [occupants]="craftedOccupants()"
          [shipStats]="shipPayload()?.stats ?? null"
          [shipClassName]="shipClassName()"
          [schemaVersion]="build()?.schemaVersion ?? null"
          [userId]="currentUserId()"
          [crossSection]="crossSectionMax()"
          (sheetChange)="powerSheet.set($event)"
          (placementChange)="dockPlacement.set($event)" />
      </ng-template>
      <ng-template #descriptionCard>
        @if (description(); as d) {
          <section class="sc-card block">
            <h2>{{ 'codex.detail.description' | translate }}</h2>
            <p class="desc">{{ d }}</p>
          </section>
        }
      </ng-template>
    </section>
    <sc-share-button />
    @if (sharePopoverOpen() && kind() === 'ship' && detail(); as d) {
      <!-- The one share of a ship page (concept codex-kopf-besitz C9): the plain link of this view and
           "save & share as hangar link" (#645), above the corner's share FAB. -->
      <sc-codex-holo-share class="share-popover ship-share-pop" role="dialog" [attr.aria-label]="'corner.share.popAria' | translate"
        scDialog [scDialogModal]="false" [scDialogReturnFocus]="shareTrigger()" (scDialogEscape)="closeSharePopover()"
        animate.enter="pop-enter" animate.leave="pop-leave"
        [config]="activeHangarConfig()"
        [shipClassName]="d.classNameSlug"
        [channel]="build()?.channel ?? 'LIVE'"
        [patchVersion]="build()?.patchVersion ?? ''"
        [linkCopied]="linkCopied()"
        [signedIn]="!!currentUserId()"
        [inHangar]="inHangar()"
        [unsavedChanges]="draftStore.unsavedCount()"
        [readOnly]="draftReadOnly()"
        [saveDraft]="saveDraftForShare"
        [copyHotkey]="holoView() ? 'L' : null"
        [addBusy]="addBusy()"
        [addFailed]="addFailed()"
        (copyCurrentLink)="copyShareLink()"
        (addToHangar)="addToHangar()"
        (configRefreshed)="activeHangarConfig.set($event)" />
    }
  `,
  styles: [`
    .chg-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .chg-row { display: flex; justify-content: space-between; gap: 12px; padding-block: 4px; border-block-end: 1px solid color-mix(in srgb, var(--sc-fg-1) 14%, transparent); }
    .chg-vals { color: var(--sc-fg-0); white-space: nowrap; }
    .chg-row[data-tone='better'] .chg-vals { color: var(--sc-accent); }
    .chg-row[data-tone='worse'] .chg-vals { color: var(--sc-warning); }
    /* The model links under the ship name (r3/r4 d1 .b3-models): plain words, the current one underlined. */
    .ho-models { display: flex; align-items: center; flex-wrap: wrap; gap: 1px; font-size: max(12px, var(--sc-fs-floor)); }
    .ho-models a { padding: 2px 6px; border-radius: 6px; color: var(--sc-fg-2); text-decoration: none; white-space: nowrap; }
    .ho-models a:hover { color: var(--sc-fg-0); background: color-mix(in srgb, var(--sc-accent) 10%, transparent); }
    .ho-models a.on { color: var(--sc-fg-0); border-radius: 0; box-shadow: inset 0 -1.5px 0 var(--sc-accent); }
    .ho-models a:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .ho-models i { color: var(--sc-fg-2); font-style: normal; opacity: 0.6; }
    @media (pointer: coarse) { .ho-models a { min-height: 48px; display: inline-flex; align-items: center; } }
    .foreign-note { margin: 0 0 12px; padding: 10px 14px; font-size: max(0.8rem, var(--sc-fs-floor)); color: var(--sc-fg-1); border-left: 3px solid var(--sc-warning); }
    .personal-uses { margin: 0 0 12px; }
    :host { display: block; }
    /* The full page frame (styles.scss, "PAGE FRAME") — no width of its own. */
    .detail-page { display: flex; flex-direction: column; gap: 16px; padding-bottom: 90px; }
    /* Where the KPI band sticks: 8px under the bar's visible edge. The beta bar's --sc-topbar-h already holds
       4px of transparent host padding below its capsule. */
    .detail-page { --_kpi-gap: 8px; --_kpi-top: max(var(--sc-chrome-top, 24px), calc(var(--sc-imp-banner-h, 0px) + var(--sc-topbar-h, 0px) + var(--_kpi-gap))); }
    :host-context([data-layout]) .detail-page { --_kpi-gap: 4px; }
    /* The Holotable's strip is sticky IN the flow — no dock to leave room for. */
    .detail-page:has(sc-codex-holo-stage) { padding-bottom: 16px; }
    /* Card chrome, concept part-02:140 (.m-card): a 4px corner and a flat
       surface - the mock draws no glow at all. The app-wide .sc-card keeps its
       8px radius and its cyan halo everywhere else; only this page is redrawn,
       so the rule is scoped instead of edited globally. */
    .detail-page .sc-card,
    .detail-page .sc-card.block { border-radius: 4px; box-shadow: none; }
    .crumbrow { margin-bottom: 10px; }
    /* Beta shell: the trail is in the Fusion bar, the aside in the Holotable's title row, nothing is left here.
       The classic ship view has no aside either (its head strip sits in .c-head), so its crumb row was an empty
       28px band plus margin and gap above the maker line (#321: "ein Zwischenraum wofuer?"). */
    @media (min-width: 721px) { :host-context([data-layout]) .crumbrow:is(.holo-on, .ship-classic) { display: none; } }
    .crumb-aside { display: flex; align-items: center; gap: 10px 16px; flex-wrap: wrap; }
    .c-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 10px 20px; flex-wrap: wrap; margin-block-end: 12px; }
    .c-tt { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .c-eyebrow { margin: 0; font-family: var(--sc-font-display); font-size: max(0.7rem, var(--sc-fs-floor)); letter-spacing: 0.08em; text-transform: uppercase; color: var(--sc-fg-2); }
    .c-link-form { margin-block-start: 12px; }
    .c-name { margin: 0; font-weight: 500; font-size: clamp(18px, 1.15vw + 6px, 26px); line-height: 1.15; letter-spacing: 0.14em; text-transform: uppercase; color: var(--sc-fg-0); overflow-wrap: anywhere; }
    .m-side { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
    .it-strip { margin-block-start: 6px; }
    /* Phone, slim head band: only the ownership pill stays beside the name; the patch label waits for the full band. */
    @media (max-width: 640px) { sc-codex-detail-head.slim .it-strip .sc-head-strip__seg.mono { display: none; } }
    /* Switching into the Holotable fades it in — never a hard cut. */
    .view-in { animation: view-in var(--holo-t-base) var(--holo-e-out); }
    @keyframes view-in { from { opacity: 0; transform: translateY(var(--holo-rise)); } }
    @media (prefers-reduced-motion: reduce) { .view-in { animation: none; } }

    /* Masthead: hero | Einordnung (MASTER §1/§3) */
    .m-top { display: grid; grid-template-columns: 1fr; gap: 16px; align-items: start; }
    .m-top.ship-mode, .m-top.missile-mode { grid-template-columns: 1fr 1fr; }
    /* Classic ship (#321): when the side column (Haben? + Einordnung) runs
       taller than stage + ownership card + action row, the left half used to end in an
       empty block above the KPI band. Both halves now share the row's height
       and the stage takes up the slack - its art is absolutely positioned, so
       a taller card is simply more picture. One column (<=1100px) keeps auto rows. */
    .m-top.ship-mode { align-items: stretch; }
    .m-top.ship-mode > .m-side { position: relative; }
    .m-top.ship-mode > .hero-stack > .hero-pair, .m-top.ship-mode > .hero-stack > .hero-pair > .hero.stage { flex: 1 1 auto; }

    /* Loadout | Analyse (MASTER §1/§6/§7) */
    .m-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
    .m-cols.single { grid-template-columns: 1fr; }
    /* Concept part-02:197 (.m-colhead): 10px at .16em, and MUTED - it is a
       divider label, not a headline, so the accent stays with the card titles
       it sits above. The count next to it is the mock's bordered 2px box
       (part-02:198), not a filled badge. */
    .col-head { margin: 0 0 5px; font-size: max(10px, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.16em;
      padding-bottom: 0; color: var(--sc-fg-2);
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .col-head .label { color: var(--sc-fg-2); }
    .col-head .n { display: inline-flex; align-items: center; justify-content: center;
      padding: 0 4px; border-radius: 2px; background: transparent; border: 1px solid var(--sc-border);
      color: var(--sc-fg-2); font-size: max(10px, var(--sc-fs-floor)); }
    .col-head .rule { flex: 1 1 auto; height: 1px; background: var(--sc-border); }
    .col-head .ct { font-size: max(0.7rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    /* The loadout explainer's ⓘ sits with the heading, not with the rule that
       runs out to the card edge — and its note carries running prose, so the
       heading's uppercase/tracking must not leak into it. */
    .col-head .head-note { flex: 0 0 auto; text-transform: none; letter-spacing: normal; }
    .col-head .head-note p { margin: 0 0 6px; }
    .col-head .head-note p:last-child { margin-bottom: 0; }
    /* A fixed-width slot that exists whether or not the icon is in it, so the
       rule never grows or shrinks as the loadout leaves and returns to stock. */
    .col-head .head-reset-slot { flex: 0 0 26px; display: inline-flex; justify-content: center; align-items: center; height: 18px; }
    .col-head .head-reset { flex: 0 0 auto; width: 26px; height: 26px; }
    @media (pointer: coarse) {
      .col-head .head-reset-slot { flex-basis: 48px; height: 24px; }
      .col-head .head-reset { width: 48px; height: 48px; }
    }
    /* #408: both columns' first boxes start on one line. The Analyse column
       used to space its children with a 12px flex gap, which also pushed the
       Offensive card 12px further below its heading than Bewaffnung sits below
       the Loadout heading (5px, the heading's own margin). The 12px now goes
       only between the cards, never between the heading and the first one. */
    .col-analyse { display: flex; flex-direction: column; gap: 0; }
    .col-analyse > * + * { margin-top: 12px; }
    .col-analyse > .col-head + * { margin-top: 0; }
    .an-stick { display: flex; flex-direction: column; gap: 12px; }
    /* The two headings must be one height too: the Loadout one holds the 18px
       ⓘ dot and the reset slot (24px on touch), the Analyse one only text, so
       both rows are held at the taller of the two. */
    .m-cols > .col-stick > .col-head { min-height: 18px; }
    @media (pointer: coarse) { .m-cols > .col-stick > .col-head { min-height: 24px; } }
    /* The shorter column stays on screen (the longer one fills the grid row,
       so it has no sticky travel at all). It parks under the sticky KPI strip
       (same top as the strip + its height + a gap); a column taller than the
       viewport parks with its bottom 16px above the viewport edge instead, so
       its end is reachable and it never scrolls away into an empty column.
       --_h / --_kpi-h are published by [scHeightVar]. */
    .m-cols:not(.single) > .col-stick {
      --_stick-top: calc(var(--_kpi-top) + var(--_kpi-h, 0px) + 12px); /* hangs on the KPI band's own stick line */
      position: sticky;
      top: min(var(--_stick-top), calc(100dvh - var(--_h, 0px) - 16px));
    }
    /* #409 / #459: while scAnalysisScrollSync lays out the rails, the column
       spans the whole row, each slot is the rail of its card's range (margin
       and height set by the directive, never on scroll) and the card sticks
       inside it natively, so a pinned card holds still on the compositor. */
    .m-cols:not(.single) > .col-analyse.an-synced { position: relative; top: auto; align-self: stretch; }
    .m-cols:not(.single) > .col-analyse.an-synced > .an-slot > .an-stick { position: sticky; }

    @media (max-width: 1100px) {
      .m-top.ship-mode, .m-top.missile-mode { grid-template-columns: 1fr; }
      .m-cols { grid-template-columns: 1fr; }
      .m-cols > .col-stick { position: static; }
    }

    /* Mission + draft bar (MASTER §5): the lens chips share their row with the
       loadout draft's persistence/discard/apply controls. */
    .mission-draft-bar { display: flex; align-items: center; justify-content: space-between;
      gap: 12px; flex-wrap: wrap; }
    .mission-draft-bar sc-codex-mission-bar { flex: 1 1 auto; min-width: 0; }
    .draft-side { flex: 0 0 auto; margin-left: auto; display: flex; align-items: center; gap: 8px; }
    .draft-controls, .saved-loadouts { flex: 0 0 auto; }

    /* The ship stage's own hero chip row (.hchip, career/role/crew/cargo/mass)
       moved to sc-codex-ship-stage (AUD-062) along with everything else the
       stage renders — nothing else on this page uses that class. */


    /* The hero and its action row are one unit and share the masthead's left
       half, so the row sits directly under the stage rather than in the next
       grid track. */
    .hero-stack { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .hero-pair { position: relative; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .hero-pair > .hero-own { flex: 0 0 auto; display: flex; flex-direction: column; }

    /* ── BUEHNE (concept section 2) ── sc-codex-ship-stage (AUD-062) renders
       with display:contents inside this header, so its content becomes this
       grid's own items; only the card chrome (the 246px grid, the bottom-wash
       pseudo) stays here — the stage's own rules moved with its template. */
    .hero.stage { display: grid; grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(56px, 1fr) auto; position: relative;
      min-height: 246px; padding: 12px 14px;
      overflow: hidden; background: var(--sc-bg-1); }
    /* The art is the card; everything readable sits in the band at its foot,
       so the wash comes up from the bottom instead of across the diagonal —
       the same shape a codex fleet tile uses for its caption. */
    .hero.stage::before { content: ''; position: absolute; inset: 0; pointer-events: none;
      background: linear-gradient(to top, color-mix(in srgb, var(--sc-bg-0) 94%, transparent) 0%,
        color-mix(in srgb, var(--sc-bg-0) 72%, transparent) 34%, transparent 68%); }

    /* The hangar control directly ABOVE the stage (#239), left-aligned like the
       page's other rows; the picker itself lays out in normal flow (docked). */
    .stage-top { display: flex; align-items: center; gap: 6px; margin-block-end: 10px; }
    /* The one action row directly under the stage: the four frequent actions,
       then Ausfuehrung / Lackierung and the rarer actions (the old tool row,
       folded in by #321). The pickers' compact sizing lives in
       sc-codex-variant-picker (:host(.in-toolrow)); the spacer that pushes the
       class name to the end lives in sc-codex-ship-actions; the RSI and pledge-link
       actions follow "Schiff wechseln" (#374). */
    .stage-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    /* The stage actions are scAction pills. A pinned compare keeps the accent
       state; .copy anchors its toast. */
    .stage-actions .sc-action.on { color: var(--sc-accent);
      border-color: color-mix(in srgb, var(--sc-accent) 62%, var(--sc-bg-0));
      background: color-mix(in srgb, var(--sc-accent) 18%, transparent); }
    .stage-actions .copy { position: relative; }
    .pin { position: relative; display: inline-flex; align-items: center; gap: 5px;
      padding: 4px 8px; min-height: 48px;
      border: 1px solid var(--sc-border); border-radius: 3px;
      background: color-mix(in srgb, var(--sc-bg-0) 72%, transparent);
      color: var(--sc-fg-2); font-family: var(--sc-font-display); text-decoration: none;
      font-size: max(10px, var(--sc-fs-floor)); letter-spacing: 0.12em; text-transform: uppercase;
      cursor: pointer; }
    @media (pointer: fine) {
      .pin { min-height: 24px; }
    }
    .pin:hover { color: var(--sc-fg-0);
      border-color: color-mix(in srgb, var(--sc-accent) 62%, var(--sc-bg-0)); }
    .pin.pinned { color: var(--sc-accent);
      border-color: color-mix(in srgb, var(--sc-accent) 62%, var(--sc-bg-0));
      background: color-mix(in srgb, var(--sc-accent) 18%, transparent); }
    .pin:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .pin:disabled { opacity: 0.38; cursor: not-allowed; }

    /* The 2D/3D switch (.view-switch) moved to sc-codex-ship-stage — see
       codex-ship-stage.component.ts. */


    /* Hero */
    .hero { display: grid; grid-template-columns: minmax(200px, 320px) 1fr; gap: 22px; padding: 0; overflow: hidden; }
    /* sc-fallback-image owns the <img>, so its sizing crosses the style
       boundary as custom properties (it is display:contents — a transform on
       it would do nothing, hence the .art wrapper carries the bay drift). */
    .hero-art { margin: 0; display: flex; align-items: center; justify-content: center; min-height: 240px;
      --sc-img-max-h: 320px;
      --sc-img-shadow: drop-shadow(0 6px 24px rgba(0,0,0,0.55));
      --sc-icon-max: 132px;
      background: radial-gradient(circle at 50% 38%, color-mix(in srgb, var(--sc-accent) 12%, var(--sc-bg-1)), var(--sc-bg-0)); }
    .hero-art.icon-only { background: radial-gradient(circle at 50% 40%, var(--sc-bg-2), var(--sc-bg-0)); }
    /* Non-ship previews are 64px UI renders: shown at native size they sat as a
       speck in a 320px frame. Scale them up to a readable hero size. */
    .hero:not(.bay) .hero-art { --sc-img-w: min(60%, 168px); }
    .hero-art .art { flex: 1 1 auto; align-self: stretch; min-width: 0;
      display: flex; align-items: center; justify-content: center; }
    /* Bay scene (ships): dim hangar light + rim glow around the hull. The
       frame gets atmospheric — every number stays on the calm right side. */
    .hero.bay .hero-art {
      background:
        radial-gradient(ellipse at 50% 62%, color-mix(in srgb, var(--sc-accent) 17%, #05080d), #04060a 78%);
      border-right: 1px solid color-mix(in srgb, var(--sc-accent) 20%, transparent);
      --sc-img-shadow: drop-shadow(0 12px 34px rgba(0,0,0,0.72))
                       drop-shadow(0 0 22px color-mix(in srgb, var(--sc-accent) 28%, transparent)); }
    @media (prefers-reduced-motion: no-preference) {
      .hero.bay .hero-art:not(.icon-only) .art { animation: bay-drift 6s ease-in-out infinite alternate; }
      @keyframes bay-drift { from { transform: translateY(-3px); } to { transform: translateY(3px); } }
    }
    /* No artwork anywhere: say so instead of leaving a lost glyph in a big
       empty frame — the catalog simply has no render for this hull yet. */
    .hero-art .art-fallback { display: flex; flex-direction: column; align-items: center; justify-content: center;
      gap: 10px; width: 100%; padding: 14px; box-sizing: border-box; }
    .hero-art .hero-icon { width: 100%; min-height: 120px; }
    .hero-body { padding: 22px 24px 22px 0; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    .kind-tag { align-self: flex-start; font-size: max(0.64rem, var(--sc-fs-floor)); padding: 3px 10px; border-radius: 999px; text-transform: uppercase; letter-spacing: 0.1em;
      background: color-mix(in srgb, var(--sc-accent) 16%, transparent); border: 1px solid color-mix(in srgb, var(--sc-accent) 35%, transparent); color: var(--sc-accent); }
    .hero-body h1 { margin: 2px 0 0; font-size: 1.7rem; line-height: 1.15; overflow-wrap: anywhere; }
    .hero-body .mfr { margin: 0; color: var(--sc-fg-1); font-size: 0.96rem; overflow-wrap: anywhere; }
    .cls { align-self: flex-start; }
    /* ds-ok: the class name is datamining reference data (the real record key, _SCItem tails included) — it
       steps back until pointed at or focused, so it never competes with the name. */
    .it-name .cls { opacity: 0.55; transition: opacity var(--sc-t-fast) var(--sc-e-out); }
    .it-name .cls:hover, .it-name .cls:focus-within { opacity: 1; }

    /* Missile: half the masthead like a ship, so the model takes the full card
       width above the name instead of a narrow column beside it. */
    .hero.missile { grid-template-columns: minmax(0, 1fr); gap: 0; }
    .hero.missile .hero-art { display: block; min-height: 0; }
    .hero.missile .hero-art .art { min-height: 240px; }
    .hero.missile .pkg-viewer { height: clamp(15rem, 34vh, 21rem); min-height: 15rem; }
    .hero.missile .hero-body { padding: 16px 18px; }
    .mchips { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
    .mchip { font-size: max(10px, var(--sc-fs-floor)); padding: 3px 7px; border-radius: 3px; letter-spacing: 0.12em;
      text-transform: uppercase; background: color-mix(in srgb, var(--sc-bg-0) 72%, transparent);
      border: 1px solid var(--sc-border); color: var(--sc-fg-1); cursor: default; }
    .mchip:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }

    /* Skin / edition picker: sc-codex-variant-picker owns its rules. */

    .facts { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
    .fact { display: flex; flex-direction: column; gap: 1px; padding: 6px 12px; border-radius: 8px; background: var(--sc-bg-1); border: 1px solid var(--sc-border); }
    .fact.accent { border-color: color-mix(in srgb, var(--sc-accent) 40%, transparent); }
    .f-label { font-size: max(0.6rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.08em; color: var(--sc-fg-2); }
    .f-value { font-size: 0.9rem; color: var(--sc-fg-0); font-family: var(--sc-font-display); }
    .fact.accent .f-value { color: var(--sc-accent); }

    /* Module census (bottom-right of the stage): .loadout-summary/.ls-* moved
       to sc-codex-ship-stage along with the template that uses them — no
       other section on this page renders that vocabulary. */

    .hero-actions { display: flex; align-items: center; gap: 14px; margin-top: auto; padding-top: 12px; flex-wrap: wrap; }
    .copy-toast { position: absolute; left: 50%; bottom: calc(100% + 6px); transform: translateX(-50%);
      background: var(--sc-bg-1, #14161b); color: var(--sc-fg-1); border: 1px solid var(--sc-accent);
      border-radius: var(--radius-sm, 4px); padding: 2px 8px; font-size: max(0.7rem, var(--sc-fs-floor)); white-space: nowrap; pointer-events: none; }

    /* .ship-link-form / .sl-*: sc-codex-ship-link-form. */

    /* Generic block. The card title is the mock's .m-h2 (part-02:141):
       10.5px at .14em, semibold, accent. */
    .block { padding: 16px 18px; }
    .pkg-viewer { display: block; height: clamp(18rem, 45vh, 32rem); }
    .block h2 { margin: 0 0 12px; font-size: max(10.5px, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.14em; font-weight: 600; color: var(--sc-accent);
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .block h2 .ct { font-size: max(0.7rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    /* #375: the section's how-to as a tooltip beside its title. */
    .block h2 .h2-tip { margin-inline-start: 8px; text-transform: none; letter-spacing: normal; font-weight: 400; }
    /* Foldable Hardpoints card (#447): the heading's look stays, the button takes the row; folded, the
       card is the heading row alone. */
    .hp-card.folded h2, .col-loadout-tail.folded > h2 { margin-bottom: 0; }
    .fold-tog { display: flex; align-items: center; gap: 8px; flex: 1 1 auto; min-width: 0; margin: 0; padding: 0; border: 0; background: none;
      font: inherit; color: inherit; letter-spacing: inherit; text-transform: inherit; text-align: left; cursor: pointer; border-radius: 2px; }
    .fold-tog:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .fold-tog .caret { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; font-weight: 400; color: var(--sc-accent);
      font-size: max(10px, var(--sc-fs-floor)); text-transform: none; letter-spacing: 0.06em; }
    .fold-tog.open .caret { color: var(--sc-fg-2); }
    .fold-tog:hover .caret { text-decoration: underline; }
    .desc { margin: 0; color: var(--sc-fg-1); line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }

    /* Stat grid (components / weapons), grouped by purpose */
    .sg-head { margin: 14px 0 8px; font-size: max(0.7rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.07em;
      color: var(--sc-fg-1); display: flex; align-items: center; gap: 8px; }
    .sg-head::after { content: ''; flex: 1; height: 1px; background: var(--sc-border); }
    .sg-head:first-of-type { margin-top: 0; }
    /* The category icon's weapon orange — one orange for "offense", well clear of the admin red. */
    .sg-head[data-purpose="offense"] { color: var(--sc-offense); }
    .sg-head[data-purpose="defense"] { color: var(--sc-accent); }
    .stat-grid { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); }
    .stat-grid + .sg-head { margin-top: 14px; }
    /* min-width + anywhere: armour and FPS weapons carry long unbroken labels
       and values ("Radiation Resistance.Maximum Radiation Capacity",
       "playerhits_armour_light") that pushed the tile out of its track — on a
       phone the whole detail page then scrolled sideways (feedback #196). */
    .stat { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 6px; background: var(--sc-bg-1); border: 1px solid var(--sc-border); min-width: 0; }
    .s-label { font-size: max(0.66rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.05em; color: var(--sc-fg-2); overflow-wrap: anywhere; }
    .s-value { font-size: 1.05rem; color: var(--sc-fg-0); font-family: var(--sc-font-display); overflow-wrap: anywhere; }
    .s-unit { font-size: max(0.7rem, var(--sc-fs-floor)); color: var(--sc-fg-2); font-family: system-ui, sans-serif; }

    /* Where to buy */
    .buy-table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
    .buy-table th { text-align: left; padding: 6px 10px; font-size: max(0.66rem, var(--sc-fs-floor)); text-transform: uppercase;
      letter-spacing: 0.06em; color: var(--sc-fg-2); border-bottom: 1px solid var(--sc-border); }
    .buy-table td { padding: 7px 10px; border-bottom: 1px solid color-mix(in srgb, var(--sc-border) 60%, transparent); }
    .buy-price { color: var(--sc-accent); font-family: var(--sc-font-display); white-space: nowrap; }
    /* Shop link to /codex/shops/<id> when UEX names the terminal (shopRouteOf), as on the classic view. */
    .buy-shop { color: var(--sc-accent); text-decoration: none; }
    .buy-shop:hover { text-decoration: underline; }
    /* Price age (non-ship only): a quiet line under the price; a price past the stale threshold dims. */
    .buy-age { display: block; font-family: var(--sc-font-body, inherit); font-size: max(0.78rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .buy-stale td { opacity: 0.6; }
    .buy-attribution { margin: 10px 0 0; font-style: italic; }

    /* Damage bars */
    .dmg-list { display: flex; flex-direction: column; gap: 8px; }
    .dmg { display: grid; grid-template-columns: 96px 1fr 64px; align-items: center; gap: 10px; }
    .dmg-label { font-size: max(0.76rem, var(--sc-fs-floor)); color: var(--sc-fg-1); }
    .dmg-bar { height: 8px; border-radius: 999px; background: var(--sc-bg-2); overflow: hidden; }
    .dmg-fill { display: block; height: 100%; border-radius: 999px; background: var(--sc-accent); }
    .dmg[data-ch="energy"] .dmg-fill { background: var(--sc-accent); }
    .dmg[data-ch="physical"] .dmg-fill { background: var(--sc-offense); }
    .dmg[data-ch="thermal"] .dmg-fill { background: #ff5252; }
    .dmg[data-ch="distortion"] .dmg-fill { background: #a674ff; }
    .dmg[data-ch="biochemical"] .dmg-fill { background: #5fd35f; }
    .dmg[data-ch="stun"] .dmg-fill { background: #f0c419; }
    .dmg-val { font-size: 0.84rem; text-align: right; color: var(--sc-fg-0); font-family: var(--sc-font-display); }

    /* Hardpoint groups (.hp-*, .compat): sc-codex-port-list. */

    /* Size / grade / type tokens inside a slot row. The mock draws these as
       .sz and .gr (part-02:216-217): a bordered 2px box, 10px, no fill and no
       uppercasing - a part name or a humanised type must not be shouted. */
    .chip { font-size: max(10px, var(--sc-fs-floor)); padding: 0 3px; border-radius: 2px; background: transparent; color: var(--sc-fg-1); border: 1px solid var(--sc-border); white-space: nowrap; }
    .muted { color: var(--sc-fg-2); margin: 0; font-size: 0.82rem; }
    .hint { color: var(--sc-fg-2); margin: 0 0 12px; font-size: max(0.74rem, var(--sc-fs-floor)); }
    /* Data-gap disclosure: visible enough to be read, quiet enough not to
       look like an app error — the data is missing, nothing is broken. */
    .hint.warn { border-left: 2px solid color-mix(in srgb, var(--sc-warn, #e8a33d) 60%, transparent);
      padding-left: 8px; }
    .err-inline { color: var(--sc-danger); font-size: 0.8rem; }
    .compat-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
    .compat-list li { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 5px 8px; border-radius: 4px; background: var(--sc-bg-1); }
    .compat-link { color: var(--sc-accent); text-decoration: none; font-size: 0.8rem; overflow-wrap: anywhere; }
    .compat-link:hover { text-decoration: underline; }
    .compat-meta { display: inline-flex; gap: 4px; flex-shrink: 0; }

    .ghost-toggle { margin-left: auto; padding: 3px 10px; border-radius: 6px; background: transparent; border: 1px solid var(--sc-border);
      color: var(--sc-fg-2); font-family: inherit; font-size: max(0.68rem, var(--sc-fs-floor)); text-transform: none; letter-spacing: 0; cursor: pointer; }
    .ghost-toggle:hover { color: var(--sc-accent); border-color: var(--sc-accent); }

    /* Spec sheet + raw payload (.raw-block, .spec*, .sp-key/.sp-val, .raw):
       sc-codex-spec-sheet. */

    .skel-card { height: 260px; }
    /* Item path only: the page holds one viewport while its shell loads, so the footer starts below the fold (layout shift). */
    .detail-page.reserve { min-height: 100vh; min-height: 100dvh; }
    .item-skel { display: flex; }
    .skel-stage { position: relative; min-height: 520px; overflow: hidden; }
    .skel-stage > i { position: absolute; pointer-events: none; }
    /* β shell: the scene behind is the stage while the ship loads - no card slab before the hologram (QA D11). */
    .skel-stage.bare { background: transparent; border-color: transparent; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
    .skel-ring { left: 50%; top: 50%; width: 76px; aspect-ratio: 1; translate: -50% -50%; border-radius: 50%;
      border: 1px solid color-mix(in srgb, var(--sc-accent) 60%, transparent);
      box-shadow: 0 0 22px color-mix(in srgb, var(--sc-accent) 30%, transparent), inset 0 0 14px color-mix(in srgb, var(--sc-accent) 20%, transparent);
      animation: skel-lock 1.6s ease-in-out infinite;
      transition: width 700ms var(--holo-e-out, ease-out), border-color 700ms ease; }
    /* The hull is known: the lock ring opens around it (the table's own ring, quieter) and keeps breathing. */
    .skel-stage.arrival .skel-ring { width: min(430px, 68%); border-color: color-mix(in srgb, var(--sc-accent) 26%, transparent); }
    .skel-scan { left: 16%; right: 16%; bottom: 14%; height: 2px; border-radius: 2px;
      background: linear-gradient(90deg, transparent, var(--sc-accent), transparent); box-shadow: 0 0 14px var(--sc-accent);
      animation: skel-scan 2.4s ease-in-out infinite; }
    @keyframes skel-lock { 0%, 100% { transform: scale(0.82); opacity: 0.45; } 50% { transform: scale(1); opacity: 1; } }
    @keyframes skel-scan { 0% { bottom: 14%; opacity: 0; } 15%, 85% { opacity: 1; } 100% { bottom: 86%; opacity: 0; } }
    @media (max-width: 720px) { .skel-stage { min-height: 360px; } }
    /* The skeleton hands over to the stage instead of vanishing: it takes no room while it
       leaves (the stage enters in its place) and fades out under the stage's own view-in (D11). */
    .skel-stage.skel-leave { margin-bottom: -520px; pointer-events: none; animation: skel-out 420ms var(--holo-e-out, ease-out) forwards; }
    @media (max-width: 720px) { .skel-stage.skel-leave { margin-bottom: -360px; } }
    /* β shell: the skeleton reserves the stage's own height (holo-body: viewport minus head and strip, 460px floor), so the hand-over does not shift the page (QA round 2, N5). */
    @media (min-width: 721px) {
      .skel-stage.bare { min-height: max(460px, calc(100dvh - 260px)); }
      .skel-stage.bare.skel-leave { margin-bottom: calc(-1 * max(460px, calc(100dvh - 260px))); }
    }
    @keyframes skel-out { to { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .skel-ring, .skel-scan { animation: none; } .skel-ring { transition: none; } .skel-stage.skel-leave { animation-duration: 160ms; } }
    /* No own padding: .sc-card's density scale (--sc-pad-1) tightens it on phones. */
    .err { color: var(--sc-danger); display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .err .retry { margin-left: auto; padding: 6px 14px; border-radius: 6px; background: transparent; border: 1px solid var(--sc-danger); color: var(--sc-danger); cursor: pointer; font-family: inherit; }
    .err .retry:hover { background: color-mix(in srgb, var(--sc-danger) 12%, transparent); }
    .err .retry:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .empty { text-align: center; padding: 40px; color: var(--sc-fg-2); }

    @media (max-width: 760px) {
      .hero { grid-template-columns: 1fr; }
      .hero-art { min-height: 180px; }
      .hero-body { padding: 20px; }
      .dmg { grid-template-columns: 84px 1fr 56px; }
      /* A phone has no room for four overlays on one picture: the stage keeps
         the art and the name, and hands chips and actions to normal flow
         underneath it. Nothing is dropped, nothing overlaps. The stage's own
         rules for this breakpoint live in sc-codex-ship-stage now; only the
         card chrome (grid → flex, the wash's height) stays here. */
      .hero.stage { display: flex; flex-direction: column; min-height: 0; padding: 0; gap: 0; }
      .hero.stage::before { inset: 0 0 auto 0; height: 190px; }
      .stage-actions .sc-action { flex: 1 1 auto; justify-content: center; }
    }
    @media (max-width: 400px) {
      .hero-body { padding: 16px; }
      .hero-body h1 { font-size: 1.4rem; }
      .stat-grid { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
    }
  `],
})
/**
 * The codex detail page (/codex/:kind/:className): every catalog kind, and for
 * ships the classic view plus the Holotable.
 *
 * What lives where (D17, AUD-090):
 * - detail/codex-detail.types.ts — the page's shared types (StageCountChip, …)
 * - detail/codex-ship-stage.component.ts — the ship hero stage (AUD-062)
 * - detail/codex-variant-picker.component.ts — skin and edition pickers
 * - detail/codex-ship-actions.component.ts + codex-ship-link-form.component.ts
 *   — tool-row actions and the RSI pledge-link form, state in
 *   detail/ship-link-form.store.ts (provided here)
 * - detail/codex-port-list.component.ts — the Hardpoints card body
 * - detail/codex-spec-sheet.component.ts, codex-recipe-card.component.ts
 * - detail/codex-detail-facts.ts — pure builders for facts, chips, the Schiff
 *   panel and the stage census
 * - detail/codex-loadout-draft.store.ts — the loadout draft: state, hydration,
 *   URL/localStorage mirror, save (provided here)
 * This component keeps loading, the derived loadout views and the wiring.
 */
export class CodexDetailComponent implements OnInit {
  private readonly stars = inject(StarTriggerService);
  private readonly svc = inject(CodexService);
  private readonly route = inject(ActivatedRoute);
  readonly shipSourceFragment = SHIP_SOURCE_FRAGMENT;
  /** The search CTA "Bezugsquelle" led here: the Holotable keeps that section in its drawer. */
  sourceLinkRequested(): boolean {
    return this.route.snapshot.fragment === SHIP_SOURCE_FRAGMENT;
  }
  private readonly router = inject(Router);
  /** Idle prefetch of the classic ship page's 3D model (#404). */
  private readonly shipPrefetch = inject(ShipPrefetchService);
  private readonly analytics = inject(AnalyticsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly t = inject(TranslateService);
  private readonly hangar = inject(HangarService);
  // RSI ship-matrix artwork — the hero's primary art source for ships.
  private readonly rsi = inject(UpcomingShipsService);
  // User-supplied RSI pledge links (feedback f7d3bd9a): the page loads them per
  // ship; the form and the actions read them through ShipLinkFormStore.
  private readonly shipLinks = inject(ShipLinkService);
  private readonly auth = inject(AuthService);
  private readonly uexShop = inject(UexShopService);
  protected readonly draftStore = inject(CodexLoadoutDraftStore);
  private readonly sharedAdopter = inject(SharedLoadoutAdopter);

  readonly detail = signal<CodexDetail | null>(null);
  private readonly navOrigin = inject(NavOriginService);
  /**
   * Codex › where the reader came from (the index with its filters, the FPS
   * list, the ship a component was opened from) — or, on a deep link, the
   * index of this entry's category.
   */
  readonly crumbs = computed<PageCrumb[]>(() => {
    const kind = this.kind() ?? (this.route.snapshot.paramMap.get('kind') as CodexKind | null);
    const fallback: PageCrumb | null =
      kind && CODEX_KINDS.includes(kind)
        ? { labelKey: `codex.kinds.${kind}`, link: '/codex/index', queryParams: { kind } }
        : null;
    // Hosted under HQ (shell beta): HQ > Hangar > ship (the header adds the ship's name).
    if (this.hqHosted()) {
      return [{ labelKey: 'codex.personal.hqCrumb', link: HQ_ROOT }, HANGAR_ROOT_CRUMB];
    }
    // Personal mode: the reader's own copy belongs to HQ, so the parent crumb goes there.
    if (this.personalMode()) {
      return [{ labelKey: 'codex.personal.hqCrumb', link: kind === 'ship' ? hqHangar : HQ_ROOT }];
    }
    return originTrail(this.navOrigin, fallback);
  });
  readonly kind = computed(() => this.detail()?.kind ?? null);
  protected readonly invalidRouteKey = 'codex.detail.invalidRoute';
  /** The not-found state leads back to the page's parent crumb (where the reader came from, else the kind's index). */
  protected readonly notFoundBack = computed<PageCrumb | null>(() => this.crumbs().at(-1) ?? null);
  /**
   * Hosted under HQ > Hangar (`/hq/hangar/:id`, shell beta): the class name of the hangar ship whose
   * page this is. The route then carries a hangar id instead of `kind`/`className`; the host resolves it.
   */
  readonly hostClassName = input<string | null>(null);
  /** The hangar ship this page belongs to when hosted under HQ. */
  readonly hostShipId = input<string | null>(null);
  // withComponentInputBinding() sets an input the route does not carry to `undefined`, not to its
  // default: on every /codex route both inputs are undefined, so test for a value, never `!== null`.
  readonly hqHosted = computed(() => !!this.hostClassName());
  /** The hangar ship id the mode switch links use; null in the Codex. */
  readonly hqShipId = computed(() => (this.hqHosted() ? (this.hostShipId() ?? null) : null));
  private readonly ownershipSvc = inject(HqOwnershipService);
  private readonly codexBeta = inject(BetaService).isEnabled('codex');
  /** The share FAB (beta shell) replaces the "Link teilen" buttons; without the beta they stay, or no link copy would be left. */
  /** Beta shell. */
  protected readonly shellBeta = inject(BetaService).isEnabled('shell');
  /** The corner share FAB is there (beta shell, and every ship page since it registers its share): the "Link teilen" buttons step back, one share per page. */
  readonly shareFab = computed(() => this.shellBeta() || this.kind() === 'ship');
  /** Beta shell: the retired hangar button row above the classic hero is gone (concept r1-classic). */

  // ── Item page (weapon, component, FPS gear): stage + panel with tabs, Codex and HQ variant ──
  /** Resolved only when the page was opened from the HQ: a Codex page does not build the Nachschub stores. */
  private readonly lazyInjector = inject(Injector);
  private nachschubSvc: NachschubService | null = null;
  private get nachschub(): NachschubService {
    return (this.nachschubSvc ??= this.lazyInjector.get(NachschubService));
  }
  /** The Route glyph of an Operation (B9), from the item path's icon family. */
  protected readonly nachschubIcon = PATH_ICONS.nachschub;
  /** Every kind but ships (which keep their own stage) gets the stage layout; a missile too, with its own values and rank. */
  /** The frozen Klassisch view reads the page through this (see CodexClassicCtx for what it may touch). */
  protected readonly classicCtx: CodexClassicCtx = this;
  protected readonly itemStage = computed(() => !!this.detail() && this.kind() !== 'ship' && this.itemHolo());
  /**
   * Non-ship pages: Klassisch (the page as of 2026-11-07, the `@else` masthead branch — do not change it) or
   * Holotisch (the item stage). The first visit is Klassisch; the last choice is remembered (CodexPrefsService).
   * `?view=holo|classic` wins on load, so a shared link opens in the view it was copied from.
   */
  protected readonly itemHolo = signal(inject(CodexPrefsService).itemView() === 'holo');
  /** The toggle's state for any kind. */
  protected readonly viewIsHolo = computed(() => (this.kind() === 'ship' ? this.holoView() : this.itemHolo()));
  protected toggleView(): void {
    if (this.kind() === 'ship') { this.toggleHoloView(); return; }
    const next = !this.itemHolo();
    this.itemHolo.set(next);
    // The graphs belong to the Holotisch only: the peers are read when it is first opened.
    if (next && this.itemRankKind() && !this.itemRankCohort() && !this.itemRankLoading()) void this.loadItemRankCohort(this.loadSeq);
    this.codexPrefs.setItemView(next ? 'holo' : 'classic');
    void this.router.navigate([], { relativeTo: this.route, queryParams: { view: next ? 'holo' : null }, queryParamsHandling: 'merge', replaceUrl: true });
  }
  private initItemView(): void {
    const fromUrl = this.route.snapshot.queryParamMap.get('view');
    if (fromUrl === 'holo') this.itemHolo.set(true);
    else if (fromUrl === 'classic') this.itemHolo.set(false);
    else this.itemHolo.set(this.codexPrefs.itemView() === 'holo');
  }
  /** The tab the reader picked; the shown one falls back to the profile's first tab when this page has none of it. */
  protected readonly itemTab = signal<DetailTabId>('einordnung');
  /** Opened from the HQ (the crumb leads back there): the page quietly says which Nachschub holds the item. */
  protected readonly fromHq = computed(() => (this.navOrigin.previous()?.path ?? '').startsWith('/hq'));
  protected readonly holdingNachschub = computed(() => {
    const cls = this.detail()?.classNameSlug.toLowerCase();
    if (!cls || !(this.fromHq() || this.hqHosted())) return null;
    return this.nachschub.active().find((n) => this.nachschub.linesOf(n.id).some((l) => (l.className ?? '').toLowerCase() === cls)) ?? null;
  });
  /** The detail shell's profile (stage, tabs, strip) for this page; a tab without data is not shown (T3). */
  protected readonly itemProfile = computed<DetailProfile>(() =>
    detailProfileFor(this.detail()?.kind, {
      einordnung: !!this.itemRankKind(),
      werte: 1,
      bezug: this.buyOptions().length + (this.recipeView() ? 1 : 0),
      verbaut: this.usedInBlueprints().length + this.personalCount(),
      // The payload diff against the previous patch; the tab stays hidden while it holds no change.
      aenderungen: this.itemChanges().length,
      richStage: !!this.itemPackage() || !!this.itemRankKind(),
    }),
  );
  /** The ship's profile in the shell: the holotable is the stage and brings its own panel. */
  protected readonly shipProfile: DetailProfile = detailProfileFor('ship', {
    einordnung: true, werte: 1, bezug: 0, verbaut: 0, aenderungen: 0, richStage: true,
  });
  /** Non-ship pages: the stats that differ from the previous patch (empty while loading, failed or unchanged). */
  protected readonly itemChanges = signal<ItemChange[]>([]);
  protected readonly itemChangesFrom = signal<string | null>(null);
  protected readonly activeItemTab = computed<DetailTabId>(() => {
    const tabs = this.itemProfile().tabs;
    return tabs.some((t) => t.id === this.itemTab()) ? this.itemTab() : (tabs[0]?.id ?? 'werte');
  });
  protected selectItemTab(tab: DetailTabId): void {
    this.itemTab.set(tab);
    this.analytics.track('codex:detail_tab_select', { kind: this.kind() ?? 'unknown', tab });
  }

  /** The info blocks are one flow on a ship page; on the item page each sits behind its tab. */
  protected showTab(t: DetailTabId): boolean {
    return !this.itemStage() || this.activeItemTab() === t;
  }
  /** Everything the reader has of this entity (HQ ownership index), or null. */
  readonly myOwnership = computed(() => this.ownershipSvc.lookup(this.detail()?.classNameSlug));
  /** Ship pages only: whether this ship is already in the user's hangar. */
  readonly inHangar = computed(() => !!this.myOwnership()?.ship);
  /** Ships: the reader's variants of this hull, active first. */
  readonly myVariants = computed(() => this.myOwnership()?.configs ?? []);
  /** Ships: the personal variant on the table (`?v=`, verified as the reader's own). */
  readonly activeVariantId = signal<string | null>(null);
  /** Non-ship pages: the URL asks for "mine" (`?mine`). */
  readonly mineFlag = signal(false);
  /** `?v=` named a variant that is not the reader's — codex mode plus a note. */
  readonly foreignVariant = signal(false);
  protected readonly personalCount = computed(() => {
    const o = this.myOwnership();
    return o ? o.equippedOn.length + o.inSets.length : 0;
  });
  /**
   * Personal mode: ships show one of the reader's variants and save into it;
   * every other kind lists where the reader fitted / packed it. Codex mode is
   * the game's knowledge, the same for everyone, never saved.
   */
  /** The hangar row the ownership station's rename / note / pin / remove act on: the hosted copy in the HQ, else the reader's owned row of this hull. */
  readonly cardShip = computed(() => {
    if (this.hqHosted()) {
      const id = this.hostShipId();
      return this.hangar.ships().find((s) => s.id === id) ?? null;
    }
    const cls = this.detail()?.classNameSlug;
    return cls ? (this.hangar.ships().find((s) => s.shipClassName === cls && s.status === 'owned') ?? null) : null;
  });
  private readonly ownCardRef = viewChild(CodexOwnStationsComponent);
  private readonly swapPicker = viewChild<CodexSwapPickerComponent>('swapPicker');
  private readonly anOffense = viewChild<TemplateRef<unknown>>('anOffense');
  private readonly anDefense = viewChild<TemplateRef<unknown>>('anDefense');
  private readonly anShip = viewChild<TemplateRef<unknown>>('anShip');
  /** Phones (< 768 px, #1310): each Analyse card stands under its own loadout blocks. */
  private readonly phoneCols = (() => {
    const mq = typeof matchMedia === 'function' ? matchMedia(INLINE_ANALYSIS_MQ) : null;
    const on = signal(mq?.matches ?? false);
    if (mq) {
      const change = (e: MediaQueryListEvent): void => on.set(e.matches);
      mq.addEventListener('change', change);
      inject(DestroyRef).onDestroy(() => mq.removeEventListener('change', change));
    }
    return on.asReadonly();
  })();
  /** Quantum fuel tank of the ship on show (SCU), for the quantum fold chip's range (#1313). */
  readonly shipFuelQuantum = computed(() => (this.kind() === 'ship' ? ((this.detail()?.payload as ShipPayload | undefined)?.fuel?.quantum ?? null) : null));
  /** The cards handed to the loadout column on phones, or null (they stay in the Analyse column). */
  readonly inlineAnalysisCards = computed<Readonly<Record<string, TemplateRef<unknown>>> | null>(() => {
    if (!this.phoneCols() || this.kind() !== 'ship') return null;
    const offense = this.anOffense();
    const defense = this.anDefense();
    const ship = this.anShip();
    return offense && defense && ship ? { offense, defense, ship } : null;
  });
  /** The head's "Nicht im Hangar / Inventar": the ownership station comes into view and lights up (C2, R5). */
  revealOwnCard(): void {
    this.ownCardRef()?.reveal();
  }
  readonly personalMode = computed(() =>
    this.kind() === 'ship' ? this.activeVariantId() !== null : this.mineFlag() && this.personalCount() > 0,
  );
  /**
   * The [Serie | Meine Variante] switch shows only when the reader owns
   * something of it, and only while the Codex β (codex/HQ split) is on.
   */
  readonly showModeSwitch = computed(() => {
    const k = this.kind();
    if (!k || !this.detail()) return false;
    // Shell beta: the Codex has no personal mode; the HQ page keeps the variant switch.
    if (this.shellBeta()) return this.hqHosted() && this.myVariants().length > 0;
    if (!this.codexBeta()) return false;
    return k === 'ship' ? this.myVariants().length > 0 : this.personalCount() > 0;
  });
  /**
   * Which view the hero stage shows. 2D is the default — the store render is
   * the picture of the ship, and it costs nothing. The switch on the card
   * opens the Holotisch's 3D view as an overlay over the picture and the
   * ownership card (#334), and the standalone livery section below
   * steps aside while it does, so only one glb is ever live (see the template).
   */
  readonly heroView3d = signal(false);
  /** The part picked in the classic 3D overlay (#334): its popup sits over the Einordnung. */
  readonly heroPart = signal<HeroPartPick | null>(null);
  /** The classic 3D overlay is fullscreen: the part popup follows it above. */
  readonly heroFull = signal(false);
  readonly heroPartFocus = computed(() => {
    const pick = this.heroPart();
    return pick ? resolveHeroPart([...this.primaryModuleSections(), ...this.tailModuleSections()], pick) : null;
  });
  closeHero3d(): void {
    this.heroView3d.set(false);
    this.heroPart.set(null);
    this.heroFull.set(false);
  }
  /** The skin catalog actually has a 3D model — no model, no switch. */
  readonly has3dView = signal(false);

  toggleHeroView(): void {
    this.heroView3d.update((v) => !v);
    this.heroPart.set(null);
    this.heroFull.set(false);
  }

  /**
   * Availability LATCHES. A freshly mounted viewer reports "no model" for one
   * turn while its catalog request is still in flight — and the viewer remounts
   * every time the switch is pressed, because it moves between the stage and
   * the livery section. Without the latch the switch would vanish under the
   * user's finger the moment they pressed it, stranding them in 3D. Cleared
   * only when the page loads a different ship (see load()).
   */
  onArtAvailable(available: boolean): void {
    if (available) this.has3dView.set(true);
  }

  /**
   * The Holotable / classic view toggle. Default = the Holotable (the only
   * ship view from 0.115.0 until the classic one came back as an opt-in).
   * Persisted per user in localStorage; the URL `?view=classic` mirrors the
   * non-default choice and WINS on load (as does `?view=holo`), so a shared
   * deep-link always lands in the view it was copied from. Ship kind only —
   * every other codex kind never reads or writes this at all, so their pages
   * stay byte-for-byte unaffected regardless of what is in storage.
   */
  readonly holoView = signal(true);
  /** The Holotable is on screen, its title row carries the page's aside. */
  readonly holoStageOn = computed(() => this.kind() === 'ship' && this.holoView() && (!this.loading() || this.holdStage()) && !this.error() && !!this.detail());
  /** A ship-to-ship switch inside the Holotable: the stage that is up stays mounted (dimmed) while the next ship loads, instead of
   * the whole page falling back to the first-visit skeleton. Cleared when that load ends. */
  readonly holdStage = signal(false);
  /** The held stage is dimmed until the next ship's head and values are in (lifted before the late, best-effort reads finish). */
  readonly holdDim = signal(false);
  /** Where the energy dock says it sits (null until it restored its state). */
  readonly dockPlacement = signal<{ position: DockPosition; slot: number } | null>(null);
  /** The dock lives in the Analyse column — at `slot`, or at any slot when omitted. */
  dockInAnalysis(slot?: number): boolean {
    const p = this.dockPlacement();
    return !!p && p.position === 'analysis' && !this.holoView() && (slot === undefined || p.slot === slot);
  }
  /** Kind of the request in flight, known from the route before any data arrives. */
  private readonly requestKind = signal<CodexKind | null>(null);
  /** Loading a ship in the Holotable view: the page shows the holodeck skeleton. */
  private readonly requestClass = signal<string | null>(null);
  private readonly silThumbs = inject(SilThumbsService);
  /** The silhouette of the ship being loaded, once the (advisory, never awaited) batched read has answered. */
  readonly arrivalThumb = computed(() => {
    const cls = this.requestClass();
    if (!cls || this.requestKind() !== 'ship') return null;
    return uprightThumb(this.silThumbs.thumbOf('ship', cls)) ?? arrivalThumbOf(this.shipSilhouette());
  });
  readonly skeletonStage = computed(() => this.requestKind() === 'ship' && this.holoView());
  private static readonly HOLO_VIEW_STORAGE_KEY = 'sc.codex.holoView';
  /** Wave 2 arrival animation: cut to "already arrived" on a repeat visit
   * within the same tab session (concept: "repeat visit in the session =
   * cut only"). */
  private readonly holoSeenShips = signal<ReadonlySet<string>>(new Set<string>());

  private initHoloView(_className: string): void {
    const fromUrl = this.route.snapshot.queryParamMap.get('view');
    if (fromUrl === 'holo') {
      this.holoView.set(true);
    } else if (fromUrl === 'classic') {
      this.holoView.set(false);
    } else {
      try {
        this.holoView.set(localStorage.getItem(CodexDetailComponent.HOLO_VIEW_STORAGE_KEY) !== 'classic');
      } catch {
        this.holoView.set(true);
      }
      // The stored preference is mirrored INTO the url (wave 5 A1.2): what
      // the visitor sees is what "Link kopieren" hands on — a recipient with
      // no stored preference must land in the same view.
      if (!this.holoView()) {
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { view: 'classic' },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      }
    }
    // "Seen this session" is recorded by the stage once its arrival played
    // (`onHoloArrived`) — never here, or the arrival would be cut on the very
    // first visit (wave 5 A3.1).
  }

  /** The Holotable finished its arrival for `slug` — a return visit within
   * this tab session cuts straight to the table. */
  onHoloArrived(slug: string): void {
    this.holoSeenShips.update((seen) => new Set(seen).add(slug));
  }

  /** Wave 2.5 (slot: patch-delta): the currently-shown build, as the
   * `BuildRef` shape `sc-codex-holo-patch` wants. */
  readonly patchActiveBuild = computed<BuildRef | null>(() => {
    const b = this.build();
    return b ? { id: b.id, patchVersion: b.patchVersion } : null;
  });

  /** Wave 2.5 (slot: patch-delta): STOCK port→className map (never the
   * draft — see `stockKpiSheet`'s comment). */
  readonly patchActiveOccupants = computed<PortOccupantMap>(() => {
    const out: Record<string, string | null> = {};
    for (const l of this.loadoutAll()) {
      if (l.port) out[l.port] = l.className;
    }
    return out;
  });

  /** Wave 2.5 (slot: patch-delta) — the `resolveComparisonSide` adapter
   * `sc-codex-holo-patch` needs: the ship record of another build with THAT
   * build's parts and rounds, read as `stockKpiSheet` reads this one's. */
  readonly resolvePatchComparisonSide = (detail: CodexDetail, build: CodexBuild): Promise<HoloPatchComparisonSide> =>
    stockSideOfBuild(detail, build, this.svc, this.loadoutPayloads());

  /** Wave 2.5 (slot: share) — this ship's active hangar config, loaded
   * best-effort so `sc-codex-holo-share` can offer a share link / follow
   * hint. `null` when signed out, not in the hangar, or not yet loaded. */
  readonly activeHangarConfig = signal<HangarShipConfig | null>(null);

  // ── Loadout source: a shared link or one of the reader's configs (#646) ──
  // `?shared=<token>` puts a shared link's loadout on the Holotable as a
  // READ-ONLY draft (peek RPC, the same read the public landing page uses);
  // `?config=<id>` puts one of the reader's own configs on it as the draft
  // (after an adopt: the adopted config, not stock). Without either, the
  // draft comes back from the URL / localStorage as before.

  /** The read-only banner's state while a shared link is on the table. */
  readonly sharedDraft = signal<HoloSharedBanner | null>(null);
  readonly adoptingShared = signal(false);
  /** The token / config id the current draft was applied from — a repeated
   * query-param emission for the same source never re-applies it. */
  private appliedLoadoutSource: string | null = null;
  /** `?config=` pinned this config: the active-config lookup must not override it. */
  private pinnedConfigId: string | null = null;

  /** Called once per ship load and on every later `shared` / `config` / `v` change. */
  private async applyLoadoutSource(classNameSlug: string, seq: number): Promise<void> {
    const q = this.route.snapshot.queryParamMap;
    // A shared link is a Holotable view (its banner lives there): the classic
    // view never shows somebody else's loadout without saying whose it is.
    const token = this.holoView() ? q.get('shared')?.trim() || null : null;
    const configId = q.get('config')?.trim() || null;
    const variantId = q.get(HQ_VARIANT_PARAM)?.trim() || null;
    this.appliedLoadoutSource = loadoutSourceKey(q);
    this.foreignVariant.set(false);
    // Shell beta: the Codex shows no personal mode. An own ship (`?v=` / `?config=` / `?mine`) lives in HQ.
    if (this.shellBeta() && !this.hqHosted() && !token) {
      await this.leavePersonalForHq(classNameSlug, configId ?? variantId, q.has(HQ_MINE_PARAM), seq);
      return;
    }
    if (token) {
      this.activeVariantId.set(null);
      await this.applySharedLoadout(classNameSlug, token, seq);
    } else if (configId) {
      // Legacy one-shot `?config=`: becomes the persistent `?v=` and opens personal mode.
      this.appliedLoadoutSource = `v:${configId}`;
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { config: null, [HQ_VARIANT_PARAM]: configId },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      await this.applyVariantLoadout(classNameSlug, configId, seq);
    } else if (variantId) {
      await this.applyVariantLoadout(classNameSlug, variantId, seq);
    } else {
      this.activeVariantId.set(null);
      this.activeHangarConfig.set(null);
      this.sharedDraft.set(null);
      this.draftStore.restoreDraftFromUrlOrStorage(classNameSlug);
    }
  }

  /**
   * Shell beta, Codex page: `?v=` / `?config=` / `?mine` name the reader's own copy, which lives at
   * HQ > Hangar. An owned ship sends the reader there (replaceUrl, old bookmarks keep working); a
   * variant that is not the reader's is dropped with the foreign note, as before. The plain view stays.
   */
  private async leavePersonalForHq(classNameSlug: string, configId: string | null, mine: boolean, seq: number): Promise<void> {
    this.activeVariantId.set(null);
    this.activeHangarConfig.set(null);
    this.sharedDraft.set(null);
    if (configId || mine) {
      try {
        await this.auth.whenReady?.();
        await this.ownershipSvc.ensureLoaded();
      } catch (error) {
        logWarn('codex', 'ownership for hq redirect failed', { error });
      }
      if (!this.isCurrentLoad(seq)) return;
      const config = configId ? this.ownershipSvc.configById(configId) : null;
      const ship = config
        ? (this.hangar.ships().find((s) => s.id === config.hangarShipId) ?? null)
        : configId
          ? null
          : this.ownershipSvc.shipFor(classNameSlug);
      if (ship) {
        const link = hqShipLink(ship.id, config?.id);
        void this.router.navigate(link.commands, { queryParams: link.queryParams, replaceUrl: true });
        return;
      }
      if (configId) this.foreignVariant.set(true);
      this.appliedLoadoutSource = null; // dropping the params is not a new source
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { [HQ_VARIANT_PARAM]: null, config: null, [HQ_MINE_PARAM]: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
    this.draftStore.restoreDraftFromUrlOrStorage(classNameSlug);
  }

  private async applySharedLoadout(classNameSlug: string, token: string, seq: number): Promise<void> {
    this.sharedDraft.set({ status: 'loading', ownerName: null, configName: '', errorKey: null });
    let peek: PeekedSharedLoadout | null;
    try {
      peek = await this.hangar.peekSharedLoadout(token);
    } catch (error) {
      if (!this.isCurrentLoad(seq)) return;
      this.appliedLoadoutSource = null; // a retry must run again
      this.sharedDraft.set({ status: 'error', ownerName: null, configName: '', errorKey: toErrorKey('hangar', 'peekSharedLoadout', error) });
      return;
    }
    if (!this.isCurrentLoad(seq)) return;
    // A dead link, or a link for ANOTHER hull than the page shows: the table
    // keeps the stock loadout and the banner says why.
    if (!peek || peek.shipClassName.toLowerCase() !== classNameSlug.toLowerCase()) {
      this.sharedDraft.set({ status: 'unavailable', ownerName: null, configName: '', errorKey: null });
      return;
    }
    this.draftStore.applyStoredLoadout(peek.loadout, {
      readOnly: { token, ownerName: peek.ownerName, configName: peek.name },
    });
    this.sharedDraft.set({ status: 'ready', ownerName: peek.ownerName, configName: peek.name, errorKey: null });
  }

  /**
   * Personal mode (`?v=<configId>`): the reader's own variant of THIS hull is
   * the draft and every save goes into it. Anything else — a foreign id, a
   * variant of another hull, a signed-out reader — falls back to codex mode:
   * `v` leaves the URL and a note says how variants are shared instead.
   */
  private async applyVariantLoadout(classNameSlug: string, configId: string, seq: number): Promise<void> {
    this.sharedDraft.set(null);
    this.pinnedConfigId = configId;
    try {
      await this.auth.whenReady?.();
      await this.ownershipSvc.ensureLoaded();
      if (!this.isCurrentLoad(seq)) return;
      const mine = this.ownershipSvc.lookup(classNameSlug)?.configs.some((c) => c.id === configId) ?? false;
      const config = mine ? this.ownershipSvc.configById(configId) : null;
      if (!config) {
        this.pinnedConfigId = null;
        this.activeVariantId.set(null);
        this.activeHangarConfig.set(null);
        this.foreignVariant.set(true);
        this.appliedLoadoutSource = null; // dropping `v` is not a new source
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { [HQ_VARIANT_PARAM]: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
        this.draftStore.restoreDraftFromUrlOrStorage(classNameSlug);
        return;
      }
      this.activeVariantId.set(config.id);
      this.activeHangarConfig.set(config);
      this.draftStore.applyStoredLoadout(config.loadout, { configId: config.id });
    } catch (error) {
      logWarn('codex', 'variant loadout failed', { configId, error });
      this.pinnedConfigId = null;
      this.activeVariantId.set(null);
      if (this.isCurrentLoad(seq)) this.draftStore.restoreDraftFromUrlOrStorage(classNameSlug);
    }
  }

  /** The banner's retry after a failed shared-link read. */
  retrySharedDraft(): void {
    const d = this.detail();
    if (d?.kind === 'ship') void this.applyLoadoutSource(d.classNameSlug, this.loadSeq);
  }

  /** "Adopt to edit": the link becomes a config of the reader's own, which
   * then opens as the draft (`?config=`), see SharedLoadoutAdopter. */
  async adoptSharedDraft(): Promise<void> {
    const src = this.draftStore.readOnlySource();
    const d = this.detail();
    if (!src || !d) return;
    this.adoptingShared.set(true);
    try {
      const ok = await this.sharedAdopter.adoptAndOpen(src.token, d.classNameSlug);
      if (!ok) this.sharedDraft.update((b) => (b ? { ...b, errorKey: 'hangar.shared.adoptError' } : b));
    } finally {
      this.adoptingShared.set(false);
    }
  }

  /** Leave the shared view: the reader's own draft comes back. */
  exitSharedDraft(): void {
    this.sharedDraft.set(null);
    this.draftStore.reset();
    // The query-param watcher (ngOnInit) sees the source change and brings
    // the reader's own draft back.
    void this.router.navigate([], { relativeTo: this.route, queryParams: { shared: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** The Holotable asks for a swap — refused while a shared link is on the table. */
  onHoloSwapRequested(target: LayoutTarget): void {
    if (this.draftStore.readOnly()) return;
    this.openSwapPicker(target);
  }

  toggleHoloView(): void {
    const next = !this.holoView();
    // Leaving the Holotable leaves a shared link's read-only view too (#646);
    // the query-param watcher then brings the reader's own draft back.
    const dropShared = !next && !!this.route.snapshot.queryParamMap.get('shared');
    if (dropShared) {
      this.sharedDraft.set(null);
      this.draftStore.reset();
    }
    this.holoView.set(next);
    if (next) this.analytics.track('codex:holotable_open', { kind: this.kind() ?? 'unknown' });
    try {
      localStorage.setItem(CodexDetailComponent.HOLO_VIEW_STORAGE_KEY, next ? 'holo' : 'classic');
    } catch {
      /* localStorage unavailable — the toggle still works for this tab */
    }
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: next ? null : 'classic', ...(dropShared ? { shared: null } : {}) },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  readonly holoSeenThisSession = computed(() => {
    const cls = this.detail()?.classNameSlug;
    return !!cls && this.holoSeenShips().has(cls);
  });

  /** `prefers-reduced-motion` = hard cut, no arrival transformation, no
   * cinematic pieces (Wave 2 arrival rule). Read once — the media query
   * itself does not change mid-session in any browser that matters here. */
  readonly prefersReducedMotion = signal(
    typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)').matches : false,
  );

  /**
   * Wave 2.5 (user decision 1): "recently viewed" ship slugs, most-recent
   * first, capped at 20 — the Holotable "Einordnung" top-3 candidate pool.
   * Stored on this device with the preferences consent only (recent-ships.ts).
   */
  readonly recentlyViewedShips = signal<string[]>([]);

  readonly loading = signal(true);
  /** i18n key, never raw text. */
  readonly error = signal<string | null>(null);
  readonly showRaw = signal(false);
  /** Add-to-hangar in flight (AUD-065): locks the buttons, blocks a double insert. */
  readonly addBusy = signal(false);
  /** The last add-to-hangar failed (AUD-268): shows the translated alert. */
  readonly addFailed = signal(false);
  readonly showEmptyLoadout = signal(false);

  // ── mission profiles / analysis column (PR C) ───────────────────────────────
  readonly activeMissionId = signal<MissionId>('all');
  readonly activeMission = computed(() => missionById(this.activeMissionId()));

  setMission(id: MissionId): void {
    this.activeMissionId.set(id);
    const d = this.detail();
    if (d) storeMission(d.classNameSlug, id);
  }

  // ── user-supplied RSI pledge link (feedback f7d3bd9a) ───────────────────────
  // The catalog has no dependable per-ship RSI store slug, so the user may pin
  // the real pledge page. Their link is PRIVATE (owner-only RLS); a globally
  // promoted link is admin-curated. Own link wins so a user's correction always
  // beats the catalog-wide one.
  // State and actions live in ShipLinkFormStore (provided below, shared by
  // the classic view and the Holotable drawer).
  readonly shipLinkForm = inject(ShipLinkFormStore);
  /** Copy-link toast state (MASTER §2 / R-t1): a plain timed signal, no shared toast service exists yet. */
  readonly linkCopied = signal(false);
  private linkCopiedTimer: ReturnType<typeof setTimeout> | null = null;
  private cohortTimer: ReturnType<typeof setTimeout> | null = null;

  // The livery family of this entity, base record first (feedback d5e39f86).
  // Fewer than two entries means "nothing to pick" and hides the picker.
  readonly skinOptions = signal<SkinOption[]>([]);
  /** The picked entry's livery name, or null while the base record is open. */
  readonly currentLivery = computed(
    () =>
      this.skinOptions().find((o) => o.classNameSlug === this.detail()?.classNameSlug)
        ?.liveryName ?? null,
  );

  // The edition family of this ship, base record first (feedback 77ecad2a).
  // Fewer than two entries means "nothing to pick" and hides the picker.
  readonly editionOptions = signal<EditionOption[]>([]);

  // ── Holotisch head + Akte (concept holotisch-feinschliff r4 d1: C3, C5, C20–C23) ──
  private readonly shipSkins = inject(ShipSkinsService);
  private readonly itemPath = inject(ItemPathService);
  private readonly confirmDialog = inject(ScConfirmService);
  private readonly undoToast = inject(UndoToastService);
  private readonly exemplarAi = inject(ExemplarAiService);
  /** The separate models of this hull family, for the links under the name (C3); empty = one model. */
  readonly modelOptions = signal<ModelVariantOption[]>([]);
  /** The paints of this record (ship_skins) as the Akte's Lackierung tiles (C21). */
  readonly akteLiveries = signal<AkteLivery[]>([]);
  protected readonly rsiShipsUrl = 'https://robertsspaceindustries.com/en/pledge/ships?sortField=name&sortDirection=asc';
  /** Editions (same hull, another record or marketing name) fold into the Akte tiles as links (C21). */
  readonly akteEditions = computed<AkteEdition[]>(() =>
    this.editionOptions().map((o) => ({ classNameSlug: o.classNameSlug, label: o.editionName ?? this.displayName() })),
  );
  /**
   * The record is a Wikelo trade item (its name or class carries the marker the edition folding knows). The Codex
   * holds no trade data (parts, quantities) yet, so the Akte's Wikelo row shows without a parts list.
   */
  readonly isWikeloRecord = computed(() => /wikelo/i.test(`${this.displayName()} ${this.detail()?.classNameSlug ?? ''}`));
  /** The Kaufen tab's "Erneut versuchen": the shop lookup again. */
  retryWhereToBuy(): void {
    const d = this.detail();
    if (d) void this.loadWhereToBuy(d);
  }
  /** The Akte's facts: maker plus a few hull lines that have a value. */
  readonly akteFacts = computed<AkteFact[]>(() => {
    const out: AkteFact[] = [];
    const maker = this.manufacturerName();
    if (maker) out.push({ labelKey: 'codex.holo.akte.maker', value: maker });
    const rows = this.shipFactGroups().flatMap((g) => g.rows);
    for (const key of AKTE_FACT_KEYS) {
      const row = rows.find((r) => r.labelKey === key && !!r.value);
      if (row?.value) out.push({ labelKey: key, value: row.value });
    }
    return out;
  });

  private readonly ownState = computed(() => {
    const d = this.detail();
    return d && d.kind === 'ship' ? this.itemPath.state('ship', d.classNameSlug, this.displayName())() : null;
  });
  private readonly ownStateLoad = effect(() => {
    if (this.kind() === 'ship') void this.itemPath.ensureLoaded();
  });
  /** Copies in the hangar (0 = none); the HQ page is an own copy by definition. */
  readonly hangarQty = computed(() => {
    const s = this.ownState();
    const qty = Math.max(1, s?.hangarQty ?? 0);
    return this.hqHosted() || s?.inHangar ? qty : 0;
  });
  readonly menuBusy = signal(false);
  readonly menuError = signal<string | null>(null);
  /** Summaries known to the page (written by ExemplarAiService on a switch or when the page is left). */
  private readonly exemplarSummaries = signal<ReadonlyMap<string, string>>(new Map());

  /** Stock occupant per port (path and bare name, lower case) — what "Werk" means for the ◆ count. */
  private readonly stockByPort = computed(() => {
    const m = new Map<string, string>();
    const walk = (list: readonly LoadoutEntry[] | undefined, prefix: string, depth: number): void => {
      if (!Array.isArray(list) || depth > 4) return;
      for (const e of list) {
        const port = e?.itemPortName?.trim();
        if (!port) continue;
        const path = prefix ? `${prefix}/${port}` : port;
        const cls = (e.entityClassName ?? '').toLowerCase();
        m.set(path.toLowerCase(), cls);
        if (!m.has(port.toLowerCase())) m.set(port.toLowerCase(), cls);
        walk(e.entries, path, depth + 1);
      }
    };
    walk((this.detail()?.payload as ShipPayload | undefined)?.defaultLoadout, '', 0);
    return m;
  });

  /** Werk part → own part per slot that differs (display names where the page knows them). */
  exemplarChanges(loadout: readonly ConfigLoadoutEntry[]): ExemplarPartChange[] {
    const stock = this.stockByPort();
    const names = this.loadoutEntities();
    const label = (cls: string): string => {
      const e = names.get(cls);
      return (e?.name ? pickLocalized(e.name, this.lang()) : null) || e?.nameLocalized || cls || '—';
    };
    const out: ExemplarPartChange[] = [];
    for (const entry of loadout) {
      const port = entry.portName.toLowerCase();
      const from = stock.get(port) ?? stock.get(port.replace(/\./g, '/')) ?? stock.get(port.split(/[/.>]/).pop() ?? port) ?? '';
      if (from === (entry.className ?? '').toLowerCase()) continue;
      out.push({ slot: entry.portName, from: label(from), to: label(entry.className) });
    }
    return out;
  }

  /** Where an exemplar opens: HQ › Hangar › ship (shell beta), else the personal Codex view. */
  private exemplarLink(hangarShipId: string, configId: string): HangarMenuLink {
    const slug = this.detail()?.classNameSlug ?? '';
    return this.shellBeta() ? hqShipLink(hangarShipId, configId) : personalShipLink(slug, configId);
  }

  readonly hangarExemplars = computed<HangarExemplar[]>(() => this.menuConfigs(false));
  /** Wishes of this hull that carry a loadout (`is_wish` configs, D1) — listed under Wunschliste, opened like an exemplar. */
  readonly hangarWishes = computed<HangarExemplar[]>(() => this.menuConfigs(true));
  private menuConfigs(wishes: boolean): HangarExemplar[] {
    const summaries = this.exemplarSummaries();
    const out: HangarExemplar[] = [];
    for (const ref of this.myVariants()) {
      const cfg = this.ownershipSvc.configById(ref.id);
      if (!cfg || !!cfg.isWish !== wishes) continue;
      out.push({
        id: ref.id,
        name: ref.name,
        diffCount: this.exemplarChanges(cfg.loadout).length,
        summary: summaries.get(ref.id) ?? null,
        link: this.exemplarLink(cfg.hangarShipId, ref.id),
      });
    }
    return out;
  }
  /** "Werk": the HQ page without a variant, or the Codex page itself. */
  readonly werkLink = computed<HangarMenuLink>(() => {
    const id = this.hostShipId();
    if (this.hqHosted() && id) return hqShipLink(id);
    return { commands: ['/codex', 'ship', this.detail()?.classNameSlug ?? ''], queryParams: { [HQ_VARIANT_PARAM]: null } };
  });

  /** The Holotisch save bar: an exemplar saves into itself; on Werk the build becomes a new exemplar — offered, never forced (C23). */
  onHoloSaveDraft(): void {
    if (this.personalMode()) void this.saveLoadoutDraft();
    else void this.saveWerkAsExemplar();
  }

  /** Keep the Werk table (with its swaps) as a new exemplar, then offer a name — the AI's when it differs from Werk. */
  async saveWerkAsExemplar(): Promise<void> {
    if (this.addBusy()) return;
    this.addBusy.set(true);
    this.addFailed.set(false);
    let created: HangarShipConfig | null = null;
    try {
      created = await this.adoptAndOpen();
      if (!created) this.addFailed.set(true);
      this.ownershipSvc.invalidate();
      // Busy stays up through the name offer: its AI suggestion takes seconds, and a second save
      // click in that wait used to create a second "Codex-Loadout" (round-7 E8).
      if (created) await this.offerExemplarName(created.id, created.name, created.loadout);
    } catch {
      if (!created) this.addFailed.set(true);
    } finally {
      this.addBusy.set(false);
    }
  }

  private async offerExemplarName(id: string, current: string, loadout: readonly ConfigLoadoutEntry[]): Promise<void> {
    const changes = this.exemplarChanges(loadout);
    const suggestion = changes.length ? await this.exemplarAi.suggestName(this.displayName(), changes) : null;
    const v = await this.confirmDialog.prompt({
      titleKey: 'codex.holo.hangar.nameTitle',
      messageKey: suggestion ? 'codex.holo.hangar.nameSuggested' : undefined,
      params: { name: suggestion ?? '' },
      inputLabelKey: 'codex.holo.hangar.nameLabel',
      inputMaxLength: 80,
      initialValue: suggestion ?? current,
      confirmKey: 'hangar.detail.save',
    });
    const name = v?.trim();
    if (!name || name === current) return;
    await this.hangar.updateConfig(id, { name });
    this.ownershipSvc.invalidate();
  }

  async renameExemplar(id: string): Promise<void> {
    const cfg = this.ownershipSvc.configById(id);
    if (!cfg) return;
    const changes = this.exemplarChanges(cfg.loadout);
    // The suggestion only fills the dialog's hint; the player's own name stays in the field and wins.
    const suggestion = changes.length ? await this.exemplarAi.suggestName(this.displayName(), changes) : null;
    const v = await this.confirmDialog.prompt({
      titleKey: 'codex.own.renameTitle',
      messageKey: suggestion ? 'codex.holo.hangar.nameSuggested' : undefined,
      params: { name: suggestion ?? '' },
      inputLabelKey: 'codex.holo.hangar.nameLabel',
      inputMaxLength: 80,
      initialValue: cfg.name,
      confirmKey: 'hangar.detail.save',
    });
    const name = v?.trim();
    if (!name || name === cfg.name) return;
    await this.runMenu(async () => {
      if (!(await this.hangar.updateConfig(id, { name }))) throw new Error('rename failed');
    }, 'updateConfig');
  }

  async noteExemplar(): Promise<void> {
    const s = this.cardShip();
    if (!s) return;
    const v = await this.confirmDialog.prompt({
      titleKey: 'codex.own.noteTitle',
      inputLabelKey: 'hangar.detail.notes',
      inputMaxLength: 500,
      initialValue: s.notes ?? '',
      confirmKey: 'hangar.detail.save',
    });
    if (v === null) return;
    await this.hangar.updateShip(s.id, { notes: v.trim() || null });
  }

  async pinExemplarShip(): Promise<void> {
    const s = this.cardShip();
    if (!s) return;
    if (s.pinnedRank !== null) {
      await this.hangar.pinShip(s.id, null);
      return;
    }
    const taken = new Set(this.hangar.ships().map((x) => x.pinnedRank));
    const rank = ([1, 2, 3] as const).find((r) => !taken.has(r)) ?? 3;
    await this.hangar.pinShip(s.id, rank);
  }

  async removeExemplar(id: string): Promise<void> {
    const cfg = this.ownershipSvc.configById(id);
    if (!cfg) return;
    const ok = await this.confirmDialog.confirm({
      titleKey: 'codex.holo.hangar.removeTitle',
      messageKey: 'codex.holo.hangar.removeBody',
      params: { name: cfg.name },
      confirmKey: 'codex.holo.hangar.removeExemplar',
      tone: 'danger',
    });
    if (!ok) return;
    const wasActive = this.activeVariantId() === id;
    // Flush a pending autosave into the exemplar BEFORE it goes, and stop autosaving into it.
    if (wasActive) this.draftStore.setAutosave(false);
    const done = await this.runMenu(async () => {
      if (!(await this.hangar.deleteConfig(id))) throw new Error('delete failed');
    }, 'deleteConfig');
    if (done && wasActive) {
      // The removed exemplar's swaps must not leak into the Werk sandbox as a draft.
      this.draftStore.reset();
      const w = this.werkLink();
      // 'merge' alone kept `?v=` of the removed exemplar on the HQ page (its Werk link carries no `v: null`).
      void this.router.navigate(w.commands as unknown[], {
        queryParams: { ...w.queryParams, [HQ_VARIANT_PARAM]: null, loadout: null },
        queryParamsHandling: 'merge',
      });
    }
  }

  async copyExemplar(id: string): Promise<void> {
    const cfg = this.ownershipSvc.configById(id);
    if (!cfg) return;
    const name = this.t.instant('codex.holo.hangar.copyName', { name: cfg.name }) as string;
    await this.createExemplar(cfg.hangarShipId, name, cfg.role, cfg.loadout);
  }

  async newExemplarFromWerk(): Promise<void> {
    const shipId = this.ownershipSvc.configById(this.activeVariantId())?.hangarShipId ?? this.cardShip()?.id;
    if (!shipId) return;
    await this.createExemplar(shipId, this.t.instant('codex.loadout.defaultConfigName') as string, 'multipurpose', []);
  }

  private async createExemplar(shipId: string, name: string, role: ShipConfigRole, loadout: readonly ConfigLoadoutEntry[]): Promise<void> {
    // The whole create → navigate → name flow is one action: a repeat click while the name
    // offer waits for its AI suggestion must not create a second exemplar (round-7 E8).
    if (this.exemplarFlowBusy) return;
    this.exemplarFlowBusy = true;
    try {
      let created: HangarShipConfig | null = null;
      await this.runMenu(async () => {
        created = await this.hangar.createConfig(shipId, name, role, [...loadout]);
        if (!created) throw new Error('create failed');
      }, 'createConfig');
      const c = created as HangarShipConfig | null;
      if (!c) return;
      const link = this.exemplarLink(shipId, c.id);
      await this.router.navigate(link.commands as unknown[], { queryParams: link.queryParams });
      await this.offerExemplarName(c.id, c.name, c.loadout);
    } finally {
      this.exemplarFlowBusy = false;
    }
  }

  private exemplarFlowBusy = false;

  async addHangarCopy(): Promise<void> {
    const d = this.detail();
    if (!d) return;
    await this.runPath(() => this.itemPath.addToHangar(d.classNameSlug, this.displayName()));
  }

  async addHangarWish(): Promise<void> {
    const d = this.detail();
    if (!d) return;
    const s = this.ownState();
    // A swapped Werk goes onto the wishlist WITH its swaps (D1); an exemplar or an untouched Werk is the hull alone.
    const loadout = this.activeVariantId() === null ? this.draftStore.draftAsLoadout() : [];
    await this.runPath(async () => {
      const res = s?.wished
        ? await this.itemPath.setWishQty('ship', d.classNameSlug, this.displayName(), s.wishQty + 1)
        : await this.itemPath.addWish('ship', d.classNameSlug, this.displayName());
      if (!res.ok || loadout.length === 0) return res;
      return this.attachWishLoadout(d.classNameSlug, loadout, res);
    });
  }

  /** The wish was written; now its loadout as an `is_wish` config on the hull's hangar row. The hull wish stands either way. */
  private async attachWishLoadout(slug: string, loadout: ConfigLoadoutEntry[], res: PathResult): Promise<PathResult> {
    const ship = this.hangar.shipByClassName(slug);
    if (!ship) return res;
    const name = this.t.instant('codex.holo.hangar.wishName', { name: this.displayName() }) as string;
    const { config, columnMissing } = await this.hangar.createWishConfig(ship.id, name, loadout);
    if (!config) {
      // The database cannot keep a wish's loadout yet (migration not pushed) or the write failed: say so, never silently.
      this.menuError.set(columnMissing ? 'codex.holo.hangar.wishLoadoutUnavailable' : (this.hangar.error() ?? 'errors.generic'));
      const undoHull = res.undo;
      // Taking the wish back also takes back the note about its loadout.
      return undoHull ? { ...res, undo: () => { this.menuError.set(null); return undoHull(); } } : res;
    }
    this.ownershipSvc.invalidate();
    const undoWish = res.undo;
    return {
      ...res,
      undo: async () => {
        await this.hangar.deleteConfig(config.id);
        this.ownershipSvc.invalidate();
        return undoWish ? undoWish() : { ok: true, key: res.key };
      },
    };
  }

  private async runPath(write: () => Promise<PathResult>): Promise<void> {
    if (this.menuBusy()) return;
    this.menuBusy.set(true);
    this.menuError.set(null);
    try {
      const res = await write();
      if (!res.ok) {
        this.menuError.set(res.key);
        return;
      }
      const undo = res.undo;
      if (undo) {
        this.undoToast.offer({
          messageKey: res.key,
          messageParams: res.params,
          commit: () => undefined,
          onUndo: () => void undo().then((back) => { if (!back.ok) this.menuError.set(back.key); }),
        });
      }
    } finally {
      this.menuBusy.set(false);
    }
  }

  /** One hangar write from the menu: busy flag, then the ownership index re-reads; a failure becomes an errors.* key. */
  private async runMenu(write: () => Promise<void>, op: string): Promise<boolean> {
    if (this.menuBusy()) return false;
    this.menuBusy.set(true);
    this.menuError.set(null);
    try {
      await write();
      this.ownershipSvc.invalidate();
      return true;
    } catch (error) {
      logWarn('codex', 'hangar menu write failed', { op, error });
      this.menuError.set(toErrorKey('hangar', op, error));
      return false;
    } finally {
      this.menuBusy.set(false);
    }
  }

  /**
   * The summary of an exemplar is refreshed only when the reader leaves it — a switch to another loadout or
   * leaving the page — and only when its parts changed since the last one (ExemplarAiService compares a hash).
   */
  private refreshExemplarSummary(id: string | null): void {
    if (!id) return;
    const cfg = this.ownershipSvc.configById(id);
    if (!cfg) return;
    void this.exemplarAi
      .ensureSummary(id, { shipName: this.displayName(), loadout: cfg.loadout, changes: this.exemplarChanges(cfg.loadout) })
      .then((r) => {
        if (!r.summary) return;
        this.exemplarSummaries.update((m) => new Map(m).set(id, r.summary as string));
      });
  }
  private lastExemplarId: string | null = null;
  private readonly exemplarSwitch = effect(() => {
    const id = this.activeVariantId();
    const prev = this.lastExemplarId;
    this.lastExemplarId = id;
    if (prev && prev !== id) untracked(() => this.refreshExemplarSummary(prev));
  });
  private readonly exemplarLeave = inject(DestroyRef).onDestroy(() => this.refreshExemplarSummary(this.lastExemplarId));
  /** The picked entry's edition name, or null while the base record is open. */
  readonly currentEdition = computed(
    () =>
      this.editionOptions().find((o) => o.classNameSlug === this.detail()?.classNameSlug)
        ?.editionName ?? null,
  );

  /** Picker rows for sc-codex-variant-picker (skin / edition family). */
  readonly skinPickerOptions = computed(() =>
    this.skinOptions().map((o) => ({ classNameSlug: o.classNameSlug, label: o.liveryName })),
  );
  readonly editionPickerOptions = computed(() =>
    this.editionOptions().map((o) => ({ classNameSlug: o.classNameSlug, label: o.editionName })),
  );

  // Reverse ingredient lookup: crafting blueprints that consume this entity.
  readonly usedInBlueprints = signal<BlueprintRef[]>([]);

  // 3D asset package of a non-ship entity (FPS weapon, ship component/weapon/
  // missile/rack). Null = no package → the section is simply absent; a failed
  // lookup hides it too (logged) — only manifest/GLB failures show an error.
  readonly itemPackage = signal<AssetPackageRow | null>(null);

  // ── Missile page (feedback e7b6a2a1): the ship's masthead over the missile's own data ──
  readonly isMissile = computed(() => {
    const d = this.detail();
    return !!d && d.kind !== 'ship' && isMissileRow(d.row as { attach_type?: unknown });
  });
  /** The peers of this build; null = not loaded or the read failed (the card shows its gap state). */
  readonly missileCohort = signal<MissileRecord[] | null>(null);
  readonly missileCohortLoading = signal(false);
  /** The group the reader picked; null = the page's default for this missile. */
  readonly missileScopeChoice = signal<RankScope | null>(null);
  /** Re-reads the group names once translations load or the language changes. */
  private readonly missileLangTick = signal(0);
  /**
   * The missile's groups, named like the cohort they hold (#331): all of its
   * kind, the same tracking signal, exactly the same size — "Alle Lenkraketen",
   * "Alle Infrarot-Lenkraketen", "Alle S2-Lenkraketen". The kind is the field
   * itself, so it has no group of its own.
   */
  readonly missileRankScopes = computed<readonly RankCardScope[]>(() => {
    this.missileLangTick();
    const target = this.missileRecord();
    const kind = target ? missileFieldKind(target, this.missileCohort() ?? []) : null;
    const t = this.t;
    const kindName = t.instant(`codex.missile.scope.plural.${kind ?? 'any'}`);
    const signal = target?.signal ? t.instant(`codex.missile.signal.${target.signal}`) : null;
    const size = target?.size ?? null;
    return [
      { id: 'all', labelKey: 'codex.missile.scope.all', label: t.instant('codex.missile.scope.allOf', { kind: kindName }), reasonKey: '' },
      {
        id: 'role',
        labelKey: 'codex.missile.scope.signal',
        label: signal ? t.instant('codex.missile.scope.signalOf', { signal, kind: kindName }) : undefined,
        reasonKey: 'codex.missile.scopeOff',
      },
      {
        id: 'sizeClass',
        labelKey: 'codex.missile.scope.size',
        label: size != null ? t.instant('codex.missile.scope.sizeOf', { size, kind: kindName }) : undefined,
        reasonKey: 'codex.missile.scopeOff',
      },
    ];
  });
  readonly missileRankCopy: RankCardCopy = {
    cohort: {
      all: 'codex.missile.rank.nAll',
      sizeClass: 'codex.missile.rank.nSize',
      role: 'codex.missile.rank.nSignal',
    },
    verdict: 'codex.missile.rank.verdict',
    percentileTooltip: 'codex.missile.rank.percentileTooltip',
    radarAria: 'codex.missile.rank.radarAria',
    legendCompare: 'codex.missile.rank.legendCompare',
    legendBetter: 'codex.missile.rank.legendAbove',
    legendWorse: 'codex.missile.rank.legendBelow',
    compareInfo: 'codex.missile.rank.compareInfo',
    note: 'codex.missile.rank.note',
  };

  /** This record, from the cohort when it is in there (only that one knows the measurements). */
  readonly missileRecord = computed<MissileRecord | null>(() => {
    const d = this.detail();
    if (!d || !this.isMissile()) return null;
    const known = this.missileCohort()?.find((m) => m.className === d.classNameSlug);
    return known ?? missileRecordOf({ ...d.row, class_name: d.classNameSlug }, d.payload, null);
  });
  readonly missileRankScope = computed<RankScope>(() => {
    // Opens on all of its kind; the reader narrows to signal or size.
    return this.missileScopeChoice() ?? 'all';
  });
  readonly missileRank = computed(() => {
    const target = this.missileRecord();
    const cohort = this.missileCohort();
    return target && cohort ? rankMissile(target, cohort, this.missileRankScope()) : null;
  });
  readonly missileKeywords = computed(() => {
    const target = this.missileRecord();
    return target ? missileKeywords(target, this.missileCohort() ?? []) : [];
  });
  readonly missileStats = computed(() => {
    const target = this.missileRecord();
    return target ? missileStatGroups(target) : [];
  });
  readonly missileCombatMissing = computed(() => {
    const target = this.missileRecord();
    return !!target && !hasCombatMetrics(target);
  });
  /**
   * What the Einordnung says when it has nothing to rank: a build without the
   * combat values (uploaded before Data Uploader 0.73.3) or too few missiles
   * that differ on them — never a bare "no value" that reads as broken.
   */
  readonly missileRankGapKey = computed(() => {
    if (this.missileCombatMissing()) return 'codex.missile.rank.gapNoData';
    return this.missileCohort() ? 'codex.missile.rank.gapTooFew' : 'codex.missile.rank.gapNoCohort';
  });

  // ── Weapon / component Einordnung (Holotisch rail graphs): the same card as the missile's, other peers ──
  /** Which comparison this record has a graph for; null = none (ships, ammunition, gear, other components). */
  readonly itemRankKind = computed(() => {
    const d = this.detail();
    return d && d.kind !== 'ship' && !this.isMissile() ? itemRankKindOf(d.kind, d.payload) : null;
  });
  readonly itemRankCohort = signal<ItemRankRecord[] | null>(null);
  readonly itemRankLoading = signal(false);
  readonly itemScopeChoice = signal<RankScope | null>(null);
  readonly itemRankScopes: readonly RankCardScope[] = [
    { id: 'all', labelKey: 'codex.itemRank.scope.all', reasonKey: '' },
    { id: 'sizeClass', labelKey: 'codex.itemRank.scope.size', reasonKey: 'codex.itemRank.scopeOff' },
    { id: 'career', labelKey: 'codex.itemRank.scope.type', reasonKey: 'codex.itemRank.scopeOff' },
  ];
  readonly itemRankCopy: RankCardCopy = {
    cohort: {
      all: 'codex.itemRank.nAll',
      career: 'codex.itemRank.nType',
      sizeClass: 'codex.itemRank.nSize',
      role: 'codex.itemRank.nAll',
    },
    verdict: 'codex.itemRank.verdict',
    percentileTooltip: 'codex.itemRank.percentileTooltip',
    radarAria: 'codex.itemRank.radarAria',
    legendCompare: 'codex.itemRank.legendCompare',
    legendBetter: 'codex.itemRank.legendAbove',
    legendWorse: 'codex.itemRank.legendBelow',
    compareInfo: 'codex.itemRank.compareInfo',
    note: 'codex.itemRank.note',
  };
  /** This record, from the cohort when it is in there. */
  readonly itemRankRecord = computed<ItemRankRecord | null>(() => {
    const d = this.detail();
    if (!d || !this.itemRankKind()) return null;
    const known = this.itemRankCohort()?.find((m) => m.className === d.classNameSlug);
    return known ?? itemRankRecordOf(d.kind, { ...d.row, class_name: d.classNameSlug }, d.payload);
  });
  readonly itemRankScope = computed<RankScope>(() => {
    const target = this.itemRankRecord();
    return this.itemScopeChoice() ?? (target ? defaultItemScope(target, this.itemRankCohort() ?? []) : 'all');
  });
  readonly itemRank = computed(() => {
    const target = this.itemRankRecord();
    const cohort = this.itemRankCohort();
    return target && cohort ? rankItem(target, cohort, this.itemRankScope()) : null;
  });
  readonly itemRankGapKey = computed(() =>
    this.itemRankCohort() ? 'codex.itemRank.gapTooFew' : 'codex.itemRank.gapNoCohort',
  );

  /** Diffs this record's payload with the one of the previous patch's build (client-side, no new endpoint). */
  private async loadItemChanges(d: CodexDetail, seq: number): Promise<void> {
    try {
      const cur = this.svc.build();
      const builds = await this.svc.comparisonBuilds();
      const prev = builds.find((b) => b.id !== cur?.id && b.patchVersion !== cur?.patchVersion);
      if (!prev) return;
      const before = await this.svc.detailForBuild(d.kind, d.classNameSlug, prev.id);
      if (seq !== this.loadSeq || !before) return;
      this.itemChanges.set(diffItemPayloads(before.payload, d.payload));
      this.itemChangesFrom.set(prev.patchVersion);
    } catch (err) {
      // Supplementary: a failed read leaves the tab hidden (it only exists with data), never a page error.
      logWarn('codex-detail', 'item changes failed', err);
    }
  }

  private async loadItemRankCohort(seq: number): Promise<void> {
    const kind = this.itemRankKind();
    if (!kind) return;
    this.itemScopeChoice.set(null);
    this.itemRankLoading.set(true);
    try {
      const cohort = await this.svc.getItemRankCohort(kind);
      if (seq === this.loadSeq) this.itemRankCohort.set(cohort);
    } catch (err) {
      logWarn('codex-detail', 'item rank cohort failed', err);
      if (seq === this.loadSeq) this.itemRankCohort.set(null);
    } finally {
      if (seq === this.loadSeq) this.itemRankLoading.set(false);
    }
  }

  private async loadMissileCohort(seq: number): Promise<void> {
    this.missileScopeChoice.set(null);
    this.missileCohortLoading.set(true);
    try {
      const cohort = await this.svc.getMissileCohort();
      if (seq === this.loadSeq) this.missileCohort.set(cohort);
    } catch (err) {
      logWarn('codex-detail', 'missile cohort failed', err);
      if (seq === this.loadSeq) this.missileCohort.set(null);
    } finally {
      if (seq === this.loadSeq) this.missileCohortLoading.set(false);
    }
  }
  private readonly assetPackages = inject(AssetPackageService);

  private async loadItemPackage(kind: CodexKind, className: string, seq: number): Promise<void> {
    this.itemPackage.set(null);
    const kinds: AssetPackageKind[] = kind === 'weapon' ? ['fps_weapon', 'item'] : ['item', 'fps_weapon'];
    try {
      const row = await this.assetPackages.findRow(kinds, className);
      if (seq === this.loadSeq) this.itemPackage.set(row);
    } catch (err) {
      logWarn('codex-detail', 'asset package lookup failed', { className, err });
    }
  }

  // "Where to buy" (#254/#255): UEX Corp purchase locations for FPS armor
  // pieces and personal weapons. Best-effort — never blocks/fails the page.
  readonly buyOptions = signal<BuyOption[]>([]);
  readonly buyLoading = signal(false);
  readonly buyError = signal(false);
  private buySeq = 0;

  // Forward crafting lookup (#187): the recipe that PRODUCES this item, so the
  // codex can answer "which materials does this cost". Null for the vast
  // majority of catalog entries, which are not craftable.
  readonly recipe = signal<GearRecipe | null>(null);
  /**
   * The recipe, labelled for sc-codex-recipe-card. Reads lang() so a language
   * switch relabels the material slots, as the template did before.
   */
  readonly recipeView = computed<RecipeView | null>(() => {
    const r = this.recipe();
    this.lang();
    if (!r) return null;
    return {
      craftTime: r.craftTimeSec != null ? this.fmtCraft(r.craftTimeSec) : null,
      blueprintSlug: r.classNameSlug,
      rows: r.ingredients.map((i) => ({
        key: i.ingredientIndex,
        name: this.ingredientName(i),
        role: this.ingredientRole(i) || null,
        qty: i.quantity != null ? this.fmtQty(i.quantity) : null,
        unit: i.unit,
        minQuality: this.needsQuality(i.minQuality) ? this.fmtQuality(i.minQuality) : null,
      })),
      // #1223: what the item hands back in the fabricator, from the same blueprint row.
      dismantle: dismantleView(
        scrapInfo({ dismantle_yield: r.dismantleYield, dismantlable: r.dismantlable }),
        r.dismantleYield,
        r.dismantleTimeSec != null ? this.fmtCraft(r.dismantleTimeSec) || null : null,
        (cls) => humanizeClassName(cls),
      ),
    };
  });

  // Hardpoint slot-compatibility: which port is expanded + its lazy item list.
  readonly expandedPort = signal<number | null>(null);
  /** The ship classic page's Hardpoints card: folded by default, its state lives for this page visit only (#447). */
  protected readonly hardpointsOpen = signal(false);
  protected readonly hardpointsBodyId = `sc-ship-hardpoints-${++shipHardpointsSeq}`;
  protected toggleHardpoints(): void { this.hardpointsOpen.update((v) => !v); }
  /** The ship classic page's Feste Hardpoints card folds the same way: folded by default, per page visit (#447). */
  protected readonly fixedHardpointsOpen = signal(false);
  protected readonly fixedHardpointsBodyId = `sc-ship-fixed-hardpoints-${shipHardpointsSeq}`;
  protected toggleFixedHardpoints(): void { this.fixedHardpointsOpen.update((v) => !v); }
  private readonly compatMap = signal<Map<number, PortCompat>>(new Map());
  /** Read-only view for sc-codex-port-list; togglePort/setCompat write it. */
  readonly compatByPort = this.compatMap.asReadonly();

  // Resolved localized values for raw @-keys (ship role, …).
  private readonly localeMap = signal<Map<string, string>>(new Map());

  // Resolved deep-link target + display fields for default-loadout entries.
  private readonly loadoutEntities = signal<Map<string, ResolvedEntity>>(new Map());

  // Full payloads of the stock-loadout occupants, plus the `<class>_AMMO`
  // projectile payloads for the guns among them. Together these back the
  // per-hardpoint stat readout (damage/velocity/range, shield HP/regen, …).
  private readonly loadoutPayloads = signal<Map<string, { kind: CodexKind; payload: unknown }>>(
    new Map(),
  );
  private readonly ammoPayloads = signal<Map<string, unknown>>(new Map());
  /** The round a standalone weapon page fires (damage, speed, range) — undefined until read / when it has none. */
  private readonly weaponAmmo = signal<unknown>(undefined);

  // ── loadout draft (PR B — 06-fallen.md) ─────────────────────────────────────
  // State and mutations live in CodexLoadoutDraftStore (provided below); the
  // page reads them through these names, which the template, the Holotable
  // bindings and the specs use.
  readonly draft = this.draftStore.draft;
  private readonly draftPayloads = this.draftStore.draftPayloads;
  private readonly draftAmmoPayloads = this.draftStore.draftAmmoPayloads;
  private readonly draftResolved = this.draftStore.draftResolved;
  private readonly unresolvableDraftPaths = this.draftStore.unresolvableDraftPaths;
  readonly saving = this.draftStore.saving;
  readonly saveError = this.draftStore.saveError;

  // Ship tech stats derived from the stock loadout's component payloads (#137):
  // quantum range/speed + fuel capacities. Best-effort — null when unresolvable.
  private readonly techStats = signal<ShipTechStats | null>(null);

  // Star Citizen content exists in both DE and EN (DE is ~97.6% genuinely
  // translated, not an English copy). We render datamined CONTENT (names,
  // descriptions, manufacturer, role) in the app language with EN as the
  // guaranteed fallback, reacting to language switches. (UC-08)
  private readonly lang = signal<Lang>(toLang(this.t.getCurrentLang() || this.t.getFallbackLang()));
  /** The app language itself: ship descriptions exist in more languages than the payload's de/en (#580). */
  private readonly appLang = signal<AppLanguage>(normalizeLanguage(this.t.getCurrentLang()) ?? 'en');
  private readonly descriptionTranslations = inject(DescriptionTranslations);

  constructor() {
    onRecentHistoryCleared(() => this.recentlyViewedShips.set([]));
    // Crafting: which parts have a recipe, this ship's stored qualities, and
    // the recipes those qualities need (a reload restores the crafted cards).
    effect(() => {
      const ship = this.kind() === 'ship' ? this.shipClassName() : null;
      untracked(() => this.craftStore.openShip(ship || null));
    });
    effect(() => {
      if (this.kind() !== 'ship') return;
      untracked(() => {
        if (this.craftable().size > 0) return;
        // Wrapped: a synchronous throw (an older service, a test double) must
        // land in .catch, never break the page.
        Promise.resolve()
          .then(() => this.svc.craftableOutputs())
          .then((m) => this.craftable.set(m))
          .catch((err) => logWarn('codex-detail', 'craftable outputs failed to load', err));
      });
    });
    // Qualities saved per port alone belong to the part shown there once the reader's loadout is on the table.
    effect(() => {
      const craftable = this.craftable();
      if (!this.craftSettled() || craftable.size === 0) return;
      untracked(() =>
        this.craftStore.assignPortKeys((port) => {
          const stock = this.draftStore.stockValueForPath(port);
          // Not the part of a stranger's shared loadout.
          return [this.draftReadOnly() ? null : this.draft().get(port), stock].find((cls) => !!cls && craftable.has(cls)) ?? null;
        }),
      );
    });
    effect(() => {
      const q = this.craftQualities();
      const craftable = this.craftable();
      if (q.size === 0 || craftable.size === 0) return;
      const occ = this.draftSummaryOccupants();
      untracked(() => {
        for (const o of occ) {
          const cls = (o.payload as { className?: string } | null)?.className;
          if (!o.slotKey || !cls || !q.has(craftKey(o.slotKey, cls))) continue;
          const bp = craftable.get(cls);
          if (bp) this.loadCraftRecipe(bp);
        }
      });
    });
    // #404: on the classic ship page the model loads only on "3D". Once the page
    // settled and the stage reported a model, fetch it in idle time, so the press
    // opens straight into it (the Holotable preloads in its own stage).
    effect(() => {
      const ship = this.kind() === 'ship' && !this.holoView() && this.has3dView() && !this.loading() && !this.error()
        ? this.shipClassName()
        : '';
      untracked(() => {
        if (ship) void this.shipPrefetch.start(ship);
        else this.shipPrefetch.stop();
      });
    });
    this.destroyRef.onDestroy(() => this.shipPrefetch.stop());
    // The item page starts on its first tab for every item; the Nachschub lookup is only needed when opened from the HQ.
    effect(() => {
      if (this.detail()) untracked(() => this.itemTab.set('einordnung'));
    });
    effect(() => {
      if (this.fromHq() || this.hqHosted()) void this.nachschub.ensureLoaded();
    });
    // The corner acts for a ship page (concept codex-kopf-besitz C4/C9): the view toggle FAB is
    // this page's Klassisch | Holotisch switch, the share FAB shares the whole view (the URL
    // carries the view and the unsaved hardpoint changes - what copyShareLink() copies).
    const corner = inject(PageCornerService);
    // Ships and non-ships share the one corner toggle: viewIsHolo / toggleView pick holoView or itemHolo by kind.
    const viewReg: PageViewToggle = { holo: this.viewIsHolo, toggle: () => this.toggleView() };
    const shareReg: PageShare = {
      url: () => location.href,
      open: (trigger) => this.toggleSharePopover(trigger),
      expanded: this.sharePopoverOpen.asReadonly(),
    };
    // Outside click closes the popover (Escape and focus return are [scDialog]'s); the FAB toggles itself.
    effect((onCleanup) => {
      if (!this.sharePopoverOpen()) return;
      const onDown = (ev: PointerEvent): void => {
        const t = ev.target as Node | null;
        if (t && (document.querySelector('.ship-share-pop')?.contains(t) || this.shareTrigger()?.contains(t))) return;
        this.sharePopoverOpen.set(false);
      };
      const arm = setTimeout(() => document.addEventListener('pointerdown', onDown, true), 0);
      onCleanup(() => {
        clearTimeout(arm);
        document.removeEventListener('pointerdown', onDown, true);
      });
    });
    effect(() => {
      const loaded = !!this.detail();
      const ship = this.kind() === 'ship' && loaded;
      untracked(() => {
        // Every loaded detail page offers Klassisch | Holotisch in the corner; only ships share there.
        if (loaded) corner.setView(viewReg);
        if (ship) {
          corner.setShare(shareReg);
        } else {
          corner.release(loaded ? null : viewReg, shareReg);
          this.sharePopoverOpen.set(false);
        }
      });
    });
    this.destroyRef.onDestroy(() => corner.release(viewReg, shareReg));
    // Ships say it in the address (`viewForUrl`); an item's view is remembered in the browser only (#552).
    inject(PageModesService).publish('item', () => (this.detail() && this.kind() !== 'ship' ? (this.viewIsHolo() ? 'holo' : 'classic') : null), this.destroyRef);
    // Classic ship view: the search bar stays put on scroll so the sticky KPI
    // strip can hang under it (instead of the bar sliding away, the strip
    // jumping to the very top).
    const chrome = inject(ShellChromeService);
    effect((onCleanup) => {
      if (this.kind() !== 'ship' && !this.itemStage()) return;
      onCleanup(untracked(() => chrome.pinBar()));
    });
    this.draftStore.connect({
      detail: this.detail,
      loadoutEntities: this.loadoutEntities,
      loadoutAll: this.loadoutAll,
      joinablePorts: this.joinablePorts,
      onSaved: (config) => {
        this.activeHangarConfig.set(config);
        this.ownershipSvc.invalidate();
      },
    });
    this.shipLinkForm.connect(
      computed(() => {
        const d = this.detail();
        return d?.kind === 'ship' ? d.classNameSlug : null;
      }),
    );
    this.destroyRef.onDestroy(() => {
      if (this.linkCopiedTimer) clearTimeout(this.linkCopiedTimer);
      if (this.cohortTimer) clearTimeout(this.cohortTimer);
    });
    this.t.onLangChange
      .pipe(takeUntilDestroyed())
      .subscribe((e) => {
        this.lang.set(toLang(e.lang));
        this.appLang.set(normalizeLanguage(e.lang) ?? 'en');
        this.missileLangTick.update((n) => n + 1);
      });
  }

  /**
   * Params are SUBSCRIBED, not snapshotted: `codex/:kind/:className` links to
   * itself — from the compatible-items list, and now from the skin picker — and
   * the router reuses this component across a params-only navigation, so a
   * snapshot read leaves the URL pointing at the new entity while the page
   * still renders the old one. The first emission is synchronous, so a deep
   * link behaves exactly as before.
   */
  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const host = this.hostClassName() || null; // undefined on a /codex route (input binding)
      const kind = (host !== null ? 'ship' : params.get('kind')) as CodexKind | null;
      const className = host ?? params.get('className');
      // An unknown category (/codex/foo/x) used to query a table named
      // "undefined" and print the raw database message.
      if (!kind || !className || !CODEX_KINDS.includes(kind)) {
        this.lastRequest = null;
        this.error.set('codex.detail.invalidRoute');
        this.loading.set(false);
        return;
      }
      this.lastRequest = { kind, className };
      // Deep links land here without ever touching the list, so the RSI art map
      // would otherwise be empty and every ship hero would fall back to the
      // datamined silhouette. `feed` is a signal — the hero repaints when it
      // lands, and a failed fetch is absorbed by the service.
      if (kind === 'ship') void this.rsi.ensureLoaded();
      void this.load(kind, className);
      void this.stars.codexDetail(kind, className);
    });
    // `?shared=` / `?config=` change without a new ship (adopt → own config,
    // leaving the shared view): the draft follows, the page does not reload.
    this.route.queryParamMap?.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      this.mineFlag.set(!this.shellBeta() && q.has(HQ_MINE_PARAM));
      const d = this.detail();
      if (!d || d.kind !== 'ship' || this.loading()) return;
      if (loadoutSourceKey(q) === this.appliedLoadoutSource) return;
      void this.applyLoadoutSource(d.classNameSlug, this.loadSeq);
    });
  }

  /** The entity the route asked for last — what "retry" loads again. */
  private lastRequest: { kind: CodexKind; className: string } | null = null;
  /** Bumped per load: a quick switch (livery, edition) must not end on the older answer. */
  private loadSeq = 0;

  canRetry(): boolean {
    return this.lastRequest !== null;
  }

  retryLoad(): void {
    if (this.lastRequest) void this.load(this.lastRequest.kind, this.lastRequest.className);
  }

  private async load(kind: CodexKind, className: string): Promise<void> {
    const seq = ++this.loadSeq;
    this.requestKind.set(kind);
    this.requestClass.set(className);
    if (kind === 'ship') {
      try {
        this.silThumbs.request([{ kind: 'ship', className }]);
      } catch (err) {
        logWarn('codex-detail', 'silhouette request failed', err);
      }
    }
    if (kind === 'ship') this.initHoloView(className);
    else this.initItemView();
    // A new ship is a new answer to "is there a model?" — see onArtAvailable.
    this.has3dView.set(false);
    this.picturesFrom.set(null);
    this.closeHero3d();
    const hold = kind === 'ship' && this.holoStageOn() && this.detail()?.kind === 'ship';
    this.holdStage.set(hold);
    this.holdDim.set(hold);
    this.loading.set(true);
    this.error.set(null);
    // A switch keeps the shown ship's values (dimmed) until the next one arrives; a first visit starts empty.
    if (!hold) {
      this.shipSilhouette.set(null);
      this.resetShipDerived();
    }
    // Ships: the hull silhouette is read alongside the detail, not after it, so the
    // skeleton can draw it and the Holotable enters with its hull (D11: no dark,
    // empty table between the skeleton and the hologram). Memoised in the service.
    const silEarly: Promise<unknown> =
      kind === 'ship'
        ? (this.svc.silhouette?.('ship', className) ?? Promise.resolve(null))
            .then((sil) => {
              if (seq === this.loadSeq && (sil || hold)) this.shipSilhouette.set(sil ?? null);
            })
            .catch(() => undefined)
        : Promise.resolve();
    // The skin catalog too: it says whether there is a 3D model, so the stage enters on the right view
    // (the Akte without one, #536) instead of switching after its first frame.
    const skinsEarly: Promise<unknown> = kind === 'ship' ? this.shipSkins.listSkins(className).catch(() => undefined) : Promise.resolve();
    try {
      const d = await this.svc.getDetail(kind, className);
      if (seq !== this.loadSeq) return;
      if (hold) this.resetShipDerived();
      this.detail.set(d);
      if (d) {
        // D7: every opened page counts as "Zuletzt geoeffnet", not only those opened from the search.
        noteOpenedPage({ kind: d.kind, className: d.classNameSlug, title: this.displayName(), manufacturerCode: (d.row['manufacturer_code'] as string | null) ?? null });
        // The variant tabs belong to the head band: read alongside the rest so they are in when the dim lifts,
        // not a band's height later (the stage would sit low and clip its bottom row for a moment).
        const groups = [this.loadSkinGroup(kind, d.classNameSlug), kind === 'ship' ? this.loadEditionGroup(kind, d.classNameSlug) : undefined];
        await Promise.all([
          this.resolveLoadoutEntities(d, seq),
          this.resolveLocale(d, seq),
          this.resolveShipTech(d, seq),
          ...groups.map((g) => Promise.resolve(g).catch(() => undefined)),
        ]);
        if (seq !== this.loadSeq) return;
        this.holdDim.set(false);
        // The stage waits (briefly) for its hull and its view rather than entering on an empty or a wrong table.
        if (kind === 'ship') await Promise.race([Promise.all([silEarly, skinsEarly]), new Promise<void>((r) => setTimeout(r, SILHOUETTE_HOLD_MS))]);
        if (seq !== this.loadSeq) return;
        if (kind === 'ship') {
          // The reader's choice per ship wins; else the Holotisch opens on the Einsatz of the
          // ship's class (concept r2-d-default = role). The classic page keeps "Alles".
          const stored = loadStoredMission(d.classNameSlug);
          const derived = this.holoView() ? defaultMissionForClass(this.rankShipClass(), this.shipCapabilities()) : 'all';
          this.activeMissionId.set(stored ?? derived);
          if (!stored && this.holoView()) this.analytics.track('codex:einsatz_select', { mission: derived, source: 'default' });
        }
        if (kind === 'ship') {
          this.pinnedConfigId = null;
          this.craftSettled.set(false);
          void this.applyLoadoutSource(d.classNameSlug, seq).then(() => {
            if (seq === this.loadSeq) this.craftSettled.set(true);
          });
        }
        if (kind === 'weapon') void this.loadWeaponAmmo(d, seq);
        if (kind === 'item' || kind === 'weapon' || kind === 'ship') void this.loadWhereToBuy(d);
        // Ships are not crafting ingredients; skip the reverse lookup for them.
        if (kind !== 'ship') void this.loadUsedInBlueprints(d.classNameSlug, seq);
        if (kind !== 'ship') void this.loadItemChanges(d, seq);
        if (kind === 'weapon' || kind === 'component' || kind === 'item' || kind === 'ammunition') {
          void this.loadItemPackage(kind, d.classNameSlug, seq);
        } else {
          this.itemPackage.set(null);
        }
        if (this.isMissile()) void this.loadMissileCohort(seq);
        this.itemRankCohort.set(null);
        if (this.itemRankKind() && this.itemHolo()) void this.loadItemRankCohort(seq);
        // Ships are not craftable either, so skip the forward lookup as well.
        if (kind !== 'ship') void this.loadRecipe(d.classNameSlug, seq);
        // HQ ownership backs the mode switch and the signposts on every kind.
        if (this.auth.user()) void this.ownershipSvc.ensureLoaded();
        // Ship pages: resolve the pinned pledge link (own > global). Best
        // effort — a missing link just falls back to the RSI ships listing.
        if (kind === 'ship') void this.shipLinks.loadForShip(d.classNameSlug);
        // Ship pages: the Einordnung cohort. It reads the WHOLE fleet, so it
        // must never race the ship's own queries for the connection — kicked
        // off only once the browser has had a turn, and it yields while it
        // scores (see CodexService.getRankCohort). Measured live on
        // 2026-09-05: started inline it starved the page for tens of seconds.
        if (kind === 'ship') {
          if (this.cohortTimer) clearTimeout(this.cohortTimer);
          this.cohortTimer = setTimeout(() => void this.loadRankCohort(), 0);
        }
        // Holotable stage: the silhouette (Wave 2). Best-effort, current
        // build only — a missing/invalid row renders the §C3 placeholder,
        // never a client-side guess (parseHoloSilhouette already enforces
        // that in the service).
        if (kind === 'ship') {
          void this.svc.silhouette?.('ship', d.classNameSlug)?.then((s) => this.shipSilhouette.set(s));
          this.recentlyViewedShips.update((list) => pushRecentShip(list, d.classNameSlug));
        }
      }
    } catch (err) {
      if (seq === this.loadSeq) this.error.set(toErrorKey('codex', 'detail', err, { ...this.lastRequest }));
    } finally {
      if (seq === this.loadSeq) {
        this.holdStage.set(false);
        this.holdDim.set(false);
        this.loading.set(false);
      }
    }
  }

  /** Everything a loaded entity fills in beside its row, back to empty (the silhouette is the caller's: it is read early). */
  private resetShipDerived(): void {
    this.compatMap.set(new Map());
    this.localeMap.set(new Map());
    this.techStats.set(null);
    this.loadoutPayloads.set(new Map());
    this.ammoPayloads.set(new Map());
    this.weaponAmmo.set(undefined);
    this.showEmptyLoadout.set(false);
    this.usedInBlueprints.set([]);
    this.itemChanges.set([]);
    this.itemChangesFrom.set(null);
    this.recipe.set(null);
    this.swapTarget.set(null);
    this.shipLinkForm.reset();
    this.buyOptions.set([]);
    this.buyLoading.set(false);
    this.buyError.set(false);
    this.draftStore.reset();
    this.activeMissionId.set('all');
    this.skinOptions.set([]);
    this.editionOptions.set([]);
    this.modelOptions.set([]);
    this.familyNames.set([]);
    this.akteLiveries.set([]);
    this.rankCohort.set(null);
    this.rankCohortLoading.set(false);
    this.rankCohortFailed.set(false);
    this.foreignVariant.set(false);
    this.activeVariantId.set(null);
    this.mineFlag.set(!this.shellBeta() && (this.route.snapshot.queryParamMap?.has?.(HQ_MINE_PARAM) ?? false));
  }

  /**
   * Every follow-up read of load() takes its `seq` and only writes while that
   * load is still the current one: a quick livery or edition switch must not
   * end on the previous entity's tech stats, loadout, recipe or "used in" list
   * (harden scan, 2026-09-25).
   */
  private isCurrentLoad(seq: number): boolean {
    return seq === this.loadSeq;
  }

  /** Resolve raw @-keys on the row (currently the ship role) to localized text. */
  private async resolveLocale(d: CodexDetail, seq: number): Promise<void> {
    const keys: string[] = [];
    const role = d.row['role'];
    if (typeof role === 'string' && role.startsWith('@')) keys.push(role);
    if (keys.length === 0) return;
    const resolved = await this.svc.resolveLocaleKeys(keys, this.lang());
    if (this.isCurrentLoad(seq)) this.localeMap.set(resolved);
  }

  // ── hardpoint slot compatibility ────────────────────────────────────────────

  async togglePort(port: CodexItemPort): Promise<void> {
    if (port.types.length === 0) return;
    if (this.expandedPort() === port.portIndex) {
      this.expandedPort.set(null);
      return;
    }
    this.expandedPort.set(port.portIndex);
    if (this.compatMap().has(port.portIndex)) return; // cached
    this.setCompat(port.portIndex, { loading: true, error: null, items: [] });
    try {
      const items = await this.svc.getCompatibleItems({
        types: port.types,
        minSize: port.minSize,
        maxSize: port.maxSize,
      });
      this.setCompat(port.portIndex, { loading: false, error: null, items });
    } catch (e) {
      this.setCompat(port.portIndex, {
        loading: false,
        error: toErrorKey('codex', 'compatible items', e, { port: port.portIndex }),
        items: [],
      });
    }
  }

  private setCompat(idx: number, v: PortCompat): void {
    const m = new Map(this.compatMap());
    m.set(idx, v);
    this.compatMap.set(m);
  }

  private async resolveLoadoutEntities(d: CodexDetail, seq: number): Promise<void> {
    if (d.kind !== 'ship') return;
    const entries = (d.payload as ShipPayload | undefined)?.defaultLoadout ?? [];
    // Sub-items too — a gun that only exists inside a mount still needs its
    // name, size and manufacturer resolved.
    try {
      const entities = await this.svc.resolveEntities(stockLoadoutClassNames(entries));
      if (this.isCurrentLoad(seq)) this.loadoutEntities.set(entities);
    } catch (err) {
      // Best-effort: the parts read as their class names instead of the page failing to load.
      logWarn('codex', 'loadout names failed', err);
    }
  }

  /**
   * Derive ship tech facts (#137 part 1) from the STOCK loadout's component
   * payloads: quantum jump range / drive speed and the summed hydrogen /
   * quantum fuel tank capacities. Reuses the hangar's loadout-stats math so
   * codex and hangar always agree. Best-effort: failures leave the hero
   * facts without tech chips instead of breaking the page.
   */
  private async resolveShipTech(d: CodexDetail, seq: number): Promise<void> {
    if (d.kind !== 'ship') return;
    const entries = (d.payload as ShipPayload | undefined)?.defaultLoadout ?? [];
    // Sub-items included: the per-hardpoint readout needs the payload of a gun
    // that sits inside a mount. The AGGREGATE lines below stay top-level —
    // computeLoadoutStats sums a ship's drives and tanks, and a sub-item is
    // never one of those.
    const classNames = stockLoadoutClassNames(entries);
    if (classNames.length === 0) return;
    try {
      const payloads = await this.svc.getEntityPayloads(classNames);
      if (!this.isCurrentLoad(seq)) return;
      // Publish the payloads first: the per-hardpoint stat readout depends only
      // on them, so it must survive a failure in the aggregate tech math below.
      this.loadoutPayloads.set(payloads);
      await this.resolveLoadoutAmmo(payloads, seq);
      if (!this.isCurrentLoad(seq)) return;
      const lines: ResolvedLoadoutLine[] = [];
      for (const e of entries) {
        if (!e.entityClassName) continue;
        const hit = payloads.get(e.entityClassName);
        lines.push({
          portName: e.itemPortName ?? null,
          className: e.entityClassName,
          kind: hit?.kind ?? 'component',
          payload: hit?.payload ?? null,
        });
      }
      const stats = computeLoadoutStats(lines);
      let hydrogen: number | null = null;
      let qtFuel: number | null = null;
      let qdClassName: string | null = null;
      for (const line of lines) {
        const p = line.payload as ComponentPayload | null;
        if (!p || typeof p !== 'object' || (p as { entityKind?: string }).entityKind !== 'component') continue;
        const s = p.stats as Record<string, Record<string, unknown>> | undefined;
        // The payload `kind` union is narrower than the live extract — fuel
        // tanks arrive with kinds outside ComponentPayload['kind'], so match
        // on the raw string.
        const compKind = (p as { kind?: string }).kind ?? '';
        if (compKind === 'FuelTank') {
          const c = findStat(s, 'fuel', ['capacity', 'Capacity']);
          if (c !== null) hydrogen = (hydrogen ?? 0) + c;
        } else if (compKind === 'QuantumFuelTank') {
          const c = findStat(s, 'fuel', ['capacity', 'Capacity']);
          if (c !== null) qtFuel = (qtFuel ?? 0) + c;
        } else if (compKind === 'QuantumDrive') {
          qdClassName = line.className;
        }
      }
      // Range = the ship's quantum tank over this drive's fuel use (the extract's
      // own jumpRange is FLT_MAX and stays only a fallback). Unit: km, see fmtGm.
      const rangeGm = quantumRangeGm(
        (d.payload as ShipPayload | undefined)?.fuel?.quantum ?? qtFuel,
        stats.quantum.fuelCapacity,
      );
      this.techStats.set({
        quantum: rangeGm !== null ? { ...stats.quantum, jumpRangeMm: rangeGm * 1_000_000 } : stats.quantum,
        quantumDriveClassName: qdClassName,
        // The build's own tank sums first: newer extracts no longer list the
        // tanks as loadout components.
        hydrogenCapacity: (d.payload as ShipPayload | undefined)?.fuel?.hydrogen ?? hydrogen,
        quantumFuelCapacity: (d.payload as ShipPayload | undefined)?.fuel?.quantum ?? qtFuel,
      });
    } catch (error) {
      logWarn('codex', 'ship tech failed', error);
      // tech chips are a bonus — never fail the detail page for them
    }
  }

  /**
   * The round a standalone weapon page fires. Without it the page showed a fire
   * rate and no damage, speed or range — the numbers a reader compares guns by.
   */
  private async loadWeaponAmmo(d: CodexDetail, seq: number): Promise<void> {
    const name = ammoClassNameFor(d.classNameSlug, d.payload);
    if (!name) return;
    try {
      const ammo = await this.svc.getAmmoPayloads([name]);
      if (this.isCurrentLoad(seq)) this.weaponAmmo.set(ammo.get(name));
    } catch (error) {
      logWarn('codex', 'weapon ammo lookup failed', error);
      // projectile stats are a bonus — a failed lookup just hides those rows
    }
  }

  /**
   * Resolve the projectile ("ammo") payloads for the weapons in a stock
   * loadout. Since extractor schema 6 each weapon payload names its round
   * (`weaponParams.ammoClassName` — the link that gives a countermeasure
   * launcher its decoy's values, feedback #237); older builds fall back to
   * the `<weaponClass>_AMMO` name convention. One batched query, and whatever
   * does not exist simply yields no projectile stats.
   */
  private async resolveLoadoutAmmo(
    payloads: Map<string, { kind: CodexKind; payload: unknown }>,
    seq: number,
  ): Promise<void> {
    const weaponClasses = [...payloads.entries()]
      .filter(([, v]) => (v.payload as { entityKind?: string } | null)?.entityKind === 'weapon')
      .map(([className]) => className);
    const ammoNames = ammoClassNamesFor(weaponClasses, (cn) => payloads.get(cn)?.payload);
    if (ammoNames.length === 0) return;
    try {
      const ammo = await this.svc.getAmmoPayloads(ammoNames);
      if (this.isCurrentLoad(seq)) this.ammoPayloads.set(ammo);
    } catch (error) {
      logWarn('codex', 'ammo lookup failed', { ammo: ammoNames.length, error });
      // projectile stats are a bonus — a failed lookup just hides those rows
    }
  }

  /**
   * The livery family this entity belongs to (feedback d5e39f86). The list
   * shows one entry per weapon, so the paint jobs it swallowed have to be
   * reachable from here — `resolveSkinGroup` re-derives the same family from a
   * prefix read, and returns null (→ no picker) for the ordinary case of an
   * entity with no liveries. Best effort: a failed read just hides the picker.
   */
  private async loadSkinGroup(kind: CodexKind, className: string): Promise<void> {
    try {
      const siblings = await this.svc.listSkinSiblings(kind, className);
      // Switching skins re-enters load() while this read is in flight; a late
      // answer must not paint the previous entity's family.
      if (this.detail()?.classNameSlug !== className) return;
      this.skinOptions.set(resolveSkinGroup(siblings, className) ?? []);
    } catch (error) {
      logWarn('codex', 'skin group failed', { className, error });
      this.skinOptions.set([]);
    }
  }

  /**
   * The edition family this ship belongs to (feedback 77ecad2a). The grid shows
   * one entry per hull, so the duplicate records and marketing editions it
   * swallowed have to be reachable from here — `resolveEditionGroup` re-derives
   * the same family from a prefix read, and returns null (→ no picker) for the
   * ordinary case of a ship that ships exactly once. Best effort: a failed read
   * just hides the picker.
   */
  private async loadEditionGroup(kind: CodexKind, className: string): Promise<void> {
    try {
      const siblings = await this.svc.listEditionSiblings(kind, className);
      // Switching editions re-enters load() while this read is in flight; a
      // late answer must not paint the previous ship's family.
      if (this.detail()?.classNameSlug !== className) return;
      this.editionOptions.set(resolveEditionGroup(siblings, className) ?? []);
      this.modelOptions.set(resolveModelVariants(siblings, className) ?? []);
      this.familyNames.set(siblings.map((s) => cleanLocaleValue(s.nameLocalized)).filter((n): n is string => !!n));
    } catch (error) {
      logWarn('codex', 'edition group failed', { className, error });
      this.editionOptions.set([]);
      this.modelOptions.set([]);
      this.familyNames.set([]);
    }
    if (kind === 'ship') void this.loadShipLiveries(className);
  }

  /** The paints of this record for the Akte's Lackierung tiles (ship_skins, C21). Best effort. */
  private async loadShipLiveries(className: string): Promise<void> {
    const { skins } = await this.shipSkins.listSkins(className);
    if (this.detail()?.classNameSlug !== className) return;
    const tiles: AkteLivery[] = skins.map((s) => ({
      id: s.skinId,
      label: cleanLiveryName(s.name, this.displayName()),
      imageUrl: this.shipSkins.assetUrl(s.iconPath),
    }));
    // The factory paint leads; it carries the official image.
    tiles.sort((a, b) => Number(b.id === AKTE_STANDARD_LIVERY) - Number(a.id === AKTE_STANDARD_LIVERY));
    this.akteLiveries.set(tiles);
  }

  /** Reverse lookup: crafting blueprints that consume this entity as an ingredient. */
  private async loadUsedInBlueprints(className: string, seq: number): Promise<void> {
    let used: BlueprintRef[] = [];
    try {
      // Recipes name the plain material ("Iron"); a cargo crate stands for it.
      used = await this.svc.blueprintsUsingIngredient(ingredientTokenOfCrate(className) ?? className);
    } catch (error) {
      logWarn('codex', 'used-in lookup failed', { className, error });
      // supplementary — a failed lookup just hides the list
    }
    if (this.isCurrentLoad(seq)) this.usedInBlueprints.set(used);
  }

  /** Forward lookup: the recipe that produces this entity, with its materials. */
  private async loadRecipe(className: string, seq: number): Promise<void> {
    try {
      const bp = await this.svc.getCraftingRecipe(className);
      if (!this.isCurrentLoad(seq)) return;
      this.recipe.set(bp ? {
        classNameSlug: bp.classNameSlug,
        craftTimeSec: (bp.row['craft_time_seconds'] as number | null) ?? null,
        ingredients: bp.ingredients,
        dismantleTimeSec: (bp.row['dismantle_time_seconds'] as number | null) ?? null,
        dismantleYield: bp.row['dismantle_yield'],
        dismantlable: (bp.row['dismantlable'] as boolean | null) ?? null,
      } : null);
    } catch (error) {
      logWarn('codex', 'recipe lookup failed', error);
      // Crafting data is supplementary — a failed lookup just hides the panel.
      if (this.isCurrentLoad(seq)) this.recipe.set(null);
    }
  }

  /**
   * "Where to buy" (#254/#255): resolve UEX Corp purchase locations for an FPS
   * armor piece (`kind === 'item'`) or personal weapon (`kind === 'weapon'`).
   * Best-effort — an upstream failure surfaces the error state, never breaks
   * the rest of the detail page.
   */
  private async loadWhereToBuy(d: CodexDetail): Promise<void> {
    const seq = ++this.buySeq;
    this.buyLoading.set(true);
    this.buyError.set(false);
    // Match against the ENGLISH name: UEX's catalog is English-only, so the
    // German display name ("A03-Snipergewehr") would never match "A03 Sniper
    // Rifle". Fall back to the display name when no English name exists.
    const p = d.payload as { name?: { de: string; en: string; key: string } } | undefined;
    const name = (p?.name ? pickLocalized(p.name, 'en') : '') || this.displayName();
    const row = d.row;
    try {
      const options =
        d.kind === 'ship'
          ? await this.uexShop.whereToBuyShip({ guid: (row['guid'] as string | null) ?? null, name })
          : await this.uexShop.whereToBuy({
              name,
              attachType: (row['attach_type'] as string | null) ?? null,
              weaponClass: (row['weapon_class'] as string | null) ?? null,
              subType: (row['sub_type'] as string | null) ?? null,
            });
      if (seq !== this.buySeq) return;
      this.buyOptions.set(options);
      // Search CTA "Bezugsquelle" lands on #bezugsquelle: the section exists only now.
      if (d.kind === 'ship' && this.route.snapshot.fragment === SHIP_SOURCE_FRAGMENT) {
        setTimeout(() => document.getElementById(SHIP_SOURCE_FRAGMENT)?.scrollIntoView({ block: 'start' }));
      }
    } catch (error) {
      logWarn('codex', 'where to buy failed', error);
      if (seq !== this.buySeq) return;
      this.buyError.set(true);
    } finally {
      if (seq === this.buySeq) this.buyLoading.set(false);
    }
  }

  /** Ingredient display name — falls back to a humanized resource class name. */
  ingredientName(i: CodexBlueprintIngredient): string {
    return cleanLocaleValue(i.nameLocalized)
      || humanizeClassName(i.ingredientClassName ?? '')
      || (i.ingredientClassName ?? '');
  }

  /** The material's slot — CIG's slot name, readable; '' when the row names none. */
  ingredientRole(i: CodexBlueprintIngredient): string {
    return ingredientRoleLabel(i.role, (key) => this.t.instant(key));
  }

  // ── derived views ──────────────────────────────────────────────────────────
  /**
   * The on-foot piece this page shows, in the shape "add to set" needs — an
   * FPS weapon or a personal armour piece; null for anything a set cannot hold.
   */
  readonly fpsSetPiece = computed<{
    className: string;
    kind: 'weapon' | 'item';
    subType: string | null;
    attachType: string | null;
  } | null>(() => {
    const d = this.detail();
    if (!d) return null;
    const subType = (d.row['sub_type'] as string | null) ?? null;
    const attachType = (d.row['attach_type'] as string | null) ?? null;
    if (d.kind === 'weapon' && d.row['weapon_class'] === 'FPS') {
      return { className: d.classNameSlug, kind: 'weapon', subType, attachType: null };
    }
    if (d.kind === 'item' && roleSlotForAttachType(attachType)) {
      return { className: d.classNameSlug, kind: 'item', subType, attachType };
    }
    return null;
  });

  readonly displayName = computed(() => {
    const d = this.detail();
    if (!d) return '';
    const p = d.payload as { name?: { de: string; en: string; key: string } } | undefined;
    const name = p?.name ? pickLocalized(p.name, this.lang()) : '';
    // name_localized may itself be an unresolved @-key — drop it if so.
    return name || cleanLocaleValue(d.row['name_localized'] as string) || humanizeClassName(d.classNameSlug);
  });

  readonly manufacturerName = computed(() => {
    const d = this.detail();
    if (!d) return '';
    const p = d.payload as { manufacturer?: { name?: { de: string; en: string; key: string }; code?: string } } | undefined;
    const fromPayload = p?.manufacturer?.name ? pickLocalized(p.manufacturer.name, this.lang()) : '';
    return fromPayload || (d.row['manufacturer_code'] as string) || '';
  });

  readonly description = computed(() => {
    const d = this.detail();
    if (!d) return '';
    const p = d.payload as { description?: { de: string; en: string; key: string } } | undefined;
    const translated = d.kind === 'ship'
      ? this.descriptionTranslations.text(this.appLang(), d.row['build_id'] as string | undefined, p?.description)
      : null;
    return unescapeText(translated ?? (p?.description ? pickLocalized(p.description, this.lang()) : ''));
  });

  readonly provenance = computed(() => {
    const d = this.detail();
    if (!d) return null;
    // Payloads are stored once across builds without their build stamp
    // (20261102100000); the row's build columns carry it.
    const p = d.payload as { source?: { channel: string; patch: string; build: string } } | undefined;
    if (p?.source) return p.source;
    const { channel, patch_version, build_number } = d.row as { channel?: string; patch_version?: string; build_number?: string };
    return channel && patch_version && build_number ? { channel, patch: patch_version, build: build_number } : null;
  });

  /**
   * Ordered hero artwork, best-looking first — the same source chain the list
   * cards use, which the hero previously did not consume at all.
   *
   * Why: the datamined `previewImage` is the game's flat UI silhouette, and the
   * game only ships one for hulls that appear in the in-game vehicle UI. 129 of
   * the 661 ship rows in the current LIVE build have `previewImage: null`
   * (capital ships like the Javelin, most 2025+ hulls, every Wikelo variant),
   * and for those the hero had nothing left to show but the category glyph —
   * even though the card the user just clicked was showing RSI's store render
   * of the very same hull. 95 of those 129 have RSI artwork; they now paint it.
   *
   * A single url would not be enough either: RSI advertises derivatives it has
   * not always rendered, so the list goes to `sc-fallback-image`, which walks
   * it and only projects the glyph once every candidate has actually failed.
   */
  /**
   * The colour still of a non-ship entity's 3D model (`payload.renderImage`,
   * #402), unless the reader chose icons in Settings. Null = none.
   */
  readonly itemRenderUrl = computed<string | null>(() => {
    const d = this.detail();
    if (!d || d.kind === 'ship' || !this.itemArt.renders()) return null;
    return this.svc.previewUrl((d.payload as BaseEntityPayload | undefined)?.renderImage);
  });

  readonly heroArt = computed<readonly string[]>(() => {
    const d = this.detail();
    if (!d) return [];
    const out: string[] = [];
    const render = this.itemRenderUrl();
    if (render) out.push(render);
    // Ships lead with the RSI render (a photo of the hull) and keep the
    // datamined silhouette as the fallback. Other kinds have no RSI
    // counterpart, so their datamined render is all there is.
    if (d.kind === 'ship') out.push(...this.rsi.heroArtFor(this.heroArtKey()));
    const local = this.svc.previewUrl((d.payload as BaseEntityPayload | undefined)?.previewImage);
    if (local) out.push(local);
    return out;
  });

  /** Names of the records of this hull family (same read as the edition and model pickers), for their pictures. */
  private readonly familyNames = signal<readonly string[]>([]);
  /** The ship's pictures are open (#544), starting on this file of the hero picture; null = closed. */
  readonly picturesFrom = signal<string | null>(null);
  /** Every picture the app has of this ship: hero art, paints, the other models of the family. */
  readonly shipPictures = computed(() =>
    shipPictures(
      { title: this.displayName(), urls: this.heroArt() },
      this.akteLiveries(),
      this.familyNames().map((title) => ({ title, urls: this.rsi.heroArtFor(title) })),
    ),
  );

  openShipPictures(url: string): void {
    this.picturesFrom.set(url);
    this.analytics.track('codex:ship_pictures_open', { pictures: this.shipPictures().length });
  }

  /** The game's flat top-down vehicle icon for the Holotable's default silhouette (null = none in this extract). */
  readonly previewSilhouetteUrl = computed<string | null>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return null;
    return this.svc.previewUrl((d.payload as BaseEntityPayload | undefined)?.previewImage);
  });

  /**
   * Lookup key into the RSI art map. Must be the denormalized `name_localized`
   * — the very column the edge function keys `gameShipArt` by — so no second
   * normalization dialect can open a gap between card and detail.
   */
  private heroArtKey(): string {
    const raw = this.detail()?.row?.['name_localized'];
    return (typeof raw === 'string' && raw ? cleanLocaleValue(raw) : '') || this.displayName();
  }

  /**
   * Sub-category that refines the hero fallback icon (componentKind/subType/
   * weaponClass). `sub_type` ranks above `weapon_class` for the same reason as
   * in the list: 'FPS'/'Ship' refines nothing, while 'Gadget'/'Knife'/'Grenade'
   * is what keeps a crosshair off a fire extinguisher (admin feedback 8cd0aed7).
   */
  heroSub(): string | null {
    const row = this.detail()?.row;
    if (!row) return null;
    return (row['kind'] as string) || (row['sub_type'] as string) || (row['weapon_class'] as string) || null;
  }

  /** Char_Armor_* attach_type of the current entity, for the hero icon's part glyph. */
  heroAttachType(): string | null {
    return (this.detail()?.row['attach_type'] as string | null) ?? null;
  }

  // Original class_name (e.g. 'DRAK_Cutlass_Black') for the skin selector —
  // matches public.ship_skins.ship_id. Empty string for non-ships (hides it).
  readonly shipClassName = computed(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return '';
    const raw = d.row?.['class_name'];
    return typeof raw === 'string' && raw ? raw : d.classNameSlug;
  });

  /**
   * HangarPicker chain for the ship hero (round 16-17, N4) — same source and
   * shape as the Codex landing's ship stage: `HangarService.recentShips()`
   * (top 3, persisted, falls back to the first 3 owned hulls). `HangarShip`
   * carries its class name in the same slug form the route param and
   * `classNameSlug` already use, so a pick needs no extra lookup.
   */
  readonly shipPickerItems = computed<HangarPickerItem[]>(() => {
    const current = this.detail()?.classNameSlug ?? null;
    return this.hangar.recentShips().map((s) => ({
      id: s.shipClassName,
      label: s.customName ?? humanizeClassName(s.shipClassName),
      active: s.shipClassName === current,
    }));
  });

  /** HangarPicker `pick` (N4/M6): switch to the picked hull and record it as recently chosen. */
  onShipPickerPick(classNameSlug: string): void {
    this.hangar.markShipPicked(classNameSlug);
    // Stay in the view the user is in (wave 5 A1.2): a pick from the
    // classic stage lands on the next hull's classic stage.
    void this.router.navigate(['/codex', 'ship', classNameSlug], {
      queryParams: this.holoView() ? {} : { view: 'classic' },
    });
  }

  /** HangarPicker `open` — neither the classic hero nor the Holotable dock has
   * an overlay yet (same gap as the Codex landing, M3/M4 out of this scope);
   * both open the hangar page. */
  onHangarPickerOpen(): void {
    void this.router.navigateByUrl('/hq/hangar');
  }

  private readonly dimensions = computed<Dimensions | null>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return null;
    const dim = (d.payload as ShipPayload | undefined)?.dimensions ?? null;
    if (!dim || (!dim.length && !dim.width && !dim.height)) return null;
    return dim;
  });

  /** Compact hero facts — kind-aware, only meaningful values (buildHeroFacts). */
  readonly facts = computed<Fact[]>(() => {
    const d = this.detail();
    if (!d) return [];
    return buildHeroFacts(
      {
        detail: d,
        dimensions: d.kind === 'ship' ? this.dimensions() : null,
        techStats: d.kind === 'ship' ? this.techStats() : null,
        ammoRange: d.kind === 'ammunition' ? ammoRangeOf(d) : null,
      },
      this.translate,
    );
  });

  /** TranslateService.instant as a plain function for the fact builders. */
  private readonly translate: Translate = (key, params) => this.t.instant(key, params);

  readonly componentStats = computed<StatRow[]>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'component') return [];
    // The item stage shows the shield's resistance table (sc-codex-extra-stats); its keys leave this grid there.
    // The classic view keeps the grid as it was.
    const stats = (d.payload as ComponentPayload | undefined)?.stats;
    return curateComponentStats(this.itemStage() ? withoutExtraStatKeys(stats) : stats, { resource: true, improved: true });
  });

  readonly weaponParams = computed<StatRow[]>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'weapon') return [];
    const params = (d.payload as WeaponPayload | undefined)?.weaponParams;
    // Item stage: the `mining.*` numbers move into the mining laser block; ballistics still read the full set.
    const grid = this.itemStage() ? withoutMiningKeys(params) : params;
    return [...meaningfulRows(grid, { improved: true }), ...weaponBallisticRows(params, this.weaponAmmo())];
  });

  // Personal FPS armor / undersuit pieces carry an SCItem*Params stat block in
  // the same heterogeneous shape as components — reuse the exact same curation.
  readonly armorStats = computed<StatRow[]>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'item') return [];
    // Item stage: resistances and carry capacity live in their own block (sc-codex-extra-stats).
    const stats = (d.payload as ItemPayload | undefined)?.stats;
    return curateComponentStats(this.itemStage() ? withoutExtraStatKeys(stats) : stats, { improved: true });
  });

  // Decision stats grouped by what the thing is FOR (Slice 3) — not a flat
  // dump. `toDisplayStatGroups` (AUD-060) hides engine internals that slip
  // past codex-format.ts's own noise filter and attaches an i18n key for
  // every stat label the dictionary knows, leaving the rest on the existing
  // humanized fallback.
  readonly componentStatGroups = computed<DisplayStatGroup[]>(() =>
    toDisplayStatGroups(groupStatRows(this.componentStats())),
  );
  readonly weaponParamGroups = computed<DisplayStatGroup[]>(() =>
    toDisplayStatGroups(groupStatRows(this.weaponParams())),
  );
  readonly armorStatGroups = computed<DisplayStatGroup[]>(() =>
    toDisplayStatGroups(groupStatRows(this.armorStats())),
  );

  /** Group headers only help once the stats span ≥2 buckets. */
  showStatGroupHeaders(groups: DisplayStatGroup[]): boolean {
    return groups.length > 1 || (groups.length === 1 && groups[0].purpose !== 'general');
  }

  // Full spec sheet (Manifest graft): every meaningful payload value, readable.
  readonly showSpec = signal(false);
  readonly specSections = computed<SpecSection[]>(() => {
    const d = this.detail();
    return d ? flattenSpec(d.payload) : [];
  });
  toggleSpec(): void {
    this.showSpec.update((v) => !v);
  }

  // Swap picker (Rung 2): the hardpoint currently being explored, or null.
  readonly swapTarget = signal<SwapTarget | null>(null);

  /**
   * Open the "what else fits here" table for a clicked module. A sub-slot click
   * targets the CHILD (the gun inside the gimbal), because that is the thing a
   * pilot swaps — the mount itself stays put.
   */
  /** Press / focus on a slot card: the picker builds that slot's list before the click opens it. */
  prepareSwapPicker(ev: LayoutTarget): void {
    this.shipPrefetch.yieldToForeground();
    const t = this.swapTargetFor(ev);
    if (t) this.swapPicker()?.prepare(t);
  }

  openSwapPicker(ev: LayoutTarget): void {
    this.shipPrefetch.yieldToForeground();
    const t = this.swapTargetFor(ev);
    if (t) this.swapTarget.set(t);
  }

  private swapTargetFor(ev: LayoutTarget): SwapTarget | null {
    const src = ev.child ?? ev.slot;
    const port = ev.child ? ev.child.port : ev.slot.port;
    if (!src.className) {
      // An UNFITTED bay/seat is still a choice, as long as we know what fits
      // in it (1add86a4, Falle 3). A sub-slot reads its OWN raw types now
      // (carriedSlots.rawTypes); a top-level bay borrows from a sibling.
      const fit = ev.child
        ? ev.child.rawTypes.length > 0
          ? { types: ev.child.rawTypes, size: ev.child.size, inferred: false }
          : null
        : this.emptyFits().get(ev.slot.rawPort ?? '');
      if (!fit) return null;
      return {
        port,
        count: ev.count,
        className: null,
        kind: null,
        name: null,
        size: fit.size,
        factoryClassName: ev.rawPorts && ev.rawPorts.length > 0 ? this.draftStore.stockValueForPath(ev.rawPorts[0]) : null,
        attachTypes: fit.types,
        fitInferred: fit.inferred,
        rawPorts: ev.rawPorts,
        rawTypes: fit.types,
      };
    }
    return {
      port,
      count: ev.count,
      className: src.className,
      kind: src.kind,
      name: src.name,
      size: src.size,
      factoryClassName: ev.rawPorts && ev.rawPorts.length > 0 ? this.draftStore.stockValueForPath(ev.rawPorts[0]) : null,
      rawPorts: ev.rawPorts,
      rawTypes: ev.child ? ev.child.rawTypes : (this.detail()?.ports.find((p) => p.portName === ev.slot.rawPort)?.types ?? []),
    };
  }

  // ── loadout draft write path (PR B) ─────────────────────────────────────────

  /**
   * The top-level ports a draft entry can be saved against (R2): every `codex_item_ports.port_name`
   * plus every top-level port of the ship's stock loadout. The item-ports table lists only part of a
   * ship's ports (a Gladius: weapons, racks, controllers — no power plant, cooler, shield, radar or
   * quantum drive), but a stored config entry is a plain `portName` that `applyStoredLoadout` puts back
   * through the same stock loadout, so those components are storable too. Nested paths
   * (`mount.gun`) stay draft-only.
   */
  private readonly joinablePorts = computed<ReadonlySet<string>>(() => {
    const d = this.detail();
    const out = new Set((d?.ports ?? []).map((p) => p.portName).filter((p): p is string => !!p));
    for (const l of this.loadoutAll()) if (l.port) out.add(l.port);
    return out;
  });

  readonly draftChangedCount = this.draftStore.draftChangedCount;
  /**
   * D3: on the Holotisch, the reader's own exemplar (`?v=`, not Werk, not a shared read-only link, not a config that
   * still follows its owner) saves every swap by itself. The classic view keeps its explicit save.
   */
  private readonly autosaveSwitch = effect(() => {
    const on =
      this.holoStageOn() && this.personalMode() && !this.draftReadOnly() && !(this.activeHangarConfig()?.followsOwner ?? false);
    untracked(() => this.draftStore.setAutosave(on));
  });
  readonly saveableEntries = this.draftStore.saveableEntries;
  /** A shared link is on the Holotable read-only (#646). */
  readonly draftReadOnly = this.draftStore.readOnly;
  readonly draftSavedPaths = this.draftStore.savedPaths;

  /** "Übernehmen" / "Slot leeren" from the picker — drafts every covered path; the picker closes itself through its reverse motion and then emits `closed`. */
  onSwapPicked(pick: SwapPick): void {
    this.draftStore.applySwap(pick);
  }

  /** Revert the row's own draft entries (the ↺ button). */
  onRevertPaths(paths: string[]): void {
    this.draftStore.onRevertPaths(paths);
  }

  isDraftClassPending(className: string | null): boolean {
    return this.draftStore.isDraftClassPending(className);
  }

  /** Write the draft into the ship's active hangar config (CodexLoadoutDraftStore). */
  saveLoadoutDraft(): Promise<HangarShipConfig | null> {
    return this.draftStore.saveLoadoutDraft().then((saved) => {
      if (saved) void this.stars.earn('cx-loadout');
      return saved;
    });
  }

  /** "Save & share" (#645): saves the draft first when there is anything to
   * save; resolves the config the link must be minted for — null when the
   * save failed or the fork question was declined (the save bar says why). */
  readonly saveDraftForShare = async (): Promise<HangarShipConfig | null> => {
    // Codex mode never saves: sharing first takes the draft into HQ as a variant.
    if (!this.personalMode()) return this.adoptAndOpen();
    if (this.draftStore.saveableCount() === 0) return this.activeHangarConfig();
    return this.draftStore.saveLoadoutDraft();
  };

  /** The share popover of a ship page, opened by the ONE corner share FAB (C9 + #645). */
  readonly sharePopoverOpen = signal(false);
  /** The FAB that opened it: focus goes back there. */
  readonly shareTrigger = signal<HTMLElement | null>(null);
  toggleSharePopover(trigger: HTMLElement | null): void {
    this.shareTrigger.set(trigger);
    this.sharePopoverOpen.update((v) => !v);
  }
  closeSharePopover(): void {
    this.sharePopoverOpen.set(false);
  }

  /** `codex.detail.actionCopyLink` (MASTER §2 / concept #t1): share the current
   *  URL and flash a small toast. Best-effort — clipboard access can be denied
   *  by the browser, in which case we simply skip the toast. */
  async copyShareLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(location.href);
    } catch {
      return;
    }
    this.linkCopied.set(true);
    if (this.linkCopiedTimer) clearTimeout(this.linkCopiedTimer);
    this.linkCopiedTimer = setTimeout(() => this.linkCopied.set(false), 2000);
  }

  discardLoadoutDraft(): void {
    this.draftStore.discardLoadoutDraft();
  }

  /**
   * #345: the Loadout heading's reset icon. One change is undone as easily as
   * it was made, so it goes straight away; several changes are real work and
   * ask first.
   */
  async resetWholeLoadout(): Promise<void> {
    const n = this.draftChangedCount();
    if (n === 0 || this.draftReadOnly()) return;
    if (n > 1) {
      const ok = await this.confirmDialog.confirm({
        titleKey: 'codex.loadout.resetAllTitle',
        messageKey: 'codex.loadout.resetAllBody',
        params: { n },
        confirmKey: 'codex.loadout.resetAllConfirm',
        tone: 'danger',
      });
      if (!ok) return;
    }
    this.draftStore.revertToFactory();
  }

  /** #322: a named loadout from this browser goes back on the table as the draft. */
  recallSavedLoadout(entry: SavedLoadout): void {
    this.draftStore.applySavedDraft(entry.entries, entry.buildId);
  }

  // ── hardpoint positions on the hull (#137 part 3) ───────────────────────────
  // The coordinates come out of the ship's .cga mesh via the desktop uploader,
  // so an already-ingested catalog carries none of this and every computed below
  // resolves to empty — the loadout list then renders exactly as before.
  private readonly hardpointTransforms = computed<Map<string, HardpointTransform>>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return new Map();
    return readHardpointTransforms(
      (d.payload as { hardpointTransforms?: unknown } | undefined)?.hardpointTransforms,
    );
  });

  /** The raw, validated frame from the payload (null when absent/degenerate). */
  private readonly rawHardpointFrame = computed<HardpointFrame | null>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return null;
    return readHardpointFrame(
      (d.payload as { hardpointFrame?: unknown } | undefined)?.hardpointFrame,
    );
  });

  /**
   * One marker per hardpoint the loadout list actually shows a row for, in row
   * order. Mesh helpers no port references are deliberately NOT plotted: a dot
   * without a row is a riddle, not information. `codex_item_ports` rows are
   * included too — they carry their own coordinates since migration
   * 20260726220000 and are the ship's structural ports.
   */
  readonly hardpointMarkers = computed<HardpointMarker[]>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return [];
    const transforms = this.hardpointTransforms();
    const frame = this.rawHardpointFrame();
    if (transforms.size === 0 || !frame) return [];
    const inputs: HardpointMarkerInput[] = [];
    const seen = new Set<string>();
    const add = (rawPort: string | null | undefined, itemName: string | null) => {
      if (!rawPort || seen.has(rawPort)) return;
      const hit = transforms.get(rawPort);
      if (!hit) return;
      seen.add(rawPort);
      inputs.push({
        port: rawPort,
        label: this.humanizePort(rawPort),
        itemName,
        position: hit.position,
      });
    };
    for (const item of this.loadoutAll()) add(item.port, item.className ? item.name : null);
    for (const port of d.ports) add(port.portName, null);
    return buildHardpointMarkers(inputs, frame);
  });

  /**
   * The frame handed to the map: only once at least one hardpoint resolved. A
   * frame alone would draw an empty hull outline, which reads as a broken
   * feature rather than as "no data yet".
   */
  readonly hardpointFrame = computed<HardpointFrame | null>(() =>
    this.hardpointMarkers().length > 0 ? this.rawHardpointFrame() : null,
  );

  /**
   * Every port the loadout list shows a row for, in row order (#256).
   *
   * Unlike `hardpointMarkers` this does NOT require the extract to carry
   * coordinates — the 3D viewer resolves these names against the model's own
   * locator nodes, which is a second, independent way to answer "where is it".
   * A ship whose glb has no matching locator simply gets no marker.
   */
  readonly hardpointPortRefs = computed<HardpointPortRef[]>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return [];
    const refs: HardpointPortRef[] = [];
    const seen = new Set<string>();
    const add = (rawPort: string | null | undefined, itemName: string | null) => {
      if (!rawPort || seen.has(rawPort)) return;
      seen.add(rawPort);
      refs.push({ port: rawPort, label: this.humanizePort(rawPort), itemName });
    };
    for (const item of this.loadoutAll()) add(item.port, item.className ? item.name : null);
    for (const port of d.ports) add(port.portName, null);
    return refs;
  });

  /** Ports the 3D model could locate — reported back by the skin viewer. */
  readonly glbLocatablePorts = signal<string[]>([]);

  /**
   * Raw port names SOME hardpoint view can locate — drives the row affordance.
   *
   * The union of the two independent sources: the extract's coordinates (2D
   * hull map) and the glb's locator nodes (3D viewer). A row is offered as
   * locatable when at least one of them can actually show it.
   */
  readonly locatablePorts = computed<string[]>(() => {
    const ports = new Set(this.hardpointMarkers().map((m) => m.port));
    for (const port of this.glbLocatablePorts()) ports.add(port);
    return [...ports];
  });

  /** Whether the modules card renders (it hosts the hull map when it does). */
  readonly hasLoadoutSection = computed(() => this.moduleSections().length > 0);

  /**
   * The hardpoint(s) currently highlighted, hovered from either side (a loadout
   * row or a marker). One signal for both directions keeps them in sync.
   */
  readonly activePorts = signal<readonly string[]>([]);
  private activePortsLeave: ReturnType<typeof setTimeout> | undefined;
  /**
   * A leave waits a moment: moving from one row or hotspot to the next crosses
   * a gap, and the highlight must not drop out in between. Every hover source
   * passes through here, so they all behave alike.
   */
  setActivePorts(ports: string[] | null): void {
    clearTimeout(this.activePortsLeave);
    if (ports?.length) {
      this.activePorts.set(ports);
      return;
    }
    if (this.activePorts().length === 0) return;
    this.activePortsLeave = setTimeout(() => this.activePorts.set([]), 120);
  }

  // ── ship modules, ordered by what a pilot can configure (461288f9) ──────────
  // The three headline panels, the hull block and the module list all read the
  // SAME resolved occupants, so they can never contradict each other.

  /** The resolved occupant of one hardpoint (null payload = stock-empty port). */
  private readonly resolvedLoadout = computed(() => {
    const payloads = this.loadoutPayloads();
    const ammo = this.ammoPayloads();
    return this.loadoutAll().map((l) => {
      const hit = l.className ? payloads.get(l.className) : undefined;
      const payload = hit?.payload ?? null;
      const occupant = {
        entityKind: (payload as { entityKind?: string } | null)?.entityKind ?? l.kind,
        componentKind: (payload as { kind?: string } | null)?.kind ?? null,
        subType: (payload as { subType?: string } | null)?.subType ?? null,
        attachType: (payload as { attachType?: string } | null)?.attachType ?? null,
      };
      return {
        item: l,
        kind: hit?.kind ?? l.kind,
        payload,
        occupant,
        ammoPayload: l.className ? ammo.get(ammoClassNameFor(l.className, payload) ?? '') : undefined,
        section: classifyShipModule(l.port, occupant) as ShipModuleSection,
      };
    });
  });

  /**
   * What an OCCUPIED hardpoint proves its bay accepts, indexed by section + port
   * family (`hardpoint_shield_generator_01/02/03` share a family, see
   * `shipPortFamily`). This is how an unfitted bay still gets a "what fits
   * here" list: the Nomad's empty `hardpoint_shield_generator_01` borrows the
   * `Shield` / size-1 fit its two fitted twins carry (admin request 1add86a4).
   *
   * It is an INFERENCE, not extract data — the picker labels it as such — but
   * it is inferred from this very hull, never from another ship or a guess.
   */
  private readonly portFitIndex = computed<Map<string, PortFit>>(() => {
    const out = new Map<string, PortFit>();
    for (const r of this.resolvedLoadout()) {
      if (!r.item.className) continue;
      const attachType = (r.occupant.attachType ?? '').trim();
      if (!attachType || PLACEHOLDER_ATTACH_TYPE.has(attachType.toLowerCase())) continue;
      const key = `${r.section}|${shipPortFamily(r.item.port)}`;
      if (out.has(key)) continue;
      out.set(key, {
        attachType,
        size: r.item.size ?? (r.payload as { size?: number | null } | null)?.size ?? null,
      });
    }
    return out;
  });

  /**
   * What may go into an unfitted hardpoint. The hardpoint's OWN accepted types
   * win when `codex_item_ports` carries them; otherwise an identical fitted bay
   * on the same hull answers, flagged `inferred` so the picker can say so.
   */
  private emptyFitFor(portName: string | null, section: ShipModuleSection): EmptyFit | null {
    if (!portName) return null;
    const own = this.detail()?.ports.find((p) => p.portName === portName);
    const ownTypes = (own?.types ?? []).filter(Boolean);
    if (own && ownTypes.length > 0) {
      return {
        types: ownTypes,
        size: own.minSize != null && own.minSize === own.maxSize ? own.minSize : null,
        inferred: false,
      };
    }
    const hit = this.portFitIndex().get(`${section}|${shipPortFamily(portName)}`);
    return hit ? { types: [hit.attachType], size: hit.size, inferred: true } : null;
  }

  /** Every unfitted configurable hardpoint we can offer a candidate list for. */
  private readonly emptyFits = computed<Map<string, EmptyFit>>(() => {
    const out = new Map<string, EmptyFit>();
    for (const r of this.resolvedLoadout()) {
      if (r.item.className || !isConfigurableSection(r.section) || !r.item.port) continue;
      const fit = this.emptyFitFor(r.item.port, r.section);
      if (fit) out.set(r.item.port, fit);
    }
    return out;
  });

  /** A shield bay the game never shows the pilot (4263fed1), see `isPassiveShieldPort`. */
  private passiveByPort(section: ShipModuleSection, portName: string | null): boolean {
    return isPassiveShieldPort(this.detail()?.ports, section, portName);
  }

  /** Aggregation input for the Damage / Defence / Power panels. */
  private readonly summaryOccupants = computed<SummaryOccupant[]>(() =>
    this.resolvedLoadout().flatMap((r) => [
      {
        section: r.section,
        kind: r.kind,
        payload: r.payload,
        ammoPayload: r.ammoPayload,
        count: 1,
        passive: this.passiveByPort(r.section, r.item.port),
      },
      ...this.carriedOccupants(r.section, r.item.carried, r.item.nested),
    ]),
  );

  /**
   * The SAME occupants as `summaryOccupants`, but overlaid with the current
   * loadout DRAFT (PR C) — swapped ports show the candidate's payload, an
   * emptied port drops out, and a still-hydrating swap contributes nothing
   * rather than a stale number. Grouping/order is irrelevant here (this only
   * feeds aggregate stats), so a swapped mount's own sub-slots are skipped —
   * the draft write path does not track them separately at this stage.
   */
  readonly draftSummaryOccupants = computed<SummaryOccupant[]>(() => this.occupantsForDraft(this.draft()));

  /** The saved configuration's occupants (Holotisch columns: the tick on each bar); null = none on the table. */
  readonly savedSummaryOccupants = computed<SummaryOccupant[] | null>(() => {
    const saved = this.draftStore.savedDraft();
    if (!saved || this.kind() !== 'ship') return null;
    return this.occupantsForDraft(saved);
  });

  /** The saved configuration's KPI sheet, same maths as the draft's. */
  readonly savedKpiSheet = computed<KpiSheet | null>(() => {
    const occ = this.savedSummaryOccupants();
    return occ ? defaultKpiSheet(occ, this.kpiShipInput(), this.build()?.schemaVersion) : null;
  });

  /** The factory loadout under the dock's own default deal (auto, no pins, SCM):
   * what a fresh page shows, so opening a ship never shows a delta the pilot
   * did not cause (shield regen -123 on the Nomad). */
  private readonly factoryPowered = computed(() =>
    defaultPoweredOccupants(this.summaryOccupants(), this.kpiShipInput(), this.build()?.schemaVersion),
  );

  /** The factory loadout's panels: the baseline of the Holotisch columns' "Alle Werte". */
  readonly factoryOffensivePanel = computed(() => (this.kind() === 'ship' ? buildOffensivePanel(this.factoryPowered()) : null));
  readonly factoryDefensivePanel = computed(() => {
    if (this.kind() !== 'ship') return null;
    const hull = (this.detail()?.payload as ShipPayload | undefined)?.hull;
    return buildDefensivePanel(this.factoryPowered(), this.armorPayload(), hull?.hp ?? null);
  });
  /** Public alias of the stock occupants for the stage. */
  readonly factorySummaryOccupants = computed(() => this.summaryOccupants());

  private occupantsForDraft(draft: ReadonlyMap<string, string | null>): SummaryOccupant[] {
    return this.resolvedLoadout().flatMap((r) => {
      const configurable = isConfigurableSection(r.section);
      const draftEntry = configurable ? draft.get(r.item.port) : undefined;
      const item = { kind: r.kind, payload: r.payload, ammoPayload: r.ammoPayload };
      const overlay = this.draftOverlayFor(r.item.port, draftEntry, item);
      const pending = overlay.state === 'pending';
      const out: SummaryOccupant[] = [
        {
          section: r.section,
          kind: overlay.item.kind,
          payload: pending ? null : overlay.item.payload,
          ammoPayload: pending ? undefined : overlay.item.ammoPayload,
          count: 1,
          passive: this.passiveByPort(r.section, r.item.port),
          slotKey: r.item.port,
        },
      ];
      out.push(...this.carriedDraftOccupants(r.section, r.item, draftEntry, r.item.nested ?? [], configurable, draft));
      return out;
    });
  }

  /** What this hull can even attempt — drives the mission bar's disabled chips. */
  readonly shipCapabilities = computed(() => {
    const d = this.detail();
    const ports: CapabilityPort[] = (d?.ports ?? []).map((p) => ({ portName: p.portName, types: p.types }));
    // A modular hull follows the module it carries: the draft's classes count, not only the stock ones.
    const draft = this.draft();
    const fitted = [
      ...this.loadoutAll().map((l) => (draft.has(l.port) ? draft.get(l.port) : l.className)),
      ...[...draft.entries()].filter(([path]) => path.includes('.')).map(([, v]) => v),
    ];
    const detected = detectShipCapabilities(ports, fitted);
    return resolveShipCapabilities(detected, d?.payload, this.draftSummaryOccupants().map((o) => o.payload));
  });

  /** The ship's own ARMR_ item payload, resolved from the STOCK loadout. */
  private readonly armorPayload = computed(() => findArmorPayload(this.summaryOccupants()));

  private readonly kpiShipInput = computed<KpiShipInput | null>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return null;
    // Hull HP, armour, cargo and the ship stats too — the same shaping the
    // cohort sheets use (`rankTargetShipInput`), so this ship's own sheet is
    // comparable with the cohort's.
    return rankTargetShipInput(d.payload as ShipPayload);
  });

  /** Public since Wave 2.5: the patch-Δ trigger's `activeKpiSheet` input is
   * this EXACT stock sheet, never the viewer's unsaved draft (patch-share
   * handoff §A: "compares two PATCHES, not the draft against a patch"). */
  readonly stockKpiSheet = computed(() => computeKpiSheet(this.factoryPowered(), this.kpiShipInput()));

  /** Shield bays the game runs as RESERVE (beyond the two active generators,
   * `withReserveShields`) in the STOCK loadout: part of a row's grouping key. */
  private readonly reserveShieldPorts = computed(() => {
    const shields = this.resolvedLoadout()
      .filter((r) => r.section === 'shields' && !!r.item.className)
      .map((r) => ({
        port: r.item.port,
        occ: {
          section: r.section,
          kind: r.kind,
          payload: r.payload,
          ammoPayload: r.ammoPayload,
          count: 1,
          passive: this.passiveByPort(r.section, r.item.port),
        } as SummaryOccupant,
      }));
    const marked = withReserveShields(shields.map((s) => s.occ));
    return new Set(shields.filter((_, i) => marked[i]?.passive === true).map((s) => s.port));
  });

  /** The same for the DRAFT loadout: what a card's tag and the section's
   * "2 aktiv · 1 passiv" count say, so they follow a swapped generator. */
  private readonly draftReserveShieldPorts = computed(
    () =>
      new Set(
        withReserveShields(this.draftSummaryOccupants().filter((o) => o.section === 'shields'))
          .filter((o) => o.passive === true && !!o.slotKey)
          .map((o) => o.slotKey!),
      ),
  );
  private readonly currentKpiSheet = computed(() =>
    computeKpiSheet(this.poweredOccupants(), this.kpiShipInput()),
  );

  /** The draft loadout as the energy dock's pips leave it (codex-power-effects):
   * shield generators below their floor drop out, regen follows the power band,
   * energy guns carry the capacitor their pips fund. Every analysis surface reads
   * this list, so one pip change reaches the KPI band, the Offensive/Defensive
   * panels and the Schiff facts alike. The dock itself keeps reading the raw
   * draft — it is what decides the allocation. */
  readonly poweredOccupants = computed(() =>
    applyPowerToOccupants(this.craftedOccupants(), this.powerSheet()),
  );

  // ── crafting quality (codex-crafting) ─────────────────────────────────────
  private readonly craftStore = inject(CraftQualityStore);
  /** output class → blueprint class, for every ship blueprint of the build. */
  readonly craftable = signal<ReadonlyMap<string, string>>(new Map());
  /** parsed recipes by blueprint class (null = loaded, no recipe). */
  private readonly craftRecipes = signal<ReadonlyMap<string, CraftRecipe | null>>(new Map());
  private readonly craftRecipeFailed = signal<ReadonlySet<string>>(new Set());
  readonly craftQualities = this.craftStore.qualities;
  /** The stored, linked or stock loadout of the open ship is on the table. */
  private readonly craftSettled = signal(false);
  /** The card whose quality dialog is open. */
  readonly craftTarget = signal<{ slotKeys: string[]; className: string; name: string } | null>(null);

  /** The draft loadout with the pilot's crafting qualities applied. */
  readonly craftedOccupants = computed(() => {
    const occ = this.draftSummaryOccupants();
    const q = this.craftQualities();
    // Crafting is a classic-view feature: the Holotable reads stock parts.
    if (q.size === 0 || this.holoView()) return occ;
    const craftable = this.craftable();
    const recipes = this.craftRecipes();
    return occ.map((o) => {
      const cls = (o.payload as { className?: string } | null)?.className;
      const qualities = o.slotKey ? q.get(craftKey(o.slotKey, cls)) : undefined;
      const bp = cls ? craftable.get(cls) : undefined;
      const recipe = bp ? recipes.get(bp) : undefined;
      return qualities && recipe ? applyCraftMultipliers(o, craftMultipliers(recipe, qualities)) : o;
    });
  });

  readonly craftDialog = computed<CraftDialogEntry | null>(() => {
    const t = this.craftTarget();
    if (!t) return null;
    const bp = this.craftable().get(t.className);
    return {
      slotKeys: t.slotKeys,
      name: t.name,
      recipe: bp ? this.craftRecipes().get(bp) ?? null : null,
      qualities: this.craftQualities().get(t.slotKeys[0]) ?? null,
      loadFailed: !!bp && this.craftRecipeFailed().has(bp),
    };
  });

  openCraft(t: { slotKeys: string[]; className: string; name: string }): void {
    this.craftTarget.set(t);
    const bp = this.craftable().get(t.className);
    if (bp) this.loadCraftRecipe(bp);
  }

  applyCraft(qualities: number[]): void {
    const t = this.craftTarget();
    if (!t) return;
    for (const k of t.slotKeys) this.craftStore.set(k, qualities);
    this.craftTarget.set(null);
  }

  resetCraft(): void {
    const t = this.craftTarget();
    if (!t) return;
    for (const k of t.slotKeys) this.craftStore.set(k, null);
    this.craftTarget.set(null);
  }

  private loadCraftRecipe(bp: string): void {
    if (this.craftRecipes().has(bp)) return;
    Promise.resolve()
      .then(() => this.svc.blueprintPayload(bp))
      .then((payload) => {
        const next = new Map(this.craftRecipes());
        next.set(bp, parseCraftRecipe(payload));
        this.craftRecipes.set(next);
      })
      .catch((err) => {
        logWarn('codex-detail', 'blueprint recipe failed to load', err);
        this.craftRecipeFailed.set(new Set([...this.craftRecipeFailed(), bp]));
      });
  }

  /** The loadout cards' view of the same allocation: the powered payload per
   * top-level hardpoint (a shield bay with one generator below its floor shows
   * that one at 0), and per class for carried items (the guns in a gimbal all
   * share the weapon pips). Empty while the dock has not run. */
  private readonly cardPower = computed(() => {
    const queues = poweredPayloadQueues(this.craftedOccupants(), this.powerSheet());
    const byPort = new Map<string, { payload: unknown; ammoPayload?: unknown }>();
    const byClass = new Map<string, { payload: unknown; ammoPayload?: unknown }>();
    if (queues.size === 0) return { byPort, byClass };
    const taken = new Map<string, number>();
    const draft = this.draft();
    for (const r of this.resolvedLoadout()) {
      // A draft value is the swapped-in class name (null = emptied).
      const entry = draft.get(r.item.port);
      const cls = entry === undefined ? r.item.className : entry;
      if (!cls) continue;
      const q = queues.get(cls);
      if (!q || q.length === 0) continue;
      const k = taken.get(cls) ?? 0;
      byPort.set(r.item.port, q[Math.min(k, q.length - 1)]);
      taken.set(cls, k + 1);
    }
    for (const [cls, q] of queues) if (q.length > 0) byClass.set(cls, q[0]);
    return { byPort, byClass };
  });

  /** `item` with the payload the current pips leave it (cards only). */
  private poweredCardItem<T extends { payload: unknown; ammoPayload?: unknown }>(item: T, port: string | null, className: string | null): T {
    const power = this.cardPower();
    const hit = (port !== null ? power.byPort.get(port) : undefined) ?? (className ? power.byClass.get(className) : undefined);
    return hit === undefined ? item : { ...item, payload: hit.payload, ammoPayload: hit.ammoPayload ?? item.ammoPayload };
  }

  /** The energy dock's current allocation state — null until the dock has run
   * once (or on ships too old to compute one, R3/MASTER §8a). */
  readonly powerSheet = signal<PowerSheet | null>(null);

  /** The ship's IR / EM / cross-section under the dock's current allocation —
   * what a countermeasure has to outshine (#242). Cross-section falls back to
   * the hull value while the dock has not run yet. */
  readonly shipSignature = computed<ShipSignature>(() => {
    const facts = this.powerSheet()?.facts ?? [];
    const fact = (key: string): number | null => facts.find((f) => f.key === key)?.value ?? null;
    const sheet = this.powerSheet();
    const armorFactor = sheet ? (sheet.armorSignal ?? null) : armorSignalMultipliers(this.armorPayload());
    const hullCs = this.crossSectionMax();
    return {
      ir: fact('ir'),
      em: fact('em'),
      crossSection:
        fact('crossSection') ?? (hullCs != null ? Math.round(hullCs * (armorFactor?.crossSection ?? 1)) : null),
      armorFactor,
    };
  });

  /** The six KPI-band cells for the active mission, stock vs. current draft,
   * with the dock's live effects applied (MASTER §4/§12). */
  readonly kpiCells = computed<KpiStripCell[]>(() => {
    if (this.kind() !== 'ship') return [];
    return buildKpiStrip(this.activeMission(), this.stockKpiSheet(), this.currentKpiSheet(), this.powerSheet());
  });

  /** Every sheet key as a strip cell (Holotable perspectives + strip): the
   * same stock-vs-draft delta and dock effects as the six-cell band, so a
   * tile never shows a number the band would not. */
  readonly allKpiCells = computed<KpiStripCell[]>(() => {
    if (this.kind() !== 'ship') return [];
    return buildKpiStripForKeys(ALL_KPI_KEYS, this.stockKpiSheet(), this.currentKpiSheet(), this.powerSheet());
  });

  // ── Einordnung (MASTER §3) ───────────────────────────────────────────────
  readonly rankProfile = signal<RankProfileId>('combat');
  // The comparison group the user picked last (Alle / Karriere / Rolle) is
  // remembered across ships and visits; "Alle Schiffe" is the default. A ship
  // that lacks the remembered group shows "Alle" for itself without
  // overwriting the choice (`RankResult.scope` vs. this signal).
  // Signed in, the account's copy (profiles.ui_prefs) wins once it has loaded,
  // so the choice follows the user to another browser.
  /** The stored/picked group; null = never chosen. */
  readonly rankScopeChosen = signal<RankScope | null>(readRankScopePref(null));
  private readonly codexPrefs = inject(CodexPrefsService);
  private readonly itemArt = inject(ItemArtPrefsService);
  /** The Holotable's default group: the narrowest one this ship belongs to. */
  private readonly holoNarrowestScope = computed<RankScope>(() => {
    const target = this.rankShipInput();
    const cohort = this.rankCohort();
    return target && cohort ? narrowestRankScope(target, cohort, { careerByClass: true, foldVariants: true }) : 'role';
  });
  /**
   * Classic card: the account-wide choice, Alle when never chosen (untouched).
   * Holotable (concept r1-default): the group clicked for THIS ship within the
   * last 12 hours, else the narrowest group — another ship never inherits it.
   */
  readonly rankScope = computed<RankScope>(() =>
    this.holoView()
      ? (this.codexPrefs.shipRankScope(this.shipClassName()) ?? this.holoNarrowestScope())
      : (this.rankScopeChosen() ?? 'all'),
  );
  private readonly accountPrefs = inject(AccountPrefsService);
  private readonly rankScopeFromAccount = effect(() => {
    const fromAccount = parseRankScopePref(this.accountPrefs.prefs()?.[RANK_SCOPE_ACCOUNT_KEY]);
    if (fromAccount && fromAccount !== untracked(this.rankScopeChosen)) {
      this.rankScopeChosen.set(fromAccount);
      writeRankScopePref(fromAccount);
    }
  });

  setRankScope(scope: RankScope): void {
    if (this.holoView()) {
      this.codexPrefs.setShipRankScope(this.shipClassName(), scope);
      return;
    }
    this.rankScopeChosen.set(scope);
    writeRankScopePref(scope);
    this.accountPrefs.set(RANK_SCOPE_ACCOUNT_KEY, scope);
  }

  /** The cohort — every buyable ship's stock KPI sheet, fetched once per
   * build (cached in `CodexService.getRankCohort`) and never blocking the
   * page: the card renders its loading skeleton, then its gap state if the
   * fetch failed, and only ever a real percentile once this lands. */
  /** Public since Wave 2.5: the Holotable "Einordnung" top-3 (item 1) ranks
   * candidate ships against this SAME cohort data — never a second fetch. */
  readonly rankCohort = signal<RankShipInput[] | null>(null);
  readonly rankCohortLoading = signal(false);
  /** The cohort read failed (or came back incomplete) — the Holotable offers a retry. */
  readonly rankCohortFailed = signal(false);

  /** The Holotable "Einordnung" retry after a failed cohort read. */
  retryRankCohort(): void {
    if (!this.rankCohortLoading()) void this.loadRankCohort();
  }

  /** Holotable silhouette (Wave 2), current build only, ship kind only. */
  readonly shipSilhouette = signal<HoloSilhouette | null>(null);

  private async loadRankCohort(): Promise<void> {
    this.rankCohortLoading.set(true);
    this.rankCohortFailed.set(false);
    try {
      const cohort = await this.svc.getRankCohort();
      // A degenerate cohort (nothing resolved, or every sheet came back all
      // null — the getEntityPayloads/getAmmoPayloads failure mode this card
      // must never mask) would otherwise render a percentile against zero
      // real occupants. Keep the honest gap state instead.
      const hasRealSheet = cohort.some((ship) =>
        Object.values(ship.sheet).some((v) => v !== null && v !== undefined),
      );
      this.rankCohort.set(cohort.length > 0 && hasRealSheet ? cohort : null);
    } catch (error) {
      logWarn('codex', 'rank cohort failed', error);
      this.rankCohort.set(null); // honest gap state — never a fake cohort of one.
      this.rankCohortFailed.set(true);
    } finally {
      this.rankCohortLoading.set(false);
    }
  }

  private readonly rankShipInput = computed<RankShipInput | null>(() => {
    if (this.kind() !== 'ship') return null;
    const className = this.shipClassName();
    if (!className) return null;
    const career = resolveCareerLabel((this.detail()?.payload as ShipPayload | undefined)?.career ?? null);
    const roleRaw = this.detail()?.row?.['role'];
    const role = typeof roleRaw === 'string' && roleRaw.trim() ? roleRaw.trim() : null;
    return { className, sizeClass: null, career, role, sheet: this.rankKpiSheet() };
  });

  /**
   * The target's sheet for the ranking: built from the SAME ship input as the
   * cohort sheets (hull, armor, cargo included) — `kpiShipInput` now carries
   * them too, so the strip's sheet and this one agree.
   */
  private readonly rankKpiSheet = computed(() => {
    const payload = this.kind() === 'ship' ? (this.detail()?.payload as ShipPayload | undefined) : undefined;
    const occ = this.draftSummaryOccupants();
    return withPowerSignature(
      computeKpiSheet(this.poweredOccupants(), rankTargetShipInput(payload)),
      occ,
      (payload?.stats ?? null) as Record<string, Record<string, unknown>> | null,
      this.build()?.schemaVersion ?? null,
    );
  });

  /** The class the ship's career maps to (axis list default, strip label). */
  readonly rankShipClass = computed<RankClassId>(() =>
    rankClassOfCareer((this.detail()?.payload as ShipPayload | undefined)?.career ?? null),
  );

  /** The group the Holotable's category heads rank against: the cohort the ranking itself used (its scope may have widened). */
  readonly holoCohort = computed<RankShipInput[] | null>(() => {
    const target = this.rankShipInput();
    const cohort = this.rankCohort();
    if (!target || !cohort) return null;
    return filterCohort(target, cohort, this.rankResult()?.scope ?? this.rankScope(), {
      careerByClass: true,
      foldVariants: true,
    });
  });

  readonly rankResult = computed<RankResult | null>(() => {
    const target = this.rankShipInput();
    const cohort = this.rankCohort();
    if (!target || !cohort) return null;
    // Both views rank the Holotable way (#329): rim at the group's 95th
    // percentile, a "Karriere" group is the class, and the picked group applies
    // even under RANK_MIN_GROUP (the card says "nur N Schiffe", concept
    // r1-small). The classic card shows the same content in its own layout.
    return rankShip(target, cohort, {
      profile: this.rankProfile(),
      scope: this.rankScope(),
      rim: 'p95',
      careerByClass: true,
      foldVariants: true,
    });
  });

  /** The role as the page shows it ("Leichter Jäger") — names the role group. */
  readonly rankRoleName = computed<string | null>(
    () => this.heroChips().find((c) => c.key === 'role')?.text?.trim() || null,
  );
  /** The honest line under the hexagon for an Einsatz without data. */
  readonly rankMissionNote = computed<string | null>(() => rankMissionNoteKey(this.activeMissionId()));

  readonly rankDisabledReasons = computed<Partial<Record<RankProfileId, string | null>>>(() => {
    if (this.kind() !== 'ship') return {};
    const cargo = this.rankKpiSheet().cargo ?? null;
    const career = resolveCareerLabel((this.detail()?.payload as ShipPayload | undefined)?.career ?? null);
    const input = { className: this.shipClassName(), sizeClass: null, career, sheet: { cargo } };
    return {
      combat: rankProfileDisabledReason('combat', input),
      defence: rankProfileDisabledReason('defence' as RankProfileId, input),
      transport: rankProfileDisabledReason('transport', input),
    };
  });

  /** The ship's whole payload (dock needs `.stats` for the resource model). */
  readonly shipPayload = computed<ShipPayload | null>(() => {
    const d = this.detail();
    return d && d.kind === 'ship' ? (d.payload as ShipPayload) : null;
  });

  readonly build = computed(() => this.svc.build());

  readonly currentUserId = computed<string | null>(() => this.auth.user()?.id ?? null);

  /** Max of the three cross-section axes — the dock's single comparable input. */
  readonly crossSectionMax = computed<number | null>(() => {
    const p = this.shipPayload();
    if (!p) return null;
    const axes = crossSectionAxes(p.stats as Record<string, Record<string, unknown>> | undefined);
    const vals = [axes.x, axes.y, axes.z].filter((v): v is number => v != null);
    return vals.length > 0 ? Math.max(...vals) : null;
  });

  /** Hero chip row (MASTER §2): career, cargo (gold/ghost), mass in tonnes —
   * on top of the existing `facts()` (role/crew/dimensions/quantum). */
  /**
   * "AEGIS DYNAMICS · ABFANGJÄGER" — maker and role on one line, exactly how a
   * codex fleet tile captions the same ship. The role is dropped from the chip
   * row in the template so it is not stated twice.
   */
  protected readonly heroEyebrow = computed<string | null>(() => {
    const mfr = this.manufacturerName();
    const role = this.heroChips().find((c) => c.key === 'role')?.text ?? null;
    return [mfr, role].filter(Boolean).join(' · ') || null;
  });

  /** The ship stage's chips (buildHeroChips). */
  readonly heroChips = computed<HeroChip[]>(() =>
    buildHeroChips(
      {
        detail: this.detail(),
        localeMap: this.localeMap(),
        hasCargo: () => this.shipCapabilities().hasCargo,
      },
      this.translate,
    ),
  );

  /** Mount-chain sections (D11): the mount ITSELF (VariPuck gimbal, missile
   * rack, remote-turret base) carries no alpha and exists only to hold what's
   * chained inside it. The concept's fold-peek is a single chip about the
   * WEAPON — "3× S3 CF-337 Panther Repeater", no mount chip anywhere in the
   * peek (part-06.html:314-316) — so a mount whose port resolved a carried
   * child is excluded from these sections here; its child still gets pushed
   * below, in the same section, via `carriedOccupants`. */
  private static readonly MOUNT_CHAIN_SECTIONS: ReadonlySet<ShipModuleSection> = new Set([
    'weapons',
    'remoteTurrets',
    'mannedTurrets',
    'missiles',
  ]);

  /** Occupants grouped by module section (draft-overlaid) for the fold preview
   * inside each `<details>` summary (MASTER §6). Built straight from the
   * resolved loadout (not `draftSummaryOccupants`) so a mount can be dropped
   * from the mount-chain sections without a mount occupant leaking through —
   * see `MOUNT_CHAIN_SECTIONS` above — and identical occupants are folded
   * into one grouped entry (`3× S3 …`, D10) before the fold-peek ever sees
   * them. */
  readonly occupantsBySection = computed<ReadonlyMap<ShipModuleSection, readonly SummaryOccupant[]>>(() => {
    const out = new Map<ShipModuleSection, SummaryOccupant[]>();
    const push = (o: SummaryOccupant) => {
      const hit = out.get(o.section);
      if (hit) hit.push(o);
      else out.set(o.section, [o]);
    };
    for (const r of this.resolvedLoadout()) {
      const configurable = isConfigurableSection(r.section);
      const draftEntry = configurable ? this.draft().get(r.item.port) : undefined;
      const item = { kind: r.kind, payload: r.payload, ammoPayload: r.ammoPayload };
      const overlay = this.draftOverlayFor(r.item.port, draftEntry, item);
      const pending = overlay.state === 'pending';
      const isMount =
        CodexDetailComponent.MOUNT_CHAIN_SECTIONS.has(r.section) && r.item.carried.size > 0;
      if (!isMount) {
        push({
          section: r.section,
          kind: overlay.item.kind,
          payload: pending ? null : overlay.item.payload,
          ammoPayload: pending ? undefined : overlay.item.ammoPayload,
          count: 1,
          passive: this.passiveByPort(r.section, r.item.port) || this.draftReserveShieldPorts().has(r.item.port),
        });
      }
      for (const occ of this.carriedDraftOccupants(r.section, r.item, draftEntry, [], configurable)) push(occ);
    }
    const grouped = new Map<ShipModuleSection, readonly SummaryOccupant[]>();
    for (const [section, occupants] of out) grouped.set(section, groupOccupants(occupants));
    return grouped;
  });

  /**
   * `moduleSections`, split into the two cards the ship page actually
   * renders: the main loadout card (everything a pilot can act on, the
   * countermeasures with their round's values included since schema 6 —
   * feedback #237) and a second, TAIL card below the paint/skin viewer for
   * `structure` (feedback #236, see `TAIL_SHIP_SECTIONS`).
   */
  readonly primaryModuleSections = computed(() =>
    this.moduleSections().filter((s) => !TAIL_SHIP_SECTIONS.has(s.section)),
  );
  readonly tailModuleSections = computed(() =>
    this.moduleSections().filter((s) => TAIL_SHIP_SECTIONS.has(s.section)),
  );

  /**
   * Rendered loadout BLOCKS in a set of sections — fewer than four collapses
   * the Loadout | Analyse split into one column (MASTER §1) and this is the
   * number the column head prints. Slot count is the wrong unit (a hull with
   * 3 blocks and 10 slots must still collapse), and so is the section count
   * now that five sections share the "Antrieb & Systeme" block: the concept
   * counts what a reader counts, which is headings.
   */
  private moduleGroupCount(sections: readonly LayoutSection[]): number {
    return new Set(
      sections.filter((s) => s.slots.length > 0).map((s) => shipModuleGroupOf(s.section)),
    ).size;
  }

  /** Blocks in the main loadout card — drives its "n" badge and the
   *  Loadout | Analyse column split (only the primary card participates). */
  readonly moduleCount = computed(() => this.moduleGroupCount(this.primaryModuleSections()));
  /** Blocks in the tail card's own "n" badge. */
  readonly tailModuleCount = computed(() => this.moduleGroupCount(this.tailModuleSections()));

  readonly offensivePanel = computed(() => {
    if (this.kind() !== 'ship') return null;
    return buildOffensivePanel(this.poweredOccupants());
  });

  readonly defensivePanel = computed(() => {
    if (this.kind() !== 'ship') return null;
    const hull = (this.detail()?.payload as ShipPayload | undefined)?.hull;
    return buildDefensivePanel(this.poweredOccupants(), this.armorPayload(), hull?.hp ?? null);
  });

  /** Sections the active mission folds away — feeds both the loadout layout
   *  and the analysis panels' default collapse state. */
  readonly foldedModuleSections = computed(() => foldedSectionsFor(this.activeMission()));
  readonly moduleSectionOrder = computed(() => this.activeMission().order);
  readonly offensiveStartsCollapsed = computed(() => this.foldedModuleSections().has('weapons'));
  /** The "Alles" lens is about everything, so it opens everything (#240). */
  readonly expandAllModules = computed(() => this.activeMissionId() === 'all');

  /** Decks with their rooms for the 2D deck plan (#797); null off ship pages. */
  readonly shipDecks = computed<ShipDeck[] | null>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return null;
    const decks = (d.payload as ShipPayload | undefined)?.decks;
    return Array.isArray(decks) ? decks : null;
  });
  readonly deckPlanLang = computed(() => this.lang());

  /** The Schiff panel's sheet: IR and current EM are the dock's own live
   * figures, idle / maximum / quantum come from the same model. */
  private readonly shipFactSheet = computed<KpiSheet>(() => {
    const sheet = withPowerSignature(
      this.currentKpiSheet(),
      this.draftSummaryOccupants(),
      (this.shipPayload()?.stats ?? null) as Record<string, Record<string, unknown>> | null,
      this.build()?.schemaVersion ?? null,
    );
    if (!this.powerSheet()) return sheet;
    const { ir, em } = this.shipSignature();
    return { ...sheet, ir, emLoad: em };
  });

  /** Schiff panel — flight/mass/systems/signature/hull, grouped, gaps honoured (buildShipFactGroups). */
  readonly shipFactGroups = computed<ShipFactGroup[]>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return [];
    return buildShipFactGroups(
      {
        detail: d,
        dimensions: this.dimensions(),
        techStats: this.techStats(),
        kpiSheet: this.shipFactSheet(),
        occupants: this.poweredOccupants(),
        decks: shipDeckNames(d.payload as ShipPayload | undefined, this.lang()),
        decksDerived: shipDecksDerived(d.payload as ShipPayload | undefined),
      },
      this.translate,
    );
  });

  /**
   * Sub-slots a mount exposes, read from the mount's OWN `itemPorts`: the gun
   * seat inside a gimbal, the two missile ports of a rack, the twin guns of a
   * remote turret.
   *
   * `carried` is the stock fit the ship's own loadout puts into those sub-ports
   * (uploader change for 1add86a4 — a gun mount names its gun there, which is
   * why the Nomad's repeaters used to be missing everywhere). A sub-port the
   * extract says nothing about keeps the sized placeholder it always had; the
   * mount never masquerades as the weapon either way.
   */
  /**
   * Overlay a top-level port's draft entry onto its STOCK display fields — the
   * caller keeps the STOCK values for grouping (`groupKey`), this is display
   * only. `undefined` draftValue = unchanged, `null` = emptied, a class name =
   * swapped, possibly still hydrating or possibly unresolvable (R6/R9).
   */
  private draftOverlayFor(
    path: string,
    draftValue: string | null | undefined,
    stockItem: { kind: CodexKind | null; payload: unknown; ammoPayload: unknown },
  ): {
    state: 'changed' | 'pending' | 'unresolved' | null;
    className: string | null;
    kind: CodexKind | null;
    name: string | null;
    size: number | null;
    grade: string | null;
    manufacturerCode: string | null;
    item: { kind: CodexKind | null; payload: unknown; ammoPayload: unknown };
  } {
    if (draftValue === undefined) {
      const l = this.loadoutAll().find((x) => x.port === path);
      return {
        state: null,
        className: l?.className ?? null,
        kind: l?.kind ?? null,
        name: l?.name ?? null,
        size: l?.size ?? null,
        grade: l?.grade ?? null,
        manufacturerCode: l?.manufacturerCode ?? null,
        item: stockItem,
      };
    }
    if (draftValue === null) {
      return {
        state: 'changed',
        className: null,
        kind: null,
        name: null,
        size: null,
        grade: null,
        manufacturerCode: null,
        item: { kind: null, payload: null, ammoPayload: undefined },
      };
    }
    if (this.unresolvableDraftPaths().has(path)) {
      return {
        state: 'unresolved',
        className: draftValue,
        kind: null,
        name: humanizeClassName(draftValue),
        size: null,
        grade: null,
        manufacturerCode: null,
        item: { kind: null, payload: null, ammoPayload: undefined },
      };
    }
    const hit = this.draftResolved().get(draftValue);
    const payloadHit = this.draftPayloads().get(draftValue);
    const pending = this.isDraftClassPending(draftValue) || !hit;
    return {
      state: pending ? 'pending' : 'changed',
      className: draftValue,
      kind: payloadHit?.kind ?? hit?.kind ?? null,
      name: cleanLocaleValue(hit?.nameLocalized) || draftValue,
      size: hit?.size ?? null,
      grade: hit?.grade ?? null,
      manufacturerCode: hit?.manufacturerCode ?? null,
      item: {
        kind: payloadHit?.kind ?? null,
        payload: payloadHit?.payload ?? null,
        ammoPayload: this.draftAmmoPayloads().get(
          ammoClassNameFor(draftValue, payloadHit?.payload) ?? '',
        ),
      },
    };
  }

  private childrenFor(
    className: string | null,
    carried: ReadonlyMap<string, string>,
    /** The mount's raw port — set for configurable blocks, whose sub-slots can carry nested drafts. */
    parentPort: string | null = null,
  ): LayoutChild[] {
    if (!className) return [];
    const payload = this.loadoutPayloads().get(className)?.payload as
      | { itemPorts?: ItemPort[] }
      | undefined;
    const resolved = this.loadoutEntities();
    const slots = carriedSlots(
      payload?.itemPorts,
      carried,
      (cn) => {
        const hit = resolved.get(cn);
        // The occupant's own attachType tells a turret's MFD (`Display`) from a part (#450).
        const attachType = (this.loadoutPayloads().get(cn)?.payload as { attachType?: string | null } | undefined)?.attachType ?? null;
        return hit
          ? { kind: hit.kind, size: hit.size, displayName: cleanLocaleValue(hit.nameLocalized), attachType }
          : undefined;
      },
      (portName) => this.humanizePort(portName),
    );
    // The gun in the gimbal is the weapon this ship shoots with, so it gets the
    // same identity and stat run a top-level occupant does — the concept draws
    // it as a full row, not as a name under a mount (part-06.html:320-324).
    const draft = parentPort ? this.draft() : null;
    return slots.map((slot) => {
      // A nested draft (`mount.gun`): the swapped occupant replaces the stock one in this
      // sub-slot, so every reader of the children (callout, inspector, Anpassungen) sees it.
      const kids = slot.rawPorts.length > 0 ? slot.rawPorts : [slot.port];
      const draftPaths = draft ? kids.map((k) => `${parentPort}.${k}`).filter((p) => draft.has(p)) : [];
      if (draftPaths.length > 0) {
        const path = draftPaths[0];
        const stock = slot.className ? this.childItemOf(slot.className) : { kind: null, payload: null, ammoPayload: undefined };
        const o = this.draftOverlayFor(path, draft!.get(path), stock);
        const pending = o.state === 'pending';
        return {
          ...slot,
          typeLabel: slot.typeLabel ?? equippedTypeLabel(o.item),
          className: o.className,
          kind: o.kind,
          name: o.name,
          size: o.size ?? slot.size,
          grade: o.grade,
          manufacturerCode: o.manufacturerCode,
          damageChannels: damageChannelsOf(o.item.payload, o.item.ammoPayload),
          stats: pending ? [] : equippedStats(this.poweredCardItem(o.item, null, o.className)),
          statsMissing: pending ? false : weaponStatsUnavailable(o.item),
          statsNoteKey: pending ? null : equippedStatsNoteKey(o.item),
          draftState: o.state,
          draftPaths,
        };
      }
      if (!slot.className) return slot;
      const hit = resolved.get(slot.className);
      const item = this.childItemOf(slot.className);
      return {
        ...slot,
        // A sub-port the mount never declares has no type; the item names itself (#543).
        typeLabel: slot.typeLabel ?? equippedTypeLabel(item),
        grade: hit?.grade ?? null,
        manufacturerCode: hit?.manufacturerCode ?? null,
        damageChannels: damageChannelsOf(item.payload, item.ammoPayload),
        stats: equippedStats(this.poweredCardItem(item, null, slot.className)),
        statsMissing: weaponStatsUnavailable(item),
        statsNoteKey: equippedStatsNoteKey(item),
      };
    });
  }

  /** The stock item of a carried class, resolved like a top-level occupant. */
  private childItemOf(className: string): { kind: CodexKind | null; payload: unknown; ammoPayload: unknown } {
    const hit = this.loadoutEntities().get(className);
    const payloadHit = this.loadoutPayloads().get(className);
    return {
      kind: payloadHit?.kind ?? hit?.kind ?? null,
      payload: payloadHit?.payload ?? null,
      ammoPayload: this.ammoPayloads().get(ammoClassNameFor(className, payloadHit?.payload) ?? ''),
    };
  }

  /**
   * The stock items sitting in the sub-slots of a hardpoint's occupant, as
   * summary occupants of the SAME block: a gimbal's gun belongs to the weapons
   * block, a rack's missiles to the missile block. Without this the Damage panel
   * would ignore every gun that is mounted through a gimbal — i.e. most of them.
   * `nested` adds what sits one level deeper still (a manned turret's gimbal →
   * its gun, feedback #225): those guns draw weapon power and deal damage too.
   */
  /** `carriedOccupants` with the nested draft (`mount.gun`) applied — what the strip and panels aggregate (E9). */
  private carriedDraftOccupants(
    section: ShipModuleSection,
    { port: topPort, carried: stockCarried }: Pick<LoadoutItem, 'port' | 'carried'>,
    mountDraft: string | null | undefined,
    nested: readonly string[],
    configurable: boolean,
    draft: ReadonlyMap<string, string | null> = this.draft(),
  ): SummaryOccupant[] {
    if (!configurable) return this.carriedOccupants(section, stockCarried, nested);
    if (mountDraft === null) return [];
    // A swapped mount leaves its stock guns behind; only what the draft put into it counts.
    const carried: ReadonlyMap<string, string> = mountDraft === undefined ? stockCarried : new Map();
    if (mountDraft !== undefined) nested = [];
    const ammo = this.ammoPayloads();
    const payloads = this.loadoutPayloads();
    const items = carriedWithDraft(
      topPort,
      carried,
      draft,
      (className) => {
        const hit = payloads.get(className);
        return hit ? { kind: hit.kind, payload: hit.payload, ammoPayload: ammo.get(ammoClassNameFor(className, hit.payload) ?? '') } : null;
      },
      (path, value) => {
        const o = this.draftOverlayFor(path, value, { kind: null, payload: null, ammoPayload: undefined });
        if (o.state === 'pending') return 'pending';
        return o.item.payload == null ? null : o.item;
      },
    );
    return [
      ...items.map((i) => ({
        section,
        kind: i.kind as CodexKind | null,
        payload: i.payload,
        ammoPayload: i.ammoPayload,
        count: 1,
        slotKey: `${topPort}>${(i.payload as { className?: string } | null)?.className ?? ''}`,
      })),
      ...this.carriedOccupants(section, new Map(), nested),
    ];
  }

  private carriedOccupants(
    section: ShipModuleSection,
    carried: ReadonlyMap<string, string>,
    nested: readonly string[] = [],
  ): SummaryOccupant[] {
    const payloads = this.loadoutPayloads();
    const ammo = this.ammoPayloads();
    const out: SummaryOccupant[] = [];
    for (const className of [...carried.values(), ...nested]) {
      const hit = payloads.get(className);
      if (!hit) continue;
      out.push({
        section,
        kind: hit.kind,
        payload: hit.payload,
        ammoPayload: ammo.get(ammoClassNameFor(className, hit.payload) ?? ''),
        count: 1,
      });
    }
    return out;
  }

  /**
   * The module list: configurable blocks in the requested order, then the fixed
   * rest. Configurable blocks ALWAYS show every hardpoint — an unfitted mount
   * renders as an empty seat rather than disappearing, so the sections can
   * never come up blank. Only the fixed block still folds its empty ports away
   * behind the existing toggle (a capital ship has hundreds of them).
   */
  readonly moduleSections = computed<LayoutSection[]>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return [];
    // Jump range rendered as a chip directly on the quantum-drive slot (#137).
    const tech = this.techStats();
    const qdChip =
      tech?.quantumDriveClassName && tech.quantum.jumpRangeMm != null
        ? fmtGm(tech.quantum.jumpRangeMm)
        : null;
    const showEmpty = this.showEmptyLoadout();

    const buckets = new Map<ShipModuleSection, LayoutSlot[]>();
    for (const r of this.resolvedLoadout()) {
      const configurable = isConfigurableSection(r.section);
      // Only the AIRFRAME folds its unfitted ports away (a capital ship has
      // hundreds). A read-only block like the countermeasures is short and
      // still worth reading in full, so it keeps every bay.
      const fixedRest = r.section === 'structure';
      if (fixedRest && !r.item.className && !showEmpty) continue;
      const l = r.item;
      const item = { kind: r.kind, payload: r.payload, ammoPayload: r.ammoPayload };
      const children = fixedRest ? [] : this.childrenFor(l.className, l.carried, configurable ? l.port : null);
      const fit = l.className ? undefined : this.emptyFits().get(l.port);
      // Grouping stays anchored to the STOCK identity, computed BEFORE any
      // draft overlay below — a per-slot draft edit can never split or
      // reorder a collapsed run mid-interaction (R5/Falle 4).
      // The variant identity uses each carried child's POSITION FAMILY too —
      // a rack's own missile sub-ports can be as side-specific as the rack
      // itself (feedback #235), so two racks loaded with the same missile
      // must still fold together even if the extract names the sub-ports'
      // occupant class per side.
      const stockKids = children.some((c) => !!c.draftState) ? this.childrenFor(l.className, l.carried) : children;
      const variantKey = stockKids
        .map((c) => `${classNamePositionFamily(c.className)}:${c.count}`)
        .join(',');
      // Grouped by the occupant's POSITION FAMILY, not its raw class name —
      // CIG gives some symmetric mounts (a Nomad's two MSD-442 missile racks)
      // distinct per-side class names while a gimbal mount's stays
      // position-agnostic, so raw-class grouping folded the weapons but never
      // the racks (feedback #235: 'wie bei der Bewaffnung'). `grade` still
      // guards two genuinely different grades of the same base part apart.
      // A shield bay's STOCK role is part of its identity (#348): two active
      // generators fold into "2×", the passive one keeps its own row — folding
      // all three under one "Aktiv" tag would hide the generator that draws no
      // power. Taken from the stock item, so a draft swap never regroups.
      const stockRole =
        r.section === 'shields' && l.className
          ? isPassiveShield({
              section: r.section,
              kind: r.kind,
              payload: r.payload,
              ammoPayload: r.ammoPayload,
              count: 1,
              passive: this.passiveByPort(r.section, l.port) || this.reserveShieldPorts().has(l.port),
            })
            ? 'passive'
            : 'active'
          : '';
      // Same class family is not enough: per-side classes can carry different
      // numbers, and "2× 1000 m + 1× 1200 m" are two items that must keep
      // their own rows (#351). The STOCK stats (own + carried) join the key.
      const stockStats = [
        statsFingerprint(l.className ? equippedStats(item) : []),
        ...stockKids.map((c) => statsFingerprint(c.stats)),
      ].join('/');
      // Remote turrets: one row per thing a reader can tell apart, not per class
      // name, and a name that is true for the whole row (#541).
      const turretRole =
        r.section === 'remoteTurrets'
          ? remoteTurretRole({ className: l.className, subType: r.occupant.subType, slots: stockKids.length })
          : undefined;
      const turretNameKey = turretRole ? remoteTurretNameKey(turretRole, l.className, l.name) : null;
      const turretName = turretNameKey ? (this.t.instant(turretNameKey) as string) : l.name;
      const groupKey = turretRole && l.className
        ? remoteTurretGroupKey({
            role: turretRole,
            name: turretName,
            size: l.size,
            grade: l.grade,
            load: variantKey,
            subPorts: stockKids.flatMap((c) => c.rawPorts),
            stats: stockStats,
          })
        : `${classNamePositionFamily(l.className) || ' '}|${l.size ?? ''}|${l.grade ?? ''}|${variantKey}|${stockRole}|${stockStats}`;

      const draftEntry = configurable ? this.draft().get(l.port) : undefined;
      const overlay = this.draftOverlayFor(l.port, draftEntry, item);

      const slot: LayoutSlot = {
        port: this.humanizePort(l.port),
        // Raw name kept alongside the label so the hull map can match the row.
        rawPort: l.port,
        className: overlay.className,
        kind: overlay.kind,
        name: overlay.state === null ? turretName : overlay.name,
        size: overlay.size,
        grade: overlay.grade,
        manufacturerCode: overlay.manufacturerCode,
        turretRole,
        statChip: qdChip && l.className === tech!.quantumDriveClassName ? qdChip : null,
        typeLabel: equippedTypeLabel(overlay.item),
        damageChannels: damageChannelsOf(overlay.item.payload, overlay.item.ammoPayload),
        stats: overlay.state === 'pending' ? [] : equippedStats(this.poweredCardItem(overlay.item, l.port, overlay.className)),
        statsMissing: overlay.state === 'pending' ? false : weaponStatsUnavailable(overlay.item),
        statsNoteKey: overlay.state === 'pending'
          ? null
          : equippedStatsNoteKey(overlay.item) ??
            (l.className && overlay.className === l.className && isUnarmedMount((r.payload as { itemPorts?: ItemPort[] } | null)?.itemPorts, children)
              ? 'codex.equipped.unarmedTurret'
              : null),
        children,
        portSize: this.portSizeOf(l.port) ?? fit?.size ?? null,
        // Two identical mounts holding different things must not collapse.
        variantKey,
        groupKey,
        // Every unfitted configurable hardpoint is a decision of its own and
        // keeps its own row (1add86a4); fitted ones stack in every block (#348).
        noCollapse: configurable && !l.className,
        emptyLabelKey: isWeaponMountPort(l.port)
          ? 'codex.detail.loadoutEmptyWeaponMount'
          : null,
        emptySwappable: !!fit || (overlay.state === 'changed' && overlay.className === null),
        draftState: overlay.state,
        draftPaths: draftEntry !== undefined ? [l.port] : [],
        deltaPct: overlay.state === 'changed' ? this.headlineStatDeltaPct(item, overlay.item) : null,
        stockItem: overlay.state === 'changed' ? item : null,
        // Passive generator: desaturated, "nicht am Netz" (MASTER §6, B-C19).
        // `isPassiveShield` reads the resource block — or the port's own
        // `invisible` flag (4263fed1) — so on a schema-2 build (no
        // `ItemResourceComponentParams`, empty flags) every row honestly
        // stays 'active'.
        roleKey:
          r.section === 'shields' && overlay.className
            ? isPassiveShield({
                section: r.section,
                kind: overlay.item.kind,
                payload: overlay.item.payload,
                ammoPayload: overlay.item.ammoPayload,
                count: 1,
                passive: this.passiveByPort(r.section, l.port) || this.draftReserveShieldPorts().has(l.port),
              })
              ? 'codex.module.badge.passive'
              : 'codex.module.badge.active'
            : null,
      };
      const hit = buckets.get(r.section);
      if (hit) hit.push(slot);
      else buckets.set(r.section, [slot]);
    }
    // Configurable blocks are emitted even when the ship has none of that
    // hardpoint at all? No — an absent block says "this hull has no coolers",
    // which is information; an EMPTY block would just be noise.
    return [...buckets.entries()].map(([section, slots]) => ({
      section,
      slots: separateMixedDrafts(section === 'remoteTurrets' ? sortRemoteTurrets(slots) : slots),
      notes: this.sectionNotes(section, slots),
    }));
  });

  // The shield block used to tag each row "Generator" or "Steuermodul" because
  // the control module sat inside it (1add86a4). 32659942 moved the controller
  // into the airframe — every row in the block is a shield again, so the tag
  // has nothing left to disambiguate and is gone with it.

  /**
   * Percent change of the headline stat (`stats[0]`, same key on both sides)
   * a changed slot causes versus its stock occupant — the module row's right
   * figure carries this as a delta chip (MASTER §6). `null` when either side
   * has no usable numeric headline stat, or the labels don't match (nothing
   * to compare).
   */
  private headlineStatDeltaPct(
    stockItem: { kind: CodexKind | null; payload: unknown; ammoPayload: unknown },
    draftItem: { kind: CodexKind | null; payload: unknown; ammoPayload: unknown },
  ): number | null {
    const from = equippedStats(stockItem)[0];
    const to = equippedStats(draftItem)[0];
    if (!from || !to || from.labelKey !== to.labelKey) return null;
    if (from.value === 0 || !Number.isFinite(from.value) || !Number.isFinite(to.value)) return null;
    // Not rounded: the row turns it back into the absolute change.
    const pct = ((to.value - from.value) / Math.abs(from.value)) * 100;
    return pct === 0 ? null : pct;
  }

  /** What a block can and cannot tell a pilot, said next to that block. */
  private sectionNotes(section: ShipModuleSection, slots: LayoutSlot[] = []): SectionNote[] {
    if (section === 'weapons' && this.emptyWeaponMounts() > 0) {
      return [{ key: 'codex.equipped.armamentMissing', params: { count: this.emptyWeaponMounts() } }];
    }
    if (section === 'shields') {
      const notes: SectionNote[] = [{ key: 'codex.moduleSection.shieldsNote' }];
      // The passive-shield explainer only earns its place once the block
      // actually holds one — three interchangeable generators, one of them
      // free of charge but riding on the others (MASTER §6 / B §2).
      const generatorCount = slots.filter((s) => s.className).length;
      const hasPassive = slots.some((s) => s.roleKey === 'codex.module.badge.passive');
      // Stacked rows (#348) must not hide that each generator is its own
      // swap, so the count is said in words; the passive explainer only
      // appears when a passive generator is actually fitted.
      if (generatorCount > 1) {
        notes.push({ key: 'codex.module.shieldNote', params: { count: generatorCount } });
      }
      if (hasPassive) notes.push({ key: 'codex.module.shieldPassiveNote' });
      return notes;
    }
    if (section === 'countermeasures') return [{ key: 'codex.moduleSection.countermeasuresNote' }];
    return [];
  }

  /** Accepted size of a structural hardpoint, when `codex_item_ports` knows it. */
  private portSizeOf(portName: string | null): number | null {
    if (!portName) return null;
    const port = this.detail()?.ports.find((p) => p.portName === portName);
    if (!port) return null;
    return port.minSize != null && port.minSize === port.maxSize ? port.minSize : null;
  }

  // ── component overlay (461288f9) ────────────────────────────────────────────
  /** The occupant currently open in the full-stat overlay, or null. */
  readonly inspected = signal<ComponentInspectEntry | null>(null);

  /** The weapon currently open in the P4K-sourced detail window (MASTER §10) —
   * `ⓘ` on a weapon row opens THIS instead of the generic component modal;
   * every other kind still uses `inspected`. */
  readonly weaponDetail = signal<WeaponDetailEntry | null>(null);

  closeWeaponDetail(): void {
    this.weaponDetail.set(null);
  }

  /**
   * Open the overlay for a clicked card. A sub-slot with nothing resolvable in
   * it has no stats to show, so it stays inert rather than opening an empty
   * window. Weapons open the dedicated detail window (MASTER §10) instead of
   * the generic component modal — it is the only one that groups by P4K
   * struct and marks what the game files do not carry.
   */
  openInspect(ev: LayoutTarget): void {
    this.shipPrefetch.yieldToForeground();
    const source = ev.child
      ? {
          className: ev.child.className,
          kind: ev.child.kind,
          name: ev.child.name,
          size: ev.child.size,
          grade: ev.child.grade ?? null,
          manufacturerCode: ev.child.manufacturerCode ?? null,
          typeLabel: ev.child.typeLabel,
          port: ev.child.port,
        }
      : {
          className: ev.slot.className,
          kind: ev.slot.kind,
          name: ev.slot.name,
          size: ev.slot.size,
          grade: ev.slot.grade,
          manufacturerCode: ev.slot.manufacturerCode,
          typeLabel: ev.slot.typeLabel ?? null,
          port: ev.slot.port,
        };
    if (!source.className) return;
    const hit = this.loadoutPayloads().get(source.className);
    const resolvedKind = hit?.kind ?? source.kind;
    const ammoPayload = this.ammoPayloads().get(
      ammoClassNameFor(source.className, hit?.payload) ?? '',
    );
    if (resolvedKind === 'weapon') {
      this.weaponDetail.set({
        className: source.className,
        name: source.name || humanizeClassName(source.className),
        port: source.port,
        size: source.size,
        grade: source.grade,
        manufacturerCode: source.manufacturerCode,
        payload: hit?.payload ?? null,
        ammoPayload,
      });
      return;
    }
    this.inspected.set({
      className: source.className,
      kind: resolvedKind,
      name: source.name || humanizeClassName(source.className),
      port: source.port,
      count: ev.count,
      size: source.size,
      grade: source.grade,
      manufacturerCode: source.manufacturerCode,
      typeLabel: source.typeLabel,
      payload: hit?.payload ?? null,
      ammoPayload,
    });
  }

  closeInspect(): void {
    this.inspected.set(null);
  }

  /**
   * How many of the ship's weapon mounts have NO stock item in this extract.
   * Used to be nearly every mount on every hull, because the extractor read only
   * an entry's literal `entityClassName` and CIG names most stock fits by record
   * reference instead; the uploader resolves both now, so on a fresh extract
   * this is 0 for almost every ship. It stays here for the ones where the gap is
   * real — naming it beats letting a pilot conclude the ship is unarmed.
   */
  readonly emptyWeaponMounts = computed<number>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return 0;
    return this.loadoutAll().filter((l) => isWeaponMountPort(l.port) && !l.className).length;
  });

  readonly damage = computed<DamageRow[]>(() => {
    const d = this.detail();
    if (!d) return [];
    if (d.kind === 'weapon') return ammoDamage(this.weaponAmmo());
    if (d.kind !== 'ammunition') return [];
    return ammoDamage(d.payload);
  });

  private readonly maxDamage = computed(() =>
    this.damage().reduce((m, r) => Math.max(m, r.value), 0),
  );

  damagePct(row: DamageRow): number {
    const max = this.maxDamage();
    return max > 0 ? Math.max(4, Math.round((row.value / max) * 100)) : 0;
  }

  /** Module census on the stage (feedback 140dfb7e) — see buildStageCounts. */
  readonly stageCounts = computed<StageCountChip[]>(() =>
    this.kind() === 'ship' ? buildStageCounts(this.kind(), this.moduleSections()) : [],
  );

  /** Hardpoints grouped into functional categories, in display order. */
  readonly hardpointGroups = computed<PortGroup[]>(() => {
    const d = this.detail();
    if (!d) return [];
    const buckets = new Map<HardpointCategory, CodexItemPort[]>();
    for (const port of d.ports) {
      const cat = categorizePort(port.types, port.portName);
      (buckets.get(cat) ?? buckets.set(cat, []).get(cat)!).push(port);
    }
    return HARDPOINT_CATEGORY_ORDER.filter((c) => buckets.has(c)).map((c) => ({
      category: c,
      ports: buckets.get(c)!,
    }));
  });

  private readonly loadoutAll = computed<LoadoutItem[]>(() => {
    const d = this.detail();
    if (!d || d.kind !== 'ship') return [];
    const entries: LoadoutEntry[] = (d.payload as ShipPayload | undefined)?.defaultLoadout ?? [];
    const resolved = this.loadoutEntities();
    this.lang();
    return entries.map((e) => {
      const r = e.entityClassName ? resolved.get(e.entityClassName) : undefined;
      // A countermeasure launcher whose name CIG borrowed from another ship's
      // launcher (the Nomad's reads "Aegis Gladius - Decoy Launcher") shows a
      // neutral one instead — the part is this ship's own (#242).
      const borrowedKey = borrowedCountermeasureNameKey(e.entityClassName, r?.name);
      return {
        port: e.itemPortName || '—',
        className: e.entityClassName,
        kind: r?.kind ?? null,
        name: borrowedKey
          ? (this.t.instant(borrowedKey) as string)
          : cleanLocaleValue(r?.nameLocalized) || e.entityClassName,
        size: r?.size ?? null,
        grade: r?.grade ?? null,
        manufacturerCode: r?.manufacturerCode ?? null,
        carried: carriedByPort(e),
        nested: nestedCarriedClassNames(e),
      };
    });
  });

  /**
   * Empty ports the toggle would reveal. Only the FIXED block folds anything
   * away now — every configurable section shows all of its hardpoints — so
   * counting a configurable empty here would promise rows the toggle never adds.
   */
  readonly hiddenEmptyCount = computed(
    () =>
      this.resolvedLoadout().filter((r) => r.section === 'structure' && !r.item.className).length,
  );

  readonly rawJson = computed(() => {
    const d = this.detail();
    return d ? JSON.stringify(d.payload, null, 2) : '';
  });

  // ── template helpers ─────────────────────────────────────────────────────────
  humanizePort(name: string | null): string {
    return name ? humanizePortType(name) : '—';
  }
  fmt(n: number): string {
    return formatNumber(n);
  }
  /** The shop page of a where-to-buy row (`/codex/shops/<id>`), null when UEX names no terminal. */
  protected readonly shopRoute = shopRouteOf;
  /** Age of a UEX shop price for the where-to-buy list; null without a date. Ships do not show it. */
  buyAge(opt: BuyOption): { text: string; stale: boolean } | null {
    return priceAge(opt.updatedAt, Date.now(), (k, v) => this.t.instant(k, v) as string);
  }
  fmtQty(n: number): string {
    return formatQuantity(n);
  }
  fmtQuality(q: number | null): string {
    return formatQuality(q);
  }
  /** A recipe slot's quality floor that actually rules materials out (0 and 1 do not). */
  needsQuality(q: number | null): boolean {
    return hasQualityRequirement(q);
  }
  humanizeName(cls: string): string {
    return humanizeClassName(cls);
  }
  fmtCraft(sec: number | null): string {
    return formatCraftTime(sec) ?? '';
  }

  isPinned(): boolean {
    const d = this.detail();
    return d ? this.svc.isPinned(d.kind, d.classNameSlug) : false;
  }
  togglePin(): void {
    const d = this.detail();
    if (d) this.svc.togglePin(d.kind, d.classNameSlug);
  }
  /** Opens / closes the RSI pledge-link form (ShipLinkFormStore). */
  toggleLinkForm(): void {
    this.shipLinkForm.toggle();
  }

  async addToHangar(): Promise<void> {
    const d = this.detail();
    if (d?.kind !== 'ship') return;
    // A second click while the insert is in flight must not add the ship twice.
    if (this.addBusy()) return;
    this.addBusy.set(true);
    this.addFailed.set(false);
    try {
      if (!(await this.adoptAndOpen())) this.addFailed.set(true);
    } catch {
      this.addFailed.set(true);
    } finally {
      this.addBusy.set(false);
    }
  }

  /**
   * "In dein HQ übernehmen": the ship (when new) and a fresh variant carrying
   * the current draft go into the hangar, then the page switches to that
   * variant (`?v=<id>`) — personal mode, where edits save.
   */
  private async adoptAndOpen(): Promise<HangarShipConfig | null> {
    const d = this.detail();
    if (d?.kind !== 'ship') return null;
    const created = await this.draftStore.adoptToHq();
    if (!created) return null;
    // Shell beta, in the Codex: no personal mode to switch to - the variant simply appears under HQ > Hangar.
    if (this.shellBeta() && !this.hqHosted()) return created;
    const link = personalShipLink(d.classNameSlug, created.id);
    await this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...link.queryParams, config: null, loadout: null, shared: null },
      queryParamsHandling: 'merge',
    });
    return created;
  }

  toggleRaw(): void {
    this.showRaw.update((v) => !v);
  }
  toggleEmptyLoadout(): void {
    this.showEmptyLoadout.update((v) => !v);
  }
}

/** Hull lines the Akte lists after the maker, in this order, when they have a value. */
const AKTE_FACT_KEYS = ['codex.hull.crew', 'codex.hull.dimensions', 'codex.hull.equippedMass', 'codex.hull.hullHp', 'codex.hull.scmSpeed', 'codex.hull.maxSpeed'] as const;

/**
 * A livery's tile label from its ship_skins name: "Gladius Frostbite Camo Livery" → "Frostbite Camo",
 * "Gladius (Standard)" → "Standard", "Gladius Gladius Rp" → "Gladius RP". Never empty.
 * A name the uploader title-cased from a skin id ("gladius_rp" → "Rp") gets its acronyms
 * back: a vowelless word of two or three letters is an abbreviation, never a word.
 */
export function cleanLiveryName(raw: string, shipName: string): string {
  let s = (raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b[A-Za-z][b-df-hj-np-tv-xzB-DF-HJ-NP-TV-XZ]{1,2}\b/g, (w) => (/[aeiouy]/i.test(w) ? w : w.toUpperCase()));
  const paren = /^.*\(([^)]+)\)$/.exec(s);
  if (paren) return paren[1].trim();
  s = s.replace(/\s+(Livery|Paint|Skin)$/i, '');
  const words = shipName.split(' ').filter(Boolean);
  // Drop the hull's own word once when it leads ("Gladius …"), keeping the rest.
  for (const w of [...words].reverse()) {
    const lead = `${w.toLowerCase()} `;
    if (s.toLowerCase().startsWith(lead) && s.length > lead.length) { s = s.slice(lead.length); break; }
  }
  return s || raw;
}
