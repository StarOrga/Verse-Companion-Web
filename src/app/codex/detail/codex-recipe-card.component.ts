import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { BetaService } from '../../core/beta.service';
import { WorkOrderPricesService } from '../../hq/mining/data/work-order-prices.service';
import { MiningNumberPipe } from '../../hq/mining/mining.ui';
import { materialIdForIngredient, materialRoute } from '../materials/material-page.util';
import { DismantleView, dismantleValue } from './codex-dismantle';

/** One material of a crafting recipe, already labelled by codex-detail. */
export interface RecipeViewRow {
  key: number;
  name: string;
  /** The slot the material fills, or null when the row names none. */
  role: string | null;
  /** Formatted amount, or null when the recipe gives none. */
  qty: string | null;
  /** What `qty` counts: pieces of an item, else SCU. */
  unit?: 'scu' | 'count';
  /** Formatted quality floor, or null when the floor rules nothing out. */
  minQuality: string | null;
  /** The ingredient's class name when the caller has it; the material link reads it before the name. */
  className?: string | null;
}

/** The recipe that produces the open entity (#187), ready to render. */
export interface RecipeView {
  /** Formatted craft time, or null when the blueprint states none. */
  craftTime: string | null;
  blueprintSlug: string;
  rows: RecipeViewRow[];
  /** What dismantling the item hands back (#1223), or null when the blueprint says nothing about it. */
  dismantle?: DismantleView | null;
}

/**
 * "Crafted from" card of the codex detail page (#187: which materials does
 * this cost). Shared by the classic view and the Holotable drawer (AUD-090,
 * AUD-116). codex-detail builds the labelled view (recipeView), so this card
 * only renders; the blueprint link stays a real anchor.
 */
