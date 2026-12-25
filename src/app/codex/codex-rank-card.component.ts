import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  RANK_MIN_GROUP,
  RANK_PROFILES,
  RankClassId,
  RankProfileId,
  rankClassPluralKey,
  rankGroupName,
  rankRoleReadsAsGroup,
  rankBandOfPlace,
  rankProfileById,
  RankAxisResult,
  RankResult,
  RankScope,
  rankBandOf,
  rankCohortLabel,
} from './codex-rank';
import { ScSegmentedComponent, ScSegmentOption } from '../shared/segmented-control.component';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { HintTipComponent } from '../shared/hint-tip/hint-tip.component';
import { formatNumber } from './codex-format';
import { ScSelectComponent, ScSelectOption } from '../shared/sc-select.component';
import { modelHintKey } from './codex-em-model';

/** The strings that name what is being compared. A ship page passes nothing. */
export interface RankCardCopy {
  /** Cohort line by scope; `{{n}}` = cohort size, `{{k}}` = the size-class input. */
  cohort: Partial<Record<RankScope, string>>;
  verdict: string;
  /** The verdict once the group is big enough for a place; `verdict` is the fallback. */
  verdictPlace?: string;
  percentileTooltip: string;
  radarAria: string;
  legendCompare: string;
  legendBetter: string;
  legendWorse: string;
  compareInfo: string;
  /** The footnote under the bars. */
  note: string;
}

export interface RankCardScope {
  id: RankScope;
  labelKey: string;
  /** Ready-made group name ("Alle S2-Lenkraketen"); wins over `labelKey` when set. */
  label?: string;
  /** Tooltip while the group is unavailable. */
  reasonKey: string;
}

const SHIP_COPY: RankCardCopy = {
  cohort: {
    sizeClass: 'codex.rank.nShipsOfSizeClass',
    career: 'codex.rank.nShipsOfCareer',
    role: 'codex.rank.nShipsOfRole',
    all: 'codex.rank.nShips',
  },
  verdict: 'codex.rank.verdict',
  verdictPlace: 'codex.rank.verdictPlace',
  percentileTooltip: 'codex.rank.percentileTooltip',
  radarAria: 'codex.rank.radarAria',
  legendCompare: 'codex.rank.legend.compare',
  legendBetter: 'codex.rank.legend.better',
  legendWorse: 'codex.rank.legend.worse',
  compareInfo: 'codex.rank.compare.info',
  note: 'codex.rank.lensNote',
};

/** The groups the head toggle offers, in this order. Size class stays out
 * until the schema carries it (#523). */
const SHIP_SCOPES: readonly RankCardScope[] = [
  { id: 'all', labelKey: 'codex.rank.scope.all', reasonKey: '' },
  { id: 'career', labelKey: 'codex.rank.scope.career', reasonKey: 'codex.rank.disabled.noCareer' },
  { id: 'role', labelKey: 'codex.rank.scope.role', reasonKey: 'codex.rank.disabled.noRole' },
];

const SHAPE_PREF_KEY = 'sc.holo.einordnungShape';

function readShapePref(): 'hex' | 'bars' {
  try { return localStorage.getItem(SHAPE_PREF_KEY) === 'bars' ? 'bars' : 'hex'; } catch { return 'hex'; }
}

/**
 * "Einordnung" — the right half of the masthead (MASTER §3). Purely
 * presentational: every number comes in through `result`, computed by the
 * page from `rankShip()`. `result === null` (and `loading === false`) is the
 * honest gap state for when the cohort has not been fetched yet — never an
 * invented percentile.
 *
 * The cohort fetch (`CodexService.getRankCohort`, batched stock-loadout KPI
 * sheets for every buyable ship of the build, cached per build id) and the
 * `rankShip()` call both live in `codex-detail.component.ts` — this card
 * only renders whatever `RankResult` it is handed, `null` being the honest
 * gap state for "no cohort yet" (still loading, or the fetch failed).
 */
