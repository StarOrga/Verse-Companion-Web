// The energy mini-dock (MASTER §8 / UI spec §9, iteration 8 `#h1`).
// -----------------------------------------------------------------------------
// Self-contained: owns the cut set, flight mode, preset, dock position, the
// minimised flag and the `previous` sheet used for the fact deltas. The shell
// only needs to place `<sc-codex-energy-dock>` and listen to `(sheetChange)`.
//
// Storage/URL contract (MASTER §8, `codex-loadout-draft.ts`):
//   * cut groups / pinned levels / mode / preset are PER-SHIP
//     → `powerStorageKey(shipClassName)` + the `pw` URL query param
//     (shareable, `replaceUrl`).
//   * dock position is PER-USER                → `dockPositionStorageKey(userId)`.
//   * the minimised flag rides next to the position, in its own sibling key —
//     it has no `PowerDraftState` field of its own (that shape is frozen for
//     the `pw` param's round-trip) so it gets `${dockPositionStorageKey}:min`.
// All storage access is try/catch guarded (private browsing, SSR, disabled
// storage must never crash the dock).
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';

import { ICON_PATHS } from './codex-category-icon.component';
import { formatNumber } from './codex-format';
import { kpiLowerIsBetter } from './codex-loadout-stats';
import {
  DOCK_POSITIONS,
  DockPosition,
  FlightMode,
  PowerFact,
  PowerColumnKey,
  PowerFactKey,
  PowerGroup,
  PowerGroupRow,
  PowerLevels,
  PowerPreset,
  PowerSheet,
  clickPowerPip,
  computePowerSheet,
  coolerUnitCount,
  coolingMargin,
  isDockPosition,
  isFlightMode,
  migrateLegacyCoolerDraft,
  parsePowerGroups,
  parsePowerLevels,
  resetPowerState,
  stealthPowerState,
  togglePowerGroup,
} from './codex-power';
import {
  DEFAULT_POWER_DRAFT,
  DOCK_SLOT_MAX,
  PowerDraftState,
  decodePowerParam,
  dockPositionStorageKey,
  encodePowerParam,
  parseDockPosition,
  parseDockSlot,
  parseLocalPowerDraft,
  powerStorageKey,
  serializeDockPosition,
  serializeLocalPowerDraft,
} from './codex-loadout-draft';
import type { SummaryOccupant } from './ship-summary-panels';

const GROUP_ICON: Readonly<Record<PowerGroup, string>> = {
  weapons: 'weapon',
  shields: 'shield',
  thrusters: 'thruster',
  coolers: 'cooler',
  radar: 'radar',
  life: 'lifeSupport',
  quantum: 'quantum',
  tractor: 'tractor',
};

const FACT_ICON: Readonly<Record<string, string>> = {
  ir: 'ir',
  em: 'em',
  crossSection: 'crossSection',
};

/** KPI keys where {@link kpiLowerIsBetter} carries the same semantics as this
 * fact's own `lowerIsBetter` — only 'ir' and 'crossSection' overlap the KPI
 * key set (`em`/`coolant` do not exist there), so only those two borrow the
 * shared decider; the rest keep the value `computePowerSheet` already put on
 * the fact (MEDIUM-2). */
const FACT_KPI_OVERLAP: Readonly<Partial<Record<PowerFactKey, 'ir' | 'crossSection'>>> = {
  ir: 'ir',
  crossSection: 'crossSection',
};

/** Inside the dock a rising value is bad when `lowerIsBetter`; falling is bad
 * otherwise. Returns the CSS-facing tone directly — `.d.up` is always
 * `--sc-success` and `.d.down` is always `--sc-warning` (CLAUDE.md: a worse
 * value is a comparison, not an error), so "up"
 * here means "good outcome", not "the number went up". */
function deltaTone(delta: number | null, lowerIsBetter: boolean): 'up' | 'down' | null {
  if (delta === null || delta === 0) return null;
  const rising = delta > 0;
  return rising === lowerIsBetter ? 'down' : 'up';
}

/** End of the cooling bar's scale, in percent of the running coolers' output. */
const HEAT_SCALE_MAX = 150;

let uidSeq = 0;

