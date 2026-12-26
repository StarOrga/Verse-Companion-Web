import { ScPopupMotionDirective, ensurePopupMotionStyles } from '../shared/popup-motion/sc-popup-motion.directive';
import { ScPopupComponent } from '../shared/popup/sc-popup.component';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { ItemPathComponent } from '../shared/item-path/item-path.component';
import { searchMatcher } from './codex-search';
import { logWarn } from '../core/log';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  EnvironmentInjector,
  NgZone,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { BetaService } from '../core/beta.service';
import { fromEvent } from 'rxjs';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { ScSegmentedComponent, ScSegmentOption } from '../shared/segmented-control.component';
import { ScColumnMenuComponent } from '../shared/column-menu.component';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { CodexKind, CodexService, CompatibleItem } from './codex.service';
import { ammoClassNameFor, ammoClassNamesFor, formatEquippedStat } from './codex-equipped-stats';
import { CodexSwapCandidatesService } from './codex-swap-candidates.service';
import { attachTypeLabel } from './detail/codex-detail-facts';
import { partTypeKey } from './holo/holo-callout-values';
import {
  ColumnDef,
  ColumnFacet,
  ColumnFilterChip,
  ColumnMenuState,
  EMPTY_COLUMN_MENU_STATE,
  SortDir,
  activeFilterChips,
  applyColumnMenu,
  clearAllColumnFilters,
  clearColumnFilter,
  columnFacets,
  setColumnSort,
  setNumericFilter,
  toggleColumnSort,
  toggleFacetValue,
  clearSecondaryColumnSort,
} from './table-column-menu';
import {
  DELTA_SORT_KEY,
  SUSTAINED_DPS_KEY,
  DAMAGE_FAMILY_LABEL_KEY,
  DEFAULT_SWAP_COLUMNS,
  DEFAULT_SWAP_COLUMN_CHOOSER,
  NAME_SORT_KEY,
  SWAP_VALUE_CATALOGUE,
  SwapBaseline,
  SwapCandidate,
  SwapColumnChooser,
  SwapScope,
  SwapValueDef,
  applySwapScope,
  baselineClassName,
  buildSwapCandidate,
  defaultSwapColumnsFor,
  isWeaponCandidateSet,
  resetSwapColumns,
  swapCell,
  swapCellState,
  swapDeltaColumn,
  swapMissingSourceColumns,
  swapScopeOptions,
  swapValueBars,
  swapValueDef,
  toggleSwapColumn,
} from './swap-table';

/**
 * The hardpoint a picker was opened for. Assembled by the ship detail page from
 * either a module row or one of its sub-slots (the gun inside a gimbal mount),
 * so both open the same table.
 */
export interface SwapTarget {
  /** Humanized hardpoint label; may stand for several identical ports. */
  port: string;
  /** How many identical hardpoints the choice would apply to (≥1). */
  count: number;
  /** What is installed right now — the EQUIPPED row and the default Δ baseline. */
  className: string | null;
  kind: CodexKind | null;
  name: string | null;
  size: number | null;
  /**
   * The class name the ship SHIPS WITH from the factory — the `Ab Werk` Δ
   * baseline (MASTER §9). `null` when the host cannot resolve it (an unfitted
   * bay, or a hull with no stock entry for this port).
   */
  factoryClassName?: string | null;
  /**
   * What the hardpoint ACCEPTS, for a bay that ships empty. Normally the list
   * is derived from the installed item's `attachType`, which an unfitted bay
   * cannot provide — so the ship page supplies it here instead, either from the
   * hardpoint's own `codex_item_ports` entry or from an identical, fitted bay
   * on the same hull (admin request 1add86a4: the Nomad's third shield slot).
   */
  attachTypes?: string[] | null;
  /**
   * True when `attachTypes` came from a sibling hardpoint rather than from this
   * one — the picker says so, so an inference is never read as a fact.
   */
  fitInferred?: boolean;
  /**
   * Every RAW dotted path this target covers (Falle 3, R5) — one for a plain
   * hardpoint, several for a grouped row, dotted `parent.child` for a sub-slot.
   * This is what a draft entry is actually keyed by.
   */
  rawPorts?: string[];
  /** Raw (un-humanized) engine type strings the target's port declares. */
  rawTypes?: string[];
}

/** What "picked" emits — the HOST decides what to do with it. */
export interface SwapPick {
  className: string | null;
  target: SwapTarget;
}

const COLUMN_STORAGE_KEY = 'scc-codex-picker-cols:v1';

/**
 * Rows in the open's first frame (the 16 that cascade); a longer list follows ROW_SLICE per frame while
 * the plate is still invisible. Each slice re-lays the table out, so a short list is never sliced.
 */
export const FIRST_ROWS = 16;
export const ROW_SLICE = 16;
/** A list built on a slot card's press is dropped when the picker is not opened within this time. */
export const PREPARED_TTL_MS = 4000;

/** The built list of one target. */
interface BuiltPick {
  types: string[];
  rows: SwapCandidate[];
}

interface PreparedPick {
  key: string;
  result: BuiltPick | null;
  timer: ReturnType<typeof setTimeout> | null;
}

/** What makes two targets the same list (the inputs of CodexSwapCandidatesService.load plus the factory part). */
function preparedKey(t: SwapTarget): string {
  return JSON.stringify([t.className, t.size, t.attachTypes ?? [], t.factoryClassName ?? null, t.name]);
}

/** Sentinel `typeFilter()` value for "no restriction" — a real attach type never equals it. */
const TYPE_ALL = '__all__';

/** Column keys the picker reads off the candidate directly, not off `.stats`. */
const DIRECT_ACCESSORS: Record<string, (c: SwapCandidate) => number | string | null> = {
  [NAME_SORT_KEY]: (c) => c.name,
  'codex.picker.col.grade': (c) => c.grade,
  'codex.picker.col.manufacturer': (c) => c.manufacturerCode,
  'codex.picker.col.damageType': (c) => c.damageChannels[0] ?? null,
  'codex.picker.col.archetype': (c) => c.archetype,
  'codex.picker.col.size': (c) => c.size,
};

/** Best-effort unit suffix for a column head — never invents a unit the value doesn't have. */
function unitKeyFor(key: string, def: SwapValueDef): string | null {
  const byKey: Record<string, string> = {
    'codex.picker.col.mass': 'codex.picker.unit.kg',
    'codex.picker.col.power': 'codex.picker.unit.seg',
    'codex.equipped.fireRate': 'codex.picker.unit.perMin',
    'codex.picker.col.aimYaw': 'codex.picker.unit.deg',
    'codex.picker.col.aimRate': 'codex.picker.unit.degPerSec',
  };
  if (byKey[key]) return byKey[key];
  switch (def.format) {
    case 'perSec':
      return 'codex.picker.unit.perSec';
    case 'seconds':
      return 'codex.picker.unit.s';
    case 'mps':
      return 'codex.picker.unit.mps';
    case 'percent':
      return 'codex.picker.unit.percent';
    case 'degrees':
      return 'codex.picker.unit.deg';
    default:
      return null;
  }
}

/** The Low Poly stand-in of a part (subType "Low Poly" or a `_LowPoly` class). Exported for the spec. */
export function isLowPolyProxy(it: Pick<CompatibleItem, 'classNameSlug' | 'subType'>): boolean {
  const re = /(^|[\s_-])low[\s_-]?poly/i;
  return re.test(it.subType ?? '') || re.test(it.classNameSlug);
}

/**
 * The swap picker (admin request 461288f9, redesigned per MASTER §9 / iteration
 * 7 `#g3` + iteration 8 `#h3` values): a centred window over a dimmed, blurred
 * veil listing everything that fits a hardpoint as a searchable, filterable,
 * sortable comparison table with a Δ baseline switch and a column chooser.
 *
 * It never writes anything itself: the HOST (codex-detail's draft state) owns
 * turning a pick into a persisted change, so the same table works whether the
 * host writes to a draft, a hangar config, or nothing at all (06-fallen.md
 * Falle 5). Column sort/filter is delegated to the generic `sc-column-menu` +
 * `table-column-menu.ts` pair so the pattern is reusable elsewhere.
 */
