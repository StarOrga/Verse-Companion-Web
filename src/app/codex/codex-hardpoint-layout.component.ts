import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  WritableSignal,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  TemplateRef,
  untracked,
} from '@angular/core';
import { ItemPathComponent } from '../shared/item-path/item-path.component';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';
import { CodexKind } from './codex.service';
import {
  FOLD_PEEK_LOCK_KEY,
  buildFoldPreview,
  FoldPeekChip,
  FoldPreview,
  figureDeltaText,
  stockFigure,
} from './codex-fold-preview';
import type { SummaryOccupant } from './ship-summary-panels';
import {
  EquippedStat,
  statAddsUp,
  GroupedSlot,
  commonPortLabel,
  formatEquippedStat,
  groupIdenticalSlots,
  sizeBadge,
} from './codex-equipped-stats';
import {
  SHIP_MODULE_SECTION_ORDER,
  ShipModuleGroup,
  ShipModuleSection,
  isConfigurableSection,
  isMergedShipModuleGroup,
  shipModuleGroupLabelKey,
  shipModuleGroupOf,
} from './ship-module-sections';
import type { RemoteTurretRole } from './remote-turrets';
import { trackingSignalOf } from './codex-missile';
import { overallQuality } from './codex-crafting';
import { craftKey } from './detail/codex-craft-quality.store';
import { displayItemName } from './codex-format';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { AreaSymbolComponent } from '../shared/area-symbol/area-symbol.component';
import { FeedbackSpotDirective } from '../feedback/feedback-spot.directive';
import { CodexSwapCandidatesService, swapPreloadQueries } from './codex-swap-candidates.service';
import { ANALYSIS_ANCHOR_BLOCKS } from './analysis-scroll-sync';
import { ScRowMenuComponent, ScRowMenuItem } from '../shared/row-menu/sc-row-menu.component';

/**
 * A sub-slot the installed mount itself exposes: the gun port inside a VariPuck
 * gimbal, the two missile ports of a rack, the twin gun ports of a remote
 * turret. Read from the MOUNT's own `itemPorts` — that is where the "3× S3
 * VariPuck … → 3× S3 CF-337 Panther Repeater" pairing comes from.
 */
export interface LayoutChild {
  /** Humanized sub-port label on the mount (e.g. "Hardpoint Class 2"). */
  port: string;
  /** What fits in here ("Weapon Gun", "Missile"), humanized engine type. */
  typeLabel: string | null;
  /** Fixed size of the sub-slot, or null when the port accepts a range. */
  size: number | null;
  /** The item installed in the sub-slot; null = nothing resolvable → "—". */
  className: string | null;
  kind: CodexKind | null;
  name: string | null;
  /** How many identical sub-slots this row stands for on ONE mount (≥1). */
  count: number;
  /** Every RAW sub-port name this row stands for (Falle 3 / R5) — draft/query key. */
  rawPorts: string[];
  /** Raw (un-humanized) engine type strings the sub-port declares. */
  rawTypes: string[];
  /**
   * False when the game locks this sub-port (`uneditable`, e.g. a PDC turret's
   * gun): the row reads like a part of a fixed block — stats, no swap (#450).
   * Absent = swappable whenever its block is.
   */
  swappable?: boolean;
  /**
   * The carried item's own identity and numbers, resolved exactly like a
   * top-level slot's. The gun inside a gimbal IS the weapon on this ship, so
   * the concept gives it a full row — maker, class, grade, damage channel and
   * its stat run (concept/part-06.html:320-324) — not a bare name.
   */
  grade?: string | null;
  manufacturerCode?: string | null;
  damageChannels?: string[];
  stats?: EquippedStat[];
  /** The carried item is a real gun but this extract has no stats for it. */
  statsMissing?: boolean;
  /**
   * i18n key of a note shown UNDER the stats when they are incomplete for a
   * known reason (a tractor beam on a build that predates its reach/pull
   * numbers). Unlike `statsMissing` it renders even when some rows exist.
   */
  statsNoteKey?: string | null;
  /** A nested draft (`mount.gun`) swapped this sub-slot's occupant — same states as `LayoutSlot.draftState`. */
  draftState?: 'changed' | 'pending' | 'unresolved' | null;
  /** The dotted `parent.child` draft path(s) behind `draftState`, for the revert action. */
  draftPaths?: string[];
}

/** The stat scaled to `mult` units where that is a sum, unchanged where it is not. */
/** Card rows only the classic view shows (the Holotable keeps its own look). */
const CLASSIC_ONLY_STATS: ReadonlySet<string> = new Set([
  'codex.equipped.sustainedDps',
  'codex.equipped.fireTime',
  'codex.equipped.pauseTime',
  'codex.equipped.fullCharge',
  'codex.equipped.coolingFull',
  'codex.equipped.aimAssistFull',
]);

function scaledFigure(stat: EquippedStat, mult: number): { stat: EquippedStat; summed: boolean } {
  if (mult <= 1 || !statAddsUp(stat)) return { stat, summed: false };
  return { stat: { ...stat, value: stat.value * mult }, summed: true };
}

// One labelled slot in the read-only layout (Rung 1): the port, what the
// stock loadout installs there, and what that thing itself carries.
export interface LayoutSlot {
  port: string; // humanized port label
  /**
   * The RAW port name (e.g. `hardpoint_weapon_left`) — the key the hull map
   * highlights by, because a humanized label is not unique or matchable.
   */
  rawPort?: string;
  className: string | null; // null = stock-empty port
  kind: CodexKind | null; // null = installed item not resolvable → no link
  name: string | null;
  size: number | null;
  grade: string | null;
  manufacturerCode: string | null;
  /** Optional highlighted stat chip, e.g. the jump range on the quantum drive (#137). */
  statChip?: string | null;
  /** What the occupant IS ("Gun", "Quantum Drive", "Mid Range Radar"). */
  typeLabel?: string | null;
  /** Damage channels a mounted weapon deals, strongest first (usually one). */
  damageChannels?: string[];
  /**
   * Curated headline stats of the item installed here, picked for ITS type
   * (a gun gets damage/velocity/range, a shield gets HP/regen). Empty when the
   * extract carries no usable numbers — the row then simply shows no stats
   * rather than zeros.
   */
  stats?: EquippedStat[];
  /** The occupant is a real gun but this extract has no stats for it. */
  statsMissing?: boolean;
  /** Note under incomplete stats — see `LayoutChild.statsNoteKey`. */
  statsNoteKey?: string | null;
  /** Sub-slots the occupant exposes (mount → weapon, rack → missiles). */
  children?: LayoutChild[];
  /** Size the hardpoint itself accepts, when the extract knows it. */
  portSize?: number | null;
  /**
   * Identity beyond the installed class, so two identical mounts holding
   * different things never collapse into one row (see `groupIdenticalSlots`).
   */
  variantKey?: string | null;
  /**
   * Overrides the default className/size/grade/variantKey grouping key with
   * a caller-computed one — the draft write path sets this to the STOCK
   * identity so display can diverge from grouping (R5/Falle 4).
   */
  groupKey?: string | null;
  /** Keep this hardpoint on its own row — it is an individual choice. */
  noCollapse?: boolean;
  /**
   * i18n key for what "nothing installed" MEANS here. The default reads "empty
   * (stock)", which on a gun mount would claim the ship is unarmed — a weapon
   * mount says instead that the extract carries no stock weapon (1add86a4).
   */
  emptyLabelKey?: string | null;
  /**
   * i18n key naming the role this hardpoint plays inside its block, when the
   * block mixes roles — a shield GENERATOR bay versus the shield CONTROL
   * module. Rendered as a tag; null for blocks where every row is the same job.
   */
  roleKey?: string | null;
  /** An unfitted hardpoint we know the accepted item type for — still swappable. */
  emptySwappable?: boolean;
  /**
   * Draft write-path (PR B, R6/R8): this row's occupant is not the stock one —
   * `'changed'` once resolved, `'pending'` while the swapped class's stats are
   * still hydrating (no numbers rendered meanwhile), `'unresolved'` when a
   * restored draft names a class the current build no longer has (R9).
   */
  draftState?: 'changed' | 'pending' | 'unresolved' | null;
  /** The raw dotted path(s) this row's draft entry lives at — for the revert action. */
  draftPaths?: string[];
  /**
   * Percent change of the row's headline stat (`stats[0]`) versus the STOCK
   * occupant, only set while `draftState === 'changed'` and both sides carry
   * a comparable numeric value (MASTER §6: "right figure … with delta chip
   * when changed"). `null` when there is nothing to compare against.
   */
  deltaPct?: number | null;
  /** The stock occupant of a `'changed'` row: prices the figure of the section's preview (DPS, jump range). */
  stockItem?: Pick<SummaryOccupant, 'kind' | 'payload' | 'ammoPayload'> | null;
  /** Only in the remote turret block: gun turret, point defence or camera (#541). */
  turretRole?: RemoteTurretRole;
}

/**
 * A short, translated note under a section head: the data gap in the weapons
 * block, what "generator vs control module" means in the shield block. Params
 * feed ngx-translate interpolation.
 */
export interface SectionNote {
  key: string;
  params?: Record<string, unknown>;
}

/**
 * What a click on a module row refers to: the row itself, how many identical
 * hardpoints it stands for, and — when a sub-slot was clicked — which child.
 */
export interface LayoutTarget {
  slot: LayoutSlot;
  count: number;
  child: LayoutChild | null;
  /**
   * Every RAW slot path this target covers (Falle 3/5, R5): the top-level raw
   * ports of a (possibly grouped) row, or — for a sub-slot click — the dotted
   * `parentRawPort.childRawPort` paths of every parent×child combination the
   * grouped row stands for. Approximation: identical mounts are assumed to
   * expose their sub-slots at the same raw names, which is what let them
   * collapse into one row in the first place.
   */
  rawPorts: string[];
}

/** One block of the ship-modules view — see `ship-module-sections.ts`. */
export interface LayoutSection {
  section: ShipModuleSection;
  slots: LayoutSlot[];
  /** Optional explanatory notes, shown as one info tooltip at this block's heading (#349). */
  notes?: SectionNote[];
}

/** A section after identical hardpoints have been collapsed. */
interface RenderSection {
  section: ShipModuleSection;
  /** Total hardpoints in the block (the header count — not the row count). */
  count: number;
  rows: GroupedSlot<LayoutSlot>[];
  configurable: boolean;
  notes: SectionNote[];
  /** Collapsing this block actually hides hardpoints → offer the split toggle (classic view only). */
  splittable: boolean;
  /** Currently listing every hardpoint on its own row. */
  split: boolean;
  /** This block folds away entirely (the airframe). */
  foldable: boolean;
  /** A foldable block is currently open. */
  open: boolean;
}

/**
 * One BLOCK of the loadout column: either a single section (Bewaffnung,
 * Raketen, Schilde …) or the merged "Antrieb & Systeme" block, which nests its
 * five sections one level deeper (see `ship-module-sections.ts`).
 */
const NO_CARDS: readonly TemplateRef<unknown>[] = [];

interface RenderGroup {
  group: ShipModuleGroup;
  /** i18n key of the block heading. */
  labelKey: string;
  /** The sections this block carries, in the active lens' order. */
  subs: RenderSection[];
  /** True when the block renders its sections as nested `<details>`. */
  nested: boolean;
  /** Every hardpoint the block holds, across all its sections. */
  count: number;
  /** At least one section in the block can be swapped. */
  configurable: boolean;
  /** The block itself is open. */
  open: boolean;
}

/** Placeholder height of a not yet built slot row / of each sub-slot under it, measured on the Idris at 1280 (P2). */
const PH_ROW_PX = 112;
const PH_KID_PX = 112;

/**
 * Blocks that start folded away. The airframe block is a hull inventory — a
 * capital ship puts hundreds of thrusters, seats and doors in it and none of
 * them is a decision, so it opens only when asked for (32659942: *"Die Ganzen
 * Infos 'Zellen und Feste Systeme' könnte man eingeklappt nach ganz unten
 * machen"*). Everything else stays open; folding a block you can act on would
 * hide the action.
 */
const FOLDABLE_SECTIONS: ReadonlySet<ShipModuleSection> = new Set<ShipModuleSection>(['structure']);

/**
 * Ship modules, ordered the way a pilot configures them (admin request
 * 461288f9): the blocks they can actually change first — Weapons, Remote
 * Turrets, Missiles, POD, Shields, Power Plant, Quantum Drive, Radar, Coolers,
 * Life Support — then the fixed rest (thrusters, seats, controllers …) below,
 * visually de-emphasised.
 *
 * A weapon row reads mount-first, exactly like the loadout tools do: the thing
 * bolted to the hull ("3× S3 VariPuck S3 Gimbal Mount") on its own line, and
 * what sits INSIDE it ("3× S3 CF-337 Panther Repeater", or a "—" placeholder
 * when the extract has no stock weapon) INDENTED beneath it. The gun used to
 * sit beside the mount with a 14px dash between them; a gun in a gimbal is a
 * sub-entry of that gimbal, not its sibling (feedback dbdb2ffe).
 *
 * Every occupied row and every occupied sub-slot carries its own ⓘ to its own
 * full stat sheet — the mount's numbers are not the gun's, and until dbdb2ffe
 * the gun had no way to reach its own at all.
 *
 * Clicking a card in a CONFIGURABLE block opens the swap picker — that block is
 * exactly the set of things a pilot can change, so "click the weapon" answering
 * "what else fits here" is what the request asked for (461288f9). Blocks that
 * cannot be configured (thrusters, seats, doors) have nothing to swap, so their
 * cards open the read-only stat sheet instead; configurable rows reach the same
 * sheet through their ⓘ button. Since #137 part 3 a row can also be LOCATED:
 * hovering it emits its raw port name(s) for the hull map above.
 */
