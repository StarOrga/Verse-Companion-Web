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
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AnalyticsService } from '../../core/analytics.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScSegmentOption, ScSegmentedComponent } from '../../shared/segmented-control.component';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { BOX_SIZES, BoxSize, boxPlan, isBoxSize, sizesThatFit } from '../cargo/cargo-boxes';
import { CargoLoadService } from '../cargo/cargo-load.service';
import { PackGrid, PackLoad, PackResult, PlacedBox, fillWith, isCovered, moveBox, packGrids, packLoads } from '../cargo/cargo-pack';
import type { ShipInterior } from '../codex.types';

/** The three sub-views (concept wettbewerb-starhead round 2, d-fracht). */
export type CargoMode = 'room' | 'pack' | 'route';
export const CARGO_MODES: readonly CargoMode[] = ['room', 'pack', 'route'];

/** Largest and smallest edge of one SCU on screen, in px. */
const UNIT_MAX = 34;
const UNIT_MIN = 13;
/** Height of a grid's caption and the gap below it. */
const CAPTION = 36;
const GAP = 20;
/** Stops with a colour of their own; a box also carries its stop's number, so a repeat stays readable. */
const STOP_COLORS = 6;

interface DrawnBox {
  readonly box: PlacedBox;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly label: string;
  readonly color: number;
  readonly say: string;
}
interface DrawnGrid {
  readonly g: PackGrid;
  readonly no: number;
  readonly w: number;
  readonly h: number;
  readonly used: number;
  readonly boxes: readonly DrawnBox[];
}

/**
 * The cargo view of the Holotable: every located cargo grid from above, bow to the left, with boxes in it.
 * Room = which box sizes fit and how many; pack = the reader's own load; route = the loads taken along from the trade
 * routes, coloured by where they are unloaded, the first stop nearest to the way out. Boxes place themselves and can
 * be moved (drag, or the arrow keys). All rules live in `cargo-pack.ts`.
 */