@Component({
  selector: 'sc-codex-rank-card',
  standalone: true,
  imports: [TranslatePipe, ScSegmentedComponent, ScTooltipDirective, ScSelectComponent, HintTipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.holo]': 'holo()', '[class.holo-text]': 'holoText()' },
  template: `
    <section class="rank-card" [class.sc-card]="!holo()">
      <div class="rank-head">
        <!-- On the Holotable the rail's own head already says it. -->
        @if (!holo()) {
          <div class="rank-title">
            <h2>
              <span class="glyph" aria-hidden="true">◈</span>
              {{ 'codex.rank.header' | translate }}
            </h2>
            <!-- What the comparison covers: a tooltip, not a written-out line (#375). -->
            <sc-hint-tip class="lens-note" [text]="copy().note | translate" />
          </div>
        }
        @if (result()) {
          <p class="cohort-line">
            @if (holoCohortLine(); as line) {
              {{ line }}
            } @else {
              {{ cohortLineKey() | translate: { n: result()!.cohortSize, k: sizeClass() } }}
            }
          </p>
        } @else {
          <p class="cohort-line gap">{{ 'codex.kpi.gap' | translate }}</p>
        }
      </div>


      @if (result() && holo()) {
        <!-- Holotable card (r4 d1, C15): the place in the group first, then
             "Vergleich mit" + the group as a list and the hexagon ⇄ bars switch. -->
        @if (result()!.rank) {
          <p class="holo-rank" tabindex="0"
             [scTooltip]="result()!.overall !== null ? ('codex.holo.card.overallTip' | translate: { pct: pct(result()!.overall) }) : null" scTooltipTier="info">
            <b>{{ 'codex.holo.card.rank' | translate: { n: result()!.rank, m: result()!.cohortSize } }}</b>
            <span class="sep" aria-hidden="true">·</span><span class="grp">{{ activeScopeLabel() }}</span>
            @if (holoBandKey(); as band) { <span class="sep" aria-hidden="true">·</span><span class="band">{{ band | translate }}</span> }
          </p>
        }
        <!-- D6: one header block. The label (its info in the label's own tooltip) above,
             the group picker and the hexagon/bars switch side by side at one height below. -->
        <div class="holo-ctrl">
          <span class="hc-label" tabindex="0" [scTooltip]="compareInfoKey() | translate" scTooltipTier="help">
            {{ 'codex.holo.card.compareWith' | translate }}<span class="hc-i" aria-hidden="true">i</span>
            <span class="sr-only">{{ compareInfoKey() | translate }}</span>
          </span>
          <sc-select class="compact hc-select"
            [options]="scopeSelectOptions()"
            [value]="activeScope()"
            [allowEmpty]="false"
            [ariaLabel]="'codex.rank.scopeLabel' | translate"
            (valueChange)="$event && pickScope($any($event))" />
          @if (result()!.axes.length >= 3) {
            <sc-segmented class="compact hc-shape"
              [options]="shapeChoices"
              [value]="shape()"
              [ariaLabel]="'codex.holo.card.shapeAria' | translate"
              (valueChange)="setShape($any($event))" />
          }
        </div>
        @if (smallGroupSize(); as n) {
          <p class="small-group" role="status">{{ 'codex.rank.group.smallHint' | translate: { n: n } }}</p>
        }
      } @else if (!loading()) {
        <!-- Comparison group as the panel's head line (concept round 3, L2):
             one segmented control, a group the ship has no data for stays
             visible but disabled and says why in its tooltip. -->
        <div class="compare-head">
          <span class="compare-label">{{ 'codex.rank.compare.label' | translate }}</span>
          <sc-segmented
            class="compact"
            [options]="scopeChoices()"
            [value]="activeScope()"
            [ariaLabel]="'codex.rank.scopeLabel' | translate"
            (valueChange)="pickScope($any($event))" />
          <button
            type="button"
            class="compare-info"
            [scTooltip]="compareInfoKey() | translate" scTooltipTier="help"
            [attr.aria-label]="compareInfoKey() | translate"
          >ⓘ</button>
          <!-- Classic card (#329): the small-group hint is a marker beside the
               group bar, its slot always reserved, so picking a group never
               changes the card's height or width and the headline stays put. -->
          @if (!holo()) {
            @if (smallGroupSize(); as n) {
              <button
                type="button"
                class="small-group-mark"
                [scTooltip]="'codex.rank.group.smallHint' | translate: { n: n }"
                [attr.aria-label]="'codex.rank.group.smallHint' | translate: { n: n }"
              >!</button>
            } @else {
              <span class="small-group-mark slot" aria-hidden="true"></span>
            }
            <!-- Always mounted, so screen readers announce the hint when it appears. -->
            <span class="sr-only" role="status">@if (smallGroupSize(); as n) { {{ 'codex.rank.group.smallHint' | translate: { n: n } }} }</span>
          }
        </div>
        <!-- A group under RANK_MIN_GROUP stays the picked group (concept
             r1-small): applied, and said how small it is. -->
        @if (holo()) {
          @if (smallGroupSize(); as n) {
            <p class="small-group" role="status">{{ 'codex.rank.group.smallHint' | translate: { n: n } }}</p>
          }
        }
      }

      <!-- Below three axes there is no shape to draw: the bars say it all. -->
      @if (ready() && result()!.axes.length >= 3 && (!holo() || shape() === 'hex')) {
        <div class="rank-col-radar">
          <svg class="radar" [attr.viewBox]="holo() ? '-34 -6 268 212' : '0 0 200 200'" [attr.aria-label]="copy().radarAria | translate: { name: shipName(), n: result()!.cohortSize }" role="img">
            <g class="rings" aria-hidden="true">
              @for (ring of rings; track ring) {
                <polygon [attr.points]="ringPoints(ring, result()!.axes.length)" />
              }
              @for (spoke of spokePoints(result()!.axes.length); track $index) {
                <line x1="100" y1="100" [attr.x2]="spoke.x" [attr.y2]="spoke.y" />
              }
            </g>
            @if (shipPolygonPoints(); as shipPts) {
              <polygon class="ship" [attr.points]="shipPts" />
            }
            @if (comparePolygonPoints(); as cmpPts) {
              <polygon class="compare" [attr.points]="cmpPts" />
            }
            @for (c of connectors(); track c.key) {
              <line class="connector" [class.up]="c.up" [class.down]="!c.up" [attr.x1]="c.x1" [attr.y1]="c.y1" [attr.x2]="c.x2" [attr.y2]="c.y2" />
            }
            @for (cap of axisCaptions(); track cap.key) {
              <text [attr.x]="cap.x" [attr.y]="cap.y" [attr.text-anchor]="cap.anchor" [class.gap]="cap.gap" [class.up]="cap.trend === 'up'" [class.down]="cap.trend === 'down'">{{ (holoText() && cap.gap ? cap.axisLabelKey : cap.labelKey) | translate }}@if (holoText() && cap.gap) { ·—}</text>
            }
          </svg>
          <dl class="sr-only axis-mirror">
            @for (a of result()!.axes; track a.key) {
              <dt>{{ a.labelKey | translate }}</dt>
              <dd>{{ a.delta != null ? ('codex.rank.compare.axisDelta' | translate: { d: (a.delta > 0 ? '+' : '') + a.delta }) : ('codex.rank.gapAxis' | translate) }}</dd>
            }
          </dl>
          <dl class="legend">
            <dt aria-hidden="true"><svg class="sw" viewBox="0 0 28 10"><rect x="1" y="2" width="26" height="6" rx="2" class="sw-ship-fill" /><line x1="1" y1="5" x2="27" y2="5" class="sw-ship" /></svg></dt>
            <dd>{{ 'codex.rank.legend.ship' | translate: { name: shipName() } }}</dd>
            <dt aria-hidden="true"><svg class="sw sw-s" viewBox="0 0 12 10"><line x1="2" y1="8" x2="10" y2="2" class="sw-up" /></svg></dt>
            <dd><b class="up">{{ copy().legendBetter | translate }}</b></dd>
            <dt aria-hidden="true"><svg class="sw" viewBox="0 0 28 10"><line x1="1" y1="5" x2="27" y2="5" class="sw-compare" /></svg></dt>
            <dd>{{ copy().legendCompare | translate: { group: activeScopeLabel(), n: result()!.cohortSize } }}</dd>
            <dt aria-hidden="true"><svg class="sw sw-s" viewBox="0 0 12 10"><line x1="2" y1="2" x2="10" y2="8" class="sw-down" /></svg></dt>
            <dd><b class="down">{{ copy().legendWorse | translate }}</b></dd>
          </dl>
          @if (holoText()) {
            @if (holo()) {
              <!-- The scale's footnote lives in its own tooltip: two full lines did not fit the fixed card (B13).
                   It opens below, so it never lies over the legend and the chart's axis labels (E7). -->
              <span class="hc-label rim-i" tabindex="0" [scTooltip]="'codex.rank.rimNote' | translate" scTooltipTier="help" scTooltipPlacement="below">
                {{ 'codex.rank.rimLabel' | translate }}<span class="hc-i" aria-hidden="true">i</span>
                <span class="sr-only">{{ 'codex.rank.rimNote' | translate }}</span>
              </span>
            } @else {
              <!-- The classic card says it the Holotable's way too: "Skala ⓘ", the sentence in the tooltip (#375). -->
              <sc-hint-tip class="rim-tip" [label]="'codex.rank.rimLabel' | translate" [text]="'codex.rank.rimNote' | translate" placement="below" />
            }
            @if (missionNoteKey(); as note) {
              <p class="rim-note">{{ note | translate }}</p>
            }
          }
        </div>
      }

      <div class="rank-col-bars">
        @if (loading()) {
          <div class="rank-skel sc-skel-field" aria-hidden="true"></div>
        } @else if (!result()) {
          <p class="gap-note">{{ (gapKey() ?? 'codex.rank.gapAxis') | translate }}</p>
        } @else if (result()!.thinKey) {
          <p class="verdict gap thin" role="status">{{ result()!.thinKey! | translate }}</p>
        } @else if (holo()) {
          <!-- The panel's head says it once. -->
        } @else if (result()!.overall != null) {
            <p class="verdict">
              {{ verdictKey() | translate: { pct: pct(result()!.overall), rank: result()!.rank, band: (result()!.bandKey! | translate), n: result()!.cohortSize } }}
              <button
                type="button"
                class="tip"
                [attr.aria-describedby]="'rank-pct-tip'"
              >{{ 'codex.rank.percentile' | translate }} ⓘ</button>
              <span id="rank-pct-tip" class="pct-tip" role="tooltip">{{ copy().percentileTooltip | translate }}</span>
            </p>
        } @else {
          <p class="verdict gap">{{ 'codex.kpi.gap' | translate }}</p>
        }

      @if (!holo() && profiles().length > 0) {
      <div class="profile-row" role="radiogroup" [attr.aria-label]="'codex.rank.profileLabel' | translate">
        @for (p of profiles(); track p.id) {
          <span
            class="chip-wrap"
            [scTooltip]="disabledReason(p.id) ? (disabledReason(p.id)! | translate) : null"
            scTooltipTier="label"
          >
            <button
              type="button"
              role="radio"
              class="profile-chip"
              [class.active]="profile() === p.id"
              [disabled]="disabledReason(p.id)"
              [attr.aria-checked]="profile() === p.id"
              [attr.aria-describedby]="disabledReason(p.id) ? ('rank-reason-' + p.id) : null"
              (click)="profileChange.emit(p.id)"
            >
              <span aria-hidden="true">{{ profile() === p.id ? '◈' : '◇' }}</span>
              {{ p.labelKey | translate }}
            </button>
          </span>
          @if (disabledReason(p.id)) {
            <span [id]="'rank-reason-' + p.id" class="sr-only">{{ disabledReason(p.id)! | translate }}</span>
          }
        }
      </div>
      }
        @if (ready() && holo() && showBars()) {
          <p class="sub-head"><span>{{ 'codex.holo.stage.strengthsWeaknesses' | translate }}</span><i></i></p>
        }
        @if (ready() && showBars()) {
          <ul class="bar-list">
            @for (a of result()!.bars; track a.key) {
              <li class="bar-row">
                <span class="bar-label" [scTooltip]="modelHint(a.key) ? (modelHint(a.key)! | translate) : null">{{ a.labelKey | translate }}</span>
                <span class="bar-track">
                  @if (a.percentile != null) {
                    <span class="bar-fill" [class.weak]="a.weak" [style.width.%]="a.percentile"></span>
                  }
                </span>
                <span class="bar-value">
                  @if (a.percentile != null && holoText()) {
                    <span class="bar-pct">{{ 'codex.rank.betterThan' | translate: { n: pct(a.percentile) } }}</span>
                  } @else if (a.percentile != null) {
                    {{ a.percentile }}%
                  } @else {
                    <span class="gap-dash"
                          [attr.tabindex]="a.gapKey ? 0 : null"
                          [attr.role]="a.gapKey ? 'img' : null"
                          [scTooltip]="a.gapKey ? (a.gapKey | translate) : null"
                          scTooltipTier="label"
                          [attr.aria-label]="a.gapKey ? (a.gapKey | translate) : null">—</span>
                  }
                </span>
              </li>
            }
          </ul>
        }
      </div>
    </section>
  `,
  styles: [`
    :host { display: block; }
    /* container-type makes the card itself the yardstick for the bar list
       inside it. The card is NARROWEST when the viewport is widest — the
       masthead splits 50/50 from 1100px up, so the card is half the shell
       there and the full shell below it. A viewport breakpoint would
       therefore answer the question backwards; only the card's own inline
       size can say whether two bar columns still leave a readable track.
       Column gap is the concept's .8rem (10.4px at the mock's 13px root). */
    .rank-card { padding: 16px 18px; display: grid; grid-template-columns: 210px 1fr; gap: 10px;
      container-type: inline-size; container-name: rankcard; }
    .rank-head { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 2px; }
    .rank-col-radar { display: flex; flex-direction: column; gap: 8px; }
    .rank-col-bars { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    /* Loading and the no-cohort gap draw no radar, so the one remaining column
       takes the whole card instead of leaving a 210px hole beside itself. */
    .rank-card:not(:has(.rank-col-radar)) .rank-col-bars { grid-column: 1 / -1; }
    /* Below 560px the 210px radar column eats more than a third of the card,
       so radar and bars stack instead and each gets the full width. Kept as a
       viewport query: at these sizes the card IS the viewport minus the shell
       padding, so the two measure the same thing. */
    @media (max-width: 560px) {
      .rank-card { grid-template-columns: 1fr; }
    }
    /* Card head type comes straight off the concept's head rule: 10.5px,
       .14em tracking, weight 600 accent caps, with the cohort count beside
       it at 11px in the muted role and no caps of its own. */
    h2 { margin: 0; font-size: max(10.5px, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.14em;
      font-weight: 600; color: var(--sc-accent);
      display: flex; align-items: center; gap: 8px; }
    /* In the concept the diamond is just the first character of the head, so
       it takes the head size; only the tracking is reset so it does not sit
       8px + .14em away from the word. */
    .glyph { font-size: inherit; letter-spacing: normal; }
    .cohort-line { margin: 0; font-size: max(11px, var(--sc-fs-floor)); color: var(--sc-fg-2); }

    .profile-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .profile-chip { display: inline-flex; align-items: center; gap: 5px; min-height: 32px; padding: 4px 10px;
      border-radius: 999px; background: var(--sc-bg-2); border: 1px solid var(--sc-border); color: var(--sc-fg-1);
      font: inherit; font-size: max(0.7rem, var(--sc-fs-floor)); cursor: pointer; }
    .profile-chip.active { border-color: var(--sc-accent); color: var(--sc-accent);
      background: color-mix(in srgb, var(--sc-accent) 14%, var(--sc-bg-2)); }
    .profile-chip:disabled { opacity: 0.45; cursor: not-allowed; }
    /* Wrapper carries the tooltip: a disabled button gets no pointer events,
       so the "why disabled" hover must land on the span around it. */
    .chip-wrap { display: inline-flex; }

    /* Comparison head (concept round 3, L2): "Verglichen mit" + one
       segmented control + ⓘ, ruled off from the radar below it. */
    .compare-head { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
      padding-bottom: 10px; border-bottom: 1px solid var(--sc-border); }
    .compare-label { font-size: max(10.5px, var(--sc-fs-floor)); letter-spacing: 0.08em; text-transform: uppercase; color: var(--sc-fg-2); }
    .compare-info:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .small-group { grid-column: 1 / -1; margin: 0; font-size: max(11px, var(--sc-fs-floor)); color: var(--sc-fg-2); text-align: center; }
    .compare-info { display: inline-grid; place-items: center; width: 22px; height: 22px; padding: 0; border-radius: 50%;
      border: 1px solid var(--sc-border); background: none; color: var(--sc-fg-2); font: inherit; font-size: 12px; cursor: pointer; }
    .small-group-mark { display: inline-grid; place-items: center; width: 22px; height: 22px; padding: 0; border-radius: 50%;
      border: 1px solid var(--sc-warning); background: none; color: var(--sc-warning); font: inherit; font-size: 12px;
      font-weight: 700; cursor: help; flex: none; }
    .small-group-mark.slot { visibility: hidden; }
    .small-group-mark:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    @media (pointer: coarse) {
      .compare-info, .small-group-mark { width: var(--sc-tap-min); height: var(--sc-tap-min); }
    }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

    .rank-skel { height: 220px; border-radius: 8px; }
    .gap-note { margin: 0; font-size: max(0.76rem, var(--sc-fs-floor)); color: var(--sc-fg-2); font-style: italic; }

    .verdict { position: relative; margin: 0; font-size: max(12px, var(--sc-fs-floor)); color: var(--sc-fg-0); }
    /* The concept sets the percentage itself in a 15px accent b, the rest of
       the line in 12px body text. The app's verdict is ONE translated string
       with the number interpolated into it, so there is no element to hit
       today — this is the rule that b lands on the moment the template (or
       the i18n string, rendered as markup) carries one. */
    .verdict b { font-size: 15px; color: var(--sc-accent); font-variant-numeric: tabular-nums; }
    .verdict.gap { color: var(--sc-fg-2); font-style: italic; }
    .cohort-line.gap { font-style: italic; }
    .tip { margin-left: 4px; cursor: help; color: var(--sc-fg-2); background: none; border: none; padding: 0;
      font: inherit; font-size: max(0.7rem, var(--sc-fs-floor)); }
    .tip:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .pct-tip { position: absolute; display: none; }
    .tip:focus + .pct-tip, .tip:hover + .pct-tip {
      display: block; position: absolute; z-index: 5; max-width: 260px; padding: 8px 10px;
      border-radius: 6px; background: var(--sc-bg-0); border: 1px solid var(--sc-border);
      font-size: max(0.68rem, var(--sc-fs-floor)); color: var(--sc-fg-1); }

    .radar { width: 100%; max-width: 210px; }
    .radar .rings polygon { fill: none; stroke: color-mix(in srgb, var(--sc-accent) 18%, transparent); stroke-width: 1; }
    .radar .rings line { stroke: color-mix(in srgb, var(--sc-accent) 18%, transparent); stroke-width: 1; }
    .radar text { font-size: 6px; fill: var(--sc-fg-2); text-transform: uppercase; letter-spacing: 0.04em; }
    .radar .ship { fill: color-mix(in srgb, var(--sc-accent) 22%, transparent); stroke: var(--sc-accent); stroke-width: 1.5; }
    /* The comparison group's median, on the same group scale as the ship
       (0 = centre, the group's best = rim). */
    .radar .compare { fill: none; stroke: color-mix(in srgb, var(--sc-fg-0) 75%, transparent); stroke-width: 1.2; stroke-dasharray: 2.5 2.5; }
    /* Ship vs. comparison per axis: accent where the ship is ahead,
       --sc-warning where it is behind — a weaker comparison value is not an
       error (CLAUDE.md), so never --sc-danger. */
    .radar .connector { stroke-width: 2; stroke-linecap: round; }
    .radar .connector.up { stroke: var(--sc-accent); }
    .radar .connector.down { stroke: var(--sc-warning); }
    .radar text.up { fill: var(--sc-accent); font-weight: 700; }
    .radar text.down { fill: var(--sc-warning); font-weight: 700; }
    .axis-mirror.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .legend { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 5px 8px; align-items: center; margin: 0;
      font-size: max(0.68rem, var(--sc-fs-floor)); color: var(--sc-fg-1); }
    .legend dt, .legend dd { margin: 0; }
    .legend .sw { display: block; width: 28px; height: 10px; overflow: visible; }
    .legend .sw-s { width: 12px; }
    .legend .sw-ship-fill { fill: color-mix(in srgb, var(--sc-accent) 22%, transparent); }
    .legend .sw-ship { stroke: var(--sc-accent); stroke-width: 2; }
    .legend .sw-compare { stroke: color-mix(in srgb, var(--sc-fg-0) 75%, transparent); stroke-width: 1.6; stroke-dasharray: 3 3; }
    .legend .sw-up { stroke: var(--sc-accent); stroke-width: 2.4; stroke-linecap: round; }
    .legend .sw-down { stroke: var(--sc-warning); stroke-width: 2.4; stroke-linecap: round; }
    .legend .up { color: var(--sc-accent); }
    .legend .down { color: var(--sc-warning); }

    /* ONE column by default. A row spends 74 + 34 + two 5px gaps = 118px on
       label, value and gutters and gives the rest to the track, so the track
       is only as wide as the column it sits in. On a full-HD desktop the
       card is 604px (1224px of page content halved with a 16px gap) = 566px
       of content, 346px of that in the bars column: one column leaves a
       228px track, two would leave 114px each — and every step narrower took
       the two-column track towards zero and then overflowed the row. Beyond
       1920px the page frame grows (styles.scss, "PAGE FRAME"), and the
       container query below decides again from the card's real width. */
    .bar-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr;
      gap: 4px 12px; align-content: start; }
    /* Two columns only once the CARD can pay for them: 708px of card content
       = 210 radar + 10 gap + 2x238 bar columns + 12 gap, and 238 - 118 leaves
       the ~120px track the concept draws (part-02 renders 121px). The card
       reaches that only where the masthead is a single column, i.e. below
       1100px viewport, where the card is the full shell minus its padding. */
    @container rankcard (min-width: 708px) {
      .bar-list { grid-template-columns: 1fr 1fr; }
    }
    /* Floor for the phone and for any engine without container queries — it
       follows the container block, so below 520px it wins outright. */
    @media (max-width: 520px) {
      .bar-list { grid-template-columns: 1fr; }
    }
    .bar-row { display: grid; grid-template-columns: 74px 1fr 34px; align-items: center; gap: 5px; }
    .bar-label { font-size: max(11px, var(--sc-fs-floor)); color: var(--sc-fg-2); overflow-wrap: anywhere; }
    /* The concept's track is a 4px hairline with a 2px radius on a faint
       muted ground (16% of the muted foreground) — not an 8px pill. The fill
       is square-ended; the track's own radius and overflow clip it. */
    .bar-track { height: 4px; border-radius: 2px; overflow: hidden;
      background: color-mix(in srgb, var(--sc-fg-2) 16%, transparent); }
    .bar-fill { display: block; height: 100%; background: var(--sc-accent);
      transition: width 500ms cubic-bezier(0.2, 0.7, 0.2, 1); animation: bar-grow 700ms cubic-bezier(0.2, 0.7, 0.2, 1) 180ms backwards; }
    .bar-fill.weak { background: var(--sc-warning); }
    /* The card fills in: the bars grow from zero, the ship's polygon opens
       out of the radar's centre. A later re-rank eases between values. */
    @keyframes bar-grow { from { width: 0; } }
    .radar .ship { transform-origin: 100px 100px; transform-box: view-box; animation: radar-open 720ms cubic-bezier(0.2, 0.7, 0.2, 1) 120ms backwards; }
    @keyframes radar-open { from { opacity: 0; transform: scale(0.15); } }
    @media (prefers-reduced-motion: reduce) {
      .bar-fill, .radar .ship { animation: none; transition: none; }
    }
    .bar-value { font-size: max(11px, var(--sc-fs-floor)); text-align: right; color: var(--sc-fg-0);
      font-variant-numeric: tabular-nums; }
    .gap-dash { color: var(--sc-fg-2); cursor: help; }
    /* The concept's own footnote under the bars: 10px, muted, upright — it is
       a caption, not an aside, so it carries no italic there. */
    .rank-title { display: flex; align-items: center; gap: 8px; }
    .rim-tip { align-self: flex-start; }

    /* Touch: the radar labels are 6 user units in a 200-unit viewBox, i.e.
       6px at the desktop 210px column. On a coarse pointer the radar gets a
       320px column (the whole card once it stacks below 560px) and 7.6-unit
       labels — 1.6 × 7.6 ≈ 12px on screen, the readability floor — and the
       profile chips reach the touch minimum. Desktop density is untouched. */
    @media (pointer: coarse) {
      .rank-card { grid-template-columns: 320px 1fr; }
      .radar { max-width: 320px; overflow: visible; }
      .radar text { font-size: 7.6px; }
      .profile-chip { min-height: var(--sc-tap-min); }
    }
    @media (pointer: coarse) and (max-width: 560px) {
      .rank-card { grid-template-columns: 1fr; }
      .radar { margin-inline: auto; }
    }

    /* ── Holotable variant (concept round 4–6 "Einordnung" panel): one calm
       column inside the panel's own frame — no card chrome, no header, the
       profile as a note (never a second selector), the cohort as a link. ── */
    :host(.holo) .rank-card { grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 0; background: none; border: 0; box-shadow: none; }
    :host(.holo) .compare-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 6px; min-width: 0; padding: 0; border: 0; }
    :host(.holo) .compare-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    :host(.holo) .compare-head sc-segmented { min-width: 0; }
    :host(.holo) .compare-head ::ng-deep .seg { display: grid; grid-auto-flow: column; grid-auto-columns: auto; width: 100%; }
    :host(.holo) .compare-head ::ng-deep .seg-btn { min-width: 0; padding-inline: 5px; font-size: max(10.5px, var(--sc-fs-floor)); line-height: 1.1; letter-spacing: 0; text-transform: none; white-space: normal; }
    :host(.holo) .rank-head { display: none; }
    :host(.holo) .rank-col-radar { align-items: center; gap: 4px; }
    /* The axis captions sit on the rim and run past the 200-unit box on the
       flanks ("WENDIGKEIT" lost its W); the Holotable centres the radar in a
       wide column, so they may use the margin. */
    :host(.holo) .radar { max-width: 270px; overflow: visible; }
    /* The Holotisch card is as tall as the first screen leaves it: on a short desktop (1280 x 800) the radar shrinks with the
       viewport instead of running under the card's lower edge (QA round 3, R1); 1.264 is the holo viewBox's width / height. */
    @media (min-width: 721px) and (pointer: fine) { :host(.holo) .radar { max-width: clamp(220px, (100dvh - 610px) * 1.264, 270px); } }
    :host(.holo) .radar .ship { fill: color-mix(in srgb, var(--holo-e, var(--sc-accent)) 20%, transparent); stroke: var(--holo-e, var(--sc-accent)); }
    :host(.holo) .radar text { font-size: 7px; }
    /* Touch: the holo radar renders at about 1:1 (260px for a 268-unit viewBox),
       so the labels need 12 units to reach the 12px readability floor. */
    @media (pointer: coarse) { :host(.holo) .radar text { font-size: 12px; } }
    :host(.holo) .radar text.gap { fill: color-mix(in srgb, var(--sc-fg-2) 60%, transparent); }
    :host(.holo) .compare-head { justify-content: center; }
    :host(.holo) .legend { align-self: stretch; }
    :host(.holo) .rank-col-bars { gap: 8px; }
    :host(.holo) .holo-verdict { text-align: center; font-size: max(11.5px, var(--sc-fs-floor)); color: var(--sc-fg-1); }
    :host(.holo) .holo-verdict b { font-family: var(--font-monospace, monospace); font-weight: 400; }
    :host(.holo) .sub-head { margin: 0; display: flex; align-items: center; gap: 8px; font-family: var(--sc-font-display); font-size: max(8.5px, var(--sc-fs-floor));
      letter-spacing: 0.14em; text-transform: uppercase; color: var(--sc-accent); }
    :host(.holo) .bar-fill:not(.weak) { background: var(--holo-e, var(--sc-accent)); }
    :host(.holo) .sub-head i { flex: 1; height: 1px; background: var(--sc-border); }
    :host(.holo) .bar-list { grid-template-columns: 1fr !important; }
    :host(.holo) .bar-row { grid-template-columns: 82px 1fr 40px; }
    /* Whole words only: "QUERSCHNITT" never breaks as "QUERSCHNIT/T"; a compound breaks at its own hyphen. */
    :host(.holo) .bar-label { font-size: max(11.5px, var(--sc-fs-floor)); text-transform: none; letter-spacing: 0; overflow-wrap: normal; word-break: normal; hyphens: manual; }
    :host(.holo) .bar-value { font-family: var(--font-monospace, monospace); }
    :host(.holo) .rank-skel { height: 180px; }
    :host(.holo) .bar-row { grid-template-columns: 96px minmax(0, 1fr) auto; }
    :host(.holo) .bar-value { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.2; text-align: right; }
        :host(.holo) .bar-pct { font-family: var(--sc-font-body); font-size: max(11.5px, var(--sc-fs-floor)); color: var(--sc-fg-0); white-space: nowrap; }
    :host(.holo) .holo-rank { margin: 0; text-align: center; font-size: max(12px, var(--sc-fs-floor)); color: var(--sc-fg-1); }
    :host(.holo) .holo-rank b { color: var(--sc-fg-0); font-weight: 600; }
    :host(.holo) .holo-rank .band { color: var(--sc-fg-2); }
    /* " · " between the parts: the template's whitespace is stripped, the margin carries the space. */
    :host(.holo) .holo-rank .sep { margin-inline: 0.4em; color: var(--sc-fg-2); }
    :host(.holo) .holo-rank:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
    :host(.holo) .holo-ctrl { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: stretch; gap: 4px 8px; min-width: 0;
      padding-bottom: 10px; border-bottom: 1px solid var(--sc-border); }
    :host(.holo) .hc-label { grid-column: 1 / -1; justify-self: start; display: inline-flex; align-items: center; gap: 5px;
      font-size: max(10.5px, var(--sc-fs-floor)); letter-spacing: 0.08em; text-transform: uppercase; color: var(--sc-fg-2); white-space: nowrap; cursor: pointer; border-radius: 3px; }
    :host(.holo) .hc-label:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    :host(.holo) .hc-i { display: inline-grid; place-items: center; width: 13px; height: 13px; border-radius: 50%; border: 1px solid currentColor;
      font: italic 600 9px/1 Georgia, serif; letter-spacing: 0; text-transform: none; }
    :host(.holo) .hc-label:hover { color: var(--sc-fg-1); }
    :host(.holo) .hc-select { min-width: 0; }
    /* Same height as the compact picker beside it: both rows are 32px. */
    :host(.holo) .hc-shape { align-self: stretch; }
    :host(.holo) .rim-i { align-self: flex-start; }
    /* Touch: the focusable tooltip triggers (rank line, labels) reach the 48px tap size. */
    @media (pointer: coarse) {
      :host(.holo) .holo-rank { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; min-block-size: 48px; }
      :host(.holo) .hc-label { min-block-size: 48px; }
    }
    /* Classic card with Holotable wording: "Besser als 62 %" does not fit the 34px value column. */
    :host(.holo-text:not(.holo)) .bar-row { grid-template-columns: 74px minmax(0, 1fr) auto; }
    :host(.holo-text:not(.holo)) .bar-pct { white-space: nowrap; }
    .rim-note { margin: 0; font-size: max(10.5px, var(--sc-fs-floor)); color: var(--sc-fg-2); }
  `],
})
export class CodexRankCardComponent {
  /** #967: IR / EM axes are our model — their label carries the formula. */
  protected readonly modelHint = modelHintKey;
  readonly shipName = input.required<string>();
  readonly sizeClass = input<number | null>(null);
  readonly result = input<RankResult<string> | null>(null);
  readonly loading = input(false);