@Component({
  selector: 'sc-codex-hardpoint-layout',
  standalone: true,
  imports: [ItemPathComponent, FeedbackSpotDirective, TranslatePipe, NgTemplateOutlet, ScTooltipDirective, ScActionDirective, AreaSymbolComponent, ScRowMenuComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.calm]': 'calm()' },
  template: `
    <div class="layout">
      @for (grp of renderGroups(); track grp.group) {
        @if (grp.nested) {
          <!-- "Antrieb & Systeme" (concept §6/§7): Reaktor, Quantum, Kühler,
               Radar and Lebenserhaltung are ONE block with subgroups, so the
               loadout column stays the four blocks the concept draws. Nothing
               is merged AWAY: each section keeps its own census, notes, split
               toggle and fold preview one level down. -->
          <details class="mod-sec merged" [attr.data-sec]="grp.group"
                   [scFeedbackSpot]="'codex.detail.columnLoadout'" [scFeedbackSpotSub]="grp.labelKey"
                   [open]="grp.open" (toggle)="onGroupToggle(grp.group, $event)">
            <summary class="sec-head">
              <sc-area-symbol class="sec-glyph" [area]="grp.group" />
              {{ grp.labelKey | translate }}
              <span class="sec-ct">{{ (grp.count === 1 ? 'codex.module.censusSlot' : 'codex.module.censusSlots') | translate: { slots: grp.count } }}</span>
              <span class="caret" [class.open]="grp.open">
                <span aria-hidden="true">{{ (grp.open ? '▴' : '▾') }}</span>
                {{ (grp.open ? 'codex.module.caretCollapse' : 'codex.module.caretExpand') | translate }}
              </span>
              @if (!grp.open) {
                <span class="fold-preview">
                  @for (chip of groupChips(grp); track chip.id) {
                    <span class="fp-chip">
                      {{ chip.count > 1 ? chip.count + '× ' : '' }}{{ chip.size ? 'S' + chip.size + ' ' : '' }}{{ chip.name }}
                      @if (chip.roleKey) { <span class="fp-role">{{ chip.roleKey | translate }}</span> }
                    </span>
                  }
                  <span class="fp-lock">{{ lockKey | translate }}</span>
                </span>
              }
            </summary>
            @if (grp.open) {
              <div class="sub-stack">
                @for (sec of grp.subs; track sec.section) {
                  <details class="mod-sub" [attr.data-sec]="sec.section"
                           [open]="sec.open" (toggle)="onToggle(sec.section, $event)">
                    <summary class="sec-head sub-head">
                      <ng-container *ngTemplateOutlet="secSummary; context: { $implicit: sec }"></ng-container>
                    </summary>
                    @if (sec.open) {
                      <ng-container *ngTemplateOutlet="secBodyHost; context: { $implicit: sec }"></ng-container>
                    }
                  </details>
                }
              </div>
            }
          </details>
          @for (card of cardsAfter(grp.group); track $index) {
            <div class="an-after"><ng-container [ngTemplateOutlet]="card" /></div>
          }
        } @else {
          @for (sec of grp.subs; track sec.section) {
            <details class="mod-sec" [attr.data-sec]="sec.section" [class.fixed]="!sec.configurable"
                     [scFeedbackSpot]="'codex.detail.columnLoadout'" [scFeedbackSpotSub]="'codex.moduleSection.' + sec.section"
                     [open]="sec.open" (toggle)="onToggle(sec.section, $event)">
              <summary class="sec-head">
                <ng-container *ngTemplateOutlet="secSummary; context: { $implicit: sec }"></ng-container>
              </summary>
              @if (sec.open) {
                <ng-container *ngTemplateOutlet="secBodyHost; context: { $implicit: sec }"></ng-container>
              }
            </details>
            @for (card of cardsAfter(sec.section); track $index) {
              <div class="an-after"><ng-container [ngTemplateOutlet]="card" /></div>
            }
          }
        }
      }
      @for (card of tailCards(); track $index) {
        <div class="an-after"><ng-container [ngTemplateOutlet]="card" /></div>
      }
    </div>

    <!-- One block heading, used at both nesting levels. -->
    <ng-template #secSummary let-sec>
            <sc-area-symbol class="sec-glyph" [area]="sec.section" />
            {{ sectionLabelKey(sec) | translate }}
            <span class="sec-ct">{{ censusKey(sec) | translate: censusParams(sec) }}</span>
            <!-- What this block can and cannot tell you sits behind an info
                 icon at its heading, not as running text in the block (#349). -->
            @if (sec.notes.length) {
              <button type="button" class="sec-info" (click)="$event.stopPropagation(); $event.preventDefault()"
                      [attr.aria-label]="'codex.moduleSection.infoLabel' | translate"
                      [scTooltip]="noteText(sec.notes)" scTooltipTier="help"><span aria-hidden="true">i</span></button>
            }
            <!-- The Holotable drops the "nicht konfigurierbar" tag (#411): a fixed
                 part opens its stat sheet on click like every other row. -->
            @if (!sec.configurable && !calm()) {
              <span class="sec-tag">{{ 'codex.moduleSection.fixedTag' | translate }}</span>
            }
            <!-- "Alle oder einzeln" (32659942): a classic block that folds identical
                 mounts into one row says so, and hands over the choice. Only
                 shown when collapsing actually hides a hardpoint; the Holotable
                 always groups (#411: *"immer zusammengefasst"*). -->
            @if (sec.splittable) {
              <button type="button" class="sec-btn" (click)="$event.stopPropagation(); toggleSplit(sec.section)"
                      [attr.aria-expanded]="sec.split"
                      [scTooltip]="(sec.split ? 'codex.moduleSection.groupRowsHint' : 'codex.moduleSection.splitRowsHint') | translate">
                <span class="chev" [class.open]="sec.split" aria-hidden="true">›</span>
                {{ (sec.split ? 'codex.moduleSection.groupRows' : 'codex.moduleSection.splitRows') | translate }}
              </button>
            }
            @if (calm() && sec.open) {
              <button type="button" class="sec-btn detail-btn" (click)="$event.stopPropagation(); toggleDetail(sec.section)"
                      [attr.aria-expanded]="isDetailOpen(sec.section)">
                {{ (isDetailOpen(sec.section) ? 'codex.holo.stage.detailHide' : 'codex.holo.stage.detailShow') | translate }}
              </button>
            }
            <span class="caret" [class.open]="sec.open">
              <span aria-hidden="true">{{ (sec.open ? '▴' : '▾') }}</span>
              {{ (sec.open ? 'codex.module.caretCollapse' : 'codex.module.caretExpand') | translate }}
            </span>

            @if (!sec.open) {
              <!-- Folded preview (MASTER §6): what's installed, at a glance,
                   INSIDE the summary — no tools, no grip while folded. -->
              <span class="fold-preview">
                @for (chip of preview(sec).chips; track chip.id) {
                  <span class="fp-chip">
                    {{ chip.count > 1 ? chip.count + '× ' : '' }}{{ chip.size ? 'S' + chip.size + ' ' : '' }}{{ chip.name }}
                    @if (chip.roleKey) { <span class="fp-role">{{ chip.roleKey | translate }}</span> }
                    @if (chip.figure != null) { · {{ fmtPeek(chip) }} {{ chip.unitKey ? (chip.unitKey | translate) : '' }} }
                  </span>
                }
                @if (preview(sec).aggregate; as agg) {
                  <span class="fp-chip fp-agg">{{ agg.labelKey! | translate }} {{ fmtPeek(agg) }}</span>
                }
                <span class="fp-lock">{{ preview(sec).lockKey | translate }}</span>
              </span>
            }
    </ng-template>

    <!-- P2 (Holotisch only): a ship like the Idris lists ~80 slot rows with ~40 elements each, and the table sits
         below the stage, off screen on load. The rows are built when their block nears the viewport; until then a
         placeholder of about the right height holds the place (the classic page renders its rows at once). -->
    <ng-template #secBodyHost let-sec>
      @if (calm()) {
        @defer (on viewport({ rootMargin: '900px 0px' })) {
          <ng-container *ngTemplateOutlet="secBody; context: { $implicit: sec }"></ng-container>
        } @placeholder {
          <div class="sec-ph" aria-hidden="true" [style.min-height.px]="placeholderHeight(sec)"></div>
        }
      } @else {
        <ng-container *ngTemplateOutlet="secBody; context: { $implicit: sec }"></ng-container>
      }
    </ng-template>

    <!-- One block body, used at both nesting levels. -->
    <ng-template #secBody let-sec>
          <ul class="sec-rows" [class.dense]="!sec.configurable" [class.no-detail]="calm() && !isDetailOpen(sec.section)">
            @for (row of sec.rows; track rowKey(row)) {
              <li class="slot" [class.empty]="!row.slot.className"
                  [class.inactive]="row.slot.roleKey === 'codex.module.badge.passive'"
                  [class.located]="isLocated(row)" [class.on]="isActive(row)"
                  (mouseenter)="emitHover(row)" (mouseleave)="hovered.emit(null)"
                  (focusin)="emitHover(row)" (focusout)="hovered.emit(null)">
                <div class="duo">
                  <!-- The mount's OWN line: its card, its figure, its tools.
                       Nothing that belongs to the mount may wrap down next to
                       the thing inside it (feedback dbdb2ffe: *"Das tooltip ist
                       rechts neben der Repeater … das muss in Gimbal rein"*) —
                       before this wrapper the ⓘ/⇄ pair sat in the same flex
                       flow as the sub-slot list and ended up beside the gun. -->
                  <div class="main">
                  @if (row.slot.className) {
                    <button type="button" class="slot-btn linked" (click)="openSlot(row, sec.configurable)" (pointerdown)="warmSlot(row, sec.configurable)" (focus)="warmSlot(row, sec.configurable)"
                            [scTooltip]="portTitle(row)" scTooltipTier="label">
                      <span class="slot-top">
                        <span class="slot-head">
                          @if (badge(row); as b) { <span class="size-tag">{{ b }}</span> }
                          <span class="slot-ident">
                            <span class="slot-item">{{ itemName(row.slot.name) }}</span>
                            <span class="slot-meta">
                              @if (row.slot.roleKey) {
                                @if (calm() && row.slot.roleKey === 'codex.module.badge.active') {
                                  <!-- ds-new: Status-Punkt — quiet green dot + word instead of a tag (Holotisch cards) -->
                                  <span class="hx-state"><i aria-hidden="true"></i>{{ row.slot.roleKey | translate }}</span>
                                } @else {
                                  <span class="tag role">{{ row.slot.roleKey | translate }}</span>
                                }
                              }
                              @if (metaLine(row); as m) { <span class="meta-txt" [class.hx-maker]="calm()">{{ m }}</span> }
                              @for (ch of row.slot.damageChannels; track ch) {
                                <span class="tag dmg">{{ ('codex.damage.' + ch) | translate }}</span>
                              }
                              @if (seeker(row.slot.className, row.slot.stats); as sk) {
                                <span class="tag seeker" [scTooltip]="sk.tipKey | translate">{{ sk.labelKey | translate }}</span>
                              }
                              @if (row.slot.grade; as g) {
                                @if (calm()) {
                                  <!-- ds-new: Güte-Skala — "Güte C" + 4 steps A–D, the grade lit -->
                                  <span class="hx-grade" [attr.aria-label]="'codex.holo.part.grade' | translate: { grade: g }">
                                    <b>{{ 'codex.holo.part.grade' | translate: { grade: g } }}</b>
                                    @if (gradeStep(g); as step) {
                                      <span class="hx-gbar" aria-hidden="true">
                                        @for (i of gradeSteps; track i) { <i [class.on]="i === step"></i> }
                                      </span>
                                    }
                                  </span>
                                } @else {
                                  <span class="tag">{{ g }}</span>
                                }
                              }
                              @if (row.slot.statChip) { <span class="tag accent">{{ row.slot.statChip }}</span> }
                              @if (row.slot.draftState; as ds) {
                                <span class="tag draft" [class.pending]="ds === 'pending'" [class.unresolved]="ds === 'unresolved'">
                                  {{ ('codex.loadout.draftState.' + ds) | translate }}
                                </span>
                              }
                            </span>
                          </span>
                        </span>
                        <!-- ONE headline figure per row (MASTER §6: "right
                             figure … with delta chip when changed") — the same
                             quantity the fold-peek aggregates, with the
                             absolute delta (not a percentage) riding inside
                             it. It sits INSIDE the card, top right, and a
                             collapsed run labels it "Gesamt" (4263fed1:
                             *"Könnte man diese bitte in das Feld der Waffe
                             reinbringen oben rechts 'Gesamt'"*). A row that
                             stands for ONE hardpoint carries no such label —
                             there is nothing to sum. -->
                        @if (headlineFig(sec, row); as fig) {
                          <span class="fig" [class.total]="fig.total">
                            @if (fig.total) {
                              <span class="fig-l">{{ 'codex.module.total' | translate }}</span>
                            }
                            <span class="n">{{ fig.value }}</span>
                            <span class="u">{{ fig.unitKey | translate }}</span>
                            @if (fig.deltaText) {
                              <span class="dl" [class.up]="fig.delta! > 0" [class.down]="fig.delta! < 0">{{ fig.deltaText }}</span>
                            }
                          </span>
                        }
                      </span>
                      <span class="slot-port">{{ portLabel(row) }}</span>
                      @if (calm() && rowShare(row); as sh) {
                        <!-- ds-new: Anteilsbalken — the row's share of the category total -->
                        <span class="hx-share" data-testid="part-share">
                          <span>{{ (partShareOf() ? 'codex.holo.part.share' : 'codex.holo.part.shareOnly') | translate: { pct: sh.pct, total: partShareOf() } }}</span>
                          <span class="hx-share-b" aria-hidden="true"><i [style.width.%]="sh.pct"></i></span>
                        </span>
                      }
                      @if (secondaryStats(row); as rest) {
                        @if (rest.length) {
                          <!-- Per-item values. An AMOUNT on a collapsed run
                               says how many units it stands for ("3×
                               Alphaschaden 43,65") so it is never read as the
                               total; a value every unit shares (range, speed,
                               fire rate) reads once, unprefixed (#351). A
                               split block drops the prefix entirely. -->
                          <dl class="slot-stats">
                            @for (st of rest; track st.labelKey) {
                              <div class="stat" [scTooltip]="st.hintKey ? (st.hintKey | translate) : null">
                                <dt>
                                  @if (row.count > 1 && addsUp(st)) { <span class="mult">{{ row.count }}×</span> }
                                  {{ st.labelKey | translate }}
                                  @if (st.derived) {
                                    <span class="derived"
                                          [scTooltip]="'codex.equipped.derivedHint' | translate"
                                          scTooltipTier="label"
                                          [attr.aria-label]="'codex.equipped.derivedHint' | translate">*</span>
                                  }
                                  @if (st.hintKey) {
                                    <span class="derived hint" aria-hidden="true">ⓘ</span>
                                  }
                                </dt>
                                <dd [attr.data-full]="st.offline ? fullStat(st) : null">{{ fmtStat(st) }}</dd>
                              </div>
                            }
                          </dl>
                        } @else if (!row.slot.stats?.length && row.slot.statsMissing) {
                          <span class="slot-note">{{ 'codex.equipped.noStats' | translate }}</span>
                        }
                        @if (row.slot.statsNoteKey) {
                          <span class="slot-note">{{ row.slot.statsNoteKey | translate }}</span>
                        }
                      }
                    </button>
                  } @else if (row.slot.emptySwappable && sec.configurable) {
                    <!-- An unfitted bay we DO know the accepted item type for
                         (from the hardpoint itself or from an identical fitted
                         bay on the same hull) stays a real choice: the Nomad's
                         third shield slot is pickable even though it ships
                         empty (1add86a4). -->
                    <button type="button" class="slot-btn linked open-bay"
                            (click)="openSlot(row, sec.configurable)" (pointerdown)="warmSlot(row, sec.configurable)" (focus)="warmSlot(row, sec.configurable)"
                            [scTooltip]="portTitle(row)" scTooltipTier="label">
                      <span class="slot-head">
                        @if (emptyBadge(row); as b) { <span class="size-tag muted">{{ b }}</span> }
                        <span class="slot-ident">
                          <span class="slot-empty">{{ emptyLabel(row) | translate }}</span>
                          <span class="slot-meta">
                            @if (row.slot.roleKey) {
                              <span class="tag role">{{ row.slot.roleKey | translate }}</span>
                            }
                            <span class="tag pick">{{ 'codex.swap.pickHere' | translate }}</span>
                          </span>
                        </span>
                      </span>
                      <span class="slot-port">{{ portLabel(row) }}</span>
                    </button>
                  } @else {
                    <span class="slot-btn static" tabindex="0" [scTooltip]="portTitle(row)" scTooltipTier="label">
                      <span class="slot-head">
                        @if (emptyBadge(row); as b) { <span class="size-tag muted">{{ b }}</span> }
                        <span class="slot-ident">
                          <span class="slot-empty">{{ emptyLabel(row) | translate }}</span>
                          <span class="slot-meta">
                            @if (row.slot.roleKey) {
                              <span class="tag role">{{ row.slot.roleKey | translate }}</span>
                            }
                          </span>
                        </span>
                      </span>
                      <span class="slot-port">{{ portLabel(row) }}</span>
                    </span>
                  }

                  <!-- Draft write-path (PR B): a row edited away from stock
                       carries a chip naming its state, plus a revert action. -->
                  @if (row.slot.draftState; as ds) {
                    <!-- A row with an occupant names its state inside its own
                         card and carries its reset icon in the tool cell below,
                         so neither moves the row's tools (#345 follow-up); only
                         an emptied row keeps both out here. -->
                    @if (!row.slot.className) {
                      <span class="tag draft" [class.pending]="ds === 'pending'" [class.unresolved]="ds === 'unresolved'">
                        {{ ('codex.loadout.draftState.' + ds) | translate }}
                      </span>
                    }
                    @if (row.slot.draftPaths?.length && !row.slot.className) {
                      <button type="button" scAction tier="tertiary" class="slot-revert" (click)="revertRow(row)"
                              [attr.aria-label]="'codex.loadout.revert' | translate"
                              [scTooltip]="'codex.loadout.revert' | translate" scTooltipTier="label">
                        <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.35-5.65M4 4v4.5h4.5" /></svg>
                      </button>
                    }
                  }
                  <!-- The full stat sheet, on EVERY occupied row (feedback
                       dbdb2ffe: *"Die Positionen bei den andern Modulen auch
                       überprüfen und ob alles alles hat"*). A fixed row opens
                       the same sheet by clicking its card, but only the ⓘ says
                       so — a thruster is as worth reading as a gun. The swap
                       action stays on the rows that actually have a choice. -->
                  @if (row.slot.className) {
                    <!-- #345 follow-up (admin screenshot): the reset icon sits
                         at the top right of the favourite/hangar cell, just
                         left of the info button, laid OVER the cell rather
                         than beside it, so a swap never pushes the tools. -->
                    <span class="tools" [class.bare]="!row.slot.kind">
                      @if (row.slot.kind) {
                        <sc-item-path [kind]="row.slot.kind" [className]="row.slot.className" [name]="row.slot.name" />
                      }
                      @if (calm() && craftable().has(row.slot.className)) {
                        <button type="button" class="slot-craft" [class.set]="rowQuality(row) !== null"
                                (click)="craftRow(row)"
                                [attr.aria-label]="'codex.craft.open' | translate"
                                [scTooltip]="'codex.craft.open' | translate" scTooltipTier="label">
                          <span class="q-l">{{ 'codex.craft.chipLabel' | translate }}</span>
                          {{ rowQuality(row) ?? ('codex.craft.chipStock' | translate) }}
                        </button>
                      }
                      @if (row.slot.draftState && row.slot.draftPaths?.length) {
                        <button type="button" scAction tier="tertiary" class="slot-revert" (click)="revertRow(row)"
                                [attr.aria-label]="'codex.loadout.revert' | translate"
                                [scTooltip]="'codex.loadout.revert' | translate" scTooltipTier="label">
                          <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.35-5.65M4 4v4.5h4.5" /></svg>
                        </button>
                      }
                    </span>
                    @if (calm()) {
                      <button type="button" class="slot-swap" (click)="inspectRow(row)"
                              [attr.aria-label]="'codex.inspect.openStats' | translate"
                              [scTooltip]="'codex.inspect.openStats' | translate" scTooltipTier="label">ⓘ</button>
                    } @else {
                      <!-- #1311: stats and crafting share one overflow menu;
                           swap stays the one always-visible action. -->
                      <sc-row-menu class="slot-menu" [items]="rowMenu(row.slot.className, rowQuality(row))"
                                   [label]="'codex.row.actions' | translate"
                                   (picked)="onRowMenu($event, row, null)" />
                    }
                    @if (sec.configurable) {
                      <button type="button" class="slot-swap-action" (click)="openSlot(row, true)" (pointerdown)="warmSlot(row, true)" (focus)="warmSlot(row, true)"
                              [attr.aria-label]="'codex.swap.open' | translate"
                              [scTooltip]="'codex.swap.open' | translate" scTooltipTier="label">⇄</button>
                    }
                  }
                  </div>

                  <!-- What sits INSIDE the mount: the gun in the gimbal, the
                       missiles in the rack. Rendered even when the extract
                       resolves nothing, so the pilot sees the empty seat
                       instead of a mount that pretends to be the weapon.

                       A SUB-ENTRY, not a sibling (feedback dbdb2ffe: *"Der
                       Strich neben Gimbal muss unter drunter links neben die
                       waffe … wie ein Absatz der eingerückt ist"*): the list
                       drops under the mount and is indented behind the rail
                       that used to be a 14px dash beside it. -->
                  @if (row.slot.children?.length) {
                    <ul class="kids">
                      @for (kid of row.slot.children; track kid.port) {
                        <li class="kid" [class.empty]="!kid.className">
                          <div class="kid-line">
                          @if (kid.className) {
                            <button type="button" class="kid-btn linked"
                                    (click)="openChild(row, kid, sec.configurable)">
                              <span class="slot-top">
                                <span class="slot-head">
                                  @if (kidBadge(row, kid); as b) { <span class="size-tag">{{ b }}</span> }
                                  <span class="slot-ident">
                                    <span class="slot-item">{{ itemName(kid.name) }}</span>
                                    <span class="slot-meta">
                                      @if (kidMetaLine(kid); as m) { <span class="meta-txt">{{ m }}</span> }
                                      @for (ch of kid.damageChannels; track ch) {
                                        <span class="tag dmg">{{ ('codex.damage.' + ch) | translate }}</span>
                                      }
                                      @if (seeker(kid.className, kid.stats, kid.rawTypes); as sk) {
                                        <span class="tag seeker" [scTooltip]="sk.tipKey | translate">{{ sk.labelKey | translate }}</span>
                                      }
                                      @if (kid.grade) { <span class="tag">{{ kid.grade }}</span> }
                                    </span>
                                  </span>
                                </span>
                                <!-- The carried item's own group total — the
                                     alpha damage of the three guns in the three
                                     gimbals, or of every missile in both racks
                                     if all of them hit — which belongs to the
                                     GUN and not to the mount (feedback
                                     dbdb2ffe). Top right inside the gun's own
                                     card, labelled "Gesamt" (4263fed1); the
                                     same figure is spelled out inside the
                                     gun's own sheet behind the ⓘ. -->
                                @if (kidFig(row, kid); as fig) {
                                  <span class="fig" [class.total]="fig.total">
                                    @if (fig.total) {
                                      <span class="fig-l">{{ 'codex.module.total' | translate }}</span>
                                    }
                                    <span class="n">{{ fig.value }}</span>
                                    <span class="u">{{ fig.unitKey | translate }}</span>
                                  </span>
                                }
                              </span>
                              <span class="slot-port">{{ kid.port }}</span>
                              @if (visibleStats(kid.stats).length) {
                                <dl class="slot-stats">
                                  @for (st of visibleStats(kid.stats); track st.labelKey) {
                                    <div class="stat" [scTooltip]="st.hintKey ? (st.hintKey | translate) : null">
                                      <dt>
                                        @if (kidMult(row, kid) > 1 && addsUp(st)) { <span class="mult">{{ kidMult(row, kid) }}×</span> }
                                        {{ st.labelKey | translate }}
                                        @if (st.derived) {
                                          <span class="derived"
                                                [scTooltip]="'codex.equipped.derivedHint' | translate"
                                                scTooltipTier="label"
                                                [attr.aria-label]="'codex.equipped.derivedHint' | translate">*</span>
                                        }
                                        @if (st.hintKey) {
                                          <span class="derived hint" aria-hidden="true">ⓘ</span>
                                        }
                                      </dt>
                                      <dd [attr.data-full]="st.offline ? fullStat(st) : null">{{ fmtStat(st) }}</dd>
                                    </div>
                                  }
                                </dl>
                              } @else if (kid.statsMissing) {
                                <span class="slot-note">{{ 'codex.equipped.noStats' | translate }}</span>
                              }
                              @if (kid.statsNoteKey) {
                                <span class="slot-note">{{ kid.statsNoteKey | translate }}</span>
                              }
                            </button>
                            <!-- The gun's OWN stat sheet. It had none at all
                                 before (feedback dbdb2ffe: *"von den Waffen
                                 fehlt es komplett"*) — the mount's ⓘ describes
                                 the mount, which is not the thing that shoots. -->
                            <span class="tools" [class.bare]="!kid.kind">
                              @if (kid.kind) {
                                <sc-item-path [kind]="kid.kind" [className]="kid.className" [name]="kid.name" />
                              }
                              @if (calm() && kid.className && craftable().has(kid.className)) {
                                <button type="button" class="slot-craft" [class.set]="kidQuality(row, kid) !== null"
                                        (click)="craftKid(row, kid)"
                                        [attr.aria-label]="'codex.craft.open' | translate"
                                        [scTooltip]="'codex.craft.open' | translate" scTooltipTier="label">
                                  <span class="q-l">{{ 'codex.craft.chipLabel' | translate }}</span>
                                  {{ kidQuality(row, kid) ?? ('codex.craft.chipStock' | translate) }}
                                </button>
                              }
                              <!-- #345: a swapped sub-slot (the gun in a gimbal) resets on its own, too. -->
                              @if (kid.draftState && kid.draftPaths?.length) {
                                <button type="button" scAction tier="tertiary" class="slot-revert kid-revert" (click)="revertChild(kid)"
                                        [attr.aria-label]="'codex.loadout.revert' | translate"
                                        [scTooltip]="'codex.loadout.revert' | translate" scTooltipTier="label">
                                  <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.35-5.65M4 4v4.5h4.5" /></svg>
                                </button>
                              }
                            </span>
                            @if (calm()) {
                              <button type="button" class="slot-swap kid-swap" (click)="inspectChild(row, kid)"
                                      [attr.aria-label]="'codex.inspect.openStats' | translate"
                                      [scTooltip]="'codex.inspect.openStats' | translate" scTooltipTier="label">ⓘ</button>
                            } @else {
                              <sc-row-menu class="slot-menu" [items]="rowMenu(kid.className, kidQuality(row, kid))"
                                           [label]="'codex.row.actions' | translate"
                                           (picked)="onRowMenu($event, row, kid)" />
                            }
                            <!-- #1311: the gun in a mount swaps on its own, with
                                 the picker filtered to what fits the mount —
                                 unless the game locks its port (#450). -->
                            @if (sec.configurable && kid.swappable !== false) {
                              <button type="button" class="slot-swap-action kid-swap-action"
                                      (click)="openChild(row, kid, true)" (pointerdown)="warmChild(row, kid)" (focus)="warmChild(row, kid)"
                                      [attr.aria-label]="'codex.swap.open' | translate"
                                      [scTooltip]="'codex.swap.open' | translate" scTooltipTier="label">⇄</button>
                            }
                          } @else if (kid.rawTypes.length > 0 && sec.configurable && kid.swappable !== false) {
                            <!-- An unfitted sub-slot we know the accepted engine
                                 type(s) for is still a real choice (Falle 3). -->
                            <button type="button" class="kid-btn linked open-bay"
                                    (click)="openChild(row, kid, sec.configurable)">
                              <span class="slot-head">
                                @if (kidBadge(row, kid); as b) { <span class="size-tag muted">{{ b }}</span> }
                                <span class="slot-ident">
                                  <span class="kid-empty">—</span>
                                  <span class="slot-meta">
                                    @if (kid.typeLabel && !calm()) { <span class="meta-txt">{{ kid.typeLabel }}</span> }
                                    <span class="tag pick">{{ 'codex.swap.pickHere' | translate }}</span>
                                  </span>
                                </span>
                              </span>
                              <span class="slot-port">{{ kid.port }}</span>
                            </button>
                          } @else {
                            <span class="kid-btn static">
                              <span class="slot-head">
                                @if (kidBadge(row, kid); as b) { <span class="size-tag muted">{{ b }}</span> }
                                <span class="slot-ident">
                                  <span class="kid-empty">—</span>
                                  <span class="slot-meta">
                                    @if (kid.typeLabel && !calm()) { <span class="meta-txt">{{ kid.typeLabel }}</span> }
                                  </span>
                                </span>
                              </span>
                              <span class="slot-port">{{ kid.port }}</span>
                            </span>
                          }
                          </div>
                        </li>
                      }
                    </ul>
                  }
                </div>
              </li>
            }
          </ul>
    </ng-template>
  `,
  styles: [`
    :host { display: block;
      /* The concept stacks the slot row ON the module card: card = --m-panel
         (#0b1a26), row = --m-panel-2 (#0e2130), i.e. the row is LIGHTER
         (concept/part-02.html:140 vs :204). The app had it inverted (bg-0 row
         on a bg-1 card). --sc-bg-2 is not usable here: it resolves to #103246
         against the card's #123246, so it carries no elevation at all. The mix
         reproduces the concept's exact step (~1.08:1 luminance ratio, the mock
         draws 1.075:1) without overshooting into --sc-bg-3, which would push
         the muted --sc-fg-2 body text under the AA 4.5:1 floor. */
      --sc-slot-ground: color-mix(in srgb, var(--sc-bg-3) 30%, var(--sc-bg-1));
    }
    .layout { display: flex; flex-direction: column; gap: 14px; }

    /* A block box is built like the Offensive / Defensive cards beside it in
       the Analyse column (their app-wide .sc-card): the same 8px corner (#408:
       the boxes had 4px while the cards beside them drew 8px — the
       page-scoped 4px rule in codex-detail never reaches into the panel
       components — so every box now takes the rounder 8px of the cards), the same even 1px border all round and the same bg-2 to bg-1
       card surface (#346). The 2px accent bar a configurable block used to
       carry on its top edge squared off the top corners, so the boxes read as
       a different build from the cards next to them; the airframe still steps
       back through .fixed below. Concept section 0 keeps the hot accent and
       mock literals off this page. */
    .mod-sec { border-radius: 8px; background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1));
      border: 1px solid var(--sc-border); padding: 10px 12px; }
    /* Area colours (feedback #330, concept 2026-11-10-bereichs-symbole-umrandung):
       every block carries its Holotable area — Offensive, Verteidigung,
       Bewegung, Signatur & Kühlung — as a 2px line on top at --sc-area-line
       strength and in its heading. The line is an inset shadow, so it follows
       the 8px corners instead of squaring them off. "Antrieb & Systeme" stays
       neutral outside; its sub-blocks carry their own area. */
    .mod-sec, .mod-sub { --p: var(--sc-accent); --pb: color-mix(in srgb, var(--p) var(--sc-area-line), transparent);
      box-shadow: inset 0 2px 0 var(--pb); }
    [data-sec="weapons"], [data-sec="remoteTurrets"], [data-sec="mannedTurrets"], [data-sec="missiles"], [data-sec="pod"] { --p: var(--sc-area-offensive); }
    [data-sec="shields"], [data-sec="countermeasures"], [data-sec="structure"] { --p: var(--sc-area-defensive); }
    [data-sec="powerPlants"], [data-sec="quantum"] { --p: var(--sc-area-movement); }
    [data-sec="coolers"], [data-sec="radar"], [data-sec="lifeSupport"] { --p: var(--sc-area-signature); }
    .mod-sec.merged { --pb: var(--sc-border); }
    .mod-sec.merged > .sec-head { color: var(--sc-fg-1); }
    .mod-sec.fixed { --pb: color-mix(in srgb, var(--p) 30%, transparent); }
    /* "Antrieb & Systeme": the merged block and its nested sections. */
    .sub-stack { display: flex; flex-direction: column; gap: 8px; }
    .mod-sub { border-radius: 8px; background: var(--sc-bg-2); border: 1px solid var(--sc-border);
      padding: 8px 10px; }
    .mod-sub > .sub-head { margin: 0; }
    .mod-sub[open] > .sub-head { margin-bottom: 8px; }
    /* Nothing here can be configured, so the block steps back visually. */
    .mod-sec.fixed { background: transparent; opacity: 0.78; }
    .mod-sec.fixed:hover { opacity: 1; }

    /* The label plus its two toggles are wider than a phone: without wrapping,
       this row's min-content became the floor for the whole detail page and
       pushed it into horizontal scroll (feedback 2c7ed0d0). Wrapping keeps the
       heading a heading on desktop and lets the toggles drop to their own line
       on a narrow screen.
       The block heading is the concept's .m-h2 (concept/part-02.html:141):
       10.5px, .14em, uppercase, 600, in the ACCENT — not a muted --sc-fg-1
       label. The px value is the mock's rem rendered at ITS 13px root; the
       max() keeps the coarse-pointer readability floor from styles.scss. */
    .sec-head { margin: 0 0 8px; font-size: max(10.5px, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.14em;
      font-weight: 600; color: var(--p, var(--sc-accent)); display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0;
      cursor: pointer; list-style: none; }
    .sec-head::-webkit-details-marker { display: none; }
    /* An OPEN block draws a hairline under its heading (part-01.html:675) —
       full-bleed, so it reads as the card's own divider, which is why the
       negative inline margin matches each card's padding. */
    .mod-sec[open] > .sec-head { margin-inline: -12px; padding: 0 12px 8px;
      border-bottom: 1px solid var(--sc-border); }
    .mod-sub[open] > .sub-head { margin-inline: -10px; padding: 0 10px 8px;
      border-bottom: 1px solid var(--sc-border); }
    .sec-glyph { font-size: max(14px, var(--sc-fs-floor)); }
    /* The heading's 600 belongs to the heading TEXT; the mock keeps every
       child of .m-h2 at the body weight (part-02.html:142-144). */
    .caret { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; font-weight: 400;
      color: var(--sc-accent); font-size: max(10px, var(--sc-fs-floor)); text-transform: none; letter-spacing: 0.06em; }
    .caret.open { color: var(--sc-fg-2); }
    .sec-head:hover .caret { text-decoration: underline; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
    /* Folded preview — chips + aggregate + lock hint, INSIDE the summary
       (MASTER §6): what's installed, at a glance, no controls while folded. */
    .fold-preview { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 4.5px 12px; align-items: baseline;
      margin-top: 4px; text-transform: none; letter-spacing: 0; font-weight: 400;
      font-size: max(11.5px, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    /* .fold-peek .pk (part-01.html:682) is a bare value+label run, NOT a chip.
       The 999px pill with its border and fill is what made the folded block
       read as a row of tags instead of a readout, so it goes entirely. */
    .fp-chip { display: inline-flex; align-items: baseline; gap: 4px;
      font-size: inherit; padding: 0; border: 0; border-radius: 0; background: none;
      color: var(--sc-fg-1); font-variant-numeric: tabular-nums; }
    .fp-chip.fp-agg { color: var(--sc-accent); }
    .fp-role { color: var(--sc-fg-2); margin-left: 3px; }
    /* part-01.html:684 — accent-dim, 10.5px. --m-cy-dim sits ~5:1 on the mock's
       card; mixing the accent toward --sc-fg-2 lands the same "dimmed accent"
       role here at 5.9:1 rather than borrowing a literal hex. */
    .fp-lock { font-size: max(10.5px, var(--sc-fs-floor)); margin-left: auto;
      color: color-mix(in srgb, var(--sc-accent) 70%, var(--sc-fg-2)); }
    /* Passive shield generator (MASTER §6/B-C19): desaturated + darker until
       hovered; still swappable — this is not a disabled row. */
    .slot.inactive .slot-btn { filter: grayscale(0.65) brightness(0.82); }
    .slot.inactive:hover .slot-btn, .slot.inactive .slot-btn:focus-within { filter: none; }
    .sec-ct { font-size: max(0.62rem, var(--sc-fs-floor)); padding: 0 6px; border-radius: 8px; font-weight: 400;
      letter-spacing: 0.04em;
      background: color-mix(in srgb, var(--sc-fg-2) 18%, transparent); color: var(--sc-fg-2); }
    .sec-tag { font-size: max(0.56rem, var(--sc-fs-floor)); letter-spacing: 0.06em; color: var(--sc-fg-2);
      font-weight: 400; border: 1px solid var(--sc-border); border-radius: 2px; padding: 0 5px; }
    /* "Einzeln / zusammen" (classic) and the Holotable's "Detail" switch. Quiet
       by default — the block heading must stay a heading — but a real 32px-tall target. */
    .sec-btn { margin-left: auto; display: inline-flex; align-items: center; gap: 5px;
      min-height: 32px; padding: 2px 8px; border-radius: 6px; cursor: pointer;
      background: transparent; border: 1px solid var(--sc-border); color: var(--sc-fg-2);
      font: inherit; font-size: max(0.6rem, var(--sc-fs-floor)); font-weight: 400; letter-spacing: 0.05em;
      text-transform: uppercase; }
    .sec-btn + .sec-btn { margin-left: 0; }
    @media (pointer: coarse) { .sec-btn { min-height: var(--sc-tap-min); } }
    .sec-btn:hover { color: var(--sc-accent); border-color: var(--sc-accent); }
    .sec-btn .chev { display: inline-block; font-size: 0.85rem; line-height: 1;
      transition: transform 140ms ease; }
    .sec-btn .chev.open { transform: rotate(90deg); }
    @media (prefers-reduced-motion: reduce) { .sec-btn .chev { transition: none; } }
    /* Data-gap / mechanic note: readable, but never loud enough to read as an
       app error — nothing is broken, the extract just stops here. */
    .sec-info { display: inline-grid; place-items: center; flex: none; width: 16px; height: 16px; padding: 0;
      border-radius: 50%; cursor: pointer; background: transparent; color: var(--sc-fg-2);
      border: 1px solid color-mix(in srgb, var(--sc-fg-2) 55%, transparent);
      font-family: var(--sc-font-display); font-size: max(0.58rem, var(--sc-fs-floor)); font-weight: 600;
      line-height: 1; letter-spacing: 0; text-transform: none; }
    .sec-info:hover, .sec-info:focus-visible { color: var(--sc-accent); border-color: var(--sc-accent); }
    .sec-info:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    @media (pointer: coarse) { .sec-info { width: max(24px, 1.5rem); height: max(24px, 1.5rem); } }

    .sec-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .sec-rows.dense { display: grid; gap: 6px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }

    /* The mount, then — INDENTED UNDER IT — what it carries.
       This used to be one wrapping flex row (mount | 14px dash | gun | tools),
       which put the dash to the right of the mount and pushed the mount's own
       ⓘ/⇄ down beside the gun as soon as the column was narrower than the four
       of them (feedback dbdb2ffe). A mount and the gun inside it are not
       siblings: the mount owns its line, the gun is a paragraph below it. */
    .duo { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    /* mount | figure | draft chip | tools — one line, never broken up. */
    .main { display: flex; align-items: stretch; gap: 6px; flex-wrap: wrap; min-width: 0; }
    .main > .slot-btn { flex: 1 1 240px; min-width: 0; }
    /* The connector the concept drew as a dash beside the mount, turned into
       the rail of the indented block it actually belongs to. */
    .kids { list-style: none; margin: 0 0 0 10px; padding: 0 0 0 12px; min-width: 0;
      display: flex; flex-direction: column; gap: 4px;
      border-left: 2px solid color-mix(in srgb, var(--sc-accent) 45%, transparent); }
    /* The carried item renders a full row of its own (stat run + headline
       figure + its own stat sheet), laid out exactly like a slot. */
    .kid { min-width: 0; position: relative; }
    /* The elbow off the rail — the "Strich" now sits to the LEFT of the gun. */
    .kid::before { content: ''; position: absolute; left: -12px; top: 18px; width: 8px; height: 2px;
      background: color-mix(in srgb, var(--sc-accent) 45%, transparent); }
    .kid-line { display: flex; align-items: stretch; gap: 6px; flex-wrap: wrap; min-width: 0; }
    .kid-line > .kid-btn { flex: 1 1 200px; min-width: 0; }

    .slot-swap, .slot-swap-action { flex: 0 0 auto; padding: 0 9px; border-radius: 6px; background: var(--sc-bg-0);
      border: 1px solid var(--sc-border); color: var(--sc-fg-2); font-size: 0.9rem; cursor: pointer; }
    .slot-swap:hover, .slot-swap-action:hover { color: var(--sc-accent); border-color: var(--sc-accent); }
    /* #1311: the overflow trigger stands where the ⓘ stood, swap beside it. */
    .slot-menu { flex: 0 0 auto; align-self: center; }
    /* Phones: the gun's card takes the full width and its tools wrap under it
       in one row, like the mount's, instead of squeezing the card (#1311). */
    @media (max-width: 560px) {
      :host(:not(.calm)) .kid-line > .kid-btn { flex-basis: 100%; }
    }
    @media (pointer: coarse) {
      :host(:not(.calm)) .slot-swap-action { min-width: max(44px, var(--sc-tap-min)); min-height: max(44px, var(--sc-tap-min)); }
    }

    /* The row's ONE headline figure (MASTER §6) — number, unit, absolute
       delta chip. It used to sit OUTSIDE the card between the identity block
       and the ⓘ/⇄ tools; since 4263fed1 it is the card's own top-right
       corner (*"in das Feld der Waffe reinbringen oben rechts"*), so the
       number reads as part of the thing it describes, not as a column
       beside it. The mock stacks it (part-02.html:210-215): number, unit
       UNDER it as a block micro-label, delta as a tinted chip — not one
       baseline row. A collapsed run adds the "Gesamt" micro-label ABOVE. */
    .slot-top { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
    .slot-top > .slot-head { flex: 1 1 auto; }
    .fig { flex: 0 0 auto; margin-left: auto; padding-left: 4px; text-align: right;
      display: flex; flex-direction: column; align-items: flex-end; }
    .fig .fig-l { font-size: max(8.5px, var(--sc-fs-floor)); letter-spacing: 0.12em;
      text-transform: uppercase; color: var(--sc-accent); }
    .fig .n { font-size: max(16px, var(--sc-fs-floor)); line-height: 1.15; color: var(--sc-fg-0);
      font-variant-numeric: tabular-nums; white-space: nowrap; }
    .fig .u { display: block; font-size: max(8.5px, var(--sc-fs-floor)); letter-spacing: 0.12em;
      text-transform: uppercase; color: var(--sc-fg-2); text-align: right; }
    .fig .dl { display: inline-block; margin-top: 2px; font-size: max(10px, var(--sc-fs-floor));
      padding: 0 3.5px; border-radius: 2px; }
    .fig .dl.up { color: var(--sc-success, #4caf50);
      background: color-mix(in srgb, var(--sc-success, #4caf50) 12%, transparent); }
    .fig .dl.down { color: var(--sc-warning);
      background: color-mix(in srgb, var(--sc-warning) 12%, transparent); }

    /* Draft write-path: a row edited away from stock. */
    .tag.draft { align-self: center; text-transform: none; letter-spacing: 0; color: var(--sc-accent-gold, #c8a84b);
      border-color: color-mix(in srgb, var(--sc-accent-gold, #c8a84b) 45%, transparent);
      background: color-mix(in srgb, var(--sc-accent-gold, #c8a84b) 10%, transparent); }
    .tag.draft.pending { color: var(--sc-fg-2); border-color: var(--sc-border); background: transparent; }
    .tag.draft.unresolved { color: var(--sc-danger, #ff5252);
      border-color: color-mix(in srgb, var(--sc-danger, #ff5252) 45%, transparent);
      background: color-mix(in srgb, var(--sc-danger, #ff5252) 10%, transparent); }
    /* #345: scAction tertiary. An emptied row keeps it in the flow beside its
       draft chip; every occupied row carries it in the .tools cell. */
    .slot-revert { flex: 0 0 auto; align-self: center; width: 26px; height: 26px; }
    @media (pointer: coarse) { .slot-revert { width: 48px; height: 48px; } }
    /* The favourite/hangar cell. The reset icon is laid over its top right
       corner (the spot the admin marked, left of the info button) instead of
       taking a column of its own, so a swap and its reset never move the
       info/swap tools or the card's width. The rail's nodes are round and
       centred, so that corner is free. */
    .tools { flex: 0 0 auto; position: relative; display: inline-flex; align-items: center; }
    .tools:empty { display: none; }
    .tools > .slot-revert { position: absolute; top: 0; right: 0; z-index: 1;
      width: 22px; height: 22px; background: var(--sc-bg-0); }
    .tools > .slot-revert .sc-action-icon { width: 14px; height: 14px; }
    /* No rail to sit on (an item without a wish/hangar path): plain flow. */
    .tools.bare > .slot-revert { position: static; width: 26px; height: 26px; }
    /* Touch: a 48px target cannot hide in a corner; it stacks above the rail,
       so the row may grow in height but never shifts sideways. */
    @media (pointer: coarse) {
      .tools { flex-direction: column; justify-content: center; align-items: flex-end; gap: 2px; }
      .tools > .slot-revert, .tools.bare > .slot-revert { position: static; width: 48px; height: 48px; }
    }

    /* .m-slot (part-02.html:204), RAISED off the card — the row sits ON the
       module, so it is the lighter of the two surfaces. Its corner is the
       block's own 4px (#346), so row and box are rounded alike. */
    .slot-btn, .kid-btn { display: flex; flex-direction: column; gap: 3px; padding: 7px 8px;
      border-radius: 4px; background: var(--sc-slot-ground); border: 1px solid var(--sc-border);
      text-decoration: none; text-align: left; width: 100%; font: inherit; color: inherit; }
    button.slot-btn, button.kid-btn { cursor: pointer; }
    button.slot-btn:hover, button.kid-btn:hover { border-color: var(--sc-accent);
      background: color-mix(in srgb, var(--sc-accent) 8%, var(--sc-slot-ground)); }
    .slot.empty > .duo > .main > .slot-btn { background: transparent; border-style: dashed; }
    .slot.empty > .duo > .main > button.slot-btn.open-bay:hover { border-color: var(--sc-accent);
      background: color-mix(in srgb, var(--sc-accent) 8%, transparent); }
    .kid.empty .kid-btn { background: transparent; border-style: dashed; }
    /* A row whose position on the hull is known gets a locator rail; when the
       hull map highlights it, the rail lights up. */
    .slot.located .slot-btn { border-left: 2px solid color-mix(in srgb, var(--sc-accent) 30%, transparent); }
    .slot.located.on .slot-btn { border-left-color: var(--sc-accent);
      background: color-mix(in srgb, var(--sc-accent) 10%, var(--sc-slot-ground)); }

    /* Size badge | name + meta — the two things that identify the occupant. */
    .slot-head { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
    .slot-ident { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    /* .sz (part-02.html:216) is NEUTRAL — a 1px outline at 2px radius in the
       body colour. The accent-filled pill this used to be gave every row a
       coloured badge the mock never draws; the accent belongs to the item
       name beside it. */
    .size-tag { flex: 0 0 auto; font-size: max(10px, var(--sc-fs-floor)); font-weight: 400; line-height: 1.4;
      padding: 0 3.5px; border-radius: 2px; white-space: nowrap;
      font-variant-numeric: tabular-nums; color: var(--sc-fg-1);
      background: transparent;
      border: 1px solid var(--sc-border); }
    .size-tag.muted { color: var(--sc-fg-2); background: transparent; border-color: var(--sc-border); }

    .slot-item { font-size: 0.84rem; line-height: 1.25; color: var(--sc-accent);
      overflow-wrap: anywhere; }
    .slot-btn.static .slot-item { color: var(--sc-fg-1); }
    .slot-meta { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; min-width: 0; }
    .slot-meta:empty { display: none; }
    .meta-txt { font-size: max(0.64rem, var(--sc-fs-floor)); color: var(--sc-fg-2); overflow-wrap: anywhere; }
    .tag { font-size: max(0.58rem, var(--sc-fs-floor)); letter-spacing: 0.04em; text-transform: uppercase;
      padding: 0 5px; border-radius: 3px; background: var(--sc-bg-2); color: var(--sc-fg-2);
      border: 1px solid var(--sc-border); white-space: nowrap; }
    .tag.accent { text-transform: none; letter-spacing: 0; color: var(--sc-accent);
      border-color: color-mix(in srgb, var(--sc-accent) 45%, transparent); }
    /* "Generator" vs "Control module" — the one word that keeps a shield bank
       from reading as four interchangeable shields. */
    .tag.role { text-transform: none; letter-spacing: 0; color: var(--sc-fg-1); }
    .tag.pick { text-transform: none; letter-spacing: 0; color: var(--sc-accent);
      border-color: color-mix(in srgb, var(--sc-accent) 45%, transparent); }
    /* Damage channel. The hot accent is reserved for elevated access and is
       banned on this page (concept section 0), so the tag reads in the warn
       tone instead of a second, meaningless red. */
    .tag.dmg { color: var(--sc-warn);
      border-color: color-mix(in srgb, var(--sc-warn) 45%, transparent);
      background: color-mix(in srgb, var(--sc-warn) 10%, transparent); }
    /* What a missile homes in on (IR / EM / cross section) — the one word that
       decides which countermeasure beats it (feedback #331). */
    .tag.seeker { color: var(--sc-accent);
      border-color: color-mix(in srgb, var(--sc-accent) 45%, transparent); }
    /* The concept's "tuned" edge (section 6): a slot that no longer holds its
       factory part wears a gold rail. The hover state it also asks for is
       already there on the card itself (button.slot-btn:hover above) and stays
       at the app's stronger accent - polish follows the app (section 14). */
    .slot:has(.tag.draft) { border-inline-start: 2px solid var(--sc-warn); border-radius: 4px; }

    /* Port name is context, not headline — it sits last and quiet. The mock's
       .l3 is plain --m-mut with no extra opacity (part-02.html:209); dropping
       the 0.85 keeps this line at AA on the now-lighter row ground, where it
       would otherwise fall to ~3.7:1. */
    .slot-port { font-size: max(0.63rem, var(--sc-fs-floor)); color: var(--sc-fg-2); overflow-wrap: anywhere; }
    .slot-empty { font-size: max(0.74rem, var(--sc-fs-floor)); color: var(--sc-fg-2); font-style: italic; }
    .kid-empty { font-size: 0.84rem; color: var(--sc-fg-2); }

    .slot-craft { font: inherit; font-size: max(0.66rem, var(--sc-fs-floor)); line-height: 1; padding: 3px 7px; border-radius: 999px;
      cursor: pointer; background: transparent; color: var(--sc-fg-2); border: 1px solid var(--sc-border); white-space: nowrap;
      font-variant-numeric: tabular-nums; }
    .slot-craft .q-l { opacity: 0.75; margin-right: 2px; }
    .slot-craft.set { color: var(--sc-warning); border-color: var(--sc-warning); }
    .slot-craft:hover { color: var(--sc-accent); border-color: var(--sc-accent); }
    .slot-craft:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .slot-stats { margin: 5px 0 0; padding: 5px 0 0; display: flex; flex-wrap: wrap;
      gap: 2px 14px;
      border-top: 1px solid color-mix(in srgb, var(--sc-border) 70%, transparent); }
    .slot-stats .stat { display: flex; align-items: baseline; gap: 5px; min-width: 0; }
    .slot-stats dt { font-size: max(0.63rem, var(--sc-fs-floor)); color: var(--sc-fg-2); overflow-wrap: anywhere; }
    /* "3× Alphaschaden" — how many units the per-item value stands for while
       the run is collapsed. Reads in the body colour so it is not mistaken
       for part of the (muted) label. */
    .slot-stats .mult { color: var(--sc-fg-1); font-variant-numeric: tabular-nums; }
    .slot-stats dd { margin: 0; font-size: max(0.7rem, var(--sc-fs-floor)); color: var(--sc-fg-1); white-space: nowrap;
      font-variant-numeric: tabular-nums; }
    .slot-stats dd[data-full] { display: inline-grid; }
    .slot-stats dd[data-full]::after { content: attr(data-full); height: 0; overflow: hidden; visibility: hidden; }
    .slot-stats .derived { color: var(--sc-fg-2); cursor: help; }
    .slot-stats .derived.hint { font-size: 0.85em; margin-left: 2px; }
    .slot-note { margin-top: 4px; font-size: max(0.63rem, var(--sc-fs-floor)); color: var(--sc-fg-2); font-style: italic; }

    /* The indent is the whole point of the block, so it survives a phone —
       only its width gives way (the rail and the elbow must hold in BOTH
       branches). */
    @media (max-width: 720px) {
      .kids { margin-left: 4px; padding-left: 10px; }
      .kid::before { left: -10px; }
    }

    /* ── Holotable "calm" variant (concept round 5, hv5-s3): keine Boxen, keine
       Rahmen — Gruppenlinien, gedämpfte Namen, Werte im Mono ohne Glow. Only
       the hovered/located row lights up. Every control stays (caret,
       ⓘ, ⇄, revert); the per-row stats fold behind the group's "Detail ▾". ── */
    :host(.calm) .layout { gap: 8px; }
    :host(.calm) .mod-sec, :host(.calm) .mod-sub { background: transparent; border: 0; border-radius: 0; padding: 0 0 6px; box-shadow: none; }
    :host(.calm) .mod-sec.fixed { opacity: 1; }
    :host(.calm) .sub-stack { gap: 4px; }
    :host(.calm) .sec-head { margin: 0 0 4px; padding: 6px 0; font-family: var(--sc-font-display); font-weight: 400;
      font-size: max(9px, var(--sc-fs-floor)); letter-spacing: 0.16em; color: var(--sc-fg-1); gap: 10px; }
    :host(.calm) .sec-head::after { content: ''; order: 1; flex: 1 1 24px; height: 1px; background: var(--sc-border); }
    /* The Holotable column already names the area; each part keeps its symbol in the area colour (#330). */
    :host(.calm) .sec-head > .sec-glyph { color: var(--p); font-size: max(13px, var(--sc-fs-floor)); }
    :host(.calm) .sec-head > .sec-ct, :host(.calm) .sec-head > .sec-info, :host(.calm) .sec-head > .sec-tag, :host(.calm) .sec-head > .sec-btn, :host(.calm) .sec-head > .caret { order: 2; }
    :host(.calm) .sec-head > .fold-preview { order: 3; font-family: var(--sc-font-body); letter-spacing: 0; }
    /* The caret beside the heading already says "aufklappen". */
    :host(.calm) .fp-lock { display: none; }
    :host(.calm) .mod-sec[open] > .sec-head, :host(.calm) .mod-sub[open] > .sub-head { margin-inline: 0; padding: 6px 0; border-bottom: 0; }
    :host(.calm) .sec-ct { background: transparent; color: var(--sc-fg-2); font-family: var(--font-monospace, monospace); letter-spacing: 0; padding: 0; }
    :host(.calm) .sec-btn { min-height: max(26px, var(--sc-tap-min)); padding: 1px 7px; border-radius: 2px; font-family: var(--sc-font-display); letter-spacing: 0.1em; }
    :host(.calm) .detail-btn { margin-left: 0; color: var(--sc-accent); border-color: color-mix(in srgb, var(--sc-accent) 35%, transparent); }
    :host(.calm) .caret { margin-left: 0; font-family: var(--sc-font-body); }
    :host(.calm) .sec-rows, :host(.calm) .sec-rows.dense { display: flex; flex-direction: column; gap: 0; }
    :host(.calm) .slot { border-bottom: 1px solid color-mix(in srgb, var(--sc-border) 60%, transparent); }
    :host(.calm) .slot:last-child { border-bottom: 0; }
    :host(.calm) .slot-btn, :host(.calm) .kid-btn { background: transparent; border: 0; border-radius: 0; padding: 7px 8px; }
    :host(.calm) .slot.empty > .duo > .main > .slot-btn, :host(.calm) .kid.empty .kid-btn { border: 0; }
    :host(.calm) button.slot-btn:hover, :host(.calm) button.kid-btn:hover { background: color-mix(in srgb, var(--sc-accent) 6%, transparent); border: 0; }
    :host(.calm) .slot.located .slot-btn { border-left: 2px solid transparent; }
    :host(.calm) .slot.located.on .slot-btn { border-left-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 8%, transparent); }
    /* U1: the column is a size container; below ~300px the headline figure drops under the name instead of
       squeezing it (names never break mid-word). P2: the rows of a far block are built on viewport (@defer). */
    :host(.calm) { container-type: inline-size; container-name: hxcol; }
    :host(.calm) .slot-item { overflow-wrap: break-word; hyphens: none; word-break: normal; }
    @container hxcol (max-width: 300px) {
      :host(.calm) .slot-top { flex-wrap: wrap; row-gap: 4px; }
      :host(.calm) .slot-top > .slot-head { flex: 1 1 100%; }
      :host(.calm) .fig { flex: 1 1 100%; margin-left: 0; padding-left: 0; text-align: left; flex-direction: row; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; }
      :host(.calm) .fig .u { text-align: left; display: inline; }
    }
    :host(.calm) .slot-item { color: var(--sc-fg-0); font-weight: 500; }
    :host(.calm) .slot.on .slot-item { color: var(--sc-accent); }
    :host(.calm) .fig .n { font-family: var(--font-monospace, monospace); font-size: 14px; color: var(--sc-accent); }
    :host(.calm) .fig .u, :host(.calm) .fig .fig-l { font-family: var(--sc-font-display); font-size: max(13px, var(--sc-fs-floor)); }
    :host(.calm) .size-tag { font-family: var(--font-monospace, monospace); color: var(--sc-fg-2); }
    :host(.calm) .slot-swap, :host(.calm) .slot-swap-action, :host(.calm) .slot-revert { background: transparent; border-color: transparent; opacity: 0.55; }
    :host(.calm) .slot:hover .slot-swap, :host(.calm) .slot:hover .slot-swap-action, :host(.calm) .slot:hover .slot-revert,
    :host(.calm) .slot:focus-within .slot-swap, :host(.calm) .slot:focus-within .slot-swap-action { opacity: 1; border-color: var(--sc-border); }
    :host(.calm) .slot:has(.tag.draft) { border-inline-start: 2px solid var(--sc-warn); }
    /* ds-new: Holotisch-Bauteilkarte — status dot, grade scale and share bar (concept holotisch-kategorien r3) */
    :host(.calm) .hx-state { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--sc-fg-1); }
    :host(.calm) .hx-state i { inline-size: 8px; block-size: 8px; border-radius: 50%; background: var(--sc-success); box-shadow: 0 0 4px color-mix(in srgb, var(--sc-success) 60%, transparent); }
    :host(.calm) .hx-maker { color: var(--sc-fg-1); font-size: 13px; }
    :host(.calm) .hx-grade { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
    :host(.calm) .hx-grade b { font-weight: 600; color: var(--sc-fg-0); }
    :host(.calm) .hx-gbar { display: inline-flex; gap: 2px; }
    :host(.calm) .hx-gbar i { inline-size: 10px; block-size: 6px; border-radius: 2px; background: color-mix(in srgb, var(--sc-fg-2) 26%, transparent); }
    :host(.calm) .hx-gbar i.on { background: var(--sc-fg-1); }
    :host(.calm) .hx-share { display: grid; grid-template-columns: auto minmax(32px, 1fr); gap: 8px; align-items: center; margin-top: 6px; font-size: 13px; color: var(--sc-fg-1); }
    :host(.calm) .hx-share > span:first-child { white-space: nowrap; }
    :host(.calm) .hx-share-b { position: relative; block-size: 4px; border-radius: 2px; background: color-mix(in srgb, var(--sc-fg-2) 22%, transparent); }
    :host(.calm) .hx-share-b i { position: absolute; inset: 0 auto 0 0; border-radius: 2px; background: var(--p, var(--sc-accent)); }
    :host(.calm) .sec-rows.no-detail .slot-stats { display: none; }
    :host(.calm) .slot-stats { border-top: 0; padding-top: 2px; gap: 2px 18px; }
    :host(.calm) .slot-stats dd { font-family: var(--font-monospace, monospace); color: var(--sc-fg-0); }
    :host(.calm) .kids { border-left-color: color-mix(in srgb, var(--sc-accent) 30%, transparent); }
    /* U7: every text in the Holotisch columns reads at 13px or more (the classic page keeps its denser 9-11.5px scale). */
    :host(.calm) .sec-head { font-size: max(13px, var(--sc-fs-floor)); letter-spacing: 0.1em; }
    :host(.calm) .sec-ct, :host(.calm) .sec-tag, :host(.calm) .sec-btn, :host(.calm) .sec-info, :host(.calm) .caret,
    :host(.calm) .size-tag, :host(.calm) .tag, :host(.calm) .meta-txt, :host(.calm) .slot-port, :host(.calm) .slot-note,
    :host(.calm) .slot-stats dt, :host(.calm) .slot-stats dd, :host(.calm) .slot-craft, :host(.calm) .fp-chip,
    :host(.calm) .fp-lock, :host(.calm) .fold-preview, :host(.calm) .fig .dl, :host(.calm) .mult, :host(.calm) .derived,
    :host(.calm) .slot-stats .derived.hint {
      font-size: max(13px, var(--sc-fs-floor)); }
  `],
})
export class CodexHardpointLayoutComponent {
  /** Loadout slots grouped into ship-module sections (display order applied here). */
  readonly sections = input.required<LayoutSection[]>();
  /** Holotable "calm" variant — see the `:host(.calm)` rules. The per-row
   * stats hide behind a per-group "Detail ▾" (concept round 5: per box, not
   * a global density switch); everything else keeps working as in classic. */
  readonly calm = input(false);
  /**
   * Show the classic view's extra card rows (fire cycle, full charge, values
   * at full pips). The Holotable leaves them off: its design is untouched,
   * only the numbers it already shows follow the shared model.
   */
  readonly extraStats = input(false);
  /** Calm only: className → its share (0..1) of the column's category total (`HoloPart.share`). */
  readonly partShares = input<ReadonlyMap<string, number>>(new Map());
  /** Calm only: the total the shares refer to, as text ("506/s"). */
  readonly partShareOf = input<string | null>(null);
  protected readonly gradeSteps = [1, 2, 3, 4] as const;