@Component({
  selector: 'sc-codex-holo-cargo',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective, ScSegmentedComponent, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <sc-segmented class="compact" [options]="modes" [value]="mode()" [ariaLabel]="'codex.holo.cargo.modesAria' | translate" (valueChange)="pickMode($event)" data-in="mode" />
      @if (levels().length > 1) {
        <div class="lv">
          <span class="lb" scTooltipTier="info" [scTooltip]="'codex.holo.cargo.levelTip' | translate">{{ 'codex.holo.cargo.level' | translate }}</span>
          <sc-segmented class="compact" [options]="levelOptions()" [value]="'' + level()" [ariaLabel]="'codex.holo.cargo.level' | translate" (valueChange)="level.set(+$event)" data-in="level" />
        </div>
      }
      @if (gap(); as g) { <span class="warn" data-out="gap">{{ 'codex.holo.cargo.gap' | translate: { located: g.located, total: g.total } }}</span> }
    </div>

    <div class="body">
      <div class="plan" #plan (pointermove)="onMove($event)" (pointerup)="onUp($event)" (pointercancel)="drag.set(null)">
        @for (d of drawn(); track d.g.index) {
          <figure class="grid">
            <figcaption>
              <b>{{ 'codex.holo.cargo.hold' | translate: { n: d.no } }}</b>
              {{ 'codex.holo.cargo.used' | translate: { used: d.used, total: d.g.scu } }}
            </figcaption>
            <svg [attr.data-grid]="d.g.index" [attr.width]="d.w" [attr.height]="d.h" [attr.viewBox]="'0 0 ' + d.w + ' ' + d.h"
                 role="group" [attr.tabindex]="mode() === 'room' ? null : 0" [attr.aria-label]="sayGrid(d)" (keydown)="onKey($event, d.g)">
              <rect class="floor" x="0.5" y="0.5" [attr.width]="d.w - 1" [attr.height]="d.h - 1" />
              <path class="cells" [attr.d]="cellLines(d.g)" />
              <path class="exit" [class.guess]="!d.g.exitKnown" [attr.d]="exitLine(d)" />
              @for (b of d.boxes; track b.box.id) {
                <g class="box" [attr.data-box]="b.box.id" [attr.data-c]="b.color" [class.sel]="selected() === b.box.id" [class.lift]="drag()?.id === b.box.id"
                   (pointerdown)="onDown($event, b.box, d.g)">
                  <rect [attr.x]="b.x + 1" [attr.y]="b.y + 1" [attr.width]="b.w - 2" [attr.height]="b.h - 2" rx="2" />
                  @if (b.label) { <text [attr.x]="b.x + b.w / 2" [attr.y]="b.y + b.h / 2">{{ b.label }}</text> }
                </g>
              }
              @if (ghost(); as gh) {
                @if (gh.grid === d.g.index) { <rect class="ghost" [class.bad]="!gh.ok" [attr.x]="gh.x" [attr.y]="gh.y" [attr.width]="gh.w" [attr.height]="gh.h" rx="2" /> }
              }
            </svg>
          </figure>
        } @empty {
          <p class="hint" data-state="empty">{{ 'codex.holo.cargo.noGrids' | translate }}</p>
        }
      </div>

      <div class="side">
        @switch (mode()) {
          @case ('room') {
            <p class="lead">{{ 'codex.holo.cargo.roomLead' | translate }}</p>
            <div class="sizes" role="radiogroup" [attr.aria-label]="'codex.holo.cargo.sizesAria' | translate">
              @for (s of fits(); track s.size) {
                <button type="button" class="size" role="radio" [attr.data-size]="s.size" [class.on]="s.size === fillSize()" [attr.aria-checked]="s.size === fillSize()"
                        [attr.tabindex]="s.size === fillSize() ? 0 : -1" [attr.aria-disabled]="s.count ? null : true" (click)="pickSize(s)" (keydown)="onSizeKey($event)">
                  <b>{{ s.size }} SCU</b>
                  <span>{{ s.count ? s.count + ' ×' : ('codex.holo.cargo.fitsNot' | translate) }}</span>
                  @if (s.count) { <small>{{ s.count * s.size }} SCU</small> }
                </button>
              }
            </div>
            <p class="hint">{{ 'codex.holo.cargo.upright' | translate }}</p>
          }
          @case ('pack') {
            <label class="fld">
              <span class="lb">{{ 'codex.holo.cargo.ownScu' | translate }}</span>
              <input class="sc-input" type="number" inputmode="numeric" min="0" [attr.max]="capacity()" [value]="ownScu() || ''" (input)="splitOwn($any($event.target).value)" data-in="own-scu" />
            </label>
            <fieldset class="counts">
              <legend class="lb">{{ 'codex.holo.cargo.ownBoxes' | translate }}</legend>
              @for (s of fits(); track s.size) {
                <label class="cnt"><span>{{ s.size }}</span>
                  <input class="sc-input" type="number" inputmode="numeric" min="0" max="2000" [value]="own().get(s.size) || ''" [attr.aria-label]="'codex.holo.cargo.countAria' | translate: { size: s.size }"
                         (input)="setOwn(s.size, $any($event.target).value)" [attr.data-in]="'own-' + s.size" /></label>
              }
            </fieldset>
          }
          @case ('route') {
            @if (stops().length) {
              <p class="lead">{{ 'codex.holo.cargo.routeLead' | translate }}</p>
              <ol class="stops">
                @for (s of stops(); track s.to; let i = $index; let last = $last) {
                  <li [attr.data-c]="i % colors">
                    <span class="sw" aria-hidden="true">{{ i + 1 }}</span>
                    <div class="st"><b>{{ s.to || ('codex.holo.cargo.noStop' | translate) }}</b>
                      @for (l of s.loads; track l.id) {
                        <span class="ld">{{ l.scu }} SCU {{ l.commodity }}
                          <button type="button" scAction tier="tertiary" tone="danger" [attr.aria-label]="'codex.holo.cargo.removeLoad' | translate: { name: l.commodity }"
                                  [scTooltip]="'codex.holo.cargo.removeLoad' | translate: { name: l.commodity }" scTooltipTier="label" (click)="loads.remove(l.id)">
                            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" /></svg>
                          </button></span>
                      }
                    </div>
                    @if (stops().length > 1) {
                      <button type="button" scAction tier="tertiary" [disabled]="i === 0" [attr.aria-label]="'codex.holo.cargo.earlier' | translate: { name: s.to }"
                              [scTooltip]="'codex.holo.cargo.earlier' | translate: { name: s.to }" scTooltipTier="label" (click)="shift(s.to, -1)">
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 15l6-6 6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" /></svg>
                      </button>
                      <button type="button" scAction tier="tertiary" [disabled]="last" [attr.aria-label]="'codex.holo.cargo.later' | translate: { name: s.to }"
                              [scTooltip]="'codex.holo.cargo.later' | translate: { name: s.to }" scTooltipTier="label" (click)="shift(s.to, 1)">
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" /></svg>
                      </button>
                    }
                  </li>
                }
              </ol>
            } @else {
              <p class="lead" data-state="no-loads">{{ 'codex.holo.cargo.routeEmpty' | translate }}</p>
            }
            <a scAction tier="secondary" routerLink="/codex/trade-routes" [queryParams]="{ ship: shipClassName(), scu: shipScu() }" data-link="routes">{{ 'codex.holo.cargo.toRoutes' | translate }}</a>
          }
        }

        @if (mode() !== 'room') {
          @if (packed().boxes.length || packed().left.length) {
            <p class="sum" data-out="sum">{{ 'codex.holo.cargo.sum' | translate: { boxes: packed().boxes.length, scu: packedScu(), free: capacity() - packedScu() } }}</p>
          }
          @if (leftText(); as t) { <p class="warn" role="status" data-out="left">{{ 'codex.holo.cargo.left' | translate: { boxes: t } }}</p> }
          @if (restScu() > 0) { <p class="hint" data-out="rest">{{ 'codex.holo.cargo.rest' | translate: { scu: restScu() } }}</p> }
          @if (packed().boxes.length) {
            <p class="hint">{{ 'codex.holo.cargo.moveHint' | translate }}</p>
            <p class="picked" aria-live="polite" data-out="picked">{{ note() ? (note()! | translate) : pickedText() }}</p>
            <div class="acts">
              <button type="button" scAction tier="secondary" [disabled]="selected() === null" (click)="turn()" data-action="turn">{{ 'codex.holo.cargo.turn' | translate }}</button>
              <button type="button" scAction tier="secondary" [disabled]="!moved()" (click)="repack()" data-action="repack">{{ 'codex.holo.cargo.repack' | translate }}</button>
            </div>
          }
        }
        <p class="hint exitnote"><span class="exitkey" aria-hidden="true"></span>{{ (guessedExit() ? 'codex.holo.cargo.exitGuess' : 'codex.holo.cargo.exit') | translate }}</p>
      </div>
    </div>
  `,
  styles: [`
    :host { display: flex; flex-direction: column; gap: 12px; min-width: 0; min-height: 0; height: 100%; padding: 8px 12px; overflow: auto; }
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; flex: none; }
    .lv { display: flex; align-items: center; gap: 8px; }
    .lb, .hint, .warn, .sum, .picked { font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .lb, .hint { color: var(--sc-fg-2); }
    .hint, .lead, .sum, .picked, p.warn { margin: 0; }
    .lead { color: var(--sc-fg-1); }
    .sum { color: var(--sc-fg-0); font-variant-numeric: tabular-nums; }
    .picked { color: var(--sc-fg-1); min-height: 1.5em; }
    .warn { color: var(--sc-warning); }
    .body { display: flex; gap: 20px; flex: 1 1 auto; min-height: 0; min-width: 0; }
    .plan { flex: 1 1 auto; display: flex; flex-wrap: wrap; align-content: flex-start; gap: 12px 20px; min-width: 0; overflow: auto; }
    .side { flex: 0 0 260px; display: flex; flex-direction: column; gap: 12px; min-width: 0; overflow: auto; padding: 2px; }
    .grid { display: flex; flex-direction: column; gap: 4px; margin: 0; }
    figcaption { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); font-variant-numeric: tabular-nums; }
    figcaption b { color: var(--sc-fg-0); font-weight: 600; }
    .grid svg { display: block; border-radius: 2px; touch-action: none; }
    .grid svg:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
    .floor { fill: color-mix(in srgb, var(--sc-bg-2) 70%, transparent); stroke: var(--sc-border); }
    .cells { fill: none; stroke: color-mix(in srgb, var(--sc-fg-2) 20%, transparent); stroke-width: 1; }
    .exit { fill: none; stroke: var(--sc-fg-1); stroke-width: 3; }
    .exit.guess { stroke-dasharray: 5 4; }
    /* ds-ok: one colour per unloading stop, all existing tokens; the stop's number stands in the box too. */
    [data-c='0'] { --c: var(--sc-accent); } [data-c='1'] { --c: var(--sc-int-cargo); } [data-c='2'] { --c: var(--sc-int-lockers); }
    [data-c='3'] { --c: var(--sc-int-med); } [data-c='4'] { --c: var(--sc-offense); } [data-c='5'] { --c: var(--sc-area-defensive); }
    .box rect { fill: color-mix(in srgb, var(--c) 34%, var(--sc-bg-1)); stroke: var(--c); stroke-width: 1; }
    .box text { fill: var(--sc-fg-0); font-size: 13px; text-anchor: middle; dominant-baseline: central; pointer-events: none; font-variant-numeric: tabular-nums; }
    .plan.hand .box { cursor: grab; }
    .box.sel rect { stroke: var(--sc-holo-select); stroke-width: 2; }
    .box.lift { opacity: 0.35; }
    .ghost { fill: color-mix(in srgb, var(--sc-holo-select) 30%, transparent); stroke: var(--sc-holo-select); stroke-width: 2; pointer-events: none; }
    .ghost.bad { fill: color-mix(in srgb, var(--sc-danger) 20%, transparent); stroke: var(--sc-danger); stroke-dasharray: 4 3; }
    .sizes { display: flex; flex-direction: column; gap: 4px; }
    /* ds-new: box-size row (size · count · SCU), a radio of the cargo view; StarUI has no radio list row yet. */
    .size { display: grid; grid-template-columns: 72px 1fr auto; align-items: baseline; gap: 8px; min-height: 36px; padding: 4px 12px; border: 1px solid var(--sc-border); border-radius: 4px;
      background: transparent; color: var(--sc-fg-1); font: inherit; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); text-align: start; cursor: pointer; font-variant-numeric: tabular-nums; }
    .size b { color: var(--sc-fg-0); font-weight: 600; }
    .size small { color: var(--sc-fg-2); font-size: inherit; }
    .size:hover { border-color: color-mix(in srgb, var(--sc-accent) 50%, var(--sc-border)); }
    .size.on { border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 12%, transparent); }
    .size[aria-disabled] { opacity: 0.6; cursor: default; }
    .size:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
    .fld { display: flex; flex-direction: column; gap: 4px; }
    .counts { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; margin: 0; padding: 0; border: 0; min-width: 0; }
    .counts legend { padding: 0 0 4px; }
    .cnt { display: flex; align-items: center; gap: 8px; color: var(--sc-fg-1); font-variant-numeric: tabular-nums; }
    .cnt span { min-width: 20px; text-align: end; }
    .cnt .sc-input { min-width: 0; width: 100%; }
    .stops { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
    .stops li { display: flex; align-items: flex-start; gap: 8px; }
    /* ds-ok: 24px square mark in the stop's colour, the legend of the plan. */
    .sw { flex: none; display: inline-grid; place-items: center; width: 24px; height: 24px; border: 1px solid var(--c); border-radius: 2px; background: color-mix(in srgb, var(--c) 34%, var(--sc-bg-1)); color: var(--sc-fg-0);
      font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .st { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; color: var(--sc-fg-1); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .st b { color: var(--sc-fg-0); }
    .ld { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .acts { display: flex; flex-wrap: wrap; gap: 8px; }
    .exitnote { display: flex; align-items: center; gap: 8px; }
    .exitkey { flex: none; width: 16px; height: 3px; background: var(--sc-fg-1); }
    @media (max-width: 900px) {
      :host { height: auto; }
      .body { flex-direction: column; }
      .plan, .side { overflow: visible; flex: 0 0 auto; }
    }
  `],
})
export class CodexHoloCargoComponent {
  private readonly t = inject(TranslateService);
  private readonly analytics = inject(AnalyticsService);
  protected readonly loads = inject(CargoLoadService);

  readonly interior = input.required<ShipInterior | null>();
  readonly shipScu = input<number | null>(null);
  readonly shipClassName = input.required<string>();
  /** Located against total SCU when the build does not place every grid. */
  readonly gap = input<{ located: number; total: number } | null>(null);
  /** The sub-view a link asked for. */
  readonly start = input<CargoMode | null>(null);

  protected readonly modes: readonly ScSegmentOption[] = CARGO_MODES.map((m) => ({ value: m, labelKey: `codex.holo.cargo.mode.${m}` }));
  protected readonly colors = STOP_COLORS;
  readonly mode = linkedSignal<CargoMode>(() => this.start() ?? 'room');

  private readonly plan = viewChild.required<ElementRef<HTMLElement>>('plan');
  private readonly room = signal({ w: 640, h: 420 });

  readonly grids = computed(() => packGrids(this.interior()));
  protected readonly capacity = computed(() => this.grids().reduce((s, g) => s + g.scu, 0));
  protected readonly guessedExit = computed(() => this.grids().some((g) => !g.exitKnown));

  // ── Room ──
  protected readonly fits = computed(() => {
    const grids = this.grids();
    return [...BOX_SIZES].reverse().map((size) => ({ size, count: fillWith(size, grids).length }));
  });
  /** The size the plan is filled with: the largest that fits until the reader picks one. */
  protected readonly fillSize = linkedSignal<BoxSize | null>(() => this.fits().find((f) => f.count > 0)?.size ?? null);

  // ── Pack ──
  /** The reader's own boxes: size → count. */
  readonly own = signal<ReadonlyMap<BoxSize, number>>(new Map());
  protected readonly ownScu = computed(() => [...this.own()].reduce((s, [size, n]) => s + size * n, 0));

  // ── Route ──
  /** Unloading order the reader set, by place; a place not in it comes after. */
  private readonly order = signal<readonly string[]>([]);
  protected readonly stops = computed(() => {
    const by = new Map<string, { to: string; loads: ReturnType<CargoLoadService['loads']>[number][] }>();
    for (const l of this.loads.loads()) {
      const to = l.to ?? '';
      if (!by.has(to)) by.set(to, { to, loads: [] });
      by.get(to)!.loads.push(l);
    }
    const rank = (to: string) => (this.order().includes(to) ? this.order().indexOf(to) : this.order().length);
    return [...by.values()].map((s, i) => ({ s, i })).sort((a, b) => rank(a.s.to) - rank(b.s.to) || a.i - b.i).map(({ s }) => s);
  });

  /** What the packer gets, and the stop each load belongs to. */
  private readonly wanted = computed<readonly PackLoad[]>(() => {
    if (this.mode() === 'route') return this.stops().flatMap((s, stop) => s.loads.map((l) => ({ scu: l.scu, sizes: l.sizes, stop })));
    return [...this.own()].filter(([, n]) => n > 0).map(([size, n]) => ({ scu: size * n, sizes: [size], stop: 0 }));
  });
  /** Box sizes as small as the grids allow: a load whose sizes are unknown is never planned in boxes that cannot stand here. */
  private readonly usable = computed(() => sizesThatFit((this.interior()?.cargoGrids ?? []).filter((g) => g.dims)));
  private readonly auto = computed<PackResult>(() => packLoads(this.wanted().map((l) => ({ ...l, sizes: l.sizes ?? this.usable() })), this.grids()));
  /** The placed boxes; the reader's moves live here until the load or the ship changes. */
  private readonly placed = linkedSignal<PackResult, readonly PlacedBox[]>({ source: this.auto, computation: (a) => a.boxes });
  protected readonly packed = computed(() => ({ ...this.auto(), boxes: this.placed() }));
  protected readonly moved = computed(() => this.placed() !== this.auto().boxes);
  protected readonly packedScu = computed(() => this.placed().reduce((s, b) => s + b.size, 0));
  protected readonly restScu = computed(() => this.auto().rest.reduce((a, b) => a + b, 0));
  protected readonly leftText = computed(() => {
    const n = new Map<number, number>();
    for (const l of this.auto().left) n.set(l.size, (n.get(l.size) ?? 0) + 1);
    return [...n].sort((a, b) => b[0] - a[0]).map(([size, count]) => `${count} × ${size}`).join(', ');
  });

  // ── Selection and moving ──
  readonly selected = linkedSignal<PackResult, number | null>({ source: this.auto, computation: () => null });
  readonly drag = signal<{ id: number; dx: number; dy: number; x: number; y: number; moved: boolean } | null>(null);
  /** i18n key of why the last move did not work. */
  protected readonly note = linkedSignal<number | null, string | null>({ source: this.selected, computation: () => null });
  protected readonly pickedText = computed(() => {
    const b = this.placed().find((p) => p.id === this.selected());
    return b ? (this.t.instant('codex.holo.cargo.picked', { size: b.size, name: this.nameOf(b), level: b.z + 1 }) as string) : '';
  });

  // ── Drawing ──
  protected readonly levels = computed(() => Array.from({ length: Math.max(0, ...this.grids().map((g) => g.z)) }, (_, i) => i + 1));
  protected readonly levelOptions = computed<readonly ScSegmentOption[]>(() => this.levels().map((n) => ({ value: `${n}`, label: `${n}` })));
  /** Boxes up to this height are drawn; the top by default. */
  protected readonly level = linkedSignal(() => this.levels().length);
  /** Edge of one SCU in px: the largest at which every grid fits the plan, never below `UNIT_MIN` (then it scrolls). */
  private readonly unit = computed(() => {
    const { w, h } = this.room();
    const grids = this.grids();
    for (let u = UNIT_MAX; u > UNIT_MIN; u--) {
      let x = 0;
      let row = 0;
      let total = 0;
      let ok = true;
      for (const g of grids) {
        const gw = Math.max(g.y * u, 130);
        if (gw > w) { ok = false; break; }
        if (x > 0 && x + gw > w) { total += row + GAP; x = 0; row = 0; }
        x += gw + GAP;
        row = Math.max(row, g.x * u + CAPTION);
      }
      if (ok && total + row <= h) return u;
    }
    return UNIT_MIN;
  });
  protected readonly drawn = computed<readonly DrawnGrid[]>(() => {
    const u = this.unit();
    const size = this.fillSize();
    const roomMode = this.mode() === 'room';
    const boxes = roomMode ? (size ? fillWith(size, this.grids()) : []) : this.placed();
    const loads = this.wanted();
    const many = this.mode() === 'route' && this.stops().length > 1;
    const upTo = this.level();
    return this.grids().map((g, i) => {
      const mine = boxes.filter((b) => b.grid === g.index);
      return {
        g, no: i + 1, w: g.y * u, h: g.x * u,
        used: mine.reduce((s, b) => s + b.size, 0),
        boxes: mine
          .filter((b) => b.z < upTo)
          .sort((a, b) => a.z - b.z)
          .map((b): DrawnBox => {
            const stop = loads[b.load]?.stop ?? 0;
            const w = b.l * u;
            const h = b.w * u;
            const text = many && w >= 44 ? `${stop + 1} · ${b.size}` : `${many && w < 30 ? stop + 1 : b.size}`;
            return { box: b, x: (g.y - b.y - b.l) * u, y: (g.x - b.x - b.w) * u, w, h, label: w >= 18 && h >= 16 ? text : '', color: stop % STOP_COLORS, say: this.nameOf(b) };
          }),
      };
    });
  });
  /** Where the dragged box would land. */
  protected readonly ghost = computed(() => {
    const d = this.drag();
    const box = d?.moved ? this.placed().find((b) => b.id === d.id) : null;
    const at = d && box ? this.cellAt(d.x, d.y, d.dx, d.dy, box) : null;
    if (!box || !at) return null;
    const u = this.unit();
    const ok = !!moveBox(box.id, { grid: at.g.index, x: at.x, y: at.y }, this.placed(), this.grids());
    return { grid: at.g.index, ok, x: (at.g.y - at.y - box.l) * u, y: (at.g.x - at.x - box.w) * u, w: box.l * u, h: box.w * u, cx: at.x, cy: at.y };
  });

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.plan().nativeElement;
      const measure = () => {
        const narrow = matchMedia('(max-width: 900px)').matches;
        const w = Math.floor(el.clientWidth);
        const h = narrow ? 4000 : Math.floor(el.clientHeight);
        if (w > 0 && (w !== this.room().w || h !== this.room().h)) this.room.set({ w, h });
      };
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      destroy.onDestroy(() => ro.disconnect());
    });
    effect(() => {
      const hand = this.mode() !== 'room';
      untracked(() => this.plan().nativeElement.classList.toggle('hand', hand));
    });
  }

  protected pickMode(m: string): void {
    if (!(CARGO_MODES as readonly string[]).includes(m) || m === this.mode()) return;
    this.mode.set(m as CargoMode);
    this.analytics.track('codex:cargo_view_select', { mode: m as CargoMode });
  }

  protected pickSize(s: { size: BoxSize; count: number }): void {
    if (s.count) this.fillSize.set(s.size);
  }
  /** One radio group: the arrows walk the sizes that fit. */
  protected onSizeKey(ev: KeyboardEvent): void {
    const step = ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowUp' || ev.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    ev.preventDefault();
    const list = this.fits().filter((f) => f.count);
    const next = list[(list.findIndex((f) => f.size === this.fillSize()) + step + list.length) % list.length];
    this.fillSize.set(next.size);
    (ev.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>(`[data-size="${next.size}"]`)?.focus();
  }

  protected splitOwn(raw: string): void {
    const n = Math.min(this.capacity(), Math.max(0, Math.floor(Number(raw) || 0)));
    this.own.set(new Map(boxPlan(n, this.usable()).boxes.map((b) => [b.size, b.count])));
  }
  protected setOwn(size: BoxSize, raw: string): void {
    const n = Math.min(2000, Math.max(0, Math.floor(Number(raw) || 0)));
    const next = new Map(this.own());
    if (n) next.set(size, n);
    else next.delete(size);
    this.own.set(new Map([...next].filter(([s]) => isBoxSize(s)).sort((a, b) => b[0] - a[0])));
  }

  /** Moves a stop one place earlier or later in the unloading order. */
  protected shift(to: string, by: -1 | 1): void {
    const list = this.stops().map((s) => s.to);
    const i = list.indexOf(to);
    const j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    this.order.set(list);
  }

  protected repack(): void {
    this.placed.set(this.auto().boxes);
    this.selected.set(null);
  }

  // ── Pointer ──
  protected onDown(ev: PointerEvent, box: PlacedBox, g: PackGrid): void {
    if (this.mode() === 'room' || ev.button !== 0) return;
    this.selected.set(box.id);
    if (isCovered(box, this.placed())) {
      this.note.set('codex.holo.cargo.covered');
      return;
    }
    const r = (ev.currentTarget as Element).closest('svg')!.getBoundingClientRect();
    const u = this.unit();
    // Distance of the pointer to the box's bow-starboard corner (top left on screen), in px.
    const dx = ev.clientX - r.left - (g.y - box.y - box.l) * u;
    const dy = ev.clientY - r.top - (g.x - box.x - box.w) * u;
    this.drag.set({ id: box.id, dx, dy, x: ev.clientX, y: ev.clientY, moved: false });
    this.plan().nativeElement.setPointerCapture?.(ev.pointerId);
  }
  protected onMove(ev: PointerEvent): void {
    const d = this.drag();
    if (!d) return;
    const moved = d.moved || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 4;
    if (moved) this.drag.set({ ...d, x: ev.clientX, y: ev.clientY, moved });
  }
  protected onUp(ev: PointerEvent): void {
    this.onMove(ev);
    const d = this.drag();
    const gh = this.ghost();
    this.drag.set(null);
    if (!d?.moved) return;
    if (gh) this.tryMove(d.id, { grid: gh.grid, x: gh.cx, y: gh.cy });
  }

  /** The cell under the pointer: the grid it is over and where the box's base would lie. */
  private cellAt(px: number, py: number, dx: number, dy: number, box: PlacedBox): { g: PackGrid; x: number; y: number } | null {
    const u = this.unit();
    for (const svg of Array.from(this.plan().nativeElement.querySelectorAll<SVGElement>('svg[data-grid]'))) {
      const r = svg.getBoundingClientRect();
      if (px < r.left || px > r.right || py < r.top || py > r.bottom) continue;
      const g = this.grids().find((k) => k.index === Number(svg.getAttribute('data-grid')));
      if (!g) return null;
      const col = Math.min(Math.max(0, Math.round((px - dx - r.left) / u)), g.y - box.l);
      const row = Math.min(Math.max(0, Math.round((py - dy - r.top) / u)), g.x - box.w);
      return { g, x: g.x - row - box.w, y: g.y - col - box.l };
    }
    return null;
  }

  private tryMove(id: number, to: { grid: number; x: number; y: number; turn?: boolean }): boolean {
    const next = moveBox(id, to, this.placed(), this.grids());
    if (!next) {
      this.note.set('codex.holo.cargo.noRoom');
      return false;
    }
    this.placed.set(next);
    this.note.set(null);
    return true;
  }

  protected turn(): void {
    const b = this.placed().find((p) => p.id === this.selected());
    if (!b) return;
    if (isCovered(b, this.placed())) this.note.set('codex.holo.cargo.covered');
    else this.tryMove(b.id, { grid: b.grid, x: b.x, y: b.y, turn: true });
  }

  /** Arrows move the picked box to the next place it fits that way; R turns it, N and B walk the boxes, Escape lets go. */
  protected onKey(ev: KeyboardEvent, g: PackGrid): void {
    if (this.mode() === 'room' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const here = this.placed().filter((b) => b.grid === g.index && !isCovered(b, this.placed()));
    const key = ev.key.toLowerCase();
    const at = here.findIndex((b) => b.id === this.selected());
    const box = here[at];
    const go: Record<string, [x: number, y: number]> = { arrowleft: [0, 1], arrowright: [0, -1], arrowup: [1, 0], arrowdown: [-1, 0] };
    if (key === 'n' || key === 'b' || (key in go && !box)) {
      if (!here.length) return;
      this.selected.set(here[at < 0 ? 0 : (at + (key === 'b' ? -1 : 1) + here.length) % here.length].id);
    } else if (key === 'r' && box) this.turn();
    else if (key === 'escape' && this.selected() !== null) this.selected.set(null);
    else if (key in go && box) {
      const [dx, dy] = go[key];
      let done = false;
      for (let x = box.x + dx, y = box.y + dy; x >= 0 && y >= 0 && x + box.w <= g.x && y + box.l <= g.y && !done; x += dx, y += dy) {
        done = !!moveBox(box.id, { grid: g.index, x, y }, this.placed(), this.grids()) && this.tryMove(box.id, { grid: g.index, x, y });
      }
      if (!done) this.note.set('codex.holo.cargo.noRoom');
    } else return;
    ev.preventDefault();
    ev.stopPropagation();
  }

  // ── Words and lines ──
  private nameOf(b: PlacedBox): string {
    if (this.mode() !== 'route') return '';
    const s = this.stops().flatMap((stop) => stop.loads)[b.load];
    return s ? `${s.commodity}${s.to ? ' → ' + s.to : ''}` : '';
  }
  protected sayGrid(d: DrawnGrid): string {
    return this.t.instant('codex.holo.cargo.gridAria', { n: d.no, boxes: d.boxes.length, used: d.used, total: d.g.scu }) as string;
  }
  protected cellLines(g: PackGrid): string {
    const u = this.unit();
    let d = '';
    for (let i = 1; i < g.y; i++) d += `M${i * u} 0V${g.x * u}`;
    for (let i = 1; i < g.x; i++) d += `M0 ${i * u}H${g.y * u}`;
    return d;
  }
  /** A line along the side the boxes leave by (bow = left, starboard = top). */
  protected exitLine(d: DrawnGrid): string {
    switch (d.g.exit) {
      case 'bow': return `M1.5 0V${d.h}`;
      case 'stern': return `M${d.w - 1.5} 0V${d.h}`;
      case 'starboard': return `M0 1.5H${d.w}`;
      default: return `M0 ${d.h - 1.5}H${d.w}`;
    }
  }
}