@Component({
  selector: 'sc-codex-recipe-card',
  standalone: true,
  imports: [RouterLink, TranslatePipe, MiningNumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="sc-card block">
      <h2>
        {{ 'codex.detail.craftedFrom' | translate }}
        @if (recipe().craftTime != null) { <span class="ct">{{ recipe().craftTime }}</span> }
      </h2>
      <p class="hint">{{ 'codex.detail.craftedFromHint' | translate }}</p>
      @if (recipe().rows.length > 0) {
        <ul class="compat-list">
          @for (i of recipe().rows; track i.key) {
            <li>
              @if (shell() && materialPage(i); as to) {
                <!-- Beta shell only (r11-oq-material-links): a refinery-reference material links to its page. -->
                <a class="compat-link" [routerLink]="to" data-out="material-link">{{ i.name }}</a>
              } @else {
                <span class="compat-link plain">{{ i.name }}</span>
              }
              <span class="compat-meta">
                @if (i.role; as role) { <span class="chip subtle">{{ role }}</span> }
                @if (i.qty != null) { <span class="chip">{{ i.unit === 'count' ? '×' + i.qty : i.qty + ' SCU' }}</span> }
                @if (i.minQuality != null) { <span class="chip subtle">{{ 'codex.detail.minQuality' | translate: { value: i.minQuality } }}</span> }
              </span>
            </li>
          }
        </ul>
      } @else {
        <p class="muted">{{ 'codex.detail.noIngredients' | translate }}</p>
      }
      @if (recipe().dismantle; as d) {
        <!-- #1223: dismantle yield + its estimated value, from the same blueprint row. -->
        <div class="dis" data-block="dismantle">
          <h3>
            {{ 'codex.detail.dismantle.title' | translate }}
            @if (d.time != null) { <span class="ct">{{ d.time }}</span> }
          </h3>
          @switch (d.state) {
            @case ('no') { <p class="muted" data-out="dismantle-state">{{ 'codex.detail.dismantle.no' | translate }}</p> }
            @case ('unknown') { <p class="muted" data-out="dismantle-state">{{ 'codex.detail.dismantle.unknown' | translate }}</p> }
            @default {
              @if (value(); as v) {
                @if (v.lines.length > 0) {
                  <ul class="compat-list">
                    @for (l of v.lines; track l.line.material) {
                      <li>
                        @if (shell() && l.line.materialId; as id) {
                          <a class="compat-link" [routerLink]="matRoute(id)" data-out="material-link">{{ l.line.name }}</a>
                        } @else {
                          <span class="compat-link plain">{{ l.line.name }}</span>
                        }
                        <span class="compat-meta">
                          <span class="chip">{{ l.line.amount | mpNum: 3 }} SCU</span>
                          @if (l.value != null) { <span class="chip subtle">≈ {{ l.value | mpNum }} aUEC</span> }
                        </span>
                      </li>
                    }
                  </ul>
                  @if (v.total != null) {
                    <p class="total" data-out="dismantle-value">
                      {{ (v.partial ? 'codex.detail.dismantle.valuePartial' : 'codex.detail.dismantle.value') | translate }}
                      <strong>≈ {{ v.total | mpNum }} aUEC</strong>
                    </p>
                    <p class="hint src">{{ (v.usesReference ? 'codex.detail.dismantle.sourceList' : 'codex.detail.dismantle.sourceLive') | translate }}</p>
                  }
                } @else {
                  <p class="muted" data-out="dismantle-state">{{ (d.empty ? 'codex.detail.dismantle.nothing' : 'codex.detail.dismantle.yesUnknown') | translate }}</p>
                }
              }
            }
          }
        </div>
      }
      <a class="compat-link" [routerLink]="['/codex', 'blueprint', recipe().blueprintSlug]">
        {{ 'codex.detail.openBlueprint' | translate }}
      </a>
    </section>
  `,
  styles: [`
    :host { display: contents; }
    /* Card chrome and title of this page, as codex-detail draws its cards. */
    .sc-card { border-radius: 4px; box-shadow: none; }
    .block { padding: 16px 18px; }
    .block h2 { margin: 0 0 12px; font-size: max(10.5px, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.14em; font-weight: 600; color: var(--sc-accent);
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .block h2 .ct { font-size: max(0.7rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .hint { color: var(--sc-fg-2); margin: 0 0 12px; font-size: max(0.74rem, var(--sc-fs-floor)); }
    .muted { color: var(--sc-fg-2); margin: 0; font-size: 0.82rem; }
    .chip { font-size: max(10px, var(--sc-fs-floor)); padding: 0 3px; border-radius: 2px; background: transparent; color: var(--sc-fg-1); border: 1px solid var(--sc-border); white-space: nowrap; }
    .chip.subtle { color: var(--sc-fg-2); }
    .compat-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
    .compat-list li { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 5px 8px; border-radius: 4px; background: var(--sc-bg-1); }
    .compat-link { color: var(--sc-accent); text-decoration: none; font-size: 0.8rem; overflow-wrap: anywhere; }
    .compat-link:hover { text-decoration: underline; }
    /* A raw resource has no codex page of its own, so it is listed as plain
       text — a dead link would be worse than no link. */
    .compat-link.plain { color: var(--sc-fg-0); }
    .compat-link.plain:hover { text-decoration: none; }
    .compat-meta { display: inline-flex; gap: 4px; flex-shrink: 0; }
    .dis { margin: 16px 0 12px; padding-top: 12px; border-top: 1px solid var(--sc-border); }
    .dis h3 { margin: 0 0 8px; font-size: max(10.5px, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.14em; font-weight: 600; color: var(--sc-fg-1);
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .dis h3 .ct { font-size: max(0.7rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .total { margin: 8px 0 0; font-size: 0.82rem; color: var(--sc-fg-1); }
    .total strong { color: var(--sc-fg-0); font-weight: 600; }
    .hint.src { margin: 4px 0 0; }
  `],
})
export class CodexRecipeCardComponent {
  readonly recipe = input.required<RecipeView>();
  /** The beta shell: the material link is a beta-view addition, the classic view keeps plain names. */
  protected readonly shell = inject(BetaService).isEnabled('shell');
  private readonly prices = inject(WorkOrderPricesService);

  /** The yield priced at the materials' sale prices; reads the price signal, so it updates when live prices land. */
  protected readonly value = computed(() => {
    const d = this.recipe().dismantle;
    return d ? dismantleValue(d.lines, (id) => this.prices.priceOf(id)) : null;
  });

  constructor() {
    // Live prices only when there is a yield to price; the service dedupes and caches for ten minutes.
    effect(() => {
      if ((this.recipe().dismantle?.lines.length ?? 0) > 0) void this.prices.load();
    });
  }

  protected matRoute(id: string): string[] {
    return materialRoute(id);
  }

  /** The material page of a row (`/codex/materials/<id>`), or null when the row names no reference material. */
  protected materialPage(row: RecipeViewRow): string[] | null {
    const id = materialIdForIngredient(row.className) ?? materialIdForIngredient(row.name);
    return id ? materialRoute(id) : null;
  }
}