  /** A–D → 1–4; a grade outside the four steps shows its letter without a scale. */
  gradeStep(grade: string | null | undefined): number {
    const i = 'ABCD'.indexOf((grade ?? '').trim().toUpperCase());
    return (grade ?? '').trim().length === 1 && i >= 0 ? i + 1 : 0;
  }

  /** The row's share of its category total: its own item plus what the mount carries. */
  rowShare(row: GroupedSlot<LayoutSlot>): { pct: number } | null {
    const shares = this.partShares();
    if (shares.size === 0) return null;
    const names = [row.slot.className, ...(row.slot.children ?? []).map((k) => k.className)].filter((n): n is string => !!n);
    const seen = new Set<string>();
    let sum = 0;
    for (const n of names) {
      const v = shares.get(n);
      if (v !== undefined && !seen.has(n)) { seen.add(n); sum += v; }
    }
    return seen.size > 0 && sum > 0 ? { pct: Math.max(1, Math.min(100, Math.round(sum * 100))) } : null;
  }
  /** Merged groups ("Antrieb & Systeme") nest their sections; false = every section stands as its own block (the Holotable's area columns). */
  readonly nestGroups = input(true);
  private readonly detailOpenSections = signal<ReadonlySet<ShipModuleSection>>(new Set());

  isDetailOpen(section: ShipModuleSection): boolean {
    return this.detailOpenSections().has(section);
  }
  toggleDetail(section: ShipModuleSection): void {
    const next = new Set(this.detailOpenSections());
    next.has(section) ? next.delete(section) : next.add(section);
    this.detailOpenSections.set(next);
  }
  /**
   * A configurable module was clicked — the parent opens the swap picker. Emits
   * the row plus, for a sub-slot click, which child was picked (so the gun
   * inside a gimbal mount opens the picker for the GUN, not for the mount).
   */
  readonly swapRequested = output<LayoutTarget>();
  /** Press / focus on a card that opens the picker: the host may build the picker's list ahead of the click. */
  readonly swapWarm = output<LayoutTarget>();
  /**
   * A card was clicked — the parent opens the component overlay. Emits the row
   * plus, for a sub-slot click, which child was picked.
   */
  readonly inspected = output<LayoutTarget>();
  /**
   * Raw port names whose hull position is known. A row is only marked as
   * locatable when its port is in here, so the affordance never promises a
   * marker the map cannot show.
   */
  readonly locatablePorts = input<readonly string[]>([]);
  /** Raw port names currently highlighted (came from the hull map). */
  readonly activePorts = input<readonly string[]>([]);
  /** A row was hovered/focused: its raw port names, or `null` on leave. */
  readonly hovered = output<string[] | null>();
  /** The row's "↺" revert button was clicked — emits its draft paths. */
  readonly reverted = output<string[]>();
  /**
   * Overrides `SHIP_MODULE_SECTION_ORDER` with a mission-driven order (PR C,
   * 04-rules-v2 §7.7) — null keeps the default configurable-first order.
   */
  readonly sectionOrder = input<readonly ShipModuleSection[] | null>(null);
  /**
   * Phones (#1310): the Analyse cards keyed like ANALYSIS_ANCHOR_BLOCKS
   * (offense / defense / ship). Each renders right after the first run of
   * top-level blocks it belongs to, so it stands under its own section; a card whose
   * blocks are all absent goes to the end. Null (the default, desktop and
   * the Holotable) renders nothing extra.
   */
  /** The ship's quantum fuel tank (SCU): the quantum fold chip computes its range from it (#1313). */
  readonly fuelQuantum = input<number | null>(null);
  readonly trailingCards = input<Readonly<Record<string, TemplateRef<unknown>>> | null>(null);
  /**
   * Sections the active mission folds away by default (in addition to
   * `structure`, which is always foldable). Changing this set resets any
   * per-visit "unfold" the pilot made under the previous mission — a mission
   * switch is a fresh read, not an accumulation of manual toggles.
   */
  readonly foldedSections = input<ReadonlySet<ShipModuleSection>>(new Set());
  /**
   * Start with every block and every nested section open, the airframe
   * excepted (#333) — the "Alles" lens (#240: *"Wenn man unter 'alles' ist beim
   * Einsatz, bitte auch alles ausgeklappt lassen"*). Manual folds still work;
   * like a mission switch, flipping this resets them.
   */
  readonly expandAll = input<boolean>(false);
  /** Occupants grouped by section, for the folded-preview chips (MASTER §6). */
  readonly occupantsBySection = input<ReadonlyMap<ShipModuleSection, readonly SummaryOccupant[]>>(new Map());
  /** Output class names that have a crafting recipe (they get a quality chip). */
  readonly craftable = input<ReadonlyMap<string, string>>(new Map());
  /** The pilot's crafting qualities per item in a hardpoint (`port>Class`). */
  readonly craftQualities = input<ReadonlyMap<string, readonly number[]>>(new Map());
  /** A quality chip was clicked: the hardpoints it stands for and the part. */
  readonly craftRequested = output<{ slotKeys: string[]; className: string; name: string }>();

