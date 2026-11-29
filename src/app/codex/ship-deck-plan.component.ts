import { ChangeDetectionStrategy, Component, computed, input, model, output, signal , inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { HintTipComponent } from '../shared/hint-tip/hint-tip.component';
import type { Lang, ShipDeck, ShipInterior, ShipInteriorGroup } from './codex.types';
import { GLYPH_PATHS, GROUP_OF_CAT, InteriorPick, glyphOf } from './holo/holo-interior';
import { buildDeckPlans, DeckPlan, DeckPlanRoom } from './deck-plan';
import { RoomLabelTranslations } from './room-label-translations';

/** Counter behind each plan's DOM id prefix. */
let nextDeckPlanId = 0;

/**
 * 2D deck schematic of a ship (#797): one top view per deck, nose up, the
 * rooms drawn from their real floor footprints (`deck-plan.ts`). The deck
 * switcher uses the deck names of #796; every deck shares one frame, so a
 * room keeps its place when the reader flips between decks.
 *
 * Renders nothing when the ship's extract carries no rooms — every ship until
 * the desktop uploader has re-run against Data.p4k, and every ship without
 * authored decks.
 */
@Component({
  selector: 'sc-ship-deck-plan',
  standalone: true,
  imports: [TranslatePipe, ScTooltipDirective, HintTipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (plans(); as set) {
      <section class="deck-plan" [class.sc-card]="!bare()" [class.bare]="bare()">
        @if (!bare()) {
          <header class="dp-head">
            <!-- How to read the plan, and (when the game names no decks on this hull) that the levels
                 are the uploader's grouping: tooltips beside the title, not written-out lines (#375). -->
            <div class="dp-title">
              <h2>{{ 'codex.deckPlan.title' | translate }}</h2>
              <sc-hint-tip class="hint" [text]="'codex.deckPlan.hint' | translate" />
              @if (derived()) {
                <sc-hint-tip class="hint derived" [label]="'codex.deckPlan.derivedLabel' | translate" [text]="'codex.deckPlan.derivedHint' | translate" />
              }
            </div>
          </header>
        }

        @if (set.decks.length > 1 && !bare()) {
          <div class="switch" role="tablist" [attr.aria-label]="'codex.deckPlan.switchAria' | translate">
            @for (d of set.decks; track d.key) {
              <button
                type="button"
                role="tab"
                class="tab"
                [attr.id]="uid + '-tab-' + $index"
                [attr.aria-controls]="uid + '-panel'"
                [class.on]="d.key === deck()?.key"
                [attr.aria-selected]="d.key === deck()?.key"
                [attr.tabindex]="d.key === deck()?.key ? 0 : -1"
                (click)="select(d)"
                (keydown)="onTabKey($event, set.decks)"
              >
                {{ d.label }}
                <span class="n">{{ d.rooms.length }}</span>
              </button>
            }
          </div>
        }

        @if (deck(); as d) {
          @if (bare()) {
            <!-- On the holo table the plan itself shows the pick, so the picked room only joins
                 this line as a third entry (feedback #399) instead of a readout below. -->
            <p class="bare-nose">▲ {{ 'codex.deckPlan.nose' | translate }} · {{ d.label }}@if (activeLabel(); as room) {<span class="bare-room"> · {{ room }}@if (activeConnects().length) { · {{ 'codex.deckPlan.connects' | translate: { decks: activeConnects().join(', ') } }}}</span>}</p>
          }
          <div class="stage" [attr.id]="uid + '-panel'" [attr.role]="set.decks.length > 1 ? 'tabpanel' : null"
               [attr.aria-labelledby]="set.decks.length > 1 ? uid + '-tab-' + deckIndex() : null">
            <svg
              [attr.viewBox]="fit()?.viewBox ?? set.viewBox"
              role="group"
              [attr.aria-label]="'codex.deckPlan.aria' | translate: { deck: d.label, count: d.rooms.length }"
            >
              @if (!bare()) {
              <text class="nose" [attr.x]="set.width / 2" [attr.y]="fontSize() * 1.1" text-anchor="middle"
                    [attr.font-size]="fontSize()">
                ▲ {{ 'codex.deckPlan.nose' | translate }}
              </text>
              }
              @for (r of d.rooms; track r.key) {
                <g
                  class="room"
                  [class.on]="r.label === activeLabel()"
                  [class.pin]="!r.paths.length && !r.mesh"
                  [class.link]="r.connects.length > 0"
                  role="img"
                  [attr.aria-label]="r.connects.length ? r.label + ' · ' + ('codex.deckPlan.connects' | translate: { decks: r.connects.join(', ') }) : r.label"
                  [scTooltip]="r.connects.length ? r.label + ' · ' + ('codex.deckPlan.connects' | translate: { decks: r.connects.join(', ') }) : r.label"
                  scTooltipTier="label"
                  (mouseenter)="hovered.set(r.key)"
                  (mouseleave)="hovered.set(null)"
                  (click)="pin(r)"
                >
                  @if (r.mesh) {
                    <path class="mesh" [attr.d]="r.mesh" />
                  }
                  @for (p of r.paths; track $index) {
                    <path [attr.d]="p" />
                  }
                  @if (!r.paths.length && !r.mesh) {
                    <circle [attr.cx]="r.anchor.x" [attr.cy]="r.anchor.y" [attr.r]="fontSize() * 0.6" />
                  }
                </g>
              }
              <!-- Labels in their own pass, over every footprint: a later room never draws across a name. -->
              @for (r of d.rooms; track r.key) {
                @if (r.label !== activeLabel() && labeled().has(r.key)) {
                  <text class="lbl" [attr.x]="r.anchor.x" [attr.y]="r.anchor.y" text-anchor="middle"
                        dominant-baseline="middle" [attr.font-size]="labelSize()">{{ r.label }}</text>
                }
              }
              <!-- The interior on the Holotable (concept 20261117-1810 B3): cargo grids with their
                   SCU, doors as small dots, the elements of the groups that are on. -->
              @if (overlay(); as ov) {
                <g class="ov">
                  @for (g of ov.grids; track g.index) {
                    <g class="ov-grid" [class.off]="!g.on" [class.sel]="g.sel" (click)="pickChange.emit({ kind: 'grid', index: g.index })">
                      <rect [attr.x]="g.x" [attr.y]="g.y" [attr.width]="g.w" [attr.height]="g.h" />
                      @if (g.on) {
                        <text [attr.x]="g.x + g.w / 2" [attr.y]="g.y + g.h / 2" text-anchor="middle" dominant-baseline="middle"
                              [attr.font-size]="ov.r * 1.3">{{ g.scu }}</text>
                      }
                    </g>
                  }
                  @for (i of ov.icons; track i.index) {
                    @if (i.door) {
                      <circle class="ov-door" [attr.cx]="i.x" [attr.cy]="i.y" [attr.r]="ov.r * 0.32" (click)="pickChange.emit({ kind: 'poi', index: i.index })" />
                    } @else {
                      <g class="ov-ic" [attr.data-g]="i.group" [attr.transform]="'translate(' + (i.x - ov.r) + ' ' + (i.y - ov.r) + ') scale(' + (ov.r / 12) + ')'"
                         (click)="pickChange.emit({ kind: 'poi', index: i.index })">
                        <circle cx="12" cy="12" r="10.5" class="ic-bg" />
                        <path [attr.d]="glyph[i.glyph].d" [class.fill]="glyph[i.glyph].fill" />
                      </g>
                    }
                  }
                  @if (ov.picked; as p) {
                    <circle class="ov-pick" [attr.cx]="p.x" [attr.cy]="p.y" [attr.r]="ov.r * 1.7" />
                  }
                </g>
              }
              <!-- The selected room, unmistakable (B13): a room without a footprint gets a ring,
                   every selected room its name on the plan. -->
              @for (r of activeRooms(); track r.key) {
                @if (!r.paths.length && !r.mesh) {
                  <circle class="ring" [attr.cx]="r.anchor.x" [attr.cy]="r.anchor.y" [attr.r]="fontSize() * 1.5" />
                }
                @if ($first) {
                  <text class="lbl on" [attr.x]="r.anchor.x + (r.paths.length || r.mesh ? 0 : fontSize() * 2)" [attr.y]="r.anchor.y"
                        [attr.text-anchor]="r.paths.length || r.mesh ? 'middle' : 'start'"
                        dominant-baseline="middle" [attr.font-size]="fontSize() * 0.9">{{ r.label }}</text>
                }
              }
            </svg>
            <!-- Every room by name, inside the plan's frame on its left edge (feedback #451): the
                 plan's own labels only fit the larger rooms, and a list reads on a phone where
                 hovering does not. Narrow frames put it below the plan, still inside the frame. -->
            @if (!bare()) {
            <ul class="legend" [attr.aria-label]="'codex.deckPlan.roomsAria' | translate: { deck: d.label }">
              @for (r of legend(); track r.key) {
                <li>
                  <!-- The chips are the keyboard path through the rooms; the plan's
                       own shapes stay out of the tab order. -->
                  <button type="button" class="chip" [class.on]="r.label === activeLabel()" [class.link]="r.connects.length > 0"
                          [attr.aria-pressed]="r.label === pinnedLabel()"
                          (mouseenter)="hovered.set(r.key)" (mouseleave)="hovered.set(null)"
                          (focus)="hovered.set(r.key)" (blur)="hovered.set(null)"
                          (click)="pin(r)">@if (r.connects.length) {<span class="up" aria-hidden="true">↕</span>}{{ r.label }}</button>
                </li>
              }
            </ul>
            }
          </div>
          <!-- The active room in words: a tooltip needs a long press on touch,
               this line answers a plain tap too. Bare (holo table) names it in the nose line. -->
          @if (!bare()) {
          <p class="readout" [class.empty]="!activeLabel()">
            {{ activeLabel() || ('codex.deckPlan.readoutIdle' | translate) }}
            @if (activeConnects().length) {
              · {{ 'codex.deckPlan.connects' | translate: { decks: activeConnects().join(', ') } }}
            }
          </p>
          }
        }
      </section>
    }
  `,
  styles: [`
    :host { display: block; }
    .deck-plan { margin: 0 0 14px; }
    /* On the Holotable's surface (Schema "Einfach", a deck chip): no card, no
       own switcher — the chips above the table pick the deck; the plan fills the surface. */
    :host(.deck-sheet) { display: flex; flex-direction: column; min-height: 0; }
    .deck-plan.bare { margin: 0; flex: 1; min-height: 0; display: flex; flex-direction: column; }
    .bare .stage { flex: 1; min-height: 0; background: transparent; border: 0; padding: 0; }
    .bare svg { height: 100%; max-height: 100%; }
    .bare-nose { margin: 0 0 6px; text-align: center; font-size: max(0.7rem, var(--sc-fs-floor)); letter-spacing: 0.08em; color: var(--sc-fg-2); }
    .bare-room { color: var(--sc-accent); }
    .dp-head h2 { margin: 0; }
    .dp-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0 0 10px; }

    .switch { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .tab { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 4px 12px;
      border-radius: 999px; border: 1px solid var(--sc-border); background: var(--sc-bg-1);
      color: var(--sc-fg-1); font: inherit; font-size: max(0.75rem, var(--sc-fs-floor)); cursor: pointer; }
    .tab:hover { border-color: var(--sc-accent); }
    .tab:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .tab.on { border-color: var(--sc-accent); color: var(--sc-accent);
      background: color-mix(in srgb, var(--sc-accent) 12%, transparent); }
    .tab .n { font-size: 0.85em; color: var(--sc-fg-2); }
    @media (pointer: coarse) { .tab { min-height: 48px; } }

    .stage { border-radius: 8px; padding: 6px; background: var(--sc-bg-1); border: 1px solid var(--sc-border);
      display: flex; justify-content: center; min-width: 0; }
    /* A long hull is tall in a nose-up view: the panel caps its height so the
       page never needs a second scroll, and the SVG scales down to fit. */
    svg { display: block; width: 100%; height: auto; max-height: 70vh; max-height: 70dvh; overflow: visible; }

    .nose { fill: var(--sc-fg-2); letter-spacing: 0.05em; }
    .room path { fill: color-mix(in srgb, var(--sc-accent) 10%, transparent);
      stroke: color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); stroke-width: 1px;
      vector-effect: non-scaling-stroke; }
    .room path.mesh { stroke: none; }
    .room circle { fill: var(--sc-fg-2); }
    .lbl { fill: var(--sc-fg-1); pointer-events: none; paint-order: stroke; stroke: color-mix(in srgb, var(--sc-bg-0) 70%, transparent);
      stroke-width: 2px; stroke-linejoin: round; }
    /* The picked room's name: bright text with a soft glow, no dark halo around it (concept 20261117-1810 B4). */
    .lbl.on { fill: var(--sc-fg-0); font-weight: 700; stroke: none; filter: drop-shadow(0 0 2px color-mix(in srgb, var(--sc-accent) 80%, transparent)); }
    /* A clicked room never shows the browser's own focus frame; keyboard focus keeps the app's ring on the footprint. */
    .room { outline: none; }
    .room:focus-visible path { stroke: var(--sc-accent); stroke-width: 2px; filter: drop-shadow(0 0 4px color-mix(in srgb, var(--sc-accent) 60%, transparent)); }
    .ov-grid { cursor: pointer; }
    .ov-grid rect { fill: color-mix(in srgb, var(--sc-int-cargo) 42%, transparent); stroke: var(--sc-int-cargo); stroke-width: 1.6px;
      vector-effect: non-scaling-stroke; filter: drop-shadow(0 0 3px color-mix(in srgb, var(--sc-int-cargo) 60%, transparent)); }
    .ov-grid.off rect { fill: color-mix(in srgb, var(--sc-int-cargo) 14%, transparent); stroke-opacity: 0.4; filter: none; }
    .ov-grid.sel rect { stroke: var(--sc-fg-0); stroke-width: 2.4px; }
    .ov-grid text { fill: color-mix(in srgb, var(--sc-int-cargo) 40%, white); font-weight: 700; pointer-events: none; }
    .ov-door { fill: var(--sc-int-doors); opacity: 0.9; cursor: pointer; }
    .ov-ic { cursor: pointer; }
    .ov-ic .ic-bg { fill: var(--sc-bg-0); stroke: currentColor; stroke-width: 1.6px; }
    .ov-ic path { fill: none; stroke: currentColor; stroke-width: 1.7px; }
    .ov-ic path.fill { fill: currentColor; stroke: none; }
    .ov-ic[data-g='ways'] { color: var(--sc-int-ways); }
    .ov-ic[data-g='med'] { color: var(--sc-int-med); }
    .ov-ic[data-g='weapons'] { color: var(--sc-int-weapons); }
    .ov-ic[data-g='lockers'] { color: var(--sc-int-lockers); }
    .ov-ic[data-g='fire'] { color: var(--sc-int-fire); }
    .ov-ic[data-g='tech'] { color: var(--sc-int-tech); }
    .ov-ic[data-g='living'] { color: var(--sc-int-living); }
    .ov-pick { fill: none; stroke: var(--sc-fg-0); stroke-width: 2px; vector-effect: non-scaling-stroke; pointer-events: none;
      filter: drop-shadow(0 0 4px var(--sc-accent)); }
    .ring { fill: color-mix(in srgb, var(--sc-accent) 18%, transparent); stroke: var(--sc-accent); stroke-width: 2px; vector-effect: non-scaling-stroke; pointer-events: none; }
    .room:hover path { fill: color-mix(in srgb, var(--sc-accent) 30%, transparent); stroke: var(--sc-accent); }
    .room.on path { fill: color-mix(in srgb, var(--sc-accent) 45%, transparent); stroke: var(--sc-accent); stroke-width: 2px;
      filter: drop-shadow(0 0 4px color-mix(in srgb, var(--sc-accent) 70%, transparent)); }
    .room:hover path.mesh, .room.on path.mesh { stroke: none; }
    .room:hover circle, .room.on circle { fill: var(--sc-accent); }
    /* A stair, ladder or lift: drawn on every level it joins, outlined dashed. */
    .room.link path { stroke-dasharray: 4 3; }
    .chip.link { border-style: dashed; }
    .chip .up { margin-right: 4px; }


    /* The room list sits in the plan's frame (feedback #451). Narrow frames: below the plan,
       chips wrapping. From 560px of frame width: a column over the plan's left edge — a nose-up
       hull is centred and tall, so its left margin is mostly empty floor. */
    .deck-plan:not(.bare) .stage { position: relative; flex-direction: column; align-items: center; container-type: inline-size; }
    .legend { list-style: none; display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0 0; padding: 0; align-self: stretch; }
    .chip { min-height: 32px; padding: 2px 8px; border-radius: 4px; border: 1px solid var(--sc-border);
      background: transparent; color: var(--sc-fg-1); font: inherit; font-size: max(0.7rem, var(--sc-fs-floor)); cursor: pointer;
      text-align: left; }
    .chip:hover, .chip.on { border-color: var(--sc-accent); color: var(--sc-accent); }
    .chip:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    @media (pointer: coarse) { .chip { min-height: 48px; } }
    @container (min-width: 560px) {
      /* ds-new: translucent in-frame legend over a plan — candidate for a StarUI overlay-panel entry */
      .legend { position: absolute; top: 8px; left: 8px; z-index: 1; max-height: calc(100% - 16px); margin: 0; padding: 4px;
        flex-direction: column; flex-wrap: nowrap; align-self: auto; width: max-content; max-width: min(240px, 34%);
        overflow-y: auto; overscroll-behavior: contain; border-radius: 4px; border: 1px solid var(--sc-border);
        background: color-mix(in srgb, var(--sc-bg-0) 78%, transparent); backdrop-filter: blur(4px); }
      .legend:empty { display: none; }
      .chip { display: block; width: 100%; border-color: transparent; }
      .chip:hover, .chip.on { border-color: var(--sc-accent); }
      .chip.link { border-color: transparent; border-style: dashed; }
      .chip.link:hover, .chip.link.on { border-color: var(--sc-accent); }
    }

    .readout { margin: 6px 0 0; min-height: 1.1em; font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-accent); }
    .readout.empty { color: var(--sc-fg-2); font-style: italic; }
  `],
})
export class ShipDeckPlanComponent {
  /** Per-instance id prefix: the classic and holo layouts may both mount a plan. */
  readonly uid = `dp-${++nextDeckPlanId}`;

  readonly decks = input<readonly ShipDeck[] | null | undefined>(null);
  readonly lang = input<Lang>('en');
  /** The deck to show, chosen outside (the Holotable's deck chips); null = own switcher. */
  readonly deckKey = input<string | null>(null);
  /** No card, header, switcher or room chips: the plan alone, for the Holotable surface. */
  readonly bare = input(false);
  /** The ship's interior (concept 20261117-1810): grids, doors and elements drawn over the rooms. */
  readonly interior = input<ShipInterior | null>(null);
  /** The element groups that are on; grids show dimmed while cargo is off. */
  readonly groups = input<ReadonlySet<ShipInteriorGroup>>(new Set());
  /** The element picked in the panel or on the plan. */
  readonly pick = input<InteriorPick | null>(null);
  readonly pickChange = output<InteriorPick>();
  readonly glyph = GLYPH_PATHS;

  private readonly roomLabels = inject(RoomLabelTranslations);
  readonly plans = computed(() => buildDeckPlans(this.decks(), this.lang(), this.roomLabels.labels(this.lang())));

  private readonly picked = signal<string | null>(null);
  /** Room under the pointer or a focused chip — transient. */
  readonly hovered = signal<string | null>(null);
  /** Room a click/tap selected — holds until another click or a deck switch. */
  readonly pinned = model<string | null>(null, { alias: 'room' });
  /** What the plan highlights and the readout names: hover wins over the pin. */
  readonly active = computed(() => this.hovered() ?? this.pinned());

  /** The picked deck, else the one with the most rooms (the ship's main deck in practice). */
  readonly deck = computed<DeckPlan | null>(() => {
    const set = this.plans();
    if (!set) return null;
    const key = this.deckKey() ?? this.picked();
    return set.decks.find((d) => d.key === key)
      ?? set.decks.reduce((best, d) => (d.rooms.length > best.rooms.length ? d : best), set.decks[0]);
  });

  readonly deckIndex = computed(() => {
    const set = this.plans();
    return set ? Math.max(0, set.decks.findIndex((d) => d.key === this.deck()?.key)) : 0;
  });

  /**
   * Label size in metres. A long nose-up plan is capped by height, not width,
   * so the font follows the plan's longer side to stay readable on an Idris.
   */
  readonly fontSize = computed(() => {
    const set = this.plans();
    const fit = this.fit();
    const span = fit ? Math.max(fit.w, fit.h * 0.6) : set ? Math.max(set.width, set.height * 0.6) : 40;
    return Math.max(span / 40, 0.6);
  });

  /**
   * On the Holotable (bare) the plan zooms to fit the deck on the table: the viewBox hugs this
   * deck's own rooms instead of the bounds of every deck (concept r7-plan = fit). The card keeps
   * the shared box, so switching decks there keeps the scale.
   */
  readonly fit = computed<{ viewBox: string; w: number; h: number } | null>(() => {
    if (!this.bare()) return null;
    const rooms = this.deck()?.rooms ?? [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of rooms) {
      const nums = (r.paths.join(' ') + ' ' + r.mesh).match(/-?\d+(?:\.\d+)?/g) ?? [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        const x = +nums[i], y = +nums[i + 1];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      if (!r.paths.length && !r.mesh) {
        minX = Math.min(minX, r.anchor.x); maxX = Math.max(maxX, r.anchor.x);
        minY = Math.min(minY, r.anchor.y); maxY = Math.max(maxY, r.anchor.y);
      }
    }
    if (!Number.isFinite(minX)) return null;
    const w0 = Math.max(maxX - minX, 4), h0 = Math.max(maxY - minY, 4);
    const pad = Math.max(w0, h0) * 0.06;
    const w = w0 + 2 * pad, h = h0 + 2 * pad;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    // Centre on the content: the 4 m floor pads a tiny deck (Gladius, one 1.3 x 2.6 m room) on both sides, not only to the right and bottom.
    const x0 = (minX + maxX) / 2 - w / 2, y0 = (minY + maxY) / 2 - h / 2;
    return { viewBox: `${r2(x0)} ${r2(y0)} ${r2(w)} ${r2(h)}`, w, h };
  });

  /** The interior of the deck on the plan, in viewBox space; null without an interior. */
  readonly overlay = computed(() => {
    const interior = this.interior();
    const set = this.plans();
    const deck = this.deck();
    if (!interior || !set || !deck) return null;
    const groups = this.groups();
    const pick = this.pick();
    const at = (x: number, y: number) => ({ x: Math.round((x + set.ox) * 100) / 100, y: Math.round((set.oy - y) * 100) / 100 });
    const grids = interior.cargoGrids.flatMap((g, index) => {
      if (g.deck !== deck.key) return [];
      const [w, l] = g.dims;
      const tl = at(g.pos[0] - w / 2, g.pos[1] + l / 2);
      return [{ index, x: tl.x, y: tl.y, w, h: l, scu: g.scu, on: groups.has('cargo'), sel: pick?.kind === 'grid' && pick.index === index }];
    });
    const icons = interior.pois.flatMap((p, index) => {
      const group = GROUP_OF_CAT[p.cat];
      const picked = pick?.kind === 'poi' && pick.index === index;
      if (p.deck !== deck.key || (!groups.has(group) && !picked)) return [];
      return [{ index, group, glyph: glyphOf(p.cat), door: p.cat === 'door', ...at(p.pos[0], p.pos[1]) }];
    });
    const el = pick ? (pick.kind === 'grid' ? interior.cargoGrids[pick.index] : interior.pois[pick.index]) : null;
    const picked = el && el.deck === deck.key ? at(el.pos[0], el.pos[1]) : null;
    return { grids, icons, picked, r: this.fontSize() * 0.75 };
  });

  /** Inline room labels run smaller than the nose mark. */
  readonly labelSize = computed(() => this.fontSize() * 0.7);

  /** The deck's rooms by name, alphabetical, one entry per distinct label. */
  readonly legend = computed<DeckPlanRoom[]>(() => {
    const rooms = this.deck()?.rooms ?? [];
    const seen = new Set<string>();
    return [...rooms]
      .sort((a, b) => a.label.localeCompare(b.label))
      .filter((r) => (seen.has(r.label) ? false : (seen.add(r.label), true)));
  });

  private labelOf(key: string | null): string {
    return key ? this.deck()?.rooms.find((r) => r.key === key)?.label ?? '' : '';
  }

  readonly activeLabel = computed(() => this.labelOf(this.active()));
  /** Other levels the active stair or lift leads to; empty for a plain room. */
  readonly activeConnects = computed(() => {
    const key = this.active();
    return (key && this.deck()?.rooms.find((r) => r.key === key)?.connects) || [];
  });
  /** The levels are the uploader's floor-height grouping, not decks the game names. */
  readonly derived = computed(() => !!this.plans()?.decks.some((d) => d.derived));
  readonly pinnedLabel = computed(() => this.labelOf(this.pinned()));

  pin(r: DeckPlanRoom): void {
    this.pinned.update((k) => (k === r.key ? null : r.key));
  }

  select(d: DeckPlan): void {
    this.picked.set(d.key);
    this.hovered.set(null);
    this.pinned.set(null);
  }

  /**
   * A room carries its name inline only when the name fits inside its largest
   * footprint (~0.55 em per character); every other room names itself through
   * the tooltip and the readout.
   */
  showsLabel(r: DeckPlanRoom): boolean {
    const fs = this.labelSize();
    return r.box.w * 0.9 >= r.label.length * fs * 0.55 && r.box.h >= fs * 1.4;
  }

  /**
   * The rooms whose name sits on the plan: it fits ({@link showsLabel}) and no other room's
   * footprint lies across it (the Carrack's "Turret Access" crossed a smaller box, B13).
   */
  readonly labeled = computed<ReadonlySet<string>>(() => {
    const rooms = this.deck()?.rooms ?? [];
    const fs = this.labelSize();
    const out = new Set<string>();
    for (const r of rooms) {
      if (!r.label || !this.showsLabel(r)) continue;
      const hw = (r.label.length * fs * 0.55) / 2;
      const hh = fs * 0.7;
      const crossed = rooms.some((o) => o !== r && o.box.w > 0 && o.box.w * o.box.h < r.box.w * r.box.h
        && Math.abs(o.anchor.x - r.anchor.x) < hw + o.box.w / 2 && Math.abs(o.anchor.y - r.anchor.y) < hh + o.box.h / 2);
      if (!crossed) out.add(r.key);
    }
    return out;
  });

  /** Every room of the active name (one name can cover several footprints). */
  readonly activeRooms = computed<DeckPlanRoom[]>(() => {
    const label = this.activeLabel();
    return label ? (this.deck()?.rooms ?? []).filter((r) => r.label === label) : [];
  });

  onTabKey(event: KeyboardEvent, decks: readonly DeckPlan[]): void {
    const i = decks.findIndex((d) => d.key === this.deck()?.key);
    const step: Record<string, number> = { ArrowRight: i + 1, ArrowLeft: i - 1 + decks.length, Home: 0, End: decks.length - 1 };
    if (!(event.key in step)) return;
    const next = decks[step[event.key] % decks.length];
    event.preventDefault();
    this.select(next);
    const tabs = (event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>('[role="tab"]');
    tabs?.[decks.indexOf(next)]?.focus();
  }
}