  /** The card has a cohort to draw: radar, bars and the lens note all render. */
  readonly ready = computed(() => !this.loading() && this.result() != null);
  readonly profile = input<RankProfileId>('combat');
  readonly scope = input<RankScope>('sizeClass');
  readonly disabledReasons = input<Partial<Record<RankProfileId, string | null>>>({});

  readonly profileChange = output<RankProfileId>();
  readonly scopeChange = output<RankScope>();

  /** Holotable "Einordnung" variant — see the `:host(.holo)` rules. */
  readonly holo = input(false);

  /** Holotable: the ship's class and its resolved role label name the groups
   * ("Alle Kampfschiffe", "Alle Leichten Jäger") instead of Karriere/Rolle. */
  readonly shipClass = input<RankClassId | null>(null);
  readonly roleName = input<string | null>(null);
  /** An honest line under the hexagon (Bergbau/Bergung: no data), an i18n key. */
  readonly missionNoteKey = input<string | null>(null);
  /** The holotable's rim is the group's 95th percentile, the classic card's its best value. */
  readonly compareInfoKey = computed(() => (this.holoText() ? 'codex.rank.compare.infoHolo' : this.copy().compareInfo));

  /** The classic ship card in the Holotable's words (#329): group names, cohort
   * line, rim note, "Besser als n %" and the gap captions — the classic layout
   * stays. The page must then rank with the Holotable's options too (p95 rim,
   * career = class), since the rim note and the root scale describe those. */
  readonly holoContent = input(false);
  /** Holotable wording on: the Holotable itself, or the classic card opting in. */
  readonly holoText = computed(() => this.holo() || this.holoContent());