  private rowCraftKeys(row: GroupedSlot<LayoutSlot>): string[] {
    return this.rawPorts(row).map((p) => craftKey(p, row.slot.className));
  }

  private kidCraftKeys(row: GroupedSlot<LayoutSlot>, kid: LayoutChild): string[] {
    return this.rawPorts(row).map((p) => `${p}>${kid.className ?? ''}`);
  }

  private qualityOf(keys: readonly string[]): number | null {
    const q = keys.length > 0 ? this.craftQualities().get(keys[0]) : undefined;
    return q ? overallQuality(q, q.length) : null;
  }

  rowQuality(row: GroupedSlot<LayoutSlot>): number | null {
    return this.qualityOf(this.rowCraftKeys(row));
  }

  kidQuality(row: GroupedSlot<LayoutSlot>, kid: LayoutChild): number | null {
    return this.qualityOf(this.kidCraftKeys(row, kid));
  }

  craftRow(row: GroupedSlot<LayoutSlot>): void {
    if (!row.slot.className) return;
    this.craftRequested.emit({ slotKeys: this.rowCraftKeys(row), className: row.slot.className, name: row.slot.name ?? row.slot.className });
  }

  craftKid(row: GroupedSlot<LayoutSlot>, kid: LayoutChild): void {
    if (!kid.className) return;
    this.craftRequested.emit({ slotKeys: this.kidCraftKeys(row, kid), className: kid.className, name: kid.name ?? kid.className });
  }