@Component({
  selector: 'sc-codex-energy-dock',
  standalone: true,
  imports: [TranslatePipe, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The HOST is what sticks, so the chosen position has to live here and not
  // only on the inner .mini-dock — see the :host rules below for why.
  // `data-pos` is the position the dock actually takes: an edge position
  // without room in the margin falls back to its side (see `effectivePosition`).
  host: { '[attr.data-pos]': 'effectivePosition()', '[style.--_edge-w.px]': 'edgeWidth()' },
  template: `
    <div
      class="mini-dock"
      [class.min]="minimised()"
      [class.gap]="!sheet().available"
      [class.tips-hidden]="tipsHidden()"
      [attr.data-min]="minimised()"
      [attr.data-pos]="effectivePosition()"
      (keydown.escape)="dismissTooltips()"
      (focusin)="reopenTooltips()"
      (pointerenter)="reopenTooltips()"
    >
      <div class="md-head">
        <h3>{{ 'codex.energy.title' | translate }}</h3>
        @if (sheet().available) {
          <span
            class="bud"
            [class.over]="sheet().overBudget"
            [attr.aria-label]="
              sheet().overBudget
                ? ('codex.energy.overBudget' | translate: { used: sheet().budgetUsed, total: sheet().budgetTotal })
                : ('codex.energy.budgetLabel' | translate)
            "
            >{{ sheet().budgetUsed }}<small>&nbsp;/&nbsp;{{ sheet().budgetTotal }} {{ 'codex.energy.unit.segments' | translate }}</small></span
          >
        } @else {
          <span class="bud gapv" [attr.aria-label]="'codex.energy.budgetLabel' | translate">—</span>
        }

        <div class="act">
          <div class="pos-pick" role="radiogroup" [attr.aria-label]="'codex.energy.position.title' | translate">
            @for (pos of positions; track pos) {
              <button
                type="button"
                [class.on]="position() === pos"
                role="radio"
                [attr.aria-checked]="position() === pos"
                [scTooltip]="'codex.energy.position.' + pos | translate"
                scTooltipTier="label"
                [attr.aria-label]="'codex.energy.position.' + pos | translate"
                (click)="setPosition(pos)"
              >
                {{ posGlyph[pos] }}
              </button>
            }
          </div>
          <!-- In the Analyse column the pilot moves the dock between the
               panels — above the first, between two, below the last. -->
          @if (position() === 'analysis') {
            <div class="slot-move" role="group" [attr.aria-label]="'codex.energy.position.slotGroup' | translate">
              <button type="button" [disabled]="slot() === 0"
                [scTooltip]="'codex.energy.position.slotUp' | translate" scTooltipTier="label"
                [attr.aria-label]="'codex.energy.position.slotUp' | translate"
                (click)="moveSlot(-1)"><span aria-hidden="true">▲</span></button>
              <button type="button" [disabled]="slot() === slotMax"
                [scTooltip]="'codex.energy.position.slotDown' | translate" scTooltipTier="label"
                [attr.aria-label]="'codex.energy.position.slotDown' | translate"
                (click)="moveSlot(1)"><span aria-hidden="true">▼</span></button>
            </div>
          }
          <button
            type="button"
            class="md-min"
            [attr.aria-expanded]="!minimised()"
            [attr.aria-controls]="bodyId"
            (click)="toggleMinimised()"
          >
            <span aria-hidden="true">{{ minimised() ? '▴' : '—' }}</span>
            {{ (minimised() ? 'codex.energy.expand' : 'codex.energy.minimise') | translate }}
          </button>
        </div>
      </div>

      @if (isReExtractGap()) {
        <div class="md-gap gaptag" [id]="bodyId">
          @for (key of sheet().gapKeys; track key) {
            <span>{{ key | translate }}</span>
          }
        </div>
      } @else if (minimised()) {
        <div class="md-strip" [id]="bodyId">
          <span>{{ 'codex.energy.fact.ir' | translate }} {{ fmt($safeNavigationMigration(irFact()?.value)) }}</span>
          <span>{{ 'codex.energy.fact.em' | translate }} {{ fmt($safeNavigationMigration(emFact()?.value)) }}</span>
          <span>{{ 'codex.energy.fact.crossSection' | translate }} {{ fmt($safeNavigationMigration(csFact()?.value)) }}</span>
          <span>{{ 'codex.energy.fact.coolingLoad' | translate }} {{ heatLabel().key | translate: heatLabel().params }}</span>
          <span class="ok" [class.no]="!sheet().ready">{{ (sheet().ready ? 'codex.energy.readiness.shortOk' : 'codex.energy.readiness.shortNo') | translate }}</span>
        </div>
      } @else {
        <div class="md-body" [id]="bodyId">
          @if (sheet().available) {
          <!-- One fixed-height stack per group (--pips = the tallest stack on
               this ship), filled bottom-up: the icon row underneath sits at the
               same height in every column no matter how many pips a group
               has (590230e3). -->
          <div class="md-pips" [style.--pips]="maxPips()">
            @for (row of sheet().groups; track row.key) {
              <div
                class="md-col"
                [class.off]="row.state === 'off'"
                [class.act]="row.state === 'active'"
                [class.absent]="row.state === 'absent'"
                [attr.data-group]="row.group"
                [attr.data-key]="row.key"
              >
                <div
                  class="stack"
                  role="group"
                  [attr.aria-label]="row.labelKey | translate: row.labelParams"
                  (keydown.arrowUp)="stepPipFocus($event, 1)"
                  (keydown.arrowDown)="stepPipFocus($event, -1)"
                >
                  @for (pip of row.pips; track $index) {
                    <button
                      type="button"
                      class="pip"
                      [class.on]="pip.kind === 'on'"
                      [class.min]="pip.kind === 'min'"
                      [class.top]="pip.numeral !== null"
                      [attr.data-n]="pip.numeral"
                      [attr.data-level]="$index + 1"
                      [attr.aria-pressed]="pip.kind !== 'empty'"
                      [attr.aria-label]="
                        (isTopOffPip(row, $index + 1) ? 'codex.energy.pip.topOff' : 'codex.energy.pip.level')
                          | translate: { group: (row.labelKey | translate: row.labelParams), n: $index + 1, m: row.capacity }
                      "
                      [class.out]="pipOutOfReach(row, $index + 1)"
                      [disabled]="!pipsEnabled(row) || pipOutOfReach(row, $index + 1)"
                      (click)="clickPip(row, $index + 1)"
                    ></button>
                  } @empty {
                    <span class="pip ghost" aria-hidden="true"></span>
                  }
                </div>
                <div class="tipw">
                  <button
                    type="button"
                    class="grp-btn"
                    [attr.aria-pressed]="row.cut"
                    [attr.aria-describedby]="tipId(row.key) + ' ' + metaId(row.key)"
                    [attr.aria-label]="(row.cut ? 'codex.energy.toggleOn' : 'codex.energy.toggleOff') | translate: { group: row.labelKey | translate: row.labelParams }"
                    (click)="toggleGroup(row.key)"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="ico" aria-hidden="true">
                      <path [attr.d]="iconPath(row.group)" />
                    </svg>
                  </button>
                  <div class="tipbox" [id]="tipId(row.key)" role="tooltip">
                    <b>{{ row.tooltipTitleKey | translate: row.labelParams }}</b>
                    <p>{{ row.tooltipBodyKey | translate }}</p>
                    @if (row.state !== 'absent') {
                      <p class="demand">{{ 'codex.energy.demandLine' | translate: { demand: fmt(row.demand), items: row.items, allocated: row.allocated } }}</p>
                    }
                    @if (row.belowMinimum) {
                      <p class="warnv">{{ 'codex.energy.belowMinimum' | translate: { min: row.minimum } }}</p>
                    }
                    @if (row.pinned) {
                      <p class="gapv">{{ 'codex.energy.pinned' | translate }}</p>
                    }
                    @if (row.state === 'noChannel') {
                      <p class="gapv">{{ 'codex.energy.gap.noChannelInMode' | translate }}</p>
                    }
                  </div>
                </div>
                <span class="visually-hidden" [id]="metaId(row.key)"
                  >{{ 'codex.energy.allocated' | translate: { n: row.allocated } }} · {{ 'codex.energy.minimum' | translate: { n: row.minimum } }}</span
                >
                <div class="grp-state" [class.off]="row.state === 'off'" [class.warn]="row.belowMinimum">
                  @if (row.stateLabelKey) {
                    {{ row.stateLabelKey | translate }}
                  } @else {
                    {{ row.allocated }}
                  }
                </div>
              </div>
            }
          </div>

          <div class="vr"></div>
          } @else {
            <div class="md-gap-inline gaptag">
              <span>{{ 'codex.energy.gap.noReactorData' | translate }}</span>
            </div>
          }

          <div class="md-facts">
            @for (f of simpleFacts(); track f.key) {
              <div class="md-fact tipw">
                <!-- Icon only: the label lives in the tooltip and for screen
                     readers, so IR · EM · CS fit one row in the narrow column. -->
                <button type="button" class="tip-trigger k" [attr.aria-describedby]="factTipId(f.key)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="ico" aria-hidden="true">
                    <path [attr.d]="factIconPath(f.key)" />
                  </svg>
                  <span class="sr-only">{{ factTooltipTitle(f.key) | translate }}</span>
                </button>
                <span class="v">{{ fmt(f.value) }}</span>
                @if (deltaTone(f.delta, factLowerIsBetter(f)); as tone) {
                  <span class="d" [class.up]="tone === 'up'" [class.down]="tone === 'down'">{{ f.delta! > 0 ? '+' : '' }}{{ fmt(f.delta) }}</span>
                }
                <div class="tipbox" [id]="factTipId(f.key)" role="tooltip">
                  <b>{{ factTooltipTitle(f.key) | translate }}</b>
                  <p>{{ f.tooltipKey | translate }}</p>
                  @if (f.key === 'ir' && sheet().coolant.stalled) {
                    <p class="sub">{{ 'codex.energy.gap.coolersOff' | translate }}</p>
                  }
                </div>
              </div>
            }

            <div class="md-heat tipw">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="ico ico-heat" aria-hidden="true">
                <path [attr.d]="glyphPath('heat')" />
              </svg>
              <button type="button" class="tip-trigger k" [attr.aria-describedby]="heatTipId">{{ 'codex.energy.fact.coolingLoad' | translate }}</button>
              <!-- Scale 0–150 %: the tick marks 100 % = everything the running
                   coolers deliver; the fill past it is the overheating share. -->
              <div class="t" [class.over]="heatOver()">
                <div class="fill" [style.width.%]="heatFillPct(heatPct())"></div>
                <span class="tick" aria-hidden="true"><span>100 %</span></span>
              </div>
              <span class="v" [class.over]="heatOver()">{{ heatLabel().key | translate: heatLabel().params }}</span>
              <div class="tipbox" [id]="heatTipId" role="tooltip">
                <b>{{ 'codex.energy.fact.coolingLoad' | translate }}</b>
                @if (sheet().coolant.percent !== null) {
                  <p>{{ 'codex.energy.tooltip.coolingLoad' | translate }}</p>
                  <p class="sub">{{ 'codex.energy.coolingValue' | translate: { used: sheet().coolant.used, total: sheet().coolant.total } }}</p>
                  @if (coolMargin(); as m) {
                    <p class="sub">{{ (m.over ? 'codex.energy.coolingDeficit' : 'codex.energy.coolingHeadroom') | translate: { pct: m.pct } }}</p>
                  }
                } @else {
                  <p>{{ coolantGapKey() | translate }}</p>
                  @if (sheet().coolant.stalled) {
                    <p class="sub">{{ 'codex.energy.coolingValue' | translate: { used: sheet().coolant.used, total: sheet().coolant.total } }}</p>
                  }
                }
              </div>
            </div>

            <!-- #352: the full verdict did not fit the narrow facts column —
                 the short verdict stays visible, the reason sits in the
                 tooltip (aria-describedby, long-press on touch). -->
            <div class="md-ok" [class.no]="!sheet().ready" tabindex="0"
              [scTooltip]="sheet().readinessKey | translate">
              <span aria-hidden="true">{{ sheet().ready ? '✓' : '✕' }}</span>
              {{ (sheet().ready ? 'codex.energy.readiness.shortOk' : 'codex.energy.readiness.shortNo') | translate }}
            </div>
          </div>
        </div>

        <div class="md-foot">
          <div class="seg" role="radiogroup" [attr.aria-label]="'codex.energy.mode.label' | translate">
            @for (m of modes; track m) {
              <button type="button" [class.on]="mode() === m" role="radio" [attr.aria-checked]="mode() === m" (click)="setMode(m)">
                {{ ('codex.energy.mode.' + m) | translate }}
              </button>
            }
          </div>
          <button type="button" [class.on]="preset() === 'stealth'" (click)="setPreset('stealth')"
            [scTooltip]="'codex.energy.preset.stealthHint' | translate">
            {{ 'codex.energy.preset.stealth' | translate }}
          </button>
          <button type="button" [class.on]="preset() === 'auto'" (click)="setPreset('auto')">
            {{ 'codex.energy.preset.auto' | translate }}
          </button>
          <!-- The draft note is a tooltip: as a line under the buttons it made
               the dock grow on the first pip click, away from the mouse. -->
          <button type="button" (click)="reset()" [scTooltip]="'codex.energy.draftNote' | translate">
            {{ 'codex.energy.preset.reset' | translate }}
          </button>
        </div>
      }
    </div>
  `,
  styles: [
    `
      /*
       * The dock sticks to the bottom of the page while you scroll (concept
       * iteration 6 onwards, unconditional). That has to happen on the HOST:
       * a sticky box only shifts inside its containing block, and the
       * host box is exactly as tall as the dock it wraps — so sticking the
       * inner .mini-dock gave it a zero-pixel travel range and it never
       * actually stuck to anything. The host is a flex item of .detail-page,
       * which is as tall as the whole page, so that is where the travel is.
       */
      :host {
        display: block;
        position: sticky;
        inset-block-end: 12px;
        z-index: 14;
        /* The host is as wide as the page, the dock is not: its empty sides
           must not swallow clicks and wheel turns meant for what lies under them (#545). */
        pointer-events: none;
      }
      /* inline (PO request, 2026-09-06): stop floating, ride the flow.
         analysis: a panel in the Analyse column, which itself scrolls along. */
      :host([data-pos='inline']),
      :host([data-pos='analysis']) {
        position: static;
        inset-block-end: auto;
      }
      /* Screen edge: the dock leaves the page frame and rides FIXED in the free
         margin beside it, parked where the KPI strip parks, so it is on screen
         wherever you scroll. The host stays in the flow with no height. */
      :host([data-pos='edgeLeft']),
      :host([data-pos='edgeRight']) {
        position: static;
        block-size: 0;
      }
      .mini-dock {
        pointer-events: auto;
        /* the containing block of the info boxes, which open BESIDE / above
           the dock instead of over its pips (#351) */
        position: relative;
        inline-size: fit-content;
        max-inline-size: 100%;
        margin-inline: auto;
        background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1));
        border: 1px solid color-mix(in srgb, var(--sc-accent) 62%, var(--sc-bg-0));
        border-radius: 4px;
        box-shadow: 0 14px 40px rgb(0 0 0 / 0.6);
        font-size: max(12px, var(--sc-fs-floor));
        color: var(--sc-fg-0);
      }
      .mini-dock[data-pos='left'] {
        margin-inline: 0 auto;
      }
      .mini-dock[data-pos='right'] {
        margin-inline: auto 0;
      }
      /* In the flow it is a panel like any other: full column width, and no
         drop shadow, because nothing is floating above anything any more. */
      .mini-dock[data-pos='inline'],
      .mini-dock[data-pos='analysis'] {
        inline-size: 100%;
        margin-inline: 0;
        box-shadow: none;
      }
      .mini-dock[data-pos='edgeLeft'],
      .mini-dock[data-pos='edgeRight'] {
        position: fixed;
        /* level with the ship picture (#351), never above the chrome */
        --_edge-top-at: max(var(--sc-chrome-top, 24px), calc(var(--sc-imp-banner-h, 0px) + var(--sc-topbar-h, 0px) + 8px), var(--_edge-top, 0px));
        inset-block-start: var(--_edge-top-at);
        inline-size: var(--_edge-w, 280px);
        max-block-size: calc(100dvh - var(--_edge-top-at) - var(--sc-fab-lane, 80px) - 12px);
        overflow-y: auto;
        margin: 0;
        border-radius: 12px;
      }
      .mini-dock[data-pos='edgeLeft'] {
        inset-inline-start: 12px;
      }
      .mini-dock[data-pos='edgeRight'] {
        inset-inline-end: 12px;
      }
      /* A narrow column: everything stacks, the head may wrap. */
      .mini-dock[data-pos='edgeLeft'] .md-head,
      .mini-dock[data-pos='edgeRight'] .md-head,
      .mini-dock[data-pos='analysis'] .md-head {
        flex-wrap: wrap;
      }
      .mini-dock[data-pos='edgeLeft'] .md-body,
      .mini-dock[data-pos='edgeRight'] .md-body {
        grid-template-columns: minmax(0, 1fr);
      }
      .mini-dock[data-pos='edgeLeft'] .vr,
      .mini-dock[data-pos='edgeRight'] .vr {
        display: none;
      }
      /* Side dock (#351, screenshot 3): every system's pips in ONE row, so the
         whole strip is always in view — same pip size, tighter spacing. The
         group button gives up its fixed minimum width to the column. */
      .mini-dock[data-pos='edgeLeft'] .md-pips,
      .mini-dock[data-pos='edgeRight'] .md-pips {
        flex-wrap: nowrap;
        justify-content: space-between;
        gap: 1px;
      }
      .mini-dock[data-pos='edgeLeft'] .md-col,
      .mini-dock[data-pos='edgeRight'] .md-col {
        flex: 0 1 auto;
        min-inline-size: var(--pip-w);
      }
      .mini-dock[data-pos='edgeLeft'] .grp-btn,
      .mini-dock[data-pos='edgeRight'] .grp-btn {
        min-inline-size: var(--pip-w);
        padding: 0;
      }
      .mini-dock[data-pos='edgeLeft'] .md-facts,
      .mini-dock[data-pos='edgeRight'] .md-facts {
        inline-size: auto;
        max-inline-size: none;
      }
      .slot-move {
        display: inline-flex;
        border: 1px solid var(--sc-border);
        border-radius: 4px;
        overflow: hidden;
      }
      .slot-move button {
        min-inline-size: max(28px, var(--sc-tap-min));
        min-block-size: max(24px, var(--sc-tap-min));
        border: none;
        background: transparent;
        color: var(--sc-fg-2);
        cursor: pointer;
      }
      .slot-move button + button {
        border-inline-start: 1px solid var(--sc-border);
      }
      .slot-move button:not(:disabled):hover {
        color: var(--sc-accent);
      }
      .slot-move button:disabled {
        opacity: 0.35;
        cursor: default;
      }
      .md-head {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 12px 6px;
      }
      .md-head h3 {
        font-size: max(12px, var(--sc-fs-floor));
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--sc-accent);
        margin: 0;
      }
      .bud {
        font-size: 13px;
        font-variant-numeric: tabular-nums;
      }
      .bud small {
        font-size: max(11px, var(--sc-fs-floor));
        color: var(--sc-fg-2);
      }
      /* the reactor cannot hold what is asked of it — an error, not a hint. */
      .bud.over,
      .bud.over small {
        color: var(--sc-danger);
      }
      .act {
        margin-inline-start: auto;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .pos-pick {
        display: inline-flex;
        border: 1px solid var(--sc-border);
        border-radius: 4px;
        overflow: hidden;
      }
      .pos-pick button {
        min-inline-size: max(28px, var(--sc-tap-min));
        min-block-size: max(24px, var(--sc-tap-min));
        border: none;
        border-inline-start: 1px solid var(--sc-border);
        background: transparent;
        color: var(--sc-fg-2);
        cursor: pointer;
      }
      .pos-pick button:first-child {
        border-inline-start: none;
      }
      .pos-pick button.on {
        color: var(--sc-accent);
        background: color-mix(in srgb, var(--sc-accent) 18%, transparent);
      }
      .md-min {
        border: 1px solid var(--sc-border);
        border-radius: 4px;
        background: transparent;
        color: var(--sc-fg-2);
        padding: 4px 8px;
        min-block-size: var(--sc-tap-min);
        cursor: pointer;
      }
      .md-body {
        display: grid;
        /* minmax(0, …): Blink reports a wrapping row-flex container's
           min-content as the sum of its items, so an auto track holding
           nine or more columns is forced wider than the dock and the strip
           overflows instead of wrapping (590230e3, one column per cooler).
           A zero minimum lets the track shrink to what the dock has. */
        grid-template-columns: minmax(0, max-content) 1px minmax(0, max-content);
        gap: 12px;
        padding: 2px 12px 8px;
      }
      /* Concept part-01:442 sets .3rem between the stacks, 3.9px in the
         mock's 13px root. At 10px the eight groups pushed the dock 43px wider
         than drawn. Pips are not tap targets - the group button below them is -
         so the tighter gap costs no reachability. */
      .md-pips {
        display: flex;
        /* one column per cooler unit (590230e3, F1d) makes the strip nine or
           more columns wide; wrapping keeps it inside the dock on any width —
           the page body must never scroll sideways. */
        flex-wrap: wrap;
        min-inline-size: 0;
        gap: 4px;
        /* pip geometry in one place: the stack height below is derived from
           it, and the two pointer branches only retune these three values. */
        --pip-h: max(9px, var(--sc-fs-floor));
        --pip-gap: 2px;
        --pip-w: 22px;
        --pips: 1;
      }
      .vr {
        background: color-mix(in srgb, var(--sc-accent) 16%, transparent);
      }
      .md-col {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
      }
      /* column-reverse + flex-start = the first pip (level 1) sits at the
         BOTTOM and the stack grows upward. The block-size is the tallest
         stack on the ship, so every column's icon row starts at one height. */
      .stack {
        display: flex;
        flex-direction: column-reverse;
        gap: var(--pip-gap);
        justify-content: flex-start;
        block-size: calc(var(--pips) * var(--pip-h) + (var(--pips) - 1) * var(--pip-gap));
        min-block-size: 40px;
      }
      .stack .pip {
        display: block;
        position: relative;
        flex: 0 0 auto;
        box-sizing: border-box;
        inline-size: var(--pip-w);
        block-size: var(--pip-h);
        padding: 0;
        margin: 0;
        border: none;
        border-radius: 2px;
        background: color-mix(in srgb, var(--sc-fg-2) 22%, transparent);
        overflow: visible;
        cursor: pointer;
      }
      .stack .pip:focus-visible {
        outline: 1px solid transparent; box-shadow: var(--sc-focus-ring);
        outline-offset: 0;
      }
      .stack .pip:disabled {
        cursor: default;
      }
      /* above what the reactor still has free — not settable (#351) */
      .stack .pip.out {
        background: transparent;
        border: 1px dashed color-mix(in srgb, var(--sc-fg-2) 26%, transparent);
        cursor: not-allowed;
      }
      .stack .pip.ghost,
      .md-col.absent .stack .pip {
        background: color-mix(in srgb, var(--sc-fg-2) 8%, transparent);
        border: 1px dashed color-mix(in srgb, var(--sc-fg-2) 30%, transparent);
      }
      .md-col.off .stack .pip {
        background: color-mix(in srgb, var(--sc-fg-2) 12%, transparent);
      }
      .stack .pip.on {
        background: var(--sc-accent);
      }
      .stack .pip.min {
        background: var(--sc-warn);
      }
      .stack .pip.top::after {
        content: attr(data-n);
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: max(11px, var(--sc-fs-floor));
        font-variant-numeric: tabular-nums;
        color: color-mix(in srgb, var(--sc-bg-0) 85%, #000);
      }
      /* part-01:341 gives .grp-btn a transparent border that only lights up
         on hover. Eight permanently outlined boxes read as eight controls
         competing with the pips they sit under. The hit area is untouched. */
      .grp-btn {
        min-inline-size: max(28px, var(--sc-tap-min));
        min-block-size: max(28px, var(--sc-tap-min));
        border: 1px solid transparent;
        border-radius: 3px;
        background: transparent;
        color: var(--sc-fg-2);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .md-col.act .grp-btn {
        color: var(--sc-accent);
      }
      .md-col.off .grp-btn {
        color: color-mix(in srgb, var(--sc-fg-2) 55%, var(--sc-bg-0));
      }
      .grp-btn:hover {
        border-color: color-mix(in srgb, var(--sc-accent) 62%, var(--sc-bg-0));
        background: color-mix(in srgb, var(--sc-accent) 15%, transparent);
      }
      .ico {
        width: 16px;
        height: 16px;
      }
      .grp-state {
        font-size: max(11px, var(--sc-fs-floor));
        font-variant-numeric: tabular-nums;
        color: var(--sc-fg-2);
      }
      .grp-state.off {
        color: var(--sc-danger);
      }
      .grp-state.warn {
        color: var(--sc-warn);
      }
      /* one line, always: a wrapping label would push the next row's icons. */
      .grp-state {
        white-space: nowrap;
        line-height: 1.2;
        min-block-size: 1.2em;
      }
      /* The info boxes used to open right above their own icon — straight over
         the pips the pilot was setting (#351, screenshot 2). They now open
         OUTSIDE the dock: above its top edge for the docks at the page's foot,
         beside it for the screen-edge docks. The .tipw only carries the
         hover/focus trigger; the box is placed against the .mini-dock. */
      .tipw {
        position: static;
      }
      .tipbox {
        display: block;
        visibility: hidden;
        opacity: 0;
        transition: opacity 0.12s ease;
        position: absolute;
        inset-block-end: calc(100% + 8px);
        inset-inline-end: 0;
        inline-size: 230px;
        padding: 8px 10px;
        background: var(--sc-bg-2);
        border: 1px solid color-mix(in srgb, var(--sc-accent) 62%, var(--sc-bg-0));
        border-radius: 4px;
        box-shadow: 0 10px 28px rgb(0 0 0 / 0.6);
        font-size: max(12px, var(--sc-fs-floor));
        z-index: 20;
      }
      .mini-dock[data-pos='left'] .tipbox {
        inset-inline: 0 auto;
      }
      /* The edge dock scrolls inside itself, so an absolute box would be
         clipped: it rides fixed, level with the dock's top, in the page-side
         gap next to it. */
      .mini-dock[data-pos='edgeLeft'] .tipbox,
      .mini-dock[data-pos='edgeRight'] .tipbox {
        position: fixed;
        inset-block: var(--_edge-top-at) auto;
      }
      .mini-dock[data-pos='edgeLeft'] .tipbox {
        inset-inline: calc(12px + var(--_edge-w, 280px) + 8px) auto;
      }
      .mini-dock[data-pos='edgeRight'] .tipbox {
        inset-inline: auto calc(12px + var(--_edge-w, 280px) + 8px);
      }
      .tipbox b {
        display: block;
        font-size: max(11px, var(--sc-fs-floor));
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--sc-accent);
        margin: 0 0 4px;
      }
      .tipbox p {
        margin: 0;
        color: var(--sc-fg-1);
      }
      .tipbox p.gapv,
      .tipbox p.demand,
      .tipbox p.warnv,
      .tipbox p.sub {
        margin-block-start: 4px;
      }
      .tipbox p.demand {
        font-variant-numeric: tabular-nums;
      }
      .tipbox p.warnv,
      .tipbox p.sub {
        color: var(--sc-warn);
      }
      .tipw:hover .tipbox,
      .tipw:focus-within .tipbox {
        visibility: visible;
        opacity: 1;
      }
      .mini-dock.tips-hidden .tipbox {
        visibility: hidden !important;
        opacity: 0 !important;
      }
      .tip-trigger {
        border: none;
        background: transparent;
        padding: 0;
        margin: 0;
        font: inherit;
        cursor: help;
      }
      .md-col .ico,
      .md-heat {
        cursor: help;
      }
      /* Kept narrow (#351: "den rechten Bereich noch kleiner machen"): two
         facts a row, and the cooling and readiness lines wrap inside it
         instead of stretching the whole dock. */
      .md-facts {
        display: grid;
        /* A fixed width and a reserved line for the change figures: a pip
           click must never resize the dock under the mouse. */
        grid-template-columns: repeat(3, minmax(max-content, 1fr));
        gap: 6px 14px;
        align-content: start;
        inline-size: 300px;
        max-inline-size: 100%;
      }
      .md-fact .tip-trigger {
        display: inline-flex;
        align-items: center;
        padding: 0;
        background: none;
        border: 0;
        color: inherit;
        cursor: help;
      }
      .sr-only {
        position: absolute;
        inline-size: 1px;
        block-size: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
      .md-heat .gapv {
        flex: 1 1 0;
        min-inline-size: 0;
        font-size: max(11px, var(--sc-fs-floor));
        line-height: 1.3;
      }

      .md-heat > .k,
      .md-heat > .ico {
        flex: none;
      }
      .md-fact {
        display: grid;
        grid-template-columns: auto 1fr;
        grid-template-rows: auto 1.3em;
        align-items: baseline;
        column-gap: 6px;
      }
      .md-fact .d {
        grid-column: 2;
        grid-row: 2;
        line-height: 1.3;
        white-space: nowrap;
      }
      .md-fact .ico {
        align-self: center;
        color: color-mix(in srgb, var(--sc-accent) 55%, var(--sc-fg-2));
      }
      .md-fact .k,
      .md-heat .k {
        font-size: max(11px, var(--sc-fs-floor));
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--sc-fg-2);
      }
      .md-fact .v {
        font-size: 13px;
        font-variant-numeric: tabular-nums;
      }
      .d {
        font-size: max(11px, var(--sc-fs-floor));
        font-variant-numeric: tabular-nums;
      }
      .d.up {
        color: var(--sc-success);
      }
      .d.down {
        color: var(--sc-warning);
      }
      .md-heat {
        grid-column: 1 / -1;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .md-heat .ico {
        width: 13px;
        height: 13px;
        color: var(--sc-fg-2);
      }
      .md-heat .t {
        position: relative;
        flex: 1 1 auto;
        min-inline-size: 90px;
        block-size: 6px;
        margin-block-start: 10px;
        border-radius: 2px;
        background: color-mix(in srgb, var(--sc-fg-2) 22%, transparent);
      }
      .md-heat .fill {
        border-radius: 2px;
      }
      /* 100 % sits at 2/3 of the 0–150 % scale */
      .md-heat .tick {
        position: absolute;
        inset-block: -3px;
        inset-inline-start: 66.667%;
        inline-size: 1px;
        background: var(--sc-fg-1, var(--sc-fg));
      }
      .md-heat .tick > span {
        position: absolute;
        inset-block-end: 100%;
        inset-inline-start: 50%;
        transform: translateX(-50%);
        font-size: 9px;
        line-height: 1;
        color: var(--sc-fg-2);
        white-space: nowrap;
      }
      .md-heat .v {
        font-size: 13px;
        font-variant-numeric: tabular-nums;
        min-inline-size: 8ch;
        white-space: nowrap;
        text-align: end;
      }
      .md-heat .fill {
        block-size: 100%;
        background: var(--sc-accent);
      }
      .md-heat .t.over .fill {
        background: var(--sc-warning);
      }
      /* #352 — over 100 % is a shortfall, not an error: warning, never danger */
      .md-heat .v.over,
      .md-heat .margin.over {
        color: var(--sc-warning);
      }
      .md-heat .margin {
        font-size: max(11px, var(--sc-fs-floor));
        color: var(--sc-fg-2);
      }
      .md-ok {
        grid-column: 1 / -1;
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: max(12px, var(--sc-fs-floor));
        color: var(--sc-success);
      }
      .md-ok.no {
        color: var(--sc-warn);
      }
      .md-ok {
        justify-self: start;
        cursor: help;
      }
      /* Focusable for its tooltip, so on touch it needs a full tap target. */
      @media (pointer: coarse) {
        .md-ok { min-height: max(48px, var(--sc-tap-min, 0px)); }
      }

      /* Five values, no wrap, in a fixed 100%-wide box below 640px: the last
         two fell off the screen, and a fixed element makes no scrollbar to get
         them back. Wrapping keeps every value the minimised state exists for. */
      .md-strip {
        display: flex;
        flex-wrap: wrap;
        row-gap: 4px;
        gap: 14px;
        padding: 0 12px 8px;
        font-size: max(12px, var(--sc-fs-floor));
      }
      .md-strip .ok {
        color: var(--sc-success);
      }
      /* The concept's micro-type: an 8px numeral inside a 9px pip, 8px group
         states, 8.5px fact labels (part-01:445-457). A coarse pointer keeps the
         --sc-fs-floor sizes above, so this only sharpens the mouse view - and it
         stops the pip numeral, floored at 11px in a 9px box, from spilling onto
         the pips either side of it. */
      @media (pointer: fine) {
        .md-pips { --pip-h: 9px; }
        .stack .pip.top::after { font-size: 8px; }
        .grp-state { font-size: 8px; letter-spacing: 0.1em; text-transform: uppercase; }
        .md-fact .k, .md-heat .k { font-size: 8.5px; }
        .md-fact .ico { inline-size: 13px; block-size: 13px; }
      }
      .md-strip .ok.no {
        color: var(--sc-warn);
      }
      /* A pip is a tap target now (click sets the level). A 9px bar cannot be
         hit with a thumb, so a coarse pointer gets taller, wider pips; the
         stack height follows through --pip-h automatically. */
      @media (pointer: coarse) {
        .md-pips {
          --pip-h: 16px;
          --pip-gap: 3px;
          --pip-w: 30px;
        }
      }
      .md-foot {
        display: flex;
        gap: 6px;
        padding: 6px 12px 8px;
        border-block-start: 1px solid color-mix(in srgb, var(--sc-accent) 12%, transparent);
        flex-wrap: wrap;
      }
      .md-foot button,
      .seg button {
        border: 1px solid var(--sc-border);
        border-radius: 4px;
        background: transparent;
        color: var(--sc-fg-1);
        padding: 4px 8px;
        min-block-size: var(--sc-tap-min);
        cursor: pointer;
      }
      .seg {
        display: inline-flex;
        border: 1px solid var(--sc-border);
        border-radius: 4px;
        overflow: hidden;
      }
      .seg button {
        border: none;
        border-inline-start: 1px solid var(--sc-border);
        border-radius: 0;
      }
      .seg button:first-child {
        border-inline-start: none;
      }
      .md-foot button.on,
      .seg button.on {
        color: var(--sc-accent);
        background: color-mix(in srgb, var(--sc-accent) 18%, transparent);
      }
      .md-gap {
        padding: 0 12px 10px;
        display: flex;
        flex-direction: column;
        gap: 4px;
        color: var(--sc-warn);
        font-size: max(12px, var(--sc-fs-floor));
      }
      .gaptag {
        border: 1px dashed color-mix(in srgb, var(--sc-warn) 40%, transparent);
        border-radius: 4px;
        padding: 6px 8px;
        margin: 0 12px 8px;
      }
      .md-gap-inline {
        grid-column: span 2;
        display: flex;
        align-items: center;
        color: var(--sc-warn);
        font-size: max(12px, var(--sc-fs-floor));
      }
      @media (max-width: 820px) {
        .md-gap-inline {
          grid-column: 1;
        }
      }
      .gapv {
        color: var(--sc-fg-2);
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }

      @media (max-width: 820px) {
        .md-body {
          grid-template-columns: minmax(0, 1fr);
        }
        .vr {
          display: none;
        }
      }
      @media (max-width: 640px) {
        .mini-dock {
          position: fixed;
          inset-inline: 0;
          inset-block-end: 0;
          margin: 0;
          border-radius: 0;
          inline-size: 100%;
          max-inline-size: 100%;
          padding-block-end: env(safe-area-inset-bottom);
        }
        .md-pips {
          display: grid;
          /* as many columns as fit a tap target: nine columns (two coolers)
             become 5 + 4 on a 390px phone instead of a third row of one. */
          grid-template-columns: repeat(auto-fill, minmax(max(56px, var(--sc-tap-min)), 1fr));
        }
        .pos-pick,
        .slot-move {
          display: none;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        * {
          transition: none !important;
        }
      }
    `,
  ],
})
export class CodexEnergyDockComponent {
  readonly occupants = input.required<readonly SummaryOccupant[]>();
  readonly shipStats = input<Record<string, Record<string, string | number | boolean | null>> | null>(null);
  readonly shipClassName = input.required<string>();
  readonly schemaVersion = input<number | null>(null);
  readonly userId = input<string | null>(null);
  readonly crossSection = input<number | null>(null);
  readonly sheetChange = output<PowerSheet>();
  /** Where the page should render the dock: the Analyse column needs it in its
   * own template slot, every other position keeps it at the end of the page. */
  readonly placementChange = output<{ position: DockPosition; slot: number }>();

  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });

  protected readonly positions: readonly DockPosition[] = DOCK_POSITIONS;
  protected readonly slotMax = DOCK_SLOT_MAX;
  protected readonly modes: readonly FlightMode[] = ['scm', 'nav'];
  protected readonly posGlyph: Readonly<Record<DockPosition, string>> = {
    edgeLeft: '⇤',
    left: '◧',
    center: '▣',
    right: '◨',
    edgeRight: '⇥',
    analysis: '◫',
    inline: '≡',
  };
  /** Narrowest free margin the edge dock is drawn in; below it, it sits at its side. */
  private static readonly EDGE_MIN_PX = 240;
  private static readonly EDGE_MAX_PX = 360;

  private readonly uid = `energy-dock-${++uidSeq}`;
  protected readonly bodyId = `${this.uid}-body`;

  /** cut COLUMNS — a cooler unit under its own `cooler<n>` key (codex-power.ts F1d). */
  private readonly cutGroups = signal<ReadonlySet<PowerColumnKey>>(new Set());
  /** the pilot's pinned levels per column (codex-power.ts F1c) — empty = every column auto. */
  private readonly levels = signal<PowerLevels>({});
  /** `protected` — the footer template reads these to mark the active SCM/NAV
   * and Auto/Schleichen buttons; AOT template type-checking needs at least
   * `protected` visibility for a member a component's own template touches. */
  protected readonly mode = signal<FlightMode>('scm');
  protected readonly preset = signal<PowerPreset>('auto');
  protected readonly position = signal<DockPosition>('center');
  /** The Analyse column slot (0 = above the first panel … DOCK_SLOT_MAX = below the last). */
  protected readonly slot = signal<number>(DOCK_SLOT_MAX);
  /** Free px between the page frame and the screen edge on the dock's side (null = not measured). */
  private readonly edgeRoom = signal<number | null>(null);
  /** The edge dock's width: what the margin holds, capped. Null outside the edge positions. */
  protected readonly edgeWidth = computed(() => {
    const pos = this.position();
    const room = this.edgeRoom();
    if ((pos !== 'edgeLeft' && pos !== 'edgeRight') || room === null) return null;
    const w = room - 24;
    return w >= CodexEnergyDockComponent.EDGE_MIN_PX ? Math.min(w, CodexEnergyDockComponent.EDGE_MAX_PX) : null;
  });
  /** The chosen position, with an edge position that has no room falling back to its side. */
  protected readonly effectivePosition = computed<DockPosition>(() => {
    const pos = this.position();
    if (pos === 'edgeLeft') return this.edgeWidth() === null ? 'left' : pos;
    if (pos === 'edgeRight') return this.edgeWidth() === null ? 'right' : pos;
    return pos;
  });
  private readonly hostEl = inject(ElementRef<HTMLElement>);
  protected readonly minimised = signal<boolean>(false);

  /** Carries the last emitted sheet across recomputes for the fact deltas (R-B7).
   * A plain instance field, not a signal — `computed()` may not write signals,
   * but a private cache read/written inside its own body is the standard
   * "previous value" trick and stays perfectly pure w.r.t. its dependencies. */
  private previousSheet: PowerSheet | null = null;

  protected readonly sheet = computed<PowerSheet>(() => {
    const result = computePowerSheet({
      occupants: this.occupants(),
      shipStats: this.shipStats(),
      schemaVersion: this.schemaVersion(),
      mode: this.mode(),
      preset: this.preset(),
      cutGroups: this.cutGroups(),
      levels: this.levels(),
      previous: this.previousSheet,
    });
    this.previousSheet = result;
    return result;
  });

  /** true when the build is too old for any resource data at all — the
   * compact `.gaptag` replaces the whole body. `codex.energy.gap.noReactorData`
   * (resource data exists, just no reactor) keeps the facts and footer instead
   * (MEDIUM-5). */
  protected readonly isReExtractGap = computed(
    () => !this.sheet().available && this.sheet().gapKeys.includes('codex.energy.gap.reExtractPending'),
  );

  /** hides every tooltip until the next focus/pointer interaction (MEDIUM-7). */
  protected readonly tipsHidden = signal(false);

  /** the tallest pip stack on this ship — every stack is sized to it so the
   * icon row below lines up (at least 1 so an all-absent dock still has a row). */
  protected readonly maxPips = computed(() =>
    Math.max(1, ...this.sheet().groups.map((g) => g.pips.length)),
  );

  protected readonly irFact = computed(() => this.sheet().facts.find((f) => f.key === 'ir'));
  protected readonly emFact = computed(() => this.sheet().facts.find((f) => f.key === 'em'));
  /** "22 % Luft" / "30 % zu wenig" under the cooling usage (#352). */
  protected readonly coolMargin = computed(() => coolingMargin(this.sheet().coolant.percent));
  /** The bar's percentage: past the scale's end while no cooler runs. */
  protected readonly heatPct = computed(() => (this.sheet().coolant.stalled ? HEAT_SCALE_MAX : this.sheet().coolant.percent));
  protected readonly heatLabel = computed<{ key: string; params: { pct: number | null } }>(() => {
    const pct = this.heatPct();
    if (pct === null) return { key: 'codex.kpi.gap', params: { pct } };
    return { key: this.sheet().coolant.stalled ? 'codex.energy.coolingOver' : 'codex.energy.coolingPercent', params: { pct } };
  });
  protected readonly heatOver = computed(() => (this.heatPct() ?? 0) > 100);

  /** WHY the cooling load is empty — no coolers vs. no stated draw. */
  protected readonly coolantGapKey = computed(
    () => this.sheet().facts.find((f) => f.key === 'coolant')?.gapKey ?? 'codex.energy.gap.noCoolingData',
  );
  protected readonly csFact = computed<PowerFact | undefined>(() => {
    const base = this.sheet().facts.find((f) => f.key === 'crossSection');
    const override = this.crossSection();
    if (!base) return base;
    if (override == null || base.value != null) return base;
    return { ...base, value: override, gapKey: null };
  });

  protected simpleFacts(): PowerFact[] {
    const out: PowerFact[] = [];
    const ir = this.irFact();
    const em = this.emFact();
    const cs = this.csFact();
    if (ir) out.push(ir);
    if (em) out.push(em);
    if (cs) out.push(cs);
    return out;
  }

  private restored = false;

  constructor() {
    // Required inputs are not yet bound during the constructor (NG0950) — the
    // first `effect()` run happens once Angular has set them, which is the
    // earliest point "read on init" can mean. Guarded to run exactly once;
    // later input changes (a different ship reusing the same instance) do not
    // re-import a stale draft over live user interaction.
    effect(() => {
      this.shipClassName();
      this.userId();
      if (this.restored) return;
      this.restored = true;
      untracked(() => this.restoreState());
    });

    // `sheet` is a `computed()` — its consumer node forbids signal writes
    // (`OutputEmitterRef.emit` calls listeners synchronously, and the shell's
    // natural `(sheetChange)="powerSheet.set($event)"` wiring would throw
    // NG0600 the moment the template first reads `sheet()`). An `effect()`
    // is the write-capable counterpart Angular 21 gives computeds for exactly
    // this "notify on every recompute" shape (HIGH-1).
    effect(() => {
      this.sheetChange.emit(this.sheet());
    });
    effect(() => {
      this.placementChange.emit({ position: this.position(), slot: this.slot() });
    });

    // The edge positions need the free margin beside the page frame — measured
    // from the host, which spans the frame's full width.
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof window === 'undefined') return;
      const measure = () => {
        this.measureEdgeRoom();
        this.alignEdgeTop();
      };
      // The edge dock starts level with the ship picture and only then sticks
      // under the chrome (#351, screenshot 4). Written straight to the host's
      // style, once per frame — no change detection per scroll event.
      let frame = 0;
      const onScroll = () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          this.alignEdgeTop();
        });
      };
      window.addEventListener('resize', measure, { passive: true });
      window.addEventListener('scroll', onScroll, { passive: true });
      destroyRef.onDestroy(() => {
        window.removeEventListener('resize', measure);
        window.removeEventListener('scroll', onScroll);
        if (frame) cancelAnimationFrame(frame);
      });
      measure();
    });
    effect(() => {
      this.position();
      untracked(() => this.measureEdgeRoom());
    });
    effect(() => {
      this.effectivePosition();
      untracked(() => this.alignEdgeTop());
    });
  }

  /**
   * Where the edge dock's top sits while the page is scrolled to the top: the
   * picture's top edge (`[data-energy-dock-anchor]`). Scrolled past it, the
   * CSS `max()` with the chrome offset takes over and the dock sticks.
   */
  private alignEdgeTop(): void {
    const el = this.hostEl.nativeElement as HTMLElement;
    if (typeof document === 'undefined' || !el?.style) return;
    const pos = this.effectivePosition();
    const anchor =
      pos === 'edgeLeft' || pos === 'edgeRight'
        ? document.querySelector<HTMLElement>('[data-energy-dock-anchor]')
        : null;
    if (!anchor) {
      el.style.removeProperty('--_edge-top');
      return;
    }
    el.style.setProperty('--_edge-top', `${Math.round(anchor.getBoundingClientRect().top)}px`);
  }

  private measureEdgeRoom(): void {
    const pos = this.position();
    if (pos !== 'edgeLeft' && pos !== 'edgeRight') return;
    const el = this.hostEl.nativeElement as HTMLElement;
    if (typeof window === 'undefined' || typeof el.getBoundingClientRect !== 'function') return;
    const r = el.getBoundingClientRect();
    if (r.width === 0) return;
    const viewport = document.documentElement.clientWidth || window.innerWidth;
    this.edgeRoom.set(Math.max(0, Math.floor(pos === 'edgeLeft' ? r.left : viewport - r.right)));
  }

  private matchesNarrowViewport(): boolean {
    try {
      return typeof matchMedia !== 'undefined' && matchMedia('(max-width: 640px)').matches;
    } catch {
      return false;
    }
  }

  private storageGet(key: string): string | null {
    try {
      return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private storageSet(key: string, value: string): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    } catch {
      /* private mode / disabled storage — draft state simply does not persist */
    }
  }

  private restoreState(): void {
    const shipKey = this.shipClassName();
    const local = parseLocalPowerDraft(this.storageGet(powerStorageKey(shipKey)));
    let urlDraft: PowerDraftState | null = null;
    try {
      const raw = this.route?.snapshot?.queryParamMap.get('pw') ?? null;
      urlDraft = decodePowerParam(raw);
    } catch {
      urlDraft = null;
    }
    const draft = urlDraft ?? local ?? DEFAULT_POWER_DRAFT;
    // F1d — a draft saved before the coolers split carries one `coolers`
    // cut/pin for the summed group; spread it over this ship's cooler units
    // (see `migrateLegacyCoolerDraft` for the exact mapping).
    const migrated = migrateLegacyCoolerDraft(
      parsePowerGroups(draft.cutGroups),
      parsePowerLevels(draft.levels),
      coolerUnitCount(this.occupants()),
    );
    this.cutGroups.set(migrated.cutGroups);
    this.levels.set(migrated.levels);
    this.mode.set(isFlightMode(draft.mode) ? draft.mode : 'scm');
    this.preset.set(draft.preset === 'stealth' ? 'stealth' : 'auto');

    const posKey = dockPositionStorageKey(this.userId());
    const savedPos = parseDockPosition(this.storageGet(posKey));
    const pos = savedPos ?? (isDockPosition(draft.dock) ? draft.dock : null) ?? DEFAULT_POWER_DRAFT.dock;
    this.position.set(pos);
    this.slot.set(parseDockSlot(this.storageGet(`${posKey}:slot`)));

    const savedMin = this.storageGet(`${posKey}:min`);
    // Phone default (UI spec §13 / MASTER §13): the bottom-sheet dock starts
    // minimised on a narrow viewport UNLESS the user already chose a state —
    // an explicit `false` (they expanded it once) must stick, not just `true`.
    const narrow = this.matchesNarrowViewport();
    this.minimised.set(savedMin !== null ? savedMin === 'true' : narrow);
  }

  private currentDraft(): PowerDraftState {
    return {
      cutGroups: [...this.cutGroups()],
      levels: { ...this.levels() } as Record<string, number>,
      mode: this.mode(),
      preset: this.preset(),
      dock: this.position(),
    };
  }

  /** Persist the per-ship draft (localStorage + `pw` query param, replaceUrl). */
  private persistDraft(): void {
    const shipKey = this.shipClassName();
    const draft = this.currentDraft();
    this.storageSet(powerStorageKey(shipKey), serializeLocalPowerDraft(shipKey, draft));
    if (!this.router) return;
    const pw = encodePowerParam(draft);
    try {
      void this.router.navigate([], {
        relativeTo: this.route ?? undefined,
        queryParams: { pw },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    } catch {
      /* navigation not available in this host context (e.g. a dev harness) */
    }
  }

  protected iconPath(group: PowerGroup): string {
    return ICON_PATHS[GROUP_ICON[group]] ?? ICON_PATHS['generic'];
  }

  protected glyphPath(key: string): string {
    return ICON_PATHS[key] ?? ICON_PATHS['generic'];
  }

  protected factIconPath(key: PowerFactKey): string {
    return this.glyphPath(FACT_ICON[key] ?? 'generic');
  }

  protected factTooltipTitle(key: PowerFactKey): string {
    // 'coolant' has no dedicated tooltipTitle key — it renders its own
    // `codex.energy.fact.coolingLoad` heading in the heat block, not through
    // `simpleFacts()` (MEDIUM-1).
    return `codex.energy.tooltipTitle.${key}`;
  }

  /** Only 'ir' and 'crossSection' overlap the shared KPI decider; the rest
   * keep the value `computePowerSheet` already put on the fact (MEDIUM-2). */
  protected factLowerIsBetter(f: PowerFact): boolean {
    const kpiKey = FACT_KPI_OVERLAP[f.key];
    return kpiKey ? kpiLowerIsBetter(kpiKey) : f.lowerIsBetter;
  }

  protected tipId(key: PowerColumnKey): string {
    return `${this.uid}-tip-${key}`;
  }

  protected metaId(key: PowerColumnKey): string {
    return `${this.uid}-meta-${key}`;
  }

  protected factTipId(key: PowerFactKey): string {
    return `${this.uid}-fact-tip-${key}`;
  }

  protected readonly heatTipId = `${this.uid}-heat-tip`;

  protected fmt(v: number | null | undefined): string {
    if (v === null || v === undefined) return '—';
    return formatNumber(v);
  }

  /** Cooling bar on a 0–150 % scale, so an overload stays visible past the
   * 100 % tick instead of pinning the bar full. */
  protected heatFillPct(pct: number | null): number {
    if (pct === null) return 0;
    return (Math.min(HEAT_SCALE_MAX, Math.max(0, pct)) / HEAT_SCALE_MAX) * 100;
  }

  protected minPct(pct: number | null): number {
    if (pct === null) return 0;
    return Math.min(100, Math.max(0, pct));
  }

  protected deltaTone(delta: number | null, lowerIsBetter: boolean): 'up' | 'down' | null {
    return deltaTone(delta, lowerIsBetter);
  }

  protected dismissTooltips(): void {
    this.tipsHidden.set(true);
  }

  protected reopenTooltips(): void {
    if (this.tipsHidden()) this.tipsHidden.set(false);
  }

  protected toggleGroup(key: PowerColumnKey): void {
    this.cutGroups.set(togglePowerGroup(this.cutGroups(), key));
    this.persistDraft();
  }

  /** Pips can be set on a column that has hardware and a channel in this mode. */
  protected pipsEnabled(row: PowerGroupRow): boolean {
    return row.state !== 'absent' && row.state !== 'noChannel' && row.capacity > 0;
  }

  /** The topmost pip of a group sitting at full capacity: one more click cuts it. */
  protected isTopOffPip(row: PowerGroupRow, level: number): boolean {
    return !row.cut && level === row.capacity && row.allocated === row.capacity && row.capacity > 0;
  }

  /**
   * The highest level this column can be raised to: what it holds now plus
   * the segments the reactor still has free. Pips above it are out of reach —
   * the dock never sets more than the ship supplies (#351).
   */
  protected reachableLevel(row: PowerGroupRow): number {
    const s = this.sheet();
    const free = s.budgetTotal === null ? 0 : Math.max(0, s.budgetTotal - s.budgetUsed);
    return Math.min(row.capacity, (row.cut ? 0 : row.allocated) + free);
  }

  /** A pip above {@link reachableLevel}; the full column's own top-off pip stays live. */
  protected pipOutOfReach(row: PowerGroupRow, level: number): boolean {
    return level > this.reachableLevel(row) && !this.isTopOffPip(row, level);
  }

  /** Click pip `level` (1 = bottom): pin the group there, or cut it from the top. */
  protected clickPip(row: PowerGroupRow, level: number): void {
    if (!this.pipsEnabled(row)) return;
    if (this.pipOutOfReach(row, level)) level = this.reachableLevel(row);
    if (level < 1) return;
    const next = clickPowerPip(this.cutGroups(), this.levels(), row, level);
    this.cutGroups.set(next.cutGroups);
    this.levels.set(next.levels);
    this.persistDraft();
  }

  /** Arrow keys walk a stack: up = the next higher pip (DOM order is bottom-up). */
  protected stepPipFocus(event: Event, dir: 1 | -1): void {
    const stack = event.currentTarget as HTMLElement | null;
    if (!stack) return;
    const pips = Array.from(stack.querySelectorAll<HTMLButtonElement>('button.pip:not([disabled])'));
    const at = pips.findIndex((b) => b === document.activeElement);
    if (at < 0) return;
    const to = pips[at + dir];
    if (!to) return;
    event.preventDefault();
    to.focus();
  }

  protected setMode(mode: FlightMode): void {
    this.mode.set(mode);
    this.persistDraft();
  }

  /** A preset is a full re-deal — it clears every pin. `Schleichen` sets its
   * own cuts and pins (#352, `stealthPowerState`); leaving it for `Auto`
   * drops them again, any other cut stays. */
  protected setPreset(preset: PowerPreset): void {
    const from = this.preset();
    this.preset.set(preset);
    if (preset === 'stealth') {
      const next = stealthPowerState({
        occupants: this.occupants(),
        shipStats: this.shipStats(),
        schemaVersion: this.schemaVersion(),
        mode: this.mode(),
      });
      this.cutGroups.set(next.cutGroups);
      this.levels.set(next.levels);
    } else {
      if (from === 'stealth') this.cutGroups.set(new Set<PowerColumnKey>());
      this.levels.set({});
    }
    this.persistDraft();
  }

  protected reset(): void {
    const next = resetPowerState();
    this.cutGroups.set(next.cutGroups);
    this.levels.set(next.levels);
    this.mode.set(next.mode);
    this.preset.set(next.preset);
    this.persistDraft();
  }

  protected setPosition(pos: DockPosition): void {
    this.position.set(pos);
    this.storageSet(dockPositionStorageKey(this.userId()), serializeDockPosition(pos));
    this.persistDraft();
  }

  protected moveSlot(step: -1 | 1): void {
    const next = Math.min(DOCK_SLOT_MAX, Math.max(0, this.slot() + step));
    if (next === this.slot()) return;
    this.slot.set(next);
    this.storageSet(`${dockPositionStorageKey(this.userId())}:slot`, String(next));
  }

  protected toggleMinimised(): void {
    const next = !this.minimised();
    this.minimised.set(next);
    this.storageSet(`${dockPositionStorageKey(this.userId())}:min`, String(next));
  }
}