  /** Classic card with Holotable wording: "7 × Leichter Jäger" as the cohort line. */
  readonly holoCohortLine = computed<string | null>(() => {
    const cls = this.shipClass();
    if (this.holo() || !this.holoContent() || !cls) return null;
    this.langTick();
    return rankCohortLabel(this.translate, this.result(), this.roleName(), cls);
  });

  private readonly translate = inject(TranslateService);
  private readonly langTick = signal(0);
  constructor() {
    this.translate.onLangChange.pipe(takeUntilDestroyed()).subscribe(() => this.langTick.update((n) => n + 1));
  }

  /** Percentile → the existing band word key (unteres Viertel / im Mittelfeld / oberes Viertel). */
  bandKeyOf(percentile: number): string {
    return `codex.rank.band.${rankBandOf(percentile)}`;
  }

  /** The profile chips; empty = no chip row (a kind with one fixed set of axes). */
  readonly profiles = input<readonly { id: RankProfileId; labelKey: string }[]>(RANK_PROFILES);
  /** The comparison groups the head toggle offers. */
  readonly scopes = input<readonly RankCardScope[]>(SHIP_SCOPES);
  /** Everything that names what is compared; the default is the ship wording. */
  readonly copy = input<RankCardCopy>(SHIP_COPY);
  /** Why there is no result (no cohort, no comparable values); null = the generic gap line. */
  readonly gapKey = input<string | null>(null);