  private readonly swapSource = inject(CodexSwapCandidatesService);
  private readonly translate = inject(TranslateService);
  /** Ticks on language / translation load, so the joined note tooltip re-translates. */
  private readonly i18nTick = toSignal(merge(this.translate.onLangChange, this.translate.onTranslationChange), {
    initialValue: null,
  });

  /** A block's explainer notes as one tooltip text (#349). */
  noteText(notes: readonly SectionNote[]): string {
    this.i18nTick();
    return notes.map((n) => this.translate.instant(n.key, n.params) as string).join(' ');
  }

  constructor() {
    // Warm the swap picker's lists for every fitted slot this view can swap,
    // once the loadout is on screen (#244). Every host of this layout opens the
    // picker from it. The service throttles (idle time, two at a time, outside
    // the zone), deduplicates and caches per build, so a click on a module
    // card usually finds its list ready and a second opening always does.
    const release = this.swapSource.retainPreload();
    inject(DestroyRef).onDestroy(release);
    effect(() => {
      const queries = swapPreloadQueries(this.sections());
      if (queries.length > 0) untracked(() => this.swapSource.preload(queries));
    });

    // A mission switch is a fresh read, not an accumulation of manual folds:
    // every block reopens except the ones the new lens folds (plus the
    // airframe, which always starts folded — see FOLDABLE_SECTIONS above).
    effect(() => {
      const folded = this.foldedSections();
      const expandAll = this.expandAll();
      untracked(() => {
        const present = this.sections()
          .filter((s) => s.slots.length > 0)
          .map((s) => s.section);
        if (expandAll) {
          // Everything open except the airframe: "Zelle & feste Systeme" is a
          // hull inventory, not a decision, and starts folded even under
          // "Alles" (#333: *"Standardgemäß eingeklappt!"*). A click opens it.
          const always = this.alwaysFolded();
          const open = present.filter((sec) => !always.has(sec));
          this.openGroups.set(new Set(open.map((sec) => shipModuleGroupOf(sec))));
          this.openSections.set(new Set(open));
          return;
        }
        const closedDefault = new Set<ShipModuleSection>([...this.alwaysFolded(), ...folded]);
        // Sections that end up NESTED inside a merged block start closed: the
        // block is the decision, a reactor is one level below it. Their fold
        // preview still names what is installed, so nothing is hidden.
        const perGroup = new Map<ShipModuleGroup, ShipModuleSection[]>();
        for (const sec of present) {
          const g = shipModuleGroupOf(sec);
          const hit = perGroup.get(g);
          if (hit) hit.push(sec);
          else perGroup.set(g, [sec]);
        }
        const nested = new Set<ShipModuleSection>();
        const openGroups = new Set<ShipModuleGroup>();
        for (const [group, members] of perGroup) {
          if (isMergedShipModuleGroup(group) && members.length > 1) {
            for (const sec of members) nested.add(sec);
          }
          if (members.some((sec) => !closedDefault.has(sec))) openGroups.add(group);
        }
        let openNow = present.filter((sec) => !closedDefault.has(sec) && !nested.has(sec));
        // T1 (Holotisch only): on a phone the stacked columns would be one 18,000 px page. Only the first
        // block of each column starts open; the rest sit folded behind their summary and open with a tap.
        if (this.calm() && this.isPhoneWidth() && openNow.length > 1) {
          openNow = openNow.slice(0, 1);
          openGroups.clear();
          openGroups.add(shipModuleGroupOf(openNow[0]));
        }
        this.openGroups.set(openGroups);
        this.openSections.set(new Set<ShipModuleSection>(openNow));
      });
    });
  }

