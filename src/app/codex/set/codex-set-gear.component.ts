import { BetaService } from '../../core/beta.service';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ItemPathComponent } from '../../shared/item-path/item-path.component';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';

import { ResolvedEntity, pickLocalized, toLang } from '../codex.service';
import { ARMOR_SLOT_SPECS } from '../codex-landing-kpi';
import { cleanLocaleValue, humanizeClassName } from '../codex-format';
import { SetSlotClearer } from './set-slot-clear';
import { HqLink, personalItemLink } from '../../hq/hq-routes';
import {
  ROLE_SLOT_SUGGESTIONS,
  RoleLoadoutItem,
  RoleLoadoutRole,
  slotHasArchiveSource,
} from '../../hangar/hangar.types';

/** The six anatomical positions — the board panel above already renders them. */
const ARMOR_ROLE_SLOTS: ReadonlySet<string> = new Set(ARMOR_SLOT_SPECS.map((s) => s.roleSlot));

export { UNDO_WINDOW_MS } from './set-slot-clear';

/** Every slot token some role suggests — each has a `hangar.slots.*` label. */
const KNOWN_SLOTS: ReadonlySet<string> = new Set(Object.values(ROLE_SLOT_SUGGESTIONS).flat());

export interface GearSlotRow {
  slot: string;
  /** i18n key of the position's label (`hangar.slots.<slot>`); null for a free-form slot. */
  labelKey: string | null;
  /** A free-form slot's own name, as the user typed it; null when `labelKey` names it. */
  label: string | null;
  className: string | null;
  /** Codex kind of the equipped piece (from the resolved entity); null while unresolved or open. */
  kind: string | null;
  /** Resolved display name of the equipped piece; '' when the slot is open. */
  name: string;
  /** False where the FPS archive has nothing to offer (medpen, custom slots) — no link then. */
  linkable: boolean;
  /** A filled position outside the role's own list (see `rows`). */
  custom: boolean;
  /**
   * 1-based hotbar position: fixed per role (`ROLE_SLOT_SUGGESTIONS`' own
   * array order — for `fps` that is 1 Primary → 2 Secondary → 3 Sidearm →
   * 4 Melee → 5 Throwable), continuing across any custom slot the retired
   * set editor left behind.
   */
  order: number;
}

/**
 * The set's weapon/tool positions on /hq/locker/:id (audit 2026-09-25): the
 * board panel covers the six armour positions, this section the REST of the
 * role's positions (`ROLE_SLOT_SUGGESTIONS`, array order) — primary /
 * secondary / sidearm, multi-tool, tractor, medgun …
 *
 * Every archive-backed position is a real anchor into the FPS archive,
 * narrowed to that slot (`equipInto` + `equipSlot`), so middle-click and
 * "open in new tab" work. A filled position gets its own "clear" button NEXT
 * to the anchor — an action, never nested inside the navigation.
 *
 * Colour vocabulary is the board panel's: `--tint` (amber, inherited from
 * `.board-wrap`) = equipped / yours, `--idle` (blue-grey) = open.
 */