  readonly activeProfileLabelKey = computed<string>(
    () => rankProfileById(this.profile()).labelKey,
  );

  /** The scope the result was ACTUALLY built with — a remembered group the
   * ship has no data for shows as "Alle" here, never as a fake filter. */
  readonly activeScope = computed<RankScope>(() => this.result()?.scope ?? this.scope());

  readonly scopeChoices = computed<ScSegmentOption[]>(() => {
    const available = this.result()?.scopeAvailable;
    const names = this.holoScopeNames();
    return this.scopes().map((s) => {
      const off = !!available && !available[s.id];
      return { value: s.id, labelKey: s.labelKey, label: names?.[s.id] ?? s.label, titleKey: off ? s.reasonKey : undefined, disabled: off };
    });
  });

  /** Holo group names; null = classic wording. Role/career fall back to a
   * neutral phrase ("Gleiche Art"), never to the words Karriere/Rolle. */
  private readonly holoScopeNames = computed<Partial<Record<RankScope, string>> | null>(() => {
    if (!this.holoText()) return null;
    this.langTick();
    const t = this.translate;
    const alle = (name: string) => t.instant('codex.rank.group.of', { name });
    const lang = t.getCurrentLang() || 'de';
    const roleGroup = (role: string) =>
      rankRoleReadsAsGroup(role, lang) ? alle(rankGroupName(role, lang)) : t.instant('codex.rank.group.ofRole', { name: role.trim() });
    const cls = this.shipClass();
    const role = this.roleName();
    return {
      all: t.instant('codex.rank.scope.all'),
      career: cls ? alle(t.instant(rankClassPluralKey(cls))) : t.instant('codex.rank.scope.careerHolo'),
      role: role ? roleGroup(role) : t.instant('codex.rank.scope.roleHolo'),
    };
  });