  /**
   * Blocks that start folded whatever the lens says. The Holotable spreads the
   * fixed systems over its four area columns (#411) and lists them open and
   * clickable — no "Anzeigen" step first; the classic loadout keeps its folded
   * airframe block.
   */
  private isPhoneWidth(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(max-width: 720px)').matches;
  }

  private alwaysFolded(): ReadonlySet<ShipModuleSection> {
    return this.calm() ? new Set<ShipModuleSection>() : FOLDABLE_SECTIONS;
  }

  /** Height reserved for a block body that is not built yet: a row's own lines plus one per sub-slot. */
  placeholderHeight(sec: RenderSection): number {
    let h = 0;
    for (const row of sec.rows) h += PH_ROW_PX + (row.slot.children?.length ?? 0) * PH_KID_PX;
    return h;
  }

  /** Block heading. On the Holotable a fixed-systems block sits inside an area column, so "Zelle &" would mislead. */
  sectionLabelKey(sec: RenderSection): string {
    return this.calm() && sec.section === 'structure' ? 'codex.moduleSection.fixedSystems' : `codex.moduleSection.${sec.section}`;
  }

  /** Folded-preview chips + aggregate + census for this block's `<summary>`. */
  preview(sec: RenderSection): FoldPreview {
    return buildFoldPreview(sec.section, this.occupantsBySection().get(sec.section) ?? [], this.fuelQuantum());
  }