@Component({
  selector: 'sc-codex-set-gear',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ItemPathComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="gear" aria-labelledby="set-gear-title">
      <h2 class="zone-eyebrow" id="set-gear-title">{{ 'codex.set.gear.eyebrow' | translate }}</h2>
      <ul class="gear-grid" [style.--gear-cols]="rows().length">
        @for (r of rows(); track r.slot) {
          <li class="gear-slot" [class.empty]="!r.className" [class.nosource]="!r.linkable" [attr.data-slot]="r.slot">
            <div class="gear-row">
              @let label = r.label ?? (r.labelKey | translate);
              @if (r.linkable) {
                <a
                  class="gear-tile"
                  routerLink="/codex/fps"
                  [queryParams]="{ cat: 'weapon', equipInto: setId(), equipSlot: r.slot }"
                >
                  <span class="t-head">
                    <span class="t-label"><b class="t-num">{{ r.order }}</b> {{ label }}</span>
                    <!-- Filled: the secondary "Change" hint — on hover/focus with a
                         mouse, always on touch (no hover there). -->
                    @if (r.className) {
                      <span class="t-change">{{ 'codex.set.gear.change' | translate }}</span>
                    }
                  </span>
                  @if (r.className) {
                    <span class="t-value">{{ r.name }}</span>
                  } @else {
                    <!-- Empty: say what the tile does, not just that it is open. -->
                    <span class="t-value t-cta"><span aria-hidden="true">+ </span>{{ 'codex.set.gear.choose' | translate }}</span>
                  }
                </a>
              } @else {
                <div class="gear-tile static">
                  <span class="t-label"><b class="t-num">{{ r.order }}</b> {{ label }}</span>
                  <span class="t-value">{{ r.className ? r.name : ('codex.set.gear.open' | translate) }}</span>
                  <span class="gear-note">{{ (r.custom ? 'codex.set.gear.customSlot' : 'codex.set.gear.noSource') | translate }}</span>
                </div>
              }
              @if (r.className && r.kind) {
                @let dl = detailLink(r.kind, r.className);
                <a class="gear-detail" [routerLink]="dl.commands" [queryParams]="dl.queryParams"
                   [attr.aria-label]="'hq.locker.detailsAria' | translate: { name: r.name }">{{ 'hq.locker.details' | translate }}</a>
              }
              @if (r.className && r.kind) {
                <sc-item-path [kind]="r.kind" [className]="r.className" [name]="r.name" />
              }
              @if (r.className) {
                <!-- One write at a time: every clear waits while one is in flight. -->
                <button
                  type="button"
                  class="gear-clear"
                  [disabled]="busySlot() !== null"
                  [attr.aria-busy]="busySlot() === r.slot"
                  [attr.aria-label]="'codex.set.gear.clearAria' | translate: { slot: label }"
                  (click)="clear(r.slot, r.className)"
                >
                  {{ (busySlot() === r.slot ? 'codex.set.gear.clearing' : 'codex.set.gear.clear') | translate }}
                </button>
              }
            </div>
            @if (failedSlot() === r.slot) {
              <p class="gear-err" role="alert">
                {{ 'codex.set.gear.clearFailed' | translate: { slot: label } }}
              </p>
            } @else if (undoFailedSlot() === r.slot) {
              <p class="gear-err" role="alert">{{ 'codex.set.gear.undoFailed' | translate: { slot: label } }}</p>
            } @else if (conflictSlot() === r.slot) {
              <p class="gear-note" role="status">{{ 'codex.set.gear.changedElsewhere' | translate: { slot: label } }}</p>
            } @else if (undoable()?.slot === r.slot) {
              <!-- Clear sits right beside the slot link: a mis-tap on a phone gets its piece back here. -->
              <p class="gear-note" role="status">
                {{ 'codex.set.gear.cleared' | translate: { slot: label } }}
                <button type="button" class="gear-undo" [disabled]="busySlot() !== null" (click)="undo()">
                  {{ 'codex.set.gear.undo' | translate }}
                </button>
              </p>
            }
          </li>
        }
      </ul>
    </section>
  `,
  styles: [
    `
      :host {
        --idle: var(--sc-idle);
        --idle-bg: var(--sc-idle-bg);
        display: block;
      }
      .gear { display: flex; flex-direction: column; gap: 8px; container-type: inline-size; container-name: gear; }
      /* Same eyebrow as the board panel's zone header. */
      .zone-eyebrow {
        margin: 0;
        font-family: var(--sc-font-display);
        font-size: max(0.68rem, var(--sc-fs-floor));
        font-weight: normal;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--tint);
      }
      .t-label {
        display: block;
        font-family: var(--sc-font-display);
        font-size: max(0.6rem, var(--sc-fs-floor));
        letter-spacing: 0.18em;
        text-transform: uppercase;
        line-height: 1.3;
        color: var(--tint);
      }
      /* The hotbar number: fixed per role (1 Primary → 2 Secondary → …), same
         --tint accent as the label it precedes, just bolder so it reads as a
         key/slot number rather than more label text. */
      .t-num { font-weight: 700; letter-spacing: normal; }
      .t-value {
        display: block;
        font-size: max(0.78rem, var(--sc-fs-floor));
        line-height: 1.35;
        color: var(--sc-fg-0);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      /* Hotbar: one row of equal columns, one per slot the role defines (5 for
         FPS: Primary/Secondary/Sidearm/Melee/Throwable) — the numeral in
         .t-num is the reading order. Below ~700px container width, wrap to
         two equal columns instead of squeezing every tile unreadably thin. */
      .gear-grid {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        grid-template-columns: repeat(var(--gear-cols, 1), 1fr);
        gap: 6px;
      }
      @container gear (max-width: 700px) {
        .gear-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
      /* A phone's card leaves ~320px: two tiles of ~150px clip every weapon
         name to a few letters, so the slots stack one per row. */
      @container gear (max-width: 400px) {
        .gear-grid { grid-template-columns: minmax(0, 1fr); }
      }
      .gear-slot { min-width: 0; }
      .gear-row { display: flex; align-items: stretch; gap: 4px; min-width: 0; }
      /* The path stations and the clear button leave a filled tile ~120px ("1 P…"): they go under it. */
      @container gear (max-width: 400px) {
        .gear-row { flex-wrap: wrap; }
        .gear-row > .gear-tile { flex-basis: 100%; }
      }

      .gear-tile {
        flex: 1 1 auto;
        min-width: 0;
        min-height: max(40px, var(--sc-tap-min));
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        justify-content: center;
        padding: 4px 8px;
        border: 1px solid color-mix(in srgb, var(--tint) 28%, var(--sc-border));
        border-radius: 3px;
        text-decoration: none;
        color: inherit;
      }
      a.gear-tile:hover { border-color: var(--tint); background: color-mix(in srgb, var(--tint) 9%, transparent); }
      a.gear-tile:focus-visible {
        outline: 1px solid transparent; box-shadow: var(--sc-focus-ring);
        outline-offset: 0;
        background: color-mix(in srgb, var(--tint) 9%, transparent);
      }
      .empty .gear-tile { border-style: dashed; border-color: var(--idle); background: var(--idle-bg); }
      /* The frame keeps the concept's blue-grey; the TEXT is lifted with fg-0 — --idle
         itself reads at ~2.4:1 on --idle-bg, too faint for 0.6–0.78rem labels. */
      .empty .t-label, .empty .t-value { color: color-mix(in srgb, var(--idle) 62%, var(--sc-fg-0)); }
      .t-head { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; min-width: 0; }
      .t-head .t-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      /* "Change": secondary, so it stays quiet — revealed on hover/focus with a
         mouse, always shown where there is no hover (touch). */
      .t-change {
        flex: 0 0 auto;
        font-family: var(--sc-font-display);
        font-size: max(0.56rem, var(--sc-fs-floor));
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--sc-fg-2);
        opacity: 0;
        transition: opacity 120ms ease;
      }
      a.gear-tile:hover .t-change, a.gear-tile:focus-visible .t-change { opacity: 1; color: var(--tint); }
      @media (hover: none) {
        .t-change { opacity: 1; }
      }
      @media (prefers-reduced-motion: reduce) {
        .t-change { transition: none; }
      }
      /* Empty: an explicit call to action, in the accent so it reads as one. */
      .t-cta {
        font-family: var(--sc-font-display);
        font-size: max(0.7rem, var(--sc-fs-floor));
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }
      .empty .t-value.t-cta { color: var(--sc-accent); }
      .empty a.gear-tile:hover .t-value.t-cta, .empty a.gear-tile:focus-visible .t-value.t-cta { color: var(--sc-accent); }
      .static .t-value { font-style: italic; }
      .empty a.gear-tile:hover, .empty a.gear-tile:focus-visible { border-color: var(--tint); }
      .empty a.gear-tile:hover .t-value, .empty a.gear-tile:focus-visible .t-value { color: var(--sc-fg-1); }

      /* No archive source (medpen) or a free-form slot: never a link. Dotted, not
         faded — opacity also dimmed the note below it to ~3.4:1. */
      .gear-tile.static { border-style: dotted; }
      .gear-note { font-size: max(0.68rem, var(--sc-fs-floor)); color: var(--sc-fg-2); line-height: 1.3; }

      .gear-detail {
        align-self: center;
        color: var(--sc-accent);
        text-decoration: none;
        font-size: 0.85rem;
        white-space: nowrap;
      }
      .gear-detail:hover { text-decoration: underline; }
      .gear-detail:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .gear-clear {
        flex: 0 0 auto;
        min-height: max(40px, var(--sc-tap-min));
        padding: 0 10px;
        border-radius: 3px;
        border: 1px solid var(--sc-border);
        background: transparent;
        color: var(--sc-fg-2);
        font-family: var(--sc-font-display);
        font-size: max(0.6rem, var(--sc-fs-floor));
        letter-spacing: 0.06em;
        text-transform: uppercase;
        cursor: pointer;
      }
      /* Neutral hover: amber (--tint) means "equipped / yours" in this zone, not "remove". */
      .gear-clear:hover, .gear-undo:hover { color: var(--sc-fg-0); border-color: var(--sc-fg-2); }
      .gear-clear:focus-visible, .gear-undo:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .gear-clear:disabled { cursor: progress; opacity: 0.6; }

      .gear-err { margin: 4px 0 0; font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-danger); }
      .gear-note {
        margin: 4px 0 0; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
        font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-fg-1);
      }
      .gear-undo {
        min-height: max(24px, var(--sc-tap-min)); padding: 2px 10px; border-radius: 3px; border: 1px solid var(--sc-border); background: transparent;
        color: var(--sc-fg-1); font-family: var(--sc-font-display); font-size: max(0.6rem, var(--sc-fs-floor));
        letter-spacing: 0.06em; text-transform: uppercase; cursor: pointer;
      }
      .gear-undo:disabled { cursor: progress; opacity: 0.6; }
    `,
  ],
})
export class CodexSetGearComponent {
  private readonly t = inject(TranslateService);
  private readonly shellBeta = inject(BetaService).isEnabled('shell');

  /** UI language for piece names — re-derived on every language switch (see constructor). */
  private readonly dataLang = signal(toLang(this.t.getCurrentLang()));

  readonly setId = input.required<string>();
  readonly role = input.required<RoleLoadoutRole>();
  readonly items = input.required<readonly RoleLoadoutItem[]>();
  /** Names of the set's pieces — the set page resolves every item, not only armour. */
  readonly resolved = input<ReadonlyMap<string, ResolvedEntity>>(new Map());

  /** Clear + undo, shared with the armour tiles on the stage. */
  private readonly clearer = new SetSlotClearer(() => this.setId(), () => this.items());
  readonly busySlot = this.clearer.busySlot;
  readonly failedSlot = this.clearer.failedSlot;
  readonly conflictSlot = this.clearer.conflictSlot;
  readonly undoable = this.clearer.undoable;
  readonly undoFailedSlot = this.clearer.undoFailedSlot;

  constructor() {
    this.t.onLangChange
      .pipe(takeUntilDestroyed())
      .subscribe((e) => this.dataLang.set(toLang(e.lang)));
  }

  /** The equipped piece's codex page in "mine" mode (the plain page under the shell beta). */
  detailLink(kind: string, className: string): HqLink {
    return personalItemLink(kind, className, this.shellBeta());
  }

  readonly rows = computed<GearSlotRow[]>(() => {
    const items = this.items();
    const bySlot = new Map(items.map((i) => [i.slot, i.className] as const));
    const resolved = this.resolved();
    const lang = this.dataLang();
    const nameOf = (className: string | null): string => {
      if (!className) return '';
      const entity = resolved.get(className);
      return (
        pickLocalized(entity?.name, lang) ||
        cleanLocaleValue(entity?.nameLocalized) ||
        humanizeClassName(className)
      );
    };
    const suggested = (ROLE_SLOT_SUGGESTIONS[this.role()] ?? []).filter((slot) => !ARMOR_ROLE_SLOTS.has(slot));
    const rows: GearSlotRow[] = suggested.map((slot, i) => {
      const className = bySlot.get(slot) ?? null;
      return {
        slot,
        labelKey: 'hangar.slots.' + slot,
        label: null,
        className,
        kind: className ? resolved.get(className)?.kind ?? null : null,
        name: nameOf(className),
        linkable: slotHasArchiveSource(slot),
        custom: false,
        order: i + 1,
      };
    });
    // Filled slots outside the role's positions: the retired set editor
    // (until #496) stored whatever slot name the user typed. Readiness still
    // counts their pieces, so they are listed — clearable, not linked — rather
    // than lighting a glyph from something the page never shows.
    const listed = new Set(suggested);
    for (const item of items) {
      if (!item.className || listed.has(item.slot) || ARMOR_ROLE_SLOTS.has(item.slot)) continue;
      listed.add(item.slot);
      const known = KNOWN_SLOTS.has(item.slot);
      rows.push({
        slot: item.slot,
        labelKey: known ? 'hangar.slots.' + item.slot : null,
        label: known ? null : item.slot,
        className: item.className,
        kind: resolved.get(item.className)?.kind ?? null,
        name: nameOf(item.className),
        linkable: false,
        custom: true,
        order: rows.length + 1,
      });
    }
    return rows;
  });

  /** Empty `slot` while it still holds `shown` (see {@link SetSlotClearer.clear}). */
  clear(slot: string, shown: string | null): Promise<void> {
    return this.clearer.clear(slot, shown);
  }

  /** Put back the piece the last clear removed. */
  undo(): Promise<void> {
    return this.clearer.undo();
  }
}