  /** A percentage in the reader's number format ("80,8" in German), one decimal at most. */
  pct(n: number | null): string {
    this.langTick();
    return n == null ? '—' : formatNumber(n, undefined, 1);
  }

  /** The band word follows the PLACE, so the place is what stands beside it:
   * "65,7 % — oberes Viertel" read as a contradiction. */
  readonly verdictKey = computed<string>(() => {
    const { verdict, verdictPlace } = this.copy();
    return verdictPlace && this.result()?.rank != null ? verdictPlace : verdict;
  });

  /** Holo rank line: the band word agrees with the place ("Rang 1 von 16" is never "im Mittelfeld"). */
  readonly holoBandKey = computed<string | null>(() => {
    const r = this.result();
    const band = r ? rankBandOfPlace(r.rank ?? null, r.cohortSize) : null;
    return band ? `codex.rank.band.${band}` : null;
  });

  readonly activeScopeLabel = computed<string>(() => {
    const names = this.holoScopeNames();
    const scope = this.activeScope();
    this.langTick();
    const own = this.scopes().find((s) => s.id === scope)?.label;
    return names?.[scope] ?? own ?? this.translate.instant(this.activeScopeLabelKey());
  });

  readonly activeScopeLabelKey = computed<string>(
    () => this.scopes().find((s) => s.id === this.activeScope())?.labelKey ?? this.scopes()[0]?.labelKey ?? '',
  );