  /** The active/passive split only means something for shields (or any block
   * whose preview actually reports a passive count) — everywhere else every
   * occupant counts as "active" by construction, so the split is noise. */
  censusKey(sec: RenderSection): string {
    const census = this.preview(sec).census;
    // "1 Slot", never "1 Slots" — the one-slot keys carry the singular.
    const one = sec.count === 1;
    if (sec.section === 'shields' || census.passive > 0) return one ? 'codex.module.censusOne' : 'codex.module.census';
    return one ? 'codex.module.censusSlot' : 'codex.module.censusSlots';
  }

  /**
   * The occupant census counts hardpoints that carry something (and, for a
   * mount-chain section, the CHILD it carries) — never the hull's own
   * hardpoint count (D11: a Nomad with 3 gun mounts and 3 gimballed guns must
   * read "3 Slots", not "6"). The section's own slot count is always the
   * source of truth for `slots`; the preview census is only consulted for
   * the active/passive split (shields).
   */
  censusParams(sec: RenderSection): { slots: number; active: number; passive: number } {
    const census = this.preview(sec).census;
    return { slots: sec.count, active: census.active, passive: census.passive };
  }

  fmtPeek(chip: FoldPeekChip): string {
    if (chip.figure == null) return '';
    return formatEquippedStat({ labelKey: '', value: chip.figure, format: chip.format });
  }

  /** Native `<details>` toggled by the user — sync the section's open state. */
  onToggle(section: ShipModuleSection, ev: Event): void {
    const isOpen = (ev.target as HTMLDetailsElement).open;
    const next = new Set(this.openSections());
    if (isOpen) next.add(section);
    else next.delete(section);
    this.openSections.set(next);
  }

  /** Raw port names a (possibly collapsed) row stands for. */
  private rawPorts(row: GroupedSlot<LayoutSlot>): string[] {
    return row.ports.map((p) => p.rawPort).filter((p): p is string => !!p);
  }

  emitHover(row: GroupedSlot<LayoutSlot>): void {
    const ports = this.rawPorts(row);
    this.hovered.emit(ports.length > 0 ? ports : null);
  }

  /** At least one of the row's ports has a known position on the hull. */
  isLocated(row: GroupedSlot<LayoutSlot>): boolean {
    const locatable = this.locatablePorts();
    return locatable.length > 0 && this.rawPorts(row).some((p) => locatable.includes(p));
  }

  isActive(row: GroupedSlot<LayoutSlot>): boolean {
    const active = this.activePorts();
    return active.length > 0 && this.rawPorts(row).some((p) => active.includes(p));
  }

  /**
   * A module card was clicked. In a configurable block that means "show me what
   * else fits here"; in a fixed block there is nothing to swap, so the click
   * falls back to the read-only stat sheet.
   */
  /**
   * Focus on / press of a card that opens the picker: start its list now (not on hover: a
   * pointer sweeping over a loadout would fire a read per card at the pool),
   * ahead of the idle-time preload, so the picker does not wait for (or parse) it on open.
   * Same query as the preload for a fitted slot (`swapPreloadQueries`).
   */
  warmSlot(row: GroupedSlot<LayoutSlot>, configurable: boolean): void {
    if (!configurable || !row.slot.className) return;
    this.swapSource.prefetch({ installed: row.slot.className, types: [], size: row.slot.size });
    this.swapWarm.emit({ slot: row.slot, count: row.count, child: null, rawPorts: this.rawPorts(row) });
  }

  openSlot(row: GroupedSlot<LayoutSlot>, configurable: boolean): void {
    const target: LayoutTarget = { slot: row.slot, count: row.count, child: null, rawPorts: this.rawPorts(row) };
    (configurable ? this.swapRequested : this.inspected).emit(target);
  }

  openChild(row: GroupedSlot<LayoutSlot>, child: LayoutChild, configurable: boolean): void {
    const target: LayoutTarget = {
      slot: row.slot,
      count: row.count * child.count,
      child,
      rawPorts: this.childRawPorts(row, child),
    };
    // A known accepted type opens the picker for an unfitted seat too (Falle 3);
    // a sub-port the game locks opens the stat sheet, like a fixed block (#450).
    const swappable = configurable && child.swappable !== false;
    (swappable && (child.className || child.rawTypes.length > 0) ? this.swapRequested : this.inspected).emit(
      target,
    );
  }

  revertRow(row: GroupedSlot<LayoutSlot>): void {
    if (row.slot.draftPaths?.length) this.reverted.emit(row.slot.draftPaths);
  }

  /** #345: a sub-slot's own reset icon — emits only that sub-slot's draft paths. */
  revertChild(kid: LayoutChild): void {
    if (kid.draftPaths?.length) this.reverted.emit(kid.draftPaths);
  }

  /** #1311: the overflow menu of a card — its stat sheet, and crafting where the item has a recipe. */
  rowMenu(className: string | null, quality: number | null): ScRowMenuItem[] {
    const items: ScRowMenuItem[] = [{ id: 'stats', label: this.translate.instant('codex.inspect.openStats') }];
    if (className && this.craftable().has(className)) {
      const q = quality ?? this.translate.instant('codex.craft.chipStock');
      items.push({ id: 'craft', label: `${this.translate.instant('codex.craft.open')} · ${this.translate.instant('codex.craft.chipLabel')} ${q}` });
    }
    return items;
  }

  onRowMenu(id: string, row: GroupedSlot<LayoutSlot>, kid: LayoutChild | null): void {
    if (id === 'stats') {
      if (kid) this.inspectChild(row, kid);
      else this.inspectRow(row);
    } else if (id === 'craft') {
      if (kid) this.craftKid(row, kid);
      else this.craftRow(row);
    }
  }

  /** Press / focus on a sub-slot's swap button: start its picker list now (see warmSlot). */
  warmChild(row: GroupedSlot<LayoutSlot>, kid: LayoutChild): void {
    if (kid.swappable === false || (!kid.className && kid.rawTypes.length === 0)) return;
    this.swapSource.prefetch({ installed: kid.className, types: kid.rawTypes, size: kid.size });
    this.swapWarm.emit({ slot: row.slot, count: row.count * kid.count, child: kid, rawPorts: this.childRawPorts(row, kid) });
  }

  /** The ⓘ side button: always the full stat sheet for the mount itself. */
  inspectRow(row: GroupedSlot<LayoutSlot>): void {
    this.inspected.emit({ slot: row.slot, count: row.count, child: null, rawPorts: this.rawPorts(row) });
  }

  /**
   * The sub-slot's own ⓘ: the stat sheet of the thing INSIDE the mount, never
   * the mount's. A gun in a gimbal had no way to its own numbers at all — the
   * card click opens the swap picker in a configurable block, and the row's ⓘ
   * describes the mount (feedback dbdb2ffe). Counted like a sub-slot click, so
   * the sheet quotes the same "3 × 1 gun" run the row does.
   */
  inspectChild(row: GroupedSlot<LayoutSlot>, child: LayoutChild): void {
    this.inspected.emit({
      slot: row.slot,
      count: row.count * child.count,
      child,
      rawPorts: this.childRawPorts(row, child),
    });
  }

  /**
   * Dotted `parentRawPort.childRawPort` paths for every parent × child raw
   * port combination the grouped row stands for (R5 approximation — see
   * `LayoutTarget.rawPorts`).
   */
  private childRawPorts(row: GroupedSlot<LayoutSlot>, child: LayoutChild): string[] {
    const parents = this.rawPorts(row);
    const kids = child.rawPorts.length > 0 ? child.rawPorts : [child.port];
    const out: string[] = [];
    for (const parent of parents) for (const kid of kids) out.push(`${parent}.${kid}`);
    return out;
  }

  /** A stable identity for the row, invariant across draft edits (R5/Falle 4). */
  rowKey(row: GroupedSlot<LayoutSlot>): string {
    const ports = this.rawPorts(row);
    return ports.length > 0 ? [...ports].sort().join('|') : row.slot.port;
  }

  /**
   * Classic blocks the pilot asked to see hardpoint-by-hardpoint. Identical
   * mounts are folded into one "3× S3 VariPuck" row by default — right when all
   * three carry the same gun, wrong the moment one of them should not
   * (32659942: *"da die Waffen aufhängungen einzeln sind müsste es möglich
   * sein, dass man alle Gimbal Mounts manuell entscheiden kann"*). The toggle
   * is per block and per visit. The Holotable always groups (#411).
   */
  private readonly splitSections = signal<ReadonlySet<ShipModuleSection>>(new Set());
  /** Foldable blocks currently open (the airframe starts folded). */
  private readonly openSections = signal<ReadonlySet<ShipModuleSection>>(new Set());
  /** Loadout BLOCKS currently open — the level the merged block toggles at. */
  private readonly openGroups = signal<ReadonlySet<ShipModuleGroup>>(new Set());

  /** The "zum Ändern aufklappen" hint, shared by every folded block. */
  readonly lockKey = FOLD_PEEK_LOCK_KEY;

  /** Native `<details>` of a merged block toggled by the user. */
  onGroupToggle(group: ShipModuleGroup, ev: Event): void {
    const isOpen = (ev.target as HTMLDetailsElement).open;
    const next = new Set(this.openGroups());
    if (isOpen) next.add(group);
    else next.delete(group);
    this.openGroups.set(next);
  }

  /**
   * What a folded merged block shows: every section's peek chips in order. The
   * per-section AGGREGATE chips are dropped — "Pool 6.480" and "Kühlung
   * gesamt" mean different things and must not queue up as one row of totals.
   */
  groupChips(group: RenderGroup): FoldPeekChip[] {
    return group.subs.flatMap((sec) => this.preview(sec).chips);
  }

  private toggle(
    store: WritableSignal<ReadonlySet<ShipModuleSection>>,
    section: ShipModuleSection,
  ): void {
    const next = new Set(store());
    if (!next.delete(section)) next.add(section);
    store.set(next);
  }

