import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { formatEquippedStat, formatKpiStat, formatKpiStatNumber } from './codex-equipped-stats';
import { KpiCell } from './codex-loadout-stats';
import { KpiStripCell } from './codex-kpi-sets';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';

/**
 * Six headline numbers for the ship's active mission (02-handover §2.3 / PR C).
 * Sticky under the shell header from tablet width up, so the KPIs stay
 * visible while a pilot scrolls the loadout/analysis columns (#240); static on
 * phones, where three rows of a wrapped band would eat too much of the screen
 * (04-rules-v2 §3).
 *
 * Every cell is read from the RESOLVED DRAFT loadout — never invented — and a
 * cell the extract has no source for renders an em-dash with a gap tooltip
 * instead of a confident zero (see `codex-loadout-stats.ts`).
 */
@Component({
  selector: 'sc-codex-kpi-band',
  standalone: true,
  imports: [TranslatePipe, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="kpi-band" role="group" [attr.aria-label]="'codex.kpi.bandLabel' | translate">
      @for (c of cells(); track c.key) {
        <div class="kpi-cell" [class.accent]="c.accent" [class.gap]="c.value == null" [class.from-power]="c.fromPower">
          <span class="kpi-label">
            <span class="kpi-label-text">{{ c.labelKey | translate }}</span>
            @if (c.tooltipKey; as tip) {
              <!-- Explicit info icon: opens on click only (tooltip category 3, #473). -->
              <button type="button" class="kpi-info"
                      [attr.aria-label]="'common.infoAbout' | translate: { label: (c.labelKey | translate) }"
                      [scTooltip]="tip | translate" scTooltipTier="help">ⓘ</button>
            }
          </span>
          @if (c.value != null) {
            <!-- Large values drop their decimals here (#460); the precise
                 value stays one hover/focus away. -->
            @if (fullText(c); as full) {
              <span class="kpi-value" tabindex="0" [scTooltip]="full" scTooltipTier="label">{{ fmt(c) }}</span>
            } @else {
              <span class="kpi-value">{{ fmt(c) }}</span>
            }
          } @else {
            <span class="kpi-value gap-dash"
                  [attr.tabindex]="c.gapKey ? 0 : null"
                  [attr.role]="c.gapKey ? 'img' : null"
                  [attr.aria-label]="c.gapKey ? (c.gapKey | translate) : null"
                  [scTooltip]="c.gapKey ? (c.gapKey | translate) : null" scTooltipTier="label">—</span>
          }
          <!-- A fixed slot under the value: the chip comes and goes with every
               pip click, the value must not move (feedback: "die Texte wackeln"). -->
          <span class="kpi-delta-slot">
            @if (c.delta; as d) {
              @if (deltaText(c); as body) {
                <span class="kpi-delta" tabindex="0" [class.good]="d.good" [class.bad]="!d.good" [scTooltip]="d.pctText" scTooltipTier="label">{{ body }}</span>
              }
            }
          </span>
        </div>
      }
    </div>
  `,
  styles: [`
    /* The HOST sticks, not the inner grid: a sticky box only travels inside
       its parent, and the inner grid's parent is this host — exactly as tall
       as the band, so it never moved (#240). The host's parent is the page
       column, which runs the full length of the classic view.
       --sc-topbar-h is the height the shell header parks at (0px whenever the
       header itself scrolls away, below 1080px).
       It parks 8px UNDER the bar's visible edge (--_kpi-top, set once on the
       page's .detail-page: the columns below hang on the same line), and never
       closer to the viewport top than the search bar itself stands
       (--sc-chrome-top), so with no bar above it, it still floats free of the
       edge. The 8px stay transparent: the page background shows through the
       gap, as it does below the band (feedback 826ba527). */
    :host {
      display: block;
      position: sticky;
      top: var(--_kpi-top, var(--sc-chrome-top, 24px));
      z-index: 10; /* below the energy dock (14), compare tray (40) and every dialog backdrop */
      --_r: 12px;
    }
    @media (max-width: 720px) {
      :host { position: static; }
    }
    /* Mollywator draws ONE continuous band, not six tiles: no gap, no radius,
       and the cells share a single 1px rule (part-02.html:177-179). The band
       carries no border of its own — every cell paints top/left/bottom and the
       last one closes the right edge. Dropping the radius also drops the
       overflow clip, so the label tooltips are no longer cut off at the band. */
    /* ONE row, whatever the mission and whatever the width: the band never
       wraps into a second or third row (it used to fold to 3 and 2 columns).
       Cells share the width; a label that does not fit WRAPS inside its cell
       (it used to ellipsise down to "S…" / "ALP…", #460), the value never
       shrinks and never ellipsises — it stays flush with the cell's right
       edge. Round outer corners like the docked bar. */
    .kpi-band {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      background: var(--sc-bg-0);
      border-radius: var(--_r);
      box-shadow: 0 6px 14px -8px rgba(0, 0, 0, 0.55);
    }
    /* Phones: six cells cannot share 360px — the row scrolls sideways instead
       of wrapping (the band is not sticky there). */
    @media (max-width: 720px) {
      .kpi-band { grid-auto-columns: minmax(max-content, 1fr); overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; }
      .kpi-band::-webkit-scrollbar { display: none; }
    }
    /* Label left, value right, per cell (part-02.html:178; feedback #460).
       The delta chip sits UNDER the value in a slot that is always reserved:
       trailing beside the value it took ~4.6em of every cell, and the label
       was left with one letter. The label spans both rows and wraps at its
       word/hyphen breaks (hyphens: auto follows <html lang>), so it reads in
       full instead of ending in an ellipsis; a word longer than its column
       breaks rather than being cut.
       The chip's row is mirrored ABOVE the value, so the value sits on the
       middle of the cell, level with its label (one line or wrapped), with
       and without a chip (feedback #546). */
    .kpi-cell {
      background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1));
      border: 1px solid var(--sc-border);
      border-right: none;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas: "label ." "label value" "label delta";
      /* ds-ok: 13px chip rows and 2px block padding, off the 4px steps, so the
         mirrored row does not make the sticky band taller. */
      grid-template-rows: 13px auto 13px;
      align-items: center;
      align-content: center;
      column-gap: 8px;
      /* Coarse pointers keep the 48px floor from styles.scss; align-content
         centres the rows in it. */
      padding: 2px 9px;
      min-height: 48px;
      min-width: 0;
    }
    .kpi-cell:first-child { border-radius: var(--_r) 0 0 var(--_r); }
    .kpi-cell:last-child { border-right: 1px solid var(--sc-border); border-radius: 0 var(--_r) var(--_r) 0; }
    @media (pointer: fine) {
      .kpi-cell { min-height: 0; }
    }
    .kpi-cell.accent { background: linear-gradient(180deg, color-mix(in srgb, var(--sc-accent) 18%, var(--sc-bg-2)), var(--sc-bg-1)); border-bottom: 2px solid var(--sc-accent); }
    .kpi-label { grid-area: label; display: block; min-width: 0; font-size: max(9.5px, var(--sc-fs-floor)); line-height: 1.3; color: var(--sc-fg-2); letter-spacing: 0.13em; text-transform: uppercase;
      white-space: normal; overflow-wrap: anywhere; hyphens: auto; }
    .kpi-value { grid-area: value; justify-self: end; white-space: nowrap; line-height: 17px; text-align: right; font-family: var(--sc-font-display); font-variant-numeric: tabular-nums; font-size: 17px; color: var(--sc-fg-0); }
    .kpi-value[tabindex] { cursor: help; }
    .kpi-value[tabindex]:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .kpi-cell.gap .kpi-value.gap-dash { color: var(--sc-fg-2); font-size: 15px; cursor: help; }
    /* The delta is a tinted CHIP, not bare text (part-02.html:184-186). */
    /* A fixed row under the value (see .kpi-cell): the chip appearing never
       moves the value or grows the band. */
    .kpi-delta-slot { grid-area: delta; justify-self: end; display: flex; justify-content: flex-end; line-height: 13px; }
    .kpi-delta { flex: none; white-space: nowrap; font-size: max(10px, var(--sc-fs-floor)); font-variant-numeric: tabular-nums;
      padding: 0 4px; border-radius: 2px; }
    .kpi-delta.good { color: var(--sc-success); background: color-mix(in srgb, var(--sc-success) 12%, transparent); }
    /* --sc-warning, not --sc-danger: a worse value is a comparison, not an error (CLAUDE.md). */
    .kpi-delta.bad { color: var(--sc-warning); background: color-mix(in srgb, var(--sc-warning) 12%, transparent); }
    .kpi-cell.from-power { border-bottom: 2px solid var(--sc-danger); }
    .kpi-info { position: relative; margin-left: 3px; cursor: pointer; color: var(--sc-fg-2); font-size: 10px;
      background: none; border: none; padding: 0; font-family: inherit; }
    .kpi-info:hover, .kpi-info[aria-expanded='true'] { color: var(--sc-fg-1); }
    .kpi-info:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
  `],
})
export class CodexKpiBandComponent {
  readonly cells = input.required<readonly KpiStripCell[]>();

  /** The band's short value: whole numbers from 100 up, rounded down (#460). */
  fmt(c: KpiCell): string {
    return formatKpiStat({ labelKey: c.labelKey, value: c.value!, format: c.format });
  }

  /**
   * The precise value as the rest of the codex prints it — the tooltip of a
   * value the band shortened. Null when nothing was shortened, so a short
   * value gets no redundant tooltip and no extra tab stop.
   */
  fullText(c: KpiCell): string | null {
    const full = formatEquippedStat({ labelKey: c.labelKey, value: c.value!, format: c.format });
    return full === this.fmt(c) ? null : full;
  }

  /**
   * The delta chip body: the absolute change, forced-sign, on the cell's own
   * scale but WITHOUT its unit — the value right beside it already carries
   * that, and the concept draws bare "+28" / "−225" chips.
   *
   * Null when the change rounds away to nothing. `computeKpiDelta` already
   * drops an exact tie, but a sub-unit change survives it and would render as
   * "+0", which "±0 renders nothing" (03-rules §3.5) equally forbids.
   */
  deltaText(c: KpiCell): string | null {
    const raw = c.delta!.raw;
    const magnitude = formatKpiStatNumber({ labelKey: c.labelKey, value: Math.abs(raw), format: c.format });
    if (/^0([.,]0*)?$/.test(magnitude)) return null;
    return `${raw > 0 ? '+' : '−'}${magnitude}`;
  }
}