  /** The cohort line of the active group; a sizeClass scope without a class reads as "all". */
  readonly cohortLineKey = computed<string>(() => {
    const scope = this.result()?.scope ?? 'all';
    const usable = scope !== 'sizeClass' || this.sizeClass() != null;
    return (usable ? this.copy().cohort[scope] : null) ?? this.copy().cohort.all ?? '';
  });

  /** Holotable: the active group's size when it is under RANK_MIN_GROUP, else null. */
  readonly smallGroupSize = computed<number | null>(() => {
    if (!this.holoText()) return null;
    const r = this.result();
    const n = r?.scopeSizes?.[r.scope];
    return r && r.scope !== 'all' && n != null && n < RANK_MIN_GROUP ? n : null;
  });

  /** Holotable: one shape at a time, hexagon or bars (C15); remembered per browser. */
  readonly shapeChoices: readonly ScSegmentOption[] = [
    { value: 'hex', labelKey: 'codex.holo.card.shapeHex' },
    { value: 'bars', labelKey: 'codex.holo.card.shapeBars' },
  ];
  readonly shape = signal<'hex' | 'bars'>(readShapePref());
  /** The bars render on the classic card, on the holo "bars" shape, and wherever no hexagon can be drawn. */
  readonly showBars = computed(() => !this.holo() || this.shape() === 'bars' || (this.result()?.axes.length ?? 0) < 3);
  setShape(v: string): void {
    const next = v === 'bars' ? 'bars' : 'hex';
    this.shape.set(next);
    try { localStorage.setItem(SHAPE_PREF_KEY, next); } catch { /* private mode: the choice lasts the page */ }
  }
  /** The groups as list entries; one without data stays listed, disabled, and says so. */
  readonly scopeSelectOptions = computed<ScSelectOption[]>(() => {
    this.langTick();
    return this.scopeChoices().map((c) => {
      const name = c.label ?? this.translate.instant(c.labelKey ?? '');
      return {
        value: c.value,
        labelKey: c.labelKey ?? '',
        label: c.disabled ? this.translate.instant('codex.holo.card.scopeOff', { name }) : name,
        disabled: c.disabled,
      };
    });
  });