  /** List this block hardpoint by hardpoint, or fold identical ones back together. */
  toggleSplit(section: ShipModuleSection): void {
    this.toggle(this.splitSections, section);
  }

  /** Open or fold away a foldable block (the airframe). */
  toggleFold(section: ShipModuleSection): void {
    this.toggle(this.openSections, section);
  }

  private ordered = computed<RenderSection[]>(() => {
    const calm = this.calm();
    const split = calm ? new Set<ShipModuleSection>() : this.splitSections();
    const open = this.openSections();
    const lens = this.sectionOrder() ?? SHIP_MODULE_SECTION_ORDER;
    // Concept §7: the lens REORDERS and may FOLD — it never removes a module.
    // The mission orders only name the four decision groups, so Gegenmaßnahmen
    // and the airframe used to fall off the page entirely whenever a lens was
    // active. They keep their default place at the end instead.
    const order = [
      ...lens,
      ...SHIP_MODULE_SECTION_ORDER.filter((s) => !lens.includes(s)),
    ];
    const foldable = new Set<ShipModuleSection>([...this.alwaysFolded(), ...this.foldedSections()]);
    return order
      .map((s) => this.sections().find((g) => g.section === s))
      .filter((g): g is LayoutSection => !!g && g.slots.length > 0)
      .map((g) => {
        const grouped = groupIdenticalSlots(g.slots);
        const isSplit = split.has(g.section);
        return {
          section: g.section,
          count: g.slots.length,
          // Splitting is just "don't group": every hardpoint gets its own row,
          // each standing for exactly itself. The Holotable never splits (#411).
          rows: isSplit ? g.slots.map((slot) => ({ slot, count: 1, ports: [slot] })) : grouped,
          configurable: isConfigurableSection(g.section),
          notes: g.notes ?? [],
          splittable: !calm && grouped.length < g.slots.length,
          split: isSplit,
          foldable: foldable.has(g.section),
          open: open.has(g.section),
        };
      });
  });

  readonly renderSections = this.ordered;

  /**
   * The loadout column as BLOCKS (concept §6): one block per group, in the
   * order the lens puts that group's first section. A group whose sections are
   * not adjacent in the lens order is still rendered contiguously — a block is
   * a block.
   */
  private readonly grouped = computed<RenderGroup[]>(() => {
    const openGroups = this.openGroups();
    const out: RenderGroup[] = [];
    const index = new Map<ShipModuleGroup, RenderGroup>();
    for (const sec of this.ordered()) {
      const group = shipModuleGroupOf(sec.section);
      let hit = index.get(group);
      if (!hit) {
        hit = {
          group,
          labelKey: shipModuleGroupLabelKey(group),
          subs: [],
          nested: false,
          count: 0,
          configurable: false,
          open: openGroups.has(group),
        };
        index.set(group, hit);
        out.push(hit);
      }
      hit.subs.push(sec);
      hit.count += sec.count;
      hit.configurable ||= sec.configurable;
    }
    // A group only NESTS when it actually merges something. A hull whose only
    // system is a cooler keeps the plain "Kühler" block it always had rather
    // than burying one row under a second heading.
    const nest = this.nestGroups();
    for (const grp of out) grp.nested = nest && isMergedShipModuleGroup(grp.group) && grp.subs.length > 1;
    return out;
  });

  readonly renderGroups = this.grouped;

  /** Where each trailing card goes: after which top-level block, or at the end (#1310). */
  private readonly cardPlacement = computed(() => {
    const cards = this.trailingCards();
    const after = new Map<string, TemplateRef<unknown>[]>();
    const tail: TemplateRef<unknown>[] = [];
    if (!cards) return { after, tail };
    const blocks: { key: string; covers: readonly string[] }[] = [];
    for (const grp of this.renderGroups()) {
      if (grp.nested) blocks.push({ key: grp.group, covers: [grp.group, ...grp.subs.map((s) => s.section)] });
      else for (const s of grp.subs) blocks.push({ key: s.section, covers: [s.section] });
    }
    for (const [card, tpl] of Object.entries(cards)) {
      const anchors = ANALYSIS_ANCHOR_BLOCKS[card] ?? [];
      // The end of the card's FIRST run of blocks: Verteidigung stays under the
      // shields even when Antrieb & Systeme sits between them and the
      // countermeasures.
      let at: string | null = null;
      for (const b of blocks) {
        if (b.covers.some((c) => anchors.includes(c))) at = b.key;
        else if (at !== null) break;
      }
      if (at === null) tail.push(tpl);
      else after.set(at, [...(after.get(at) ?? []), tpl]);
    }
    return { after, tail };
  });

  cardsAfter(key: string): readonly TemplateRef<unknown>[] {
    return this.cardPlacement().after.get(key) ?? NO_CARDS;
  }

  readonly tailCards = computed(() => this.cardPlacement().tail);

  /** "3× S3" / "S3" / "3×" — never a guessed size (see sizeBadge). */
  badge(row: GroupedSlot<LayoutSlot>): string | null {
    return sizeBadge(row.count, row.slot.size);
  }

  /**
   * Badge for an EMPTY hardpoint. The occupant has no size (there is none), so
   * the hardpoint's own accepted size is used when the extract carries it —
   * "the ship has a size-3 mount here, it is just unfitted".
   */
  emptyBadge(row: GroupedSlot<LayoutSlot>): string | null {
    return sizeBadge(row.count, row.slot.portSize ?? null);
  }

  /**
   * What "nothing installed" means on THIS hardpoint. "Empty (stock)" is right
   * for a bay the ship really does leave unfitted, but on a gun mount it reads
   * as "this ship has no guns" — which is a claim about the ship when the truth
   * is a claim about our extract (1add86a4).
   */
  emptyLabel(row: GroupedSlot<LayoutSlot>): string {
    return row.slot.emptyLabelKey ?? 'codex.detail.loadoutEmpty';
  }

  /** Sub-slot badge: mount count × sub-slots per mount, at the sub-slot's size. */
  kidBadge(row: GroupedSlot<LayoutSlot>, child: LayoutChild): string | null {
    return sizeBadge(row.count * child.count, child.size);
  }

  /**
   * Port label for the row. A collapsed run is prefixed with its count and
   * labelled with the part of the name all its ports share, so it never claims
   * N copies of one specific mount (see commonPortLabel).
   */
  portLabel(row: GroupedSlot<LayoutSlot>): string {
    if (row.count === 1) return row.slot.port;
    return `${row.count}× ${commonPortLabel(row.ports.map((p) => p.port))}`;
  }

  /** Hover text listing every port a collapsed row stands for. */
  portTitle(row: GroupedSlot<LayoutSlot>): string {
    return row.ports.map((p) => p.port).join(' · ');
  }

  /**
   * "KLA · Gun" — the maker and the kind of thing, under the name. Both are
   * catalog data (a manufacturer code and a humanized engine type), not UI
   * copy, so neither is translated; either half may be absent.
   */
  /** An item the extract has no name for arrives as its raw class name —
   * shown humanized (`Vehicle_Screen_MFD` → `Vehicle Screen MFD`). */
  itemName(name: string | null | undefined): string {
    return displayItemName(name);
  }

  metaLine(row: GroupedSlot<LayoutSlot>): string {
    // The Holotable's cards show the maker as plain text and drop the engine's English type label.
    return [row.slot.manufacturerCode, this.calm() ? null : row.slot.typeLabel].filter(Boolean).join(' · ');
  }

  /**
   * The tracking signal of a missile, torpedo or rocket (feedback #331), as
   * CIG's class name states it — the same source the missile's own page uses.
   * Only for ordnance: a missile port, or a row whose stats are missile stats,
   * so a gun whose class name happens to carry `_EM_` never gets the tag.
   */
  seeker(
    className: string | null,
    stats: readonly EquippedStat[] | undefined,
    rawTypes: readonly string[] = [],
  ): { labelKey: string; tipKey: string } | null {
    const ordnance =
      rawTypes.some((t) => t.trim().toLowerCase() === 'missile') ||
      (stats ?? []).some((st) => st.labelKey.startsWith('codex.missile.stat.'));
    const signal = ordnance ? trackingSignalOf(className) : null;
    return signal
      ? { labelKey: `codex.missile.signal.${signal}`, tipKey: `codex.missile.keywordTip.${signal}` }
      : null;
  }

  /** The carried item's meta line, read the same way a top-level row's is. */
  kidMetaLine(kid: LayoutChild): string {
    return [kid.manufacturerCode, this.calm() ? null : kid.typeLabel].filter(Boolean).join(' · ');
  }

  /**
   * How many units of the carried item the row stands for — the mount count
   * times the seats per mount: three gimbals each holding one Panther is
   * "3 × 1" guns, two racks of four missiles are "2 × 4" missiles.
   */
  kidMult(row: GroupedSlot<LayoutSlot>, kid: LayoutChild): number {
    return Math.max(1, kid.count) * row.count;
  }

  /**
   * The carried item's own headline figure, multiplied out to every seat the
   * row stands for ({@link kidMult}), so the gun's own stat carries the
   * mount's count as well as its own. `total` says whether that is a SUM
   * over several units (→ the card labels it "Gesamt") or one unit's value —
   * a per-unit quantity (a beam's reach, a speed) is never multiplied.
   */
  kidFig(
    row: GroupedSlot<LayoutSlot>,
    kid: LayoutChild,
  ): { value: string; unitKey: string; total: boolean } | null {
    const stat = kid.stats?.[0];
    if (!stat) return null;
    const scaled = scaledFigure(stat, this.kidMult(row, kid));
    return {
      value: this.fmtStat(scaled.stat),
      unitKey: stat.labelKey,
      total: scaled.summed,
    };
  }

  /** Only amounts that pool across a stacked run carry the "3×" reminder (#351). */
  addsUp(stat: EquippedStat): boolean {
    return statAddsUp(stat);
  }

  fmtStat(stat: EquippedStat): string {
    return formatEquippedStat(stat);
  }

  /** What an unpowered row would read: it keeps that width behind the "—",
   * so switching a group off never re-wraps the card. */
  fullStat(stat: EquippedStat): string {
    return formatEquippedStat({ ...stat, offline: false });
  }

  /**
   * The `l3` run under the identity line: EVERY curated stat, per item. The
   * `.fig` beside it quotes the group TOTAL of a different quantity, so
   * nothing is duplicated by keeping the per-item value here — the concept
   * does exactly that ("279 Dauer-DPS" in l3 next to "837 Dauer-DPS" in the
   * figure, "3.528 HP je Stück" next to "7.056 Schild HP";
   * concept/part-06.html:322-324 + :461).
   */
  secondaryStats(row: GroupedSlot<LayoutSlot>): EquippedStat[] {
    return this.visibleStats(row.slot.stats);
  }

  /** The card rows this layout shows (see {@link extraStats}). */
  visibleStats(stats: readonly EquippedStat[] | null | undefined): EquippedStat[] {
    const all = stats ?? [];
    return this.extraStats() ? [...all] : all.filter((s) => !CLASSIC_ONLY_STATS.has(s.labelKey));
  }

  /**
   * The GROUP total this row stands for — the fold-peek's own chip for this
   * occupant, whose `figure` is already ×count and already the quantity the
   * peek aggregates (sustained DPS for guns, salvo damage for missiles, the
   * HP pool for shields). Reading it from there is what keeps the row and the
   * peek from ever quoting two different numbers for the same group; the chip
   * is only trusted when it stands for the same run of hardpoints this row
   * does (`count`), because the two sides group independently.
   *
   * Fallback for the sections whose peek carries no figure: the first curated
   * stat, multiplied out to the group the row represents.
   */
  private groupFigure(
    sec: RenderSection,
    row: GroupedSlot<LayoutSlot>,
  ): { stat: EquippedStat; summed: boolean; fromPreview?: true } | null {
    const chip = this.preview(sec).chips.find(
      (c) => c.count === row.count && c.id.startsWith(`${row.slot.className}:`),
    );
    if (chip?.figure != null && chip.unitKey) {
      return {
        stat: { labelKey: chip.unitKey, value: chip.figure, format: chip.format },
        summed: row.count > 1,
        fromPreview: true,
      };
    }
    const stat = row.slot.stats?.[0];
    return stat ? scaledFigure(stat, row.count) : null;
  }

  /**
   * The row's one right-hand headline figure (MASTER §6): the group total from
   * {@link groupFigure}, never the per-item value — the concept's weapon row
   * quotes "279 Dauer-DPS" per gun and "837 Dauer-DPS" for the three of them
   * (concept/part-06.html:322 + :324).
   *
   * The delta is the ABSOLUTE change (concept: `+81`, never a percentage) of
   * exactly the figure shown. A figure of the section's preview is priced
   * against the stock part's figure of the same quantity; the fallback figure
   * is `stats[0]`, whose percent change `p` gives `v·p / (100 + p)`. The one
   * never prices the other: twice the alpha at half the fire rate is no DPS
   * gain, and a quantum drive's speed says nothing about its range.
   */
  headlineFig(
    sec: RenderSection,
    row: GroupedSlot<LayoutSlot>,
  ): { value: string; unitKey: string; total: boolean; delta: number | null; deltaText: string } | null {
    const group = this.groupFigure(sec, row);
    if (!group) return null;
    const fig = group.stat;
    let delta: number | null = null;
    if (group.fromPreview) {
      const stock = row.slot.draftState === 'changed' && row.slot.stockItem
        ? stockFigure(sec.section, row.slot.stockItem, row.count, fig.labelKey, this.fuelQuantum())
        : null;
      if (stock != null) delta = fig.value - stock;
    } else {
      const pct = row.slot.deltaPct;
      if (pct != null && Number.isFinite(pct) && 100 + pct !== 0) delta = (fig.value * pct) / (100 + pct);
    }
    return {
      value: this.fmtStat(fig),
      unitKey: fig.labelKey,
      // A collapsed run's figure is the SUM over its hardpoints and says so
      // ("Gesamt"); a single hardpoint's figure — or a per-unit quantity like
      // a beam's reach — is just one unit's value.
      total: group.summed,
      delta,
      deltaText: figureDeltaText(delta, fig.format),
    };
  }
}