@Component({
  selector: 'sc-codex-swap-picker',
  standalone: true,
  imports: [ItemPathComponent, TranslatePipe, RouterLink, ScSegmentedComponent, ScColumnMenuComponent, ScTooltipDirective, ScPopupComponent, ScActionDirective, ScPopupMotionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (target(); as t) {
      <sc-popup class="pick-pop" kind="large" [title]="'codex.picker.title' | translate: { port: slotLabel(t), size: t.size ?? '' }"
                [eyebrow]="eyebrow(t)" [initialFocus]="'container'" [bodyFill]="true" style="--sc-popup-body-gap: var(--sc-space-3)"
                scPopupMotion="large" scPopupMotionPlate=".scp-frame" scPopupMotionFoot=".scp-f"
                (closed)="dismiss()">
          <!-- sc-popup: focus in, Tab trap, Escape, focus back to the opener
               (audit S15). An open sc-select consumes its own Escape first. -->
          <div class="pick-titles">
            @if (t.name) {
              <p class="pick-installed">{{ 'codex.picker.installed' | translate: { name: t.name } }}</p>
            } @else {
              <p class="pick-installed">{{ 'codex.swap.installedNone' | translate }}</p>
            }
            @if (t.count > 1) {
              <p class="pick-applies">{{ 'codex.swap.appliesToMany' | translate: { count: t.count, port: t.port } }}</p>
            } @else {
              <p class="pick-applies">{{ 'codex.swap.appliesToOne' | translate: { port: slotLabel(t) } }}</p>
            }
          </div>

          @if (t.fitInferred) {
            <p class="pick-hint inferred">{{ 'codex.swap.fitInferred' | translate }}</p>
          }

          @if (loading()) {
            <p class="pick-msg">{{ 'codex.swap.loading' | translate }}</p>
          } @else if (error()) {
            <p class="pick-msg err">{{ 'codex.swap.failed' | translate }}</p>
            <!-- A load failure is never a dead end (CLAUDE.md: error state with retry). -->
            <button type="button" class="pick-retry" (click)="retry()">{{ 'codex.error.retry' | translate }}</button>
          } @else if (candidates().length === 0) {
            <p class="pick-msg">{{ 'codex.swap.none' | translate }}</p>
          } @else {
            <div class="pick-scope">
              <label class="pick-search">
                <span class="sc-sr-only">{{ 'codex.picker.searchLabel' | translate }}</span>
                <input #search cdkFocusInitial type="search" autocomplete="off" [value]="query()"
                       (input)="setQuery($event)"
                       [attr.placeholder]="'codex.picker.searchPlaceholder' | translate" />
              </label>

              <div class="pick-seg">
                <span class="pick-seg-label">{{ 'codex.picker.compareWith' | translate }}</span>
                <sc-segmented [options]="scopeOptions()" [value]="scope()"
                              [ariaLabel]="'codex.picker.compareWith' | translate"
                              (valueChange)="scope.set($any($event))" />
              </div>

              <div class="pick-seg">
                <span class="pick-seg-label">{{ 'codex.picker.deltaAgainst' | translate }}</span>
                <sc-segmented [options]="baselineOptions()" [value]="baseline()"
                              [ariaLabel]="'codex.picker.deltaAgainst' | translate"
                              (valueChange)="baseline.set($any($event))" />
                <span class="pick-preview-hint">{{ 'codex.swap.previewHint' | translate }}</span>
              </div>

              @if (showTypeFilter()) {
                <div class="pick-seg">
                  <span class="pick-seg-label">{{ 'codex.swap.typeFilter' | translate }}</span>
                  <sc-segmented [options]="typeFilterOptions()" [value]="typeFilter()"
                                [ariaLabel]="'codex.swap.typeFilter' | translate"
                                (valueChange)="typeFilter.set($any($event))" />
                </div>
              }

              <p class="pick-count">{{ 'codex.picker.count' | translate: { n: rows().length, total: candidates().length } }}</p>

              <div class="pick-cols">
                <button type="button" class="pick-cols-sum" [attr.aria-expanded]="colsOpen()" (click)="colsOpen.set(!colsOpen())">{{ 'codex.picker.columns' | translate }} ▾</button>
                @if (colsOpen()) {
                <sc-popup class="pick-cols-pop" kind="menu" [backdrop]="false" [title]="'codex.picker.columns' | translate" (closed)="colsOpen.set(false)">
                  <div class="pc-body">
                  @for (v of catalogue; track v.key) {
                    @if (v.key !== NAME_KEY && !unavailable().has(v.key)) {
                      <label class="pc-row">
                        <input type="checkbox" [checked]="wantedColumns().includes(v.key)"
                               (change)="toggleColumn(v.key)" />
                        {{ v.key | translate }}
                      </label>
                    }
                  }
                  @if (unavailable().size > 0) {
                    <fieldset class="pc-unavail-group" disabled>
                      <legend class="pc-unavail">{{ 'codex.picker.columnsUnavailable' | translate }}</legend>
                      @for (v of catalogue; track v.key) {
                        @if (unavailable().has(v.key)) {
                          <label class="pc-row off">
                            <input type="checkbox" [checked]="wantedColumns().includes(v.key)" disabled />
                            {{ v.key | translate }}
                          </label>
                        }
                      }
                    </fieldset>
                  }
                  <button type="button" class="pc-reset" (click)="resetColumns()">
                    {{ 'codex.picker.menu.clear' | translate }}
                  </button>
                  </div>
                </sc-popup>
                }
              </div>
            </div>

            @if (rows().length === 0) {
              <p class="pick-msg">{{ 'codex.swap.noMatch' | translate }}</p>
            } @else {
              <div class="pick-scroll">
                <table class="wt" role="grid">
                  <thead>
                    <tr>
                      <th scope="col" class="c-name" [attr.aria-sort]="ariaSort(NAME_KEY)" [scTooltip]="sortRankTitle(NAME_KEY)" scTooltipTier="label">
                        <sc-column-menu
                          [label]="('codex.picker.col.name' | translate)"
                          kind="categorical"
                          [sortDir]="sortDirOf(NAME_KEY)"
                          [facets]="facetsOf(NAME_KEY)"
                          [hasFilter]="hasFilter(NAME_KEY)"
                          [menuOpenLabel]="'codex.picker.menu.open' | translate: { column: ('codex.picker.col.name' | translate) }"
                          [sortLabel]="'codex.picker.menu.sort' | translate"
                          [ascLabel]="'codex.picker.menu.asc' | translate"
                          [descLabel]="'codex.picker.menu.desc' | translate"
                          [filterLabel]="'codex.picker.menu.filter' | translate"
                          [clearLabel]="'codex.picker.menu.clear' | translate"
                          [secondarySortLabel]="secondarySortEligible(NAME_KEY) ? ('codex.picker.menu.secondary' | translate) : ''"
                          [secondaryActive]="isSecondarySort(NAME_KEY)"
                          (headClick)="onHeadClick(NAME_KEY, $event)"
                          (sortPick)="onSortPick(NAME_KEY, $event)"
                          (facetToggle)="onFacetToggle(NAME_KEY, $event)"
                          (clearFilter)="onClearFilter(NAME_KEY)"
                          (secondarySortToggle)="onSecondarySortToggle(NAME_KEY)" />
                      </th>
                      @for (col of displayColumns(); track col.key) {
                        <th scope="col" class="c-num" [attr.aria-sort]="ariaSort(col.key)" [scTooltip]="sortRankTitle(col.key)" scTooltipTier="label">
                          <sc-column-menu
                            [label]="colLabel(col)"
                            [unit]="colUnit(col)"
                            [kind]="col.categorical ? 'categorical' : 'numeric'"
                            [sortDir]="sortDirOf(col.key)"
                            [range]="rangeOf(col.key)"
                            [facets]="facetsOf(col.key)"
                            [hasFilter]="hasFilter(col.key)"
                            [menuOpenLabel]="'codex.picker.menu.open' | translate: { column: (col.key | translate) }"
                            [sortLabel]="'codex.picker.menu.sort' | translate"
                            [ascLabel]="'codex.picker.menu.asc' | translate"
                            [descLabel]="'codex.picker.menu.desc' | translate"
                            [rangeLabel]="'codex.picker.menu.range' | translate"
                            [fromLabel]="'codex.picker.menu.from' | translate"
                            [toLabel]="'codex.picker.menu.to' | translate"
                            [filterLabel]="'codex.picker.menu.filter' | translate"
                            [clearLabel]="'codex.picker.menu.clear' | translate"
                            [secondarySortLabel]="secondarySortEligible(col.key) ? ('codex.picker.menu.secondary' | translate) : ''"
                            [secondaryActive]="isSecondarySort(col.key)"
                            (headClick)="onHeadClick(col.key, $event)"
                            (sortPick)="onSortPick(col.key, $event)"
                            (rangeChange)="onRangeChange(col.key, $event)"
                            (facetToggle)="onFacetToggle(col.key, $event)"
                            (clearFilter)="onClearFilter(col.key)"
                            (secondarySortToggle)="onSecondarySortToggle(col.key)" />
                        </th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of shownRows(); track c.className) {
                      <tr class="pick-row" tabindex="0" [class.cur]="c.className === baselineClass()" [class.pinned]="shell() && c.className === baselineClass()"
                          [attr.aria-label]="'codex.picker.pickRow' | translate: { name: c.name }"
                          (click)="pick(c)" (keydown.enter)="pick(c)" (keydown.space)="pick(c); $event.preventDefault()">
                        <td class="c-name">
                          @if (c.size != null) { <span class="size-tag">S{{ c.size }}</span> }
                          <span class="pick-ident">
                            <span class="pick-name">
                              {{ c.name }}
                              @if (c.equipped) {
                                <span class="tag eq">✓ {{ 'codex.swap.equipped' | translate }}</span>
                              }
                            </span>
                            <span class="pick-meta">{{ metaLine(c) }}</span>
                          </span>
                          @if (c.kind && c.className) {
                            <!-- Tertiary path; a click here must not equip the row. -->
                            <span class="pick-path" (click)="$event.stopPropagation()" (keydown)="$event.stopPropagation()">
                              <sc-item-path [kind]="c.kind" [className]="c.className" [name]="c.name" />
                            </span>
                          }
                          @if (shell()) {
                            <!-- Real anchor to the item's own page; the row click equips. -->
                            <a class="pick-detail" [routerLink]="['/codex', c.kind, c.className]"
                               [attr.aria-label]="'codex.picker.openDetail' | translate: { name: c.name }"
                               [scTooltip]="'codex.picker.openDetail' | translate: { name: c.name }" scTooltipTier="label"
                               (click)="$event.stopPropagation()" (keydown.enter)="$event.stopPropagation()"
                               (keydown.space)="$event.stopPropagation()">↗</a>
                          }
                        </td>
                        @for (col of displayColumns(); track col.key) {
                          <td class="c-num" [class.gapc]="cellState(c, col.key) === 'notApplicable'"
                              [scTooltip]="cellState(c, col.key) === 'notApplicable' ? ('codex.picker.dashCellTitle' | translate) : null"
                              scTooltipTier="label">
                            @if (barKeys.has(col.key)) {
                              @if (barOf(col.key, c); as bar) {
                                @if (bar.percent !== null) {
                                  <span class="bar" [style.width.%]="bar.percent" aria-hidden="true"></span>
                                }
                                @if (bar.optimum) { <span class="opt" [scTooltip]="'codex.picker.optimum' | translate" scTooltipTier="label" aria-hidden="true"></span> }
                              }
                            }
                            @if (col.key === DELTA_KEY) {
                              <span class="cell d" [class.up]="deltaTone(c) === 'up'" [class.down]="deltaTone(c) === 'down'">{{ cellText(c, col) }}</span>
                            } @else {
                              <span class="cell">{{ cellText(c, col) }}</span>
                            }
                          </td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>

              <div class="pick-cues">
                <span><span aria-hidden="true">↔</span> {{ 'codex.picker.scrollCue.horizontal' | translate: { columns: overflowColumnLabels() } }}</span>
                <span><span aria-hidden="true">↕</span> {{ 'codex.picker.scrollCue.vertical' | translate }}</span>
              </div>

              @if (scopeChip() || typeFilterChip() || chips().length > 0) {
                <ul class="fc-list">
                  @if (scopeChip(); as sc) {
                    <li class="fc">
                      {{ sc.label }}
                      <button type="button" (click)="scope.set('allSize')"
                              [attr.aria-label]="'codex.picker.chipRemove' | translate: { label: sc.label }"
                              [scTooltip]="'codex.picker.chipRemove' | translate: { label: sc.label }">✕</button>
                    </li>
                  }
                  @if (typeFilterChip(); as tf) {
                    <li class="fc">
                      {{ tf.label }}
                      <button type="button" (click)="typeFilter.set(TYPE_ALL)"
                              [attr.aria-label]="'codex.picker.chipRemove' | translate: { label: tf.label }"
                              [scTooltip]="'codex.picker.chipRemove' | translate: { label: tf.label }">✕</button>
                    </li>
                  }
                  @for (chip of chips(); track chip.key) {
                    <li class="fc">
                      {{ chip.columnLabelKey | translate }}: {{ chip.textKey | translate: chip.params }}
                      <button type="button" (click)="onClearFilter(chip.key)"
                              [attr.aria-label]="'codex.picker.chipRemove' | translate: { label: (chip.columnLabelKey | translate) }"
                              [scTooltip]="'codex.picker.chipRemove' | translate: { label: (chip.columnLabelKey | translate) }">✕</button>
                    </li>
                  }
                </ul>
              }
              @if (candidates().length > 0) {
                <p class="pick-sorthint">{{ 'codex.swap.sortHint' | translate }}</p>
              }

              <!-- Only the half of the note that a dash in the shown table needs (B13: not under a cooler). -->
              @if (dashNoteKey(); as note) {
                <p class="pick-note">{{ note | translate }}</p>
              }
              @if (baselineOutOfSet()) {
                <p class="pick-note baseline-note">{{ 'codex.picker.baselineOutOfSet' | translate }}</p>
              }
            }
          }

          <ng-container popupActions>
            <button scAction type="button" (click)="clearSlot()">{{ 'codex.swap.clearSlot' | translate }}</button>
          </ng-container>
          @if (missingColumnsText(); as missing) {
            <span popupStatus class="pick-missing">{{ 'codex.picker.footerMissing' | translate: { fields: missing } }}</span>
          }
      </sc-popup>
    }
  `,
  styles: [`
    :host { display: contents; }

    /* The window stands below the docked fusion bar, not under it (round-1 U3): the staged
       stage pads by the bar's published height (--sc-topbar-h, 0 while staged / compact), the frame
       gives up the same room. Phone keeps its own full-screen rules. */
    @media (min-width: 721px) {
      sc-popup.pick-pop {
        padding-block-start: max(var(--sc-rand, 16px), calc(var(--sc-topbar-h, 0px) + var(--sc-space-2)));
        --sc-popup-max-h: calc(100dvh - max(var(--sc-rand, 16px), calc(var(--sc-topbar-h, 0px) + var(--sc-space-2))) - var(--sc-rand, 16px));
      }
    }

    .pick-hint.inferred { text-align: left; margin: 0; font-size: max(0.75rem, var(--sc-fs-floor)); color: var(--sc-fg-2);
      border-left: 2px solid color-mix(in srgb, var(--sc-warn) 55%, transparent); padding-left: 8px; }

    /* The popup body is the one scroller; the table box inside it keeps its own scroll. */
    .pick-titles { flex: 1 1 auto; min-width: 0; }
    .pick-installed { margin: 3px 0 0; font-size: max(0.74rem, var(--sc-fs-floor)); color: var(--sc-fg-1); overflow-wrap: anywhere; }
    .pick-applies { margin: 2px 0 0; font-size: max(0.7rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .pick-msg { margin: 6px 0; font-size: 0.8rem; color: var(--sc-fg-2); }
    .pick-msg.err { color: var(--sc-danger); }
    .pick-retry { align-self: flex-start; padding: 6px 14px; border-radius: 6px; background: transparent; border: 1px solid var(--sc-accent); color: var(--sc-accent); font-family: inherit; font-size: max(0.78rem, var(--sc-fs-floor)); cursor: pointer; }
    .pick-retry:hover { background: color-mix(in srgb, var(--sc-accent) 14%, transparent); }
    .pick-retry:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    @media (pointer: coarse) { .pick-retry { min-height: 44px; } }

    /* Concept .scope-bar (part-01:632-634): ONE centred row - label, chips,
       label, chips, count pushed right - at gap .5rem / padding .45rem .1rem
       .6rem of a 13px root (6px / 6px 1px 8px). The label sits BESIDE its
       switch (part-07:131-134), not stacked above it. */
    .pick-scope { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px;
      padding: 6px 1px 8px; font-size: max(11px, var(--sc-fs-floor)); }
    .pick-search { flex: 1 1 200px; min-width: 160px; }
    .pick-search input { width: 100%; padding: 7px 10px; border-radius: 6px; background: var(--sc-bg-0);
      border: 1px solid var(--sc-border); color: var(--sc-fg-0); font: inherit; font-size: max(0.8rem, var(--sc-fs-input)); }
    .pick-seg { display: flex; flex-direction: row; align-items: center; gap: 6px; }
    .pick-seg-label { font-size: max(9.5px, var(--sc-fs-floor)); letter-spacing: 0.12em;
      text-transform: uppercase; color: var(--sc-fg-2); white-space: nowrap; }
    .pick-preview-hint { font-size: max(0.68rem, var(--sc-fs-floor)); color: var(--sc-fg-2); max-width: 220px; }
    .pick-count { margin: 0 0 0 auto; font-size: max(11px, var(--sc-fs-floor)); color: var(--sc-fg-2); align-self: center; }

    /* -- Scope switch: chips, not slabs -------------------------------------
       Mollywator draws the two switches as a row of small uppercase chips whose
       ACTIVE member is accent TEXT on a tinted ground (.seg part-02:11-13,
       .btn / .btn.on part-02:159-160). The shared sc-segmented control paints
       the active segment as a solid accent block at 48px instead, which put two
       heavy cyan slabs in the picker head. Re-dressed HERE, scoped to the
       picker, so the shared component keeps its markup, roving tabindex and
       radio-group arrow keys untouched.
       .btn padding .28rem .6rem at the mock's 13px root = 4px 8px. */
    .pick-seg sc-segmented ::ng-deep .seg { border-radius: 3px; background: transparent; }
    .pick-seg sc-segmented ::ng-deep .seg-btn { padding: 4px 8px;
      font-size: max(10px, var(--sc-fs-floor)); letter-spacing: 0.12em; text-transform: uppercase; }
    .pick-seg sc-segmented ::ng-deep .seg-btn.active,
    .pick-seg sc-segmented ::ng-deep .seg-btn.active:hover {
      background: color-mix(in srgb, var(--sc-accent) 18%, transparent);
      color: var(--sc-accent); font-weight: inherit; }
    /* The concept chip is ~24px tall. That is below the app's touch floor, so
       it only applies to a mouse - a coarse pointer keeps the shared control's
       48px segments (src/styles.scss), exactly as .stage-actions .btn does. */
    @media (pointer: fine) {
      .pick-seg sc-segmented ::ng-deep .seg-btn { min-height: 24px; }
    }

    .pick-cols { position: relative; align-self: flex-end; }
    .pick-cols-sum { cursor: pointer; padding: 6px 10px; border-radius: 6px; background: var(--sc-bg-0);
      border: 1px solid var(--sc-border); color: var(--sc-fg-1); font-size: max(0.76rem, var(--sc-fs-floor)); list-style: none; }
    .pick-cols-sum { min-block-size: var(--sc-tap-min); }
    .pick-cols-sum:focus-visible, .pc-reset:focus-visible, .fc button:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .pick-cols-sum::-webkit-details-marker { display: none; }
    .pick-cols-pop { position: absolute; top: calc(100% + 4px); left: 0; z-index: 6;
      /* The host is capped at its containing block (the narrow button, .sc-popup caps it at 100%): give it the menu width, so labels are not cut off. */
      inline-size: min(var(--sc-ov-menu), calc(100vw - 2 * var(--sc-space-4))); max-inline-size: none; }
    /* Phone: the menu opens inline below the button (full toolbar width) instead of hanging off the screen edge. */
    @media (max-width: 720px) {
      .pick-cols-pop { position: static; inline-size: 100%; margin-top: var(--sc-space-1); }
    }
    .pc-body { display: flex; flex-direction: column; gap: 3px; max-height: min(320px, 45dvh); overflow-y: auto; }
    .pc-row { display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; }
    .pc-row.off { color: var(--sc-fg-2); cursor: not-allowed; }
    /* LOW-6: the unavailable columns render as a disabled fieldset group, not
       individually-disabled checkboxes scattered through the live list. */
    .pc-unavail-group { border: none; margin: 4px 0 0; padding: 4px 0 0; display: flex; flex-direction: column; gap: 3px;
      border-top: 1px dashed var(--sc-border); }
    .pc-unavail { margin: 0 0 2px; padding: 0; font-size: 11px; color: var(--sc-fg-2); font-style: italic; }
    .pc-reset { margin-top: 6px; padding: 4px 8px; border-radius: 4px; background: transparent;
      border: 1px solid var(--sc-border); color: var(--sc-fg-2); font: inherit; font-size: 11px; cursor: pointer; align-self: flex-start;
      min-block-size: var(--sc-tap-min); }

    /* MEDIUM-5: the column-menu popover used to be an absolutely-positioned
       child of the th cell, so this scroll box had to drop its own clipping
       (overflow: visible) while a menu was open — which also dropped it as a
       scroll CONTAINER, forgetting scrollLeft/scrollTop (a table scrolled
       sideways snapped back to the Bauteil column the moment a menu was
       opened) and letting the sticky header re-resolve against the next
       scrolling ancestor. sc-column-menu now portals its panel through CDK's
       Overlay (see column-menu.component.ts), so .pick-scroll never has to
       relax its overflow at all — it stays a normal, always-scrollable
       container regardless of any open menu. */
    .pick-scroll { min-height: 0; overflow: auto; border: 1px solid var(--sc-border); border-radius: var(--radius-md, 4px); flex: 1 1 auto; }
    /* Concept table.wt part-01:621-622 - 11px body, and a 9px / .08em head
       that must NOT wrap: without white-space:nowrap a two-word column title
       broke over two lines and doubled the height of the whole header band.
       padding .3rem .35rem of a 13px root = 4px 5px; the head's bottom rule is
       accent-dim (--m-cy-dim), not the neutral border. */
    .wt { min-inline-size: 1080px; width: 100%; border-collapse: collapse; font-size: max(11px, var(--sc-fs-floor));
      font-variant-numeric: tabular-nums; }
    .wt thead th { position: sticky; top: 0; z-index: 2; background: var(--sc-bg-2);
      border-bottom: 1px solid color-mix(in srgb, var(--sc-accent) 62%, var(--sc-bg-0));
      padding: 4px 5px; text-align: right; white-space: nowrap; font-weight: 500;
      font-size: max(9px, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.08em; color: var(--sc-fg-2); }
    /* sc-column-menu's unit suffix carries its own 11px floor, which would
       outsize the 9px head it hangs off. */
    .wt thead th sc-column-menu ::ng-deep .unit { font-size: max(9px, var(--sc-fs-floor)); }
    .wt th.c-name { text-align: left; position: sticky; left: 0; z-index: 4; }
    .wt td.c-name { position: sticky; left: 0; z-index: 3; background: var(--sc-bg-1); }

    .pick-row { border-bottom: 1px solid color-mix(in srgb, var(--sc-border) 55%, transparent); cursor: pointer; }
    .pick-row:hover { background: color-mix(in srgb, var(--sc-accent) 7%, transparent); }
    .pick-row:hover td.c-name { background: color-mix(in srgb, var(--sc-accent) 7%, var(--sc-bg-1)); }
    .pick-row.cur { background: color-mix(in srgb, var(--sc-warn) 8%, transparent); }
    .pick-row.cur td.c-name { background: color-mix(in srgb, var(--sc-warn) 14%, var(--sc-bg-0)); }

    td.c-name { padding: 4px 5px; min-inline-size: 14rem; }
    .pick-path { display: inline-flex; margin-inline-start: auto; }
    .pick-detail { position: absolute; inset-inline-end: 4px; top: 50%; transform: translateY(-50%); display: inline-flex; align-items: center; justify-content: center;
      min-width: 28px; min-height: max(28px, var(--sc-tap-min)); border-radius: 6px; color: var(--sc-fg-2);
      border: 1px solid var(--sc-border); text-decoration: none; }
    .pick-detail:hover, .pick-detail:focus-visible { color: var(--sc-accent); border-color: var(--sc-accent); text-decoration: none; }
    td.c-name:has(.pick-detail) { padding-inline-end: 40px; }
    /* The baseline stays visible under the sticky head while the rest scrolls. */
    .pick-row.pinned td { position: sticky; top: 34px; z-index: 1; background: color-mix(in srgb, var(--sc-warn) 14%, var(--sc-bg-1)); }
    .pick-row.pinned td.c-name { z-index: 3; }
    .pick-ident { display: flex; flex-direction: column; gap: 1px; min-width: 0; margin-left: 4px; }
    .pick-name { font-size: 0.8rem; color: var(--sc-fg-0); overflow-wrap: break-word; word-break: normal; display: inline-flex; align-items: center; gap: 6px; }
    .pick-meta { font-size: max(0.64rem, var(--sc-fs-floor)); color: var(--sc-fg-2); overflow-wrap: break-word; }
    .size-tag { font-size: max(0.62rem, var(--sc-fs-floor)); font-weight: 600; padding: 1px 6px; border-radius: 4px;
      color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 12%, transparent);
      border: 1px solid color-mix(in srgb, var(--sc-accent) 45%, transparent); }
    .tag.eq { white-space: nowrap; font-size: max(0.54rem, var(--sc-fs-floor)); text-transform: uppercase; padding: 0 5px; border-radius: 3px;
      color: var(--sc-accent); border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, transparent);
      background: color-mix(in srgb, var(--sc-accent) 14%, transparent); }

    td.c-num { position: relative; padding: 4px 5px; text-align: right; color: var(--sc-fg-1); white-space: nowrap; }
    td.c-num.gapc { color: var(--sc-fg-2); }
    /* Concept .cellbar part-02:5-7 - a 3px METER on its own line UNDER the
       number (track + accent fill + a 1px gold optimum tick, .18rem = 2px clear
       of the text), not the 20% accent wash that used to flood the whole cell
       and swallow the value. The track is the cell's own ::before so it shares
       the fill's containing block and the two line up to the pixel. */
    td.c-num:has(.bar) { padding-bottom: 9px; }
    td.c-num:has(.bar)::before { content: ''; position: absolute; inset-inline: 0; bottom: 4px;
      block-size: 3px; border-radius: 2px; background: color-mix(in srgb, var(--sc-fg-2) 26%, transparent); }
    .bar { position: absolute; inset-inline-start: 0; top: auto; bottom: 4px; block-size: 3px;
      border-radius: 2px; background: var(--sc-accent); }
    .opt { position: absolute; inset-inline-end: 0; top: auto; bottom: 3px; inline-size: 1px;
      block-size: 5px; background: var(--sc-warn); }
    /* No spread in the column means no meter, and then the optimum tick has
       nothing left to mark. */
    td.c-num:not(:has(.bar)) > .opt { display: none; }
    .cell { position: relative; }
    .cell.d.up { color: var(--sc-success); }
    .cell.d.down { color: var(--sc-warning); }

    .pick-note { margin: 2px 0 0; font-size: 11px; color: var(--sc-fg-2); }
    .pick-note.baseline-note { color: var(--sc-warn); }
    .pick-sorthint { margin: 4px 0 0; font-size: max(11px, var(--sc-fs-floor)); color: var(--sc-fg-2); font-style: italic; }
    .fc-list { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
    .fc { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px;
      border: 1px solid color-mix(in srgb, var(--sc-accent) 62%, var(--sc-bg-0));
      background: color-mix(in srgb, var(--sc-accent) 10%, transparent); color: var(--sc-accent); font-size: 11px; }
    .fc button { background: transparent; border: none; color: inherit; cursor: pointer; font: inherit; padding: 0;
      min-block-size: var(--sc-tap-min); min-inline-size: var(--sc-tap-min); }

    .pick-cues { display: flex; justify-content: space-between; font-size: 11px; color: var(--sc-fg-2); margin-top: 2px; }

    .pick-missing { margin: 0; font-size: 11px; color: var(--sc-fg-2); font-style: italic; }

    @media (max-width: 720px) {
      .pick-scope { flex-direction: column; flex-wrap: nowrap; align-items: stretch; }
      /* Phone: label above its switch, the switch spans the column and scrolls inside its own pill
         when the labels are wider than the screen, the hint wraps below - nothing runs off the edge. */
      .pick-seg { flex-wrap: wrap; min-inline-size: 0; }
      .pick-seg-label { flex: 1 0 100%; }
      .pick-seg sc-segmented { display: block; inline-size: 100%; }
      .pick-preview-hint { flex: 1 0 100%; max-width: none; }
      .pick-search { flex: 0 0 auto; min-width: 0; max-inline-size: 100%; }
      .pick-count { align-self: flex-start; }
      .pick-cols { align-self: stretch; min-inline-size: 0; }
      .pick-cols-sum { align-self: flex-start; }
      .pick-count { margin-left: 0; }
    }
  `],
})
export class CodexSwapPickerComponent {
  private readonly svc = inject(CodexService);
  private readonly source = inject(CodexSwapCandidatesService);
  private readonly i18n = inject(TranslateService);
  private readonly zone = inject(NgZone);
  /** Shell beta: detail-page icon link per row, baseline pinned under the header. */
  protected readonly shell = inject(BetaService).isEnabled('shell');

  /**
   * Signal-tracked UI language, so the strings this component resolves outside
   * a `| translate` pipe still re-render on a language switch (#50).
   */
  private readonly lang = signal(this.i18n.getCurrentLang());

  /** The hardpoint to explore; `null` renders nothing (closed). */
  readonly target = input<SwapTarget | null>(null);
  readonly closed = output<void>();
  /** A row was picked, or "Slot leeren" — the host applies it. */
  readonly picked = output<SwapPick>();

  readonly NAME_KEY = NAME_SORT_KEY;
  readonly DELTA_KEY = DELTA_SORT_KEY;
  readonly catalogue = SWAP_VALUE_CATALOGUE;
  readonly TYPE_ALL = TYPE_ALL;

  readonly loading = signal(false);
  readonly error = signal(false);
  readonly candidates = signal<SwapCandidate[]>([]);
  readonly query = signal('');
  readonly scope = signal<SwapScope>('sameClass');
  readonly baseline = signal<SwapBaseline>('fitted');
  readonly chooser = signal<SwapColumnChooser>(this.loadColumns());
  readonly columnMenu = signal<ColumnMenuState>(EMPTY_COLUMN_MENU_STATE);
  /**
   * Part-type filter (E-main-gap #40): the attach types this hardpoint
   * actually queried for, and the one the user narrowed to. Independent of
   * `scope` — a missile rack has no weapon family to switch between, but may
   * still accept several distinct component types.
   */
  readonly portTypes = signal<string[]>([]);
  readonly typeFilter = signal<string>(TYPE_ALL);
  /** The column chooser menu (an `sc-popup kind="menu"` under its button). */
  readonly colsOpen = signal(false);

  /** Rail eyebrow: "Slot · S3". */
  eyebrow(t: SwapTarget): string {
    return [this.slotLabel(t), t.size != null ? `S${t.size}` : ''].filter(Boolean).join(' · ');
  }

  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');
  private readonly motion = viewChild(ScPopupMotionDirective);
  private dismissing = false;

  /** Close through the popup motion (a collapse to a line, about half the open time), then tell the host. */
  dismiss(): void {
    const m = this.motion();
    if (!m) { this.closed.emit(); return; }
    if (this.dismissing) return;
    this.dismissing = true;
    // A rejected or never-settling exit must not leave the picker unable to close: finish either way.
    const safety = new Promise<void>((resolve) => setTimeout(resolve, 1500));
    void Promise.race([m.exit().catch(() => undefined), safety]).then(() => { this.dismissing = false; this.closed.emit(); });
  }
  private loadToken = 0;

  /** Value keys that get a magnitude bar (MASTER §9: Alpha, DPS only). */
  readonly barKeys = new Set(['codex.equipped.alphaDamage', 'codex.equipped.dps']);

  /** ≤640px: the column set collapses to name + Δ + DPS + Alpha (UI spec phone state). */
  private static readonly PHONE_COLUMNS: readonly string[] = [
    DELTA_SORT_KEY,
    'codex.equipped.dps',
    'codex.equipped.alphaDamage',
  ];

  private readonly isPhone = signal(
    typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia('(max-width: 720px)').matches : false,
  );

  constructor() {
    this.i18n.onLangChange.pipe(takeUntilDestroyed()).subscribe((e) => this.lang.set(e.lang));

    if (typeof globalThis.matchMedia === 'function') {
      const mq = globalThis.matchMedia('(max-width: 720px)');
      fromEvent<MediaQueryListEvent>(mq, 'change')
        .pipe(takeUntilDestroyed())
        .subscribe((e) => this.isPhone.set(e.matches));
    }

    ensurePopupMotionStyles(inject(EnvironmentInjector));
    inject(DestroyRef).onDestroy(() => {
      this.stopRamp();
      this.dropPrepared();
    });

    effect(() => {
      const t = this.target();
      this.loadToken += 1;
      this.candidates.set([]);
      this.query.set('');
      this.scope.set('sameClass');
      this.baseline.set('fitted');
      this.typeFilter.set(TYPE_ALL);
      this.portTypes.set([]);
      this.columnMenu.set(EMPTY_COLUMN_MENU_STATE);
      this.error.set(false);
      this.stopRamp();
      this.rowCap.set(Infinity);
      if (!t) return;
      const ready = this.takePrepared(t);
      if (ready) {
        // Built on the card's press: the plate's first frame already has its table.
        this.portTypes.set(ready.types);
        this.showCandidates(ready.rows);
        return;
      }
      void this.load(t, this.loadToken);
    });

    // The search field takes focus. When it is there with the dialog's first render, [scDialog] focuses it
    // (cdkFocusInitial) in the layout it reads anyway. When it comes later (the list loaded after the open),
    // it is focused after the next frame: a focus() right in the render forced a second full layout of the
    // freshly built table inside the open (about 40 ms, r6 popup frames).
    effect(() => {
      const input = this.search()?.nativeElement;
      if (!input || (this.candidates().length === 0 && !this.loading())) return;
      if (typeof requestAnimationFrame !== 'function') { input.focus(); return; }
      this.zone.runOutsideAngular(() => requestAnimationFrame(() => setTimeout(() => {
        if (input.isConnected && document.activeElement !== input) input.focus({ preventScroll: true });
      })));
    });
  }

  // ── data ───────────────────────────────────────────────────────────────────

  /** Load the candidates for the open target again after a failure. */
  retry(): void {
    const t = this.target();
    if (!t) return;
    this.loadToken += 1;
    this.error.set(false);
    void this.load(t, this.loadToken);
  }

  private async load(t: SwapTarget, token: number): Promise<void> {
    this.loading.set(true);
    try {
      const built = await this.build(t, () => token !== this.loadToken);
      if (!built) return;
      this.portTypes.set(built.types);
      this.showCandidates(built.rows);
    } catch (error) {
      logWarn('codex', 'swap candidates failed', error);
      if (token === this.loadToken) this.error.set(true);
    } finally {
      if (token === this.loadToken) this.loading.set(false);
    }
  }

  // ── prepared on press ──────────────────────────────────────────────────────

  /**
   * The press (pointerdown / focus) on a slot card that opens this picker: load and build its
   * candidate rows now, so the open does not spend its first frames on the query, the row
   * build and a loading state before the table. Nothing is shown; an entry the reader does
   * not open within PREPARED_TTL_MS is dropped.
   */
  prepare(t: SwapTarget): void {
    if (this.target()) return;
    const key = preparedKey(t);
    if (this.prepared?.key === key) return;
    this.dropPrepared();
    const entry: PreparedPick = { key, result: null, timer: null };
    this.prepared = entry;
    entry.timer = setTimeout(() => {
      if (this.prepared === entry) this.dropPrepared();
    }, PREPARED_TTL_MS);
    this.build(t, () => this.prepared !== entry)
      .then((r) => {
        if (this.prepared === entry) entry.result = r;
      })
      .catch(() => {
        // The open loads again and shows the error state with retry.
        if (this.prepared === entry) this.dropPrepared();
      });
  }

  private prepared: PreparedPick | null = null;

  private takePrepared(t: SwapTarget): BuiltPick | null {
    const p = this.prepared;
    const hit = p && p.key === preparedKey(t) ? p.result : null;
    this.dropPrepared();
    return hit;
  }

  private dropPrepared(): void {
    if (this.prepared?.timer != null) clearTimeout(this.prepared.timer);
    this.prepared = null;
  }

  // ── first draw in slices ───────────────────────────────────────────────────

  /**
   * How many table rows are in the DOM. A fresh list starts with FIRST_ROWS and grows by
   * ROW_SLICE per frame: the plate's fill starts only at 42 % of 900 ms, so
   * the whole table is built across those frames instead of in the open's first one, and the
   * cascade (rows from 1000 ms on) sees the finished table.
   */
  readonly rowCap = signal(Infinity);
  readonly shownRows = computed<SwapCandidate[]>(() => {
    const rows = this.rows();
    const cap = this.rowCap();
    return cap >= rows.length ? rows : rows.slice(0, cap);
  });
  private rampFrame = 0;

  private showCandidates(rows: SwapCandidate[]): void {
    this.stopRamp();
    if (rows.length > FIRST_ROWS && typeof requestAnimationFrame === 'function') {
      this.rowCap.set(FIRST_ROWS);
      this.zone.runOutsideAngular(() => {
        const step = (): void => {
          const next = this.rowCap() + ROW_SLICE;
          if (next >= this.rows().length) {
            this.rampFrame = 0;
            this.zone.run(() => this.rowCap.set(Infinity));
            return;
          }
          this.zone.run(() => this.rowCap.set(next));
          this.rampFrame = requestAnimationFrame(step);
        };
        this.rampFrame = requestAnimationFrame(step);
      });
    } else {
      this.rowCap.set(Infinity);
    }
    this.candidates.set(rows);
  }

  private stopRamp(): void {
    if (this.rampFrame) cancelAnimationFrame(this.rampFrame);
    this.rampFrame = 0;
  }

  /** Query and build the candidate rows of a target; null when `stale()` turned true meanwhile. */
  private async build(t: SwapTarget, stale: () => boolean): Promise<BuiltPick | null> {
    const installedName = t.className;
    // One call through codex_swap_candidates, cached per build and shared by
    // identical hardpoints (#244) — see CodexSwapCandidatesService.
    const data = await this.source.load({
      installed: installedName,
      types: t.attachTypes ?? [],
      size: t.size,
    });
    if (stale()) return null;
    const installed = installedName ? data.payloads.get(installedName) : undefined;
    const attachType = (installed?.payload as { attachType?: string | null } | undefined)?.attachType;
    const types = attachType ? [attachType] : (t.attachTypes ?? []).filter(Boolean);
    if (types.length === 0) return { types, rows: [] };

    // The factory part is not part of the cache key (identical hardpoints
    // share a list whatever they shipped with). It is nearly always in the
    // list already; only when it is not is it fetched on its own.
    let payloads = data.payloads;
    let ammo = data.ammo;
    const factory = t.factoryClassName;
    if (factory && !payloads.has(factory)) {
      const extra = await this.svc.getEntityPayloads([factory]);
      const extraAmmo = await this.svc.getAmmoPayloads(
        ammoClassNamesFor([factory], (cn) => extra.get(cn)?.payload),
      );
      if (stale()) return null;
      payloads = new Map([...payloads, ...extra]);
      ammo = new Map([...ammo, ...extraAmmo]);
    }

    // The game ships a Low Poly proxy next to a real part; same name, same stats, no purpose here (U4).
    const items = data.items.filter(
      (it) => it.classNameSlug === installedName || it.classNameSlug === factory || !isLowPolyProxy(it),
    );
    const seedNames = [installedName, factory].filter((n): n is string => !!n);
    const rows = items.map((it) =>
      this.toCandidate(it, payloads, ammo, it.classNameSlug === installedName),
    );
    for (const extra of seedNames) {
      if (items.some((i) => i.classNameSlug === extra)) continue;
      if (rows.some((r) => r.className === extra)) continue;
      const hit = payloads.get(extra);
      if (!hit) continue;
      rows.unshift(
        this.toCandidate(
          {
            kind: hit.kind,
            classNameSlug: extra,
            nameLocalized: extra === installedName ? t.name : null,
            manufacturerCode: null,
            size: t.size,
            subType: (hit.payload as { subType?: string | null } | undefined)?.subType ?? null,
            grade: null,
          },
          payloads,
          ammo,
          extra === installedName,
        ),
      );
    }

    return { types, rows };
  }

  private toCandidate(
    it: CompatibleItem,
    payloads: Map<string, { kind: CodexKind; payload: unknown }>,
    ammo: Map<string, unknown>,
    equipped: boolean,
  ): SwapCandidate {
    const hit = payloads.get(it.classNameSlug);
    return buildSwapCandidate({
      className: it.classNameSlug,
      kind: hit?.kind ?? it.kind,
      nameLocalized: it.nameLocalized,
      manufacturerCode: it.manufacturerCode,
      size: it.size,
      grade: it.grade,
      subType: it.subType,
      payload: hit?.payload ?? null,
      ammoPayload: ammo.get(ammoClassNameFor(it.classNameSlug, hit?.payload) ?? ''),
      equipped,
    });
  }

  // ── column chooser persistence ───────────────────────────────────────────

  private loadColumns(): SwapColumnChooser {
    try {
      if (typeof localStorage === 'undefined') return DEFAULT_SWAP_COLUMN_CHOOSER;
      const raw = localStorage.getItem(COLUMN_STORAGE_KEY);
      if (!raw) return DEFAULT_SWAP_COLUMN_CHOOSER;
      const parsed = JSON.parse(raw) as { visible?: unknown };
      if (!Array.isArray(parsed.visible)) return DEFAULT_SWAP_COLUMN_CHOOSER;
      const known = new Set(SWAP_VALUE_CATALOGUE.map((v) => v.key));
      const visible = parsed.visible.filter((v): v is string => typeof v === 'string' && known.has(v));
      return visible.includes(NAME_SORT_KEY) ? { visible } : { visible: [NAME_SORT_KEY, ...visible] };
    } catch {
      return DEFAULT_SWAP_COLUMN_CHOOSER;
    }
  }

  private saveColumns(state: SwapColumnChooser): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // best-effort — a blocked/full localStorage never breaks the picker
    }
  }

  // ── derived view state ─────────────────────────────────────────────────────

  private readonly fitted = computed(() =>
    this.candidates().find((c) => c.className === this.target()?.className),
  );

  readonly scopeOptions = computed<ScSegmentOption[]>(() => {
    this.lang();
    return swapScopeOptions(this.candidates(), this.fitted())
      .filter((o) => o.available)
      .map((o) => ({
        value: o.scope,
        label: this.i18n.instant(o.labelKey, this.resolveScopeParams(o.scope, o.params)) as string,
      }));
  });

  /** Translates the raw damage-channel id `sameFamily` carries into a word. */
  private resolveScopeParams(scope: SwapScope, params: Record<string, string | number>): Record<string, string | number> {
    if (scope === 'sameClass' && typeof params['class'] === 'string') return { ...params, class: this.term(params['class']) };
    if (scope !== 'sameFamily') return params;
    const family = params['family'];
    if (typeof family !== 'string' || !family) return params;
    const labelKey = DAMAGE_FAMILY_LABEL_KEY[family];
    return { ...params, family: labelKey ? (this.i18n.instant(labelKey) as string) : family };
  }

  readonly baselineOptions = computed<ScSegmentOption[]>(() => {
    const opts: ScSegmentOption[] = [{ value: 'fitted', labelKey: 'codex.picker.baseline.equipped' }];
    // `Ab Werk` is omitted rather than shown disabled — sc-segmented has no
    // disabled-option affordance, and offering a baseline nothing resolves to
    // would be a dead choice (B-C14).
    if (this.target()?.factoryClassName) opts.push({ value: 'factory', labelKey: 'codex.picker.baseline.factory' });
    return opts;
  });

  readonly baselineClass = computed<string | null>(() =>
    baselineClassName(this.baseline(), {
      fittedClassName: this.target()?.className ?? null,
      factoryClassName: this.target()?.factoryClassName ?? null,
    }),
  );

  /** Scope chip label under the table (Concept #g3) — mirrors the active segment. */
  readonly scopeChip = computed<{ label: string } | null>(() => {
    if (this.scope() === 'allSize') return null;
    const opt = this.scopeOptions().find((o) => o.value === this.scope());
    return opt ? { label: opt.label ?? '' } : null;
  });

  readonly scoped = computed<SwapCandidate[]>(() =>
    applySwapScope(this.candidates(), this.fitted(), this.scope()),
  );

  /** True only when the current scope actually holds more than one distinct
   * item ARCHETYPE (Laser Repeater / Cannon / …) — main's part-type filter
   * split on `c.archetype`, not on the coarser `attachType` a port declares
   * (E-main-gap #40). Ordinary fitted weapon ports commonly carry several
   * archetypes and get the control; a port that only ever accepts one never
   * shows it. */
  readonly showTypeFilter = computed<boolean>(() => {
    const archetypes = new Set(this.scoped().map((c) => c.archetype).filter((a): a is string => !!a));
    return archetypes.size > 1;
  });

  /** "All" plus one option per archetype actually present in the current
   * scope, each carrying a live count (main's facet pills, restored as a
   * segmented control to match this table's other scope-bar controls). */
  readonly typeFilterOptions = computed<ScSegmentOption[]>(() => {
    if (!this.showTypeFilter()) return [];
    this.lang();
    const counts = new Map<string, number>();
    for (const c of this.scoped()) {
      if (!c.archetype) continue;
      counts.set(c.archetype, (counts.get(c.archetype) ?? 0) + 1);
    }
    const opts: ScSegmentOption[] = [
      { value: TYPE_ALL, label: this.i18n.instant('codex.swap.filterAll') as string },
    ];
    for (const type of [...counts.keys()].sort()) {
      opts.push({ value: type, label: `${this.term(type)} (${counts.get(type)})` });
    }
    return opts;
  });

  /** Removable chip for the active type filter, mirroring `scopeChip`. */
  readonly typeFilterChip = computed<{ label: string } | null>(() => {
    const tf = this.typeFilter();
    if (tf === TYPE_ALL) return null;
    const opt = this.typeFilterOptions().find((o) => o.value === tf);
    return { label: opt?.label ?? tf };
  });

  readonly typeScoped = computed<SwapCandidate[]>(() => {
    const tf = this.typeFilter();
    if (tf === TYPE_ALL) return this.scoped();
    return this.scoped().filter((c) => c.archetype === tf);
  });

  /** LOW-1 (main parity, `pruneSwapFilters`): a type filter that no longer
   * occurs after a scope change (e.g. `sameClass` → `sameFamily` dropped the
   * archetype the user narrowed to) resets to "all" instead of leaving the
   * table silently empty with a stale segmented value. */
  private readonly pruneTypeFilter = effect(() => {
    const tf = this.typeFilter();
    if (tf === TYPE_ALL) return;
    const opts = this.typeFilterOptions();
    if (!opts.some((o) => o.value === tf)) this.typeFilter.set(TYPE_ALL);
  });

  readonly searched = computed<SwapCandidate[]>(() => {
    const scoped = this.typeScoped();
    const matches = searchMatcher(this.query());
    if (!matches) return scoped;
    // Shared Codex search dialect (codex-search.ts): same tokens, diacritics
    // and separator rules as every other Codex search box.
    return scoped.filter((c) => matches(c.name, c.manufacturerCode, ...c.damageChannels));
  });

  /** Column keys the extract has no source for at all — omitted + named in the footer. */
  private readonly unavailableKeys = computed<Set<string>>(
    () => new Set(swapMissingSourceColumns(this.candidates(), SWAP_VALUE_CATALOGUE.map((v) => v.key))),
  );

  readonly unavailable = this.unavailableKeys;

  readonly missingColumnsText = computed<string | null>(() => {
    const missing = swapMissingSourceColumns(this.candidates(), this.wantedColumns());
    if (missing.length === 0) return null;
    this.lang();
    return missing.map((k) => this.i18n.instant(k) as string).join(', ');
  });

  private columnDefFor(key: string): ColumnDef<SwapCandidate> {
    const def = swapValueDef(key);
    const direct = key === DELTA_SORT_KEY
      ? (c: SwapCandidate) => this.deltaColumn().get(c.className) ?? null
      : DIRECT_ACCESSORS[key];
    return {
      key,
      labelKey: key === NAME_SORT_KEY ? 'codex.picker.col.name' : key,
      kind: def?.categorical ? 'categorical' : 'numeric',
      accessor: direct ?? ((c) => c.stats[key]?.value ?? null),
      lowerIsBetter: def?.lowerIsBetter,
    };
  }

  /** True while the chooser still holds the untouched, persisted default 17-column set
   * (the weapon `#g3` set is the only shape the chooser is ever seeded or reset to). */
  private readonly chooserIsDefault = computed<boolean>(() => {
    const visible = this.chooser().visible;
    return (
      visible.length === DEFAULT_SWAP_COLUMNS.length && visible.every((k, i) => k === DEFAULT_SWAP_COLUMNS[i])
    );
  });

  /**
   * ≤640px the table carries three value columns at most. For a weapon port
   * those are the UI spec's own Δ + DPS + Alpha; no other port kind has any of
   * them, so it takes the first three of its own kind-aware default rather
   * than a table of dashes.
   */
  private phoneColumnsFor(candidates: readonly SwapCandidate[]): readonly string[] {
    if (isWeaponCandidateSet(candidates)) return CodexSwapPickerComponent.PHONE_COLUMNS;
    return defaultSwapColumnsFor(candidates).slice(0, CodexSwapPickerComponent.PHONE_COLUMNS.length);
  }

  /**
   * The column keys this port wants, before availability filtering — the ONE
   * source the table, the chooser popover, the footer and `toggleColumn` all
   * read. While the chooser is untouched that is the port-kind-aware default
   * (D24); once the user has picked columns themselves their selection wins
   * verbatim. Letting these diverge is what made the popover show the weapon
   * set while the table rendered shield columns.
   */
  readonly wantedColumns = computed<readonly string[]>(() => {
    if (!this.chooserIsDefault()) return this.chooser().visible;
    const candidates = this.candidates();
    return this.isPhone()
      ? [NAME_SORT_KEY, ...this.phoneColumnsFor(candidates)]
      : defaultSwapColumnsFor(candidates);
  });

  /** Visible columns — {@link wantedColumns} minus the ones with no data source at all. */
  readonly displayColumns = computed<(SwapValueDef & { def: ColumnDef<SwapCandidate> })[]>(() => {
    const candidates = this.candidates();
    const wanted = this.wantedColumns();
    const missing = new Set(swapMissingSourceColumns(candidates, wanted));
    return wanted
      .filter((k) => k !== NAME_SORT_KEY && !missing.has(k))
      .map((k) => ({ ...(swapValueDef(k) as SwapValueDef), def: this.columnDefFor(k) }));
  });

  private readonly allMenuColumns = computed<ColumnDef<SwapCandidate>[]>(() => [
    this.columnDefFor(NAME_SORT_KEY),
    ...this.displayColumns().map((c) => c.def),
  ]);

  /** Which "—" note the shown table needs: Ammo on an energy weapon, Spread, both or none. */
  readonly dashNoteKey = computed<string | null>(() => {
    const cols = new Set(this.displayColumns().map((c) => c.key));
    const rows = this.rows();
    const dash = (key: string) => cols.has(key) && rows.some((c) => swapCellState(c, key) === 'notApplicable');
    const ammo = dash('codex.picker.col.ammo');
    const spread = dash('codex.picker.col.spread');
    if (ammo && spread) return 'codex.picker.dashNote';
    if (ammo) return 'codex.picker.dashNoteAmmo';
    return spread ? 'codex.picker.dashNoteSpread' : null;
  });

  /**
   * The slot in words for the head: the port name without its engine prefix ("Hardpoint Cooler Left" →
   * "Cooler Left"); a bare class port ("Hardpoint Class 2", a gun inside a mount) names what it holds — the
   * weapon type ("Gatling"), else the attach type ("Schiffswaffe").
   */
  slotLabel(t: SwapTarget): string {
    const bare = t.port.replace(/^hardpoint[\s_-]*/i, '').trim();
    if (bare && !/^class\s*\d+$/i.test(bare)) return this.term(bare);
    const types = t.rawTypes?.length ? t.rawTypes : (t.attachTypes ?? []);
    const weaponKey = types.includes('WeaponGun') ? partTypeKey('weapons', t.className) : null;
    if (weaponKey) return this.i18n.instant(weaponKey);
    const typed = types.length ? attachTypeLabel(types[0], (k) => this.i18n.instant(k)) : null;
    return typed ?? this.term(bare || t.port);
  }

  /**
   * A game word in the UI language (round-7 E1): the whole phrase when it has a key ("Power Plant" →
   * "Generator", "Ballistic Gatling"), else word by word ("Cooler Left" → "Kühler links"). A word
   * without a key stays as the game spells it — a product name is not translated.
   */
  term(label: string | null | undefined): string {
    if (!label) return '';
    this.lang();
    const look = (raw: string): string | null => {
      const id = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!id) return null;
      const key = `codex.picker.term.${id}`;
      const hit = this.i18n.instant(key) as string;
      return hit && hit !== key ? hit : null;
    };
    const whole = look(label);
    if (whole) return whole;
    const words = label.split(/[\s_]+/).filter(Boolean);
    const out: string[] = [];
    for (let i = 0; i < words.length; i++) {
      const pair = i + 1 < words.length ? look(`${words[i]}${words[i + 1]}`) : null;
      if (pair) { out.push(pair); i++; continue; }
      out.push(look(words[i]) ?? words[i]);
    }
    return out.join(' ');
  }

  readonly rows = computed<SwapCandidate[]>(() =>
    applyColumnMenu(this.searched(), this.allMenuColumns(), this.columnMenu()),
  );

  // The baseline is a property of the PORT, not of the current filter — a
  // factory Cannon fitted under "Nur Repeater" must still price every row
  // against it (B-C14), so the map is built over every candidate, not `rows()`.
  readonly deltaColumn = computed(() =>
    swapDeltaColumn(this.candidates(), SUSTAINED_DPS_KEY, this.baselineClass()),
  );

  /** True when the active Δ baseline is filtered out of the visible rows. */
  readonly baselineOutOfSet = computed<boolean>(() => {
    const base = this.baselineClass();
    if (base === null) return false;
    return !this.rows().some((c) => c.className === base);
  });

  readonly chips = computed<ColumnFilterChip[]>(() =>
    activeFilterChips(this.allMenuColumns(), this.columnMenu()),
  );

  private barsCache = new Map<string, Map<string, { percent: number | null; optimum: boolean }>>();
  barOf(key: string, c: SwapCandidate): { percent: number | null; optimum: boolean } | undefined {
    let m = this.barsCache.get(key);
    if (!m || this.barsCacheRows !== this.rows()) {
      m = swapValueBars(this.rows(), this.candidates(), key);
      this.barsCache.set(key, m);
      this.barsCacheRows = this.rows();
    }
    return m.get(c.className);
  }
  private barsCacheRows: SwapCandidate[] | null = null;

  /** Columns beyond the ones a 1080px window shows fully at once (concept: 8 incl. name). */
  private static readonly VISIBLE_WITHOUT_SCROLL = 7;

  /** Off-screen column labels, joined for the horizontal scroll cue (B-C17). */
  readonly overflowColumnLabels = computed<string>(() => {
    this.lang();
    return this.displayColumns()
      .slice(CodexSwapPickerComponent.VISIBLE_WITHOUT_SCROLL)
      .map((c) => this.i18n.instant(c.key) as string)
      .join(', ');
  });

  // ── column head interaction ────────────────────────────────────────────────

  sortDirOf(key: string): SortDir | null {
    const s = this.columnMenu().sort;
    return s?.key === key ? s.dir : null;
  }

  rangeOf(key: string): { min: number | null; max: number | null } | null {
    const f = this.columnMenu().filters[key];
    return f && f.kind === 'numeric' ? { min: f.min, max: f.max } : null;
  }

  facetsOf(key: string): ColumnFacet[] {
    if (key === NAME_SORT_KEY) return [];
    const col = this.allMenuColumns().find((c) => c.key === key);
    if (!col || col.kind !== 'categorical') return [];
    return columnFacets(this.searched(), col, this.columnMenu(), this.allMenuColumns());
  }

  hasFilter(key: string): boolean {
    return !!this.columnMenu().filters[key];
  }

  /** LOW-4 (ui-spec-13-a11y): `aria-sort` stays on the PRIMARY column only —
   * ARIA expects at most one sorted column per grid. The tie-breaker is still
   * surfaced (via `sortRankTitle`'s "Sort 2" and the column menu's secondary
   * entry), just not through a second `aria-sort`. */
  ariaSort(key: string): 'ascending' | 'descending' | 'none' {
    const s = this.columnMenu().sort;
    if (s?.key === key) return s.dir === 'asc' ? 'ascending' : 'descending';
    return 'none';
  }

  /** Localized "Sort 1"/"Sort 2" for the primary/secondary sort column,
   * surfaced as the `<th title>` (E-main-gap #41; MEDIUM-4: was a bare,
   * untranslated digit). */
  sortRankTitle(key: string): string | null {
    const s = this.columnMenu();
    if (s.sort?.key === key) return this.i18n.instant('codex.picker.menu.sortRank', { n: 1 }) as string;
    if (s.secondarySort?.key === key) return this.i18n.instant('codex.picker.menu.sortRank', { n: 2 }) as string;
    return null;
  }

  isSecondarySort(key: string): boolean {
    return this.columnMenu().secondarySort?.key === key;
  }

  /** Plain click sorts (or flips); Ctrl/⌘-click (or the menu's "als zweite
   * Sortierung" entry) appends the column as a tie-breaker instead. */
  onHeadClick(key: string, ctrl = false): void {
    const col = this.allMenuColumns().find((c) => c.key === key);
    if (col) this.columnMenu.update((s) => toggleColumnSort(s, col, ctrl));
  }

  onSecondarySortToggle(key: string): void {
    // MEDIUM-2: an active secondary sort must be switchable back off — without
    // this short-circuit `toggleColumnSort(..., true)` only ever flips asc/desc
    // once the column already IS the secondary, so the "als zweite Sortierung"
    // control could never return to "off".
    if (this.isSecondarySort(key)) {
      this.columnMenu.update(clearSecondaryColumnSort);
      return;
    }
    const col = this.allMenuColumns().find((c) => c.key === key);
    if (col) this.columnMenu.update((s) => toggleColumnSort(s, col, true));
  }

  /** MEDIUM-3: the "als zweite Sortierung" entry only does what it says when a
   * DIFFERENT column already holds the primary sort — with no primary sort, or
   * on the primary column itself, `toggleColumnSort(..., true)` silently
   * reinterprets the click as a primary-sort change. Gate the entry so it is
   * only offered where it is truthful. */
  secondarySortEligible(key: string): boolean {
    const sort = this.columnMenu().sort;
    return !!sort && sort.key !== key;
  }

  onSortPick(key: string, dir: SortDir): void {
    this.columnMenu.update((s) => setColumnSort(s, key, dir));
  }

  onRangeChange(key: string, range: { min: number | null; max: number | null }): void {
    this.columnMenu.update((s) => setNumericFilter(s, key, range.min, range.max));
  }

  onFacetToggle(key: string, value: string): void {
    this.columnMenu.update((s) => toggleFacetValue(s, key, value));
  }

  onClearFilter(key: string): void {
    this.columnMenu.update((s) => clearColumnFilter(s, key));
  }

  clearAllFilters(): void {
    this.columnMenu.update(clearAllColumnFilters);
  }

  toggleColumn(key: string): void {
    // An untouched chooser still holds the persisted weapon set while the table
    // already renders THIS port's default, so toggle against what is on screen —
    // otherwise the first click would wipe the columns the port-kind seed added.
    const seed = this.chooserIsDefault() ? [...this.wantedColumns()] : null;
    this.chooser.update((s) => {
      const next = toggleSwapColumn(seed ? { ...s, visible: seed } : s, key);
      this.saveColumns(next);
      return next;
    });
  }

  resetColumns(): void {
    const next = resetSwapColumns();
    this.chooser.set(next);
    this.saveColumns(next);
  }

  /** LOW-3: the label text alone — the unit is a separate `<small>`, never concatenated in. */
  colLabel(v: SwapValueDef): string {
    this.lang();
    return this.i18n.instant(v.key) as string;
  }

  colUnit(v: SwapValueDef): string | null {
    this.lang();
    const unitKey = unitKeyFor(v.key, v);
    return unitKey ? (this.i18n.instant(unitKey) as string) : null;
  }

  // ── cells ──────────────────────────────────────────────────────────────────

  cellState(c: SwapCandidate, key: string): 'value' | 'notApplicable' | 'noSource' {
    return swapCellState(c, key);
  }

  cellText(c: SwapCandidate, v: SwapValueDef): string {
    if (v.key === DELTA_SORT_KEY) return this.deltaText(c);
    const state = swapCellState(c, v.key);
    if (state === 'value' && v.key === 'codex.picker.col.archetype') return this.term(c.archetype);
    if (state === 'value') return swapCell(c, { key: v.key, format: v.format, derived: false });
    return this.i18n.instant('codex.picker.dashCell') as string;
  }

  private deltaText(c: SwapCandidate): string {
    if (c.className === this.baselineClass()) return this.i18n.instant('codex.picker.noDelta') as string;
    const v = this.deltaColumn().get(c.className);
    if (v === null || v === undefined) return this.i18n.instant('codex.picker.dashCell') as string;
    const sign = v > 0 ? '+' : v < 0 ? '−' : '±';
    return `${sign}${formatEquippedStat({ labelKey: '', value: Math.abs(v), format: 'dec' })}`;
  }

  /** Green for a real gain, red for a real loss, plain for `±0`/unknown (B-C16). */
  deltaTone(c: SwapCandidate): 'up' | 'down' | 'none' {
    if (c.className === this.baselineClass()) return 'none';
    const v = this.deltaColumn().get(c.className);
    if (v === null || v === undefined || v === 0) return 'none';
    return v > 0 ? 'up' : 'down';
  }

  /** "KLA · Laser Repeater · Grade A" — catalog data, so untranslated. */
  metaLine(c: SwapCandidate): string {
    return [c.manufacturerCode, c.typeLabel ? this.term(c.typeLabel) : null, c.grade].filter(Boolean).join(' · ');
  }

  setQuery(ev: Event): void {
    this.query.set((ev.target as HTMLInputElement).value);
  }

  /** Row click picks the component directly (MASTER §9); the draft lands at once, the picker then closes through its reverse motion. */
  pick(c: SwapCandidate): void {
    const t = this.target();
    if (!t || this.dismissing) return;
    this.picked.emit({ className: c.className, target: t });
    this.dismiss();
  }

  clearSlot(): void {
    const t = this.target();
    if (!t || this.dismissing) return;
    this.picked.emit({ className: null, target: t });
    this.dismiss();
  }
}