  pickScope(scope: RankScope): void {
    if (scope !== this.activeScope()) this.scopeChange.emit(scope);
  }

  readonly rings = [1, 2, 3];

  /**
   * Vertices of the ship's line on the group scale — ONLY the axes that
   * carry a value. An axis without one contributes no vertex at all: the line
   * cuts straight across it and the caption on that spoke says
   * `codex.rank.gapAxis`. Substituting a value (let alone a flat 50) would
   * draw a number the data does not have, which is the one thing this page
   * must never do (MASTER §11, R-A29). Below three known axes there is no
   * honest shape left, so the line is dropped and only the bars speak.
   */
  readonly shipPolygonPoints = computed<string>(() => this.polygonOf((a) => a.norm));

  /** The comparison group's median line — same rule, same scale. */
  readonly comparePolygonPoints = computed<string>(() => this.polygonOf((a) => a.compareNorm));

  /** Ship vs. comparison per axis: a short stroke from the group's vertex to
   * the ship's, coloured by which side is ahead. Axes within one point of
   * each other draw none. */
  readonly connectors = computed<{ key: string; up: boolean; x1: number; y1: number; x2: number; y2: number }[]>(() => {
    const r = this.result();
    if (!r || !this.shipPolygonPoints() || !this.comparePolygonPoints()) return [];
    const n = r.axes.length;
    return r.axes.flatMap((a, i) => {
      if (a.norm == null || a.compareNorm == null || a.delta == null || Math.abs(a.delta) < 1) return [];
      const [x1, y1] = this.vertexAt(a.compareNorm, i, n).split(',').map(Number);
      const [x2, y2] = this.vertexAt(a.norm, i, n).split(',').map(Number);
      return [{ key: a.key, up: a.delta > 0, x1, y1, x2, y2 }];
    });
  });

  /** How many axes the ship's line actually rests on (specs + a11y text). */
  readonly rankedAxisCount = computed<number>(
    () => this.result()?.axes.filter((a) => a.norm != null).length ?? 0,
  );

  readonly axisCaptions = computed<{ key: string; labelKey: string; axisLabelKey: string; x: number; y: number; anchor: 'start' | 'middle' | 'end'; gap: boolean; trend: 'up' | 'down' | null }[]>(() => {
    const r = this.result();
    if (!r) return [];
    const n = r.axes.length;
    const cx = 100, cy = 100, r2 = 92;
    const holo = this.holo();
    return r.axes.map((a, i) => {
      const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
      return {
        key: a.key,
        axisLabelKey: a.labelKey,
        labelKey: a.norm == null ? 'codex.rank.gapAxis' : a.labelKey,
        // Holotable: a label hanging at the vertex collided with it. Side labels sit
        // beside the vertex and grow away from the shape, top/bottom ones clear it vertically.
        x: cx + (holo ? (Math.abs(Math.cos(angle)) > 0.3 ? 90 : 96) : r2) * Math.cos(angle) + (holo ? Math.sign(Math.cos(angle)) * (Math.abs(Math.cos(angle)) > 0.3 ? 5 : 0) : 0),
        y: cy + (holo ? 96 : r2) * Math.sin(angle) + (holo ? (Math.sin(angle) > 0.3 ? 4 : Math.sin(angle) < -0.3 ? -2 : 2) : 0),
        anchor: !holo || Math.abs(Math.cos(angle)) <= 0.3 ? 'middle' : Math.cos(angle) > 0 ? 'start' : 'end',
        gap: a.norm == null,
        trend: a.delta == null || Math.abs(a.delta) < 1 ? null : a.delta > 0 ? 'up' : 'down',
      };
    });
  });

  private polygonOf(pick: (a: RankAxisResult<string>) => number | null): string {
    const r = this.result();
    if (!r) return '';
    const n = r.axes.length;
    const known = r.axes
      .map((a, i) => ({ v: pick(a), i }))
      .filter((p): p is { v: number; i: number } => p.v != null);
    if (known.length < 3) return '';
    return known.map((p) => this.vertexAt(p.v, p.i, n)).join(' ');
  }

  disabledReason(id: RankProfileId): string | null {
    return this.disabledReasons()[id] ?? null;
  }

  ringPoints(ring: number, n: number): string {
    if (n === 0) return '';
    const cx = 100, cy = 100, r = 80 * this.radial((ring / 3) * 100);
    return Array.from({ length: n }, (_, i) => {
      const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
      return `${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`;
    }).join(' ');
  }

  spokePoints(n: number): { x: number; y: number }[] {
    if (n === 0) return [];
    const cx = 100, cy = 100, r = 80;
    return Array.from({ length: n }, (_, i) => {
      const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
      return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
    });
  }

  /** One `x,y` vertex for axis `i` of `n` at `percentile` (0-100). */
  /**
   * Scale value (0..100) -> share of the radius. The holotable draws a square-root
   * scale: the rim stays 100 % of the group, the rings stay on 33 and 67 %, and a
   * light fighter at 3 % of an outlier-heavy group no longer collapses onto the
   * centre. The numbers (`norm`, `delta`) stay linear; the classic card stays linear.
   */
  private radial(value: number): number {
    return this.holoText() ? Math.sqrt(value / 100) : value / 100;
  }

  vertexAt(percentile: number, i: number, n: number): string {
    const cx = 100, cy = 100, r = 80;
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    const radius = this.radial(Math.max(0, Math.min(100, percentile))) * r;
    return `${(cx + radius * Math.cos(angle)).toFixed(1)},${(cy + radius * Math.sin(angle)).toFixed(1)}`;
  }
}
