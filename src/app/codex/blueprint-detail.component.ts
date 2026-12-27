import { scrapInfo } from '../hq/data/scrap-info';
import { StarTriggerService } from '../verse/starmap/star-trigger.service';
import { toErrorKey } from '../core/describe-error';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { BlueprintDetail, CodexKind, CodexService, ResolvedEntity, pickLocalized } from './codex.service';
import { blueprintDisplayName, blueprintOutputName } from './blueprint-name';
import { CodexCategoryIconComponent } from './codex-category-icon.component';
import { ClassChipComponent } from '../shared/class-chip/class-chip.component';
import {
  BlueprintPayload,
  CodexBlueprintIngredient,
  Lang,
  QualityStatSummary,
} from './codex.types';
import {
  cleanLocaleValue,
  formatCraftTime,
  formatNumber,
  formatQuality,
  formatQuantity,
  hasQualityRequirement,
  humanizeBlueprintCategory,
  humanizeClassName,
  humanizeKey,
  ingredientRoleLabel,
  unescapeText,
} from './codex-format';
import { NeuroFieldDirective } from '../core/neuro-field.directive';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import { NavOriginService, PageCrumb, originTrail } from '../shared/page-header/nav-origin.service';
import { ItemPathComponent } from '../shared/item-path/item-path.component';
import { noteOpenedPage } from '../shell/merkliste/merkliste-opened';
import { pathLevelFor } from './path-level.util';
import { ItemPathService } from '../hq/data/item-path.service';
import { blueprintMissions } from './blueprint-missions';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { UndoToastService } from '../shared/undo-toast/undo-toast.service';
import { WishlistStore } from '../hq/data/wishlist.store';
import { blueprintMaterialWishes, clampWishQty } from '../hq/nachschub/nachschub.model';
import { BetaService } from '../core/beta.service';
import { materialIdForIngredient, materialRoute } from './materials/material-page.util';

@Component({
  selector: 'sc-blueprint-detail',
  standalone: true,
  imports: [ItemPathComponent, PageHeaderComponent, NeuroFieldDirective, RouterLink, TranslatePipe, CodexCategoryIconComponent, ClassChipComponent, ScActionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="detail-page">
      <sc-page-header [crumbs]="crumbs()" [rememberAs]="detail() ? displayName() : null" />

      @if (loading()) {
        <div class="sc-card skel-card sc-skel-field" scNeuroField></div>
      } @else if (error(); as err) {
        <div class="sc-card err" role="alert">
          <span><strong>{{ 'codex.error.title' | translate }}:</strong> {{ err | translate }}</span>
          <button type="button" scAction tier="secondary" class="retry" (click)="retry()">{{ 'codex.error.retry' | translate }}</button>
        </div>
      } @else if (!detail()) {
        <div class="sc-card empty">{{ 'codex.detail.notFound' | translate }}</div>
      } @else {
        <!-- Hero: the shared detail shape (styles.scss, DETAIL PAGE). A
             blueprint has no render of its own; the glyph is the one of what
             it crafts, so a weapon recipe reads as a weapon at a glance. -->
        <header class="hero sc-card sc-detail-hero">
          <figure class="sc-detail-hero__art icon-only">
            <sc-codex-icon [kind]="outputKind()" />
          </figure>
          <div class="sc-detail-hero__body">
            <span class="sc-kind-tag">{{ 'codex.kindSingular.blueprint' | translate }}</span>
            <h1 class="entity-name">{{ displayName() }}</h1>
            @if (outputEntity()?.manufacturerCode; as mfr) { <p class="sc-detail-mfr">{{ mfr }}</p> }
            <sc-class-chip class="cls" [value]="detail()!.classNameSlug" />
            <!-- Both nodes: the wishlist and the Sammlung (a collected blueprint). -->
            <sc-item-path class="path" kind="blueprint" [className]="detail()!.classNameSlug" [name]="displayName()" [level]="pathLevel()" />
            @if (facts().length > 0) {
              <ul class="sc-detail-facts">
                @for (f of facts(); track f.label) {
                  <li class="sc-detail-fact" [class.accent]="f.accent">
                    <span class="sc-detail-fact__label">{{ f.label }}</span>
                    <span class="sc-detail-fact__value">{{ f.value }}</span>
                  </li>
                }
              </ul>
            }
          </div>
        </header>

        @if (description(); as desc) {
          <section class="section sc-card sc-detail-block">
            <h2>{{ 'codex.detail.description' | translate }}</h2>
            <p class="desc">{{ desc }}</p>
          </section>
        }

        <!-- The contracts that award it (A9). Without that data nothing shows here. -->
        @if (missions(); as m) {
          <section class="section sc-card sc-detail-block missions">
            <h2>{{ 'blueprint.detail.missions' | translate }}</h2>
            <p class="quality-note muted">{{ 'blueprint.detail.missionsNote' | translate }}</p>
            <ul class="ingredient-list mission-list">
              @for (row of m.rows; track row.className; let first = $first) {
                <li class="ingredient-row mission-row">
                  <div class="ing-info">
                    <a class="ing-name link" [routerLink]="row.link">{{ row.title }}</a>
                    @if (row.meta; as meta) { <span class="mission-meta">{{ meta }}</span> }
                  </div>
                  @if (first) {
                    <a scAction tier="secondary" class="to-mission" [routerLink]="row.link">{{ 'blueprint.detail.toMission' | translate }}</a>
                  }
                </li>
              }
            </ul>
            @if (m.more > 0) {
              <p class="muted mission-more">{{ 'blueprint.detail.missionsMore' | translate: { count: m.more } }}</p>
            }
          </section>
        }

        <!-- What goes in, and what comes out of it: side by side on a wide
             frame, stacked below 1120px (the shared .analysis-grid in
             styles.scss). The page itself runs the full frame. -->
        <div class="analysis-grid" [class.single]="!(outputInfo() || qualityStats().length > 0)">
          <div class="analysis-col">
            <!-- Ingredients -->
            <div class="section sc-card sc-detail-block">
              <h2>{{ 'blueprint.detail.ingredients' | translate }}</h2>
              @if (wishableMaterial().length > 0) {
                <!-- "Material xN auf die Wunschliste" (concept nachschub-hq r3 d2-s10): N crafts put the blueprint and every
                     ingredient on the wishlist, grouped there as "für <Blaupause> craften". -->
                <div class="wish-mat">
                  <span class="st" role="group" [attr.aria-label]="'blueprintWish.craftTimes' | translate">
                    <button type="button" [disabled]="craftTimes() <= 1" [attr.aria-label]="'pathCtl.less' | translate" (click)="craftTimes.set(craftTimes() - 1)">−</button>
                    <b>{{ craftTimes() }}</b>
                    <button type="button" [disabled]="craftTimes() >= 99" [attr.aria-label]="'pathCtl.more' | translate" (click)="craftTimes.set(craftTimes() + 1)">+</button>
                  </span>
                  <button type="button" scAction tier="secondary" [busy]="wishBusy()" (click)="wishMaterial()">
                    <span>{{ 'blueprintWish.button' | translate: { n: craftTimes() } }}</span>
                  </button>
                </div>
                @if (wishError(); as e) { <p class="wish-err" role="alert">{{ e | translate }}</p> }
              }
              @if (ingredients().length === 0) {
                <p class="muted">{{ 'blueprint.detail.noIngredients' | translate }}</p>
              } @else {
                <div class="ingredient-list">
                  @for (ing of ingredients(); track ing.ingredientIndex) {
                    <div class="ingredient-row" [class.unresolved]="!ing.ingredientClassName">
                      <!-- Resources are SCU in the recipe data (audit L29), items are pieces. -->
                      <div class="ing-qty">@if (ing.unit === 'count') {× }<span class="q">{{ formatQuantity(ing.quantity) }}</span>@if (ing.unit !== 'count') {<span class="ing-unit"> {{ 'blueprint.detail.unitScu' | translate }}</span>}</div>
                      <div class="ing-info">
                        @if (ing.ingredientClassName && ing.entityKind) {
                          <a class="ing-name link"
                             [routerLink]="['/codex', ing.entityKind, ing.ingredientClassName]">
                            {{ ingredientName(ing) }}
                          </a>
                        } @else if (shell() && materialPage(ing.ingredientClassName); as to) {
                          <!-- Beta shell only (r9-d-mining): a material of the refinery reference links to its page. -->
                          <a class="ing-name link" [routerLink]="to" data-out="material-link">{{ ingredientName(ing) }}</a>
                        } @else if (ing.ingredientClassName) {
                          <span class="ing-name">{{ ingredientName(ing) }}</span>
                        } @else {
                          <span class="ing-name muted">{{ 'blueprint.detail.unresolved' | translate }}</span>
                        }
                        <!-- The class name is a secondary line, and only when it says
                             something the name does not ("Agricium Agricium", L29). -->
                        @if (showClassLine(ing)) {
                          <sc-class-chip class="ing-cls" [value]="ing.ingredientClassName!" />
                        }
                        <div class="ing-meta">
                          @if (roleLabel(ing); as role) {
                            <span class="badge role">{{ role }}</span>
                          }
                          @if (hasQualityRequirement(ing.minQuality)) {
                            <span class="badge quality">{{ 'blueprint.detail.minQuality' | translate }}: {{ formatQuality(ing.minQuality) }}</span>
                          }
                        </div>
                      </div>
                    </div>
                  }
                </div>
              }
            </div>
          </div>

          @if (outputInfo() || qualityStats().length > 0) {
            <div class="analysis-col">
              <!-- Output -->
              @if (outputInfo(); as out) {
                <div class="section sc-card sc-detail-block">
                  <h2>{{ 'blueprint.detail.output' | translate }}</h2>
                  <div class="output-row">
                    <div class="ing-qty">× {{ formatQuantity(out.quantity) }}</div>
                    <div class="ing-info">
                      @if (out.className && out.entityKind) {
                        <a class="ing-name link"
                           [routerLink]="['/codex', out.entityKind, out.className]">
                          {{ out.name }}
                        </a>
                      } @else {
                        <span class="ing-name">{{ out.name }}</span>
                      }
                      @if (out.className) {
                        <sc-class-chip class="ing-cls" [value]="out.className" />
                      }
                    </div>
                  </div>
                </div>
              }

              <!-- Static quality summary (v2: interactive sliders) -->
              @if (qualityStats().length > 0) {
                <div class="section sc-card sc-detail-block">
                  <h2>{{ 'blueprint.detail.qualitySummary' | translate }}</h2>
                  <p class="quality-note muted">{{ 'blueprint.detail.qualityNote' | translate }}</p>
                  <div class="quality-table">
                    @for (qs of qualityStats(); track qs.stat) {
                      <div class="quality-row" [class.primary]="qs.primary">
                        <span class="q-label">{{ humanizeKey(qs.stat) }}</span>
                        <span class="q-val">
                          {{ qs.baseValue != null ? formatNumber(qs.baseValue) + (qs.unit ? ' ' + qs.unit : '') : ('codex.detail.naValue' | translate) }}
                        </span>
                        @if (qs.primary) {
                          <span class="q-primary-badge">{{ 'blueprint.detail.primary' | translate }}</span>
                        }
                      </div>
                    }
                  </div>
                </div>
              }
            </div>
          }
        </div>
      }
    </section>
  `,
  styles: [`
    .wish-mat { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 0 0 12px; }
    .wish-mat .st { display: inline-flex; align-items: center; gap: 2px; }
    .wish-mat .st button { width: max(30px, var(--sc-tap-min, 0px)); height: max(30px, var(--sc-tap-min, 0px)); padding: 0; cursor: pointer; font: inherit; border: 1px solid var(--sc-border); border-radius: 8px; background: none; color: var(--sc-fg-1); }
    .wish-mat .st button:hover:not(:disabled) { color: var(--sc-accent); border-color: var(--sc-accent); }
    .wish-mat .st button:disabled { opacity: 0.4; cursor: default; }
    .wish-mat .st button:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .wish-mat .st b { min-width: 32px; text-align: center; font-weight: 500; font-variant-numeric: tabular-nums; }
    :host { display: block; }
    /* The full page frame (styles.scss, "PAGE FRAME") — no width of its own;
       the sections below share it in two columns. */
    .detail-page { display: flex; flex-direction: column; gap: 16px; padding-bottom: 80px; }
    /* Section cards: the global .sc-card (density padding) + .sc-detail-block. */
    .skel-card { min-height: 200px; }
    .desc { margin: 0; color: var(--sc-fg-1); white-space: pre-wrap; line-height: 1.55; max-width: var(--sc-measure); }
    .ing-cls { align-self: flex-start; }
    .path { margin-top: 4px; }

    .ingredient-list { display: flex; flex-direction: column; gap: 8px; }
    .mission-list { list-style: none; margin: 0; padding: 0; }
    .mission-row { align-items: center; flex-wrap: wrap; }
    .mission-meta { font-size: 0.8rem; color: var(--sc-fg-2); }
    .mission-more { margin: 10px 0 0; font-size: 0.85rem; }
    .wish-err { margin: 0 0 var(--sc-space-2, 8px); color: var(--sc-warning); font-size: 0.85rem; }
    .ing-unit { font-size: 0.8125rem; font-weight: 600; letter-spacing: 0.04em; color: var(--sc-fg-2); }
    .ingredient-row, .output-row {
      display: flex; gap: 14px; align-items: flex-start;
      padding: 10px 12px; border-radius: 8px;
      background: var(--sc-bg-0); border: 1px solid var(--sc-border);
    }
    .ingredient-row.unresolved { opacity: 0.6; border-style: dashed; }
    .ing-qty { font-size: 1.1rem; font-weight: 700; color: var(--sc-accent); font-family: var(--sc-font-display); min-width: 36px; text-align: center; padding-top: 2px; }
    .ing-info { display: flex; flex-direction: column; gap: 4px; flex: 1; }
    .ing-name { font-size: 0.92rem; font-weight: 600; color: var(--sc-fg-0); }
    .ing-name.link { color: var(--sc-accent); text-decoration: none; }
    .ing-name.link:hover { text-decoration: underline; }
    .ing-meta { display: flex; flex-wrap: wrap; gap: 5px; }

    .badge { font-size: max(0.66rem, var(--sc-fs-floor)); padding: 2px 7px; border-radius: 999px; background: color-mix(in srgb, var(--sc-accent) 14%, transparent); color: var(--sc-fg-0); border: 1px solid color-mix(in srgb, var(--sc-accent) 30%, transparent); }
    /* Every ingredient names its slot, so the slot badge stays quiet; the rare
       real quality requirement is the one a crafter has to act on. */
    .badge.role { background: var(--sc-bg-2); border-color: var(--sc-border); color: var(--sc-fg-1); }
    .badge.quality { background: color-mix(in srgb, var(--sc-warning) 16%, transparent); border-color: color-mix(in srgb, var(--sc-warning) 40%, transparent); }

    .quality-note { font-size: max(0.74rem, var(--sc-fs-floor)); color: var(--sc-fg-2); margin: -6px 0 12px; font-style: italic; }
    .quality-table { display: flex; flex-direction: column; gap: 6px; }
    .quality-row {
      display: flex; align-items: center; gap: 12px;
      padding: 8px 12px; border-radius: 4px;
      background: var(--sc-bg-0); border: 1px solid var(--sc-border);
    }
    .quality-row.primary { border-color: color-mix(in srgb, var(--sc-accent) 40%, transparent); }
    .q-label { flex: 1; font-size: 0.88rem; color: var(--sc-fg-1); }
    .q-val { font-weight: 600; font-family: var(--sc-font-display); color: var(--sc-fg-0); }
    .q-primary-badge { font-size: max(0.6rem, var(--sc-fs-floor)); padding: 2px 6px; border-radius: 999px; background: color-mix(in srgb, var(--sc-accent) 18%, transparent); color: var(--sc-accent); border: 1px solid color-mix(in srgb, var(--sc-accent) 40%, transparent); text-transform: uppercase; letter-spacing: 0.06em; }

    .muted { color: var(--sc-fg-2); }
    .empty { text-align: center; padding: 40px 20px; color: var(--sc-fg-1); }
    .err { color: var(--sc-danger); padding: 16px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .err .retry { margin-left: auto; }

  `],
})
export class BlueprintDetailComponent implements OnInit {
  /** The beta shell: the link from an ore ingredient to its material page is a beta-view addition (r9-d-mining). */
  protected readonly shell = inject(BetaService).isEnabled('shell');
  private readonly stars = inject(StarTriggerService);
  private readonly navOrigin = inject(NavOriginService);
  /** Codex › where the reader came from, else the blueprint index. */
  readonly crumbs = computed<PageCrumb[]>(() => {
    this.detail();
    return originTrail(this.navOrigin, {
      labelKey: 'codex.kinds.blueprint', link: '/codex/index', queryParams: { kind: 'blueprint' },
    });
  });
  private readonly itemPath = inject(ItemPathService);
  /** Signed in: always the two stations (R5 r5-d-bauplan); signed out the full form only from Planen or a set (D2). */
  protected readonly pathLevel = computed(() => {
    const d = this.detail();
    return d ? pathLevelFor(this.navOrigin, this.itemPath.state('blueprint', d.classNameSlug, null)().signedIn) : 'secondary';
  });
  readonly svc = inject(CodexService);
  private readonly route = inject(ActivatedRoute);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly detail = signal<BlueprintDetail | null>(null);
  readonly loading = signal(true);
  /** i18n key, never raw text. */
  readonly error = signal<string | null>(null);
  /** Bumped per load, so a late answer for an earlier blueprint never lands on a newer one. */
  private loadSeq = 0;

  // Expose format helpers for template use
  readonly formatCraftTime = formatCraftTime;
  readonly formatQuality = formatQuality;
  readonly formatNumber = formatNumber;
  readonly formatQuantity = formatQuantity;
  readonly hasQualityRequirement = hasQualityRequirement;
  readonly humanizeKey = humanizeKey;

  private get payload(): BlueprintPayload | null {
    const d = this.detail();
    if (!d) return null;
    return (d.row['payload'] as BlueprintPayload) ?? null;
  }

  private get lang(): Lang {
    const l = this.translate.getCurrentLang() ?? 'en';
    return (l === 'de' ? 'de' : 'en') as Lang;
  }

  readonly displayName = computed(() => {
    const p = this.payload;
    if (!p) return '';
    // One name source for every place that lists blueprints (blueprint-name.ts): the material page and the
    // craftable list name a blueprint exactly like this page does.
    return blueprintDisplayName(
      {
        className: this.detail()?.classNameSlug ?? '',
        payloadName: p.name ?? null,
        nameLocalized: this.detail()?.row['name_localized'] as string | null,
        output: this.outputEntity(),
      },
      this.lang,
    );
  });

  /** The crafted thing's catalogue name once resolved ('' until then, or when the catalogue has none). */
  private readonly outputName = computed(() => blueprintOutputName(this.outputEntity(), this.lang));

  readonly description = computed(() => {
    const p = this.payload;
    if (!p?.description) return '';
    return unescapeText(pickLocalized(p.description, this.lang));
  });

  readonly facts = computed(() => {
    const d = this.detail();
    const p = this.payload;
    if (!d || !p) return [];
    const facts: { label: string; value: string; accent?: boolean }[] = [];
    const t = (key: string) => this.translate.instant(key);

    const cat = d.row['category'] as string | null;
    if (cat) {
      // CIG buckets are open-ended — fall back to a humanized label rather than
      // printing the raw i18n key when a new one shows up.
      const key = `blueprint.category.${cat}`;
      const label = t(key);
      facts.push({
        label: t('blueprint.filters.category'),
        value: label && label !== key ? label : humanizeBlueprintCategory(cat),
      });
    }
    const tier = d.row['tier'] as number | null;
    if (tier != null) {
      facts.push({ label: t('blueprint.detail.tier'), value: String(tier), accent: true });
    }
    const craftSec = d.row['craft_time_seconds'] as number | null;
    const craftFormatted = formatCraftTime(craftSec);
    if (craftFormatted) {
      facts.push({ label: t('blueprint.detail.craftTime'), value: craftFormatted, accent: true });
    }
    const dismantleSec = d.row['dismantle_time_seconds'] as number | null;
    const dismantleFormatted = formatCraftTime(dismantleSec);
    if (dismantleFormatted) {
      facts.push({ label: t('blueprint.detail.dismantleTime'), value: dismantleFormatted });
    }
    const yieldLines = scrapInfo({ dismantle_yield: d.row['dismantle_yield'] }).yield;
    if (yieldLines?.length) {
      // Amounts are SCU per material (extractor: dismantleYield); the first four read in the facts strip.
      facts.push({
        label: t('blueprint.detail.dismantleYield'),
        value: yieldLines.slice(0, 4)
          .map((l) => `${humanizeClassName(l.material)} ${formatNumber(l.amount)} SCU`).join(' · ')
          + (yieldLines.length > 4 ? ' …' : ''),
      });
    }
    const outQty = d.row['output_quantity'] as number | null;
    if (outQty != null && outQty !== 1) {
      facts.push({ label: t('blueprint.detail.outputQty'), value: formatQuantity(outQty) });
    }
    return facts;
  });

  /** The missions that award it, best first; null while the build holds no such link. */
  readonly missions = computed(() => blueprintMissions(this.payload?.missionSource, this.lang));

  readonly ingredients = computed((): CodexBlueprintIngredient[] => {
    return this.detail()?.ingredients ?? [];
  });

  readonly outputInfo = computed(() => {
    const d = this.detail();
    const p = this.payload;
    if (!d || !p) return null;
    const className = (d.row['output_class_name'] as string | null) ?? p.outputClassName ?? null;
    if (!className) return null;
    const qty = (d.row['output_quantity'] as number | null) ?? p.outputQuantity ?? 1;
    // The payload holds the class name only; the resolved entity (loaded after
    // the blueprint) adds its readable name and its kind, which makes the
    // output a link into its own Codex page.
    const e = this.outputEntity();
    const resolved = e?.className === className ? e : null;
    const name =
      (resolved?.name ? pickLocalized(resolved.name, this.lang) : '') ||
      cleanLocaleValue(resolved?.nameLocalized) ||
      humanizeClassName(className);
    return { className, quantity: qty, name, entityKind: (resolved?.kind ?? null) as string | null };
  });

  /** What the blueprint crafts, resolved in the catalog; null until known (or unknown). */
  readonly outputEntity = signal<ResolvedEntity | null>(null);
  /** The hero glyph: the crafted thing's kind, the generic glyph while unknown. */
  readonly outputKind = computed<CodexKind>(() => this.outputEntity()?.kind ?? 'blueprint');

  readonly qualityStats = computed((): QualityStatSummary[] => {
    return this.payload?.qualityStats ?? [];
  });

  // ── "Material ×N auf die Wunschliste" ──
  /** Resolved on first use: drawing a blueprint page does not build the wishlist store (and its Supabase client). */
  private readonly storeInjector = inject(Injector);
  private get wishStore(): WishlistStore {
    return this.storeInjector.get(WishlistStore);
  }
  private readonly undoToast = inject(UndoToastService);
  protected readonly craftTimes = signal(1);
  protected readonly wishBusy = signal(false);
  /** i18n key of a failed "Material ×N" write; the success toast only comes when every write landed. */
  protected readonly wishError = signal<string | null>(null);
  /** The ingredients that can be wished: the ones the catalogue resolved to a class name. */
  protected readonly wishableMaterial = computed(() =>
    this.ingredients()
      .filter((i) => !!i.ingredientClassName && i.quantity > 0)
      .map((i) => ({ className: i.ingredientClassName as string, name: this.ingredientName(i), perBlueprint: i.quantity })),
  );

  /** N more crafts: the blueprint's group quantity rises by N and its material is set from the total; one undo toast. */
  protected async wishMaterial(): Promise<void> {
    const d = this.detail();
    if (!d || this.wishBusy()) return;
    this.wishBusy.set(true);
    this.wishError.set(null);
    try {
      // One multiplier: the blueprint's wished quantity is the group quantity N (what is already there plus this
      // click), and every material is SET to ceil(N x perBlueprint) from that total - never added per click, so
      // fractional amounts do not round up again with each click.
      const times = this.craftTimes();
      const current = this.wishStore.qtyOf('blueprint', d.classNameSlug, this.displayName(), null);
      const total = clampWishQty(current + times);
      const entries = [
        { kind: 'blueprint', className: d.classNameSlug, name: this.displayName(), forClassName: null as string | null, qty: total },
        ...blueprintMaterialWishes(d.classNameSlug, this.wishableMaterial(), total).map((w) => ({ kind: w.kind, className: w.className, name: w.name, forClassName: w.forClassName ?? null, qty: w.qty })),
      ];
      const before = entries.map((e) => this.wishStore.qtyOf(e.kind, e.className, e.name, e.forClassName));
      const results: boolean[] = [];
      for (const e of entries) results.push(await this.wishStore.setQty({ kind: e.kind, className: e.className, name: e.name, forClassName: e.forClassName }, e.qty));
      if (results.includes(false)) {
        // Say so, and take back what did land: a half-filled list under a success toast is worse than none.
        for (const [i, e] of entries.entries()) {
          if (results[i]) await this.wishStore.setQty({ kind: e.kind, className: e.className, name: e.name, forClassName: e.forClassName }, before[i]);
        }
        this.wishError.set('errors.generic');
        return;
      }
      this.undoToast.offer({
        messageKey: 'blueprintWish.done',
        messageParams: { n: times, name: this.displayName() },
        commit: () => undefined,
        onUndo: () => {
          void (async () => {
            for (const [i, e] of entries.entries()) {
              await this.wishStore.setQty({ kind: e.kind, className: e.className, name: e.name, forClassName: e.forClassName }, before[i]);
            }
          })();
        },
      });
    } finally {
      this.wishBusy.set(false);
    }
  }

  /** The material page of an ore ingredient (`/codex/materials/<id>`), or null when it is no reference material. */
  protected materialPage(className: string | null): string[] | null {
    const id = materialIdForIngredient(className);
    return id ? materialRoute(id) : null;
  }

  ingredientName(ing: CodexBlueprintIngredient): string {
    return (
      cleanLocaleValue(ing.nameLocalized) ||
      humanizeClassName(ing.ingredientClassName)
    );
  }

  /** Whether the raw class name adds anything below the display name. */
  showClassLine(ing: CodexBlueprintIngredient): boolean {
    const cls = ing.ingredientClassName;
    if (!cls) return false;
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
    return norm(cls) !== norm(this.ingredientName(ing));
  }

  /** The slot badge — CIG's slot name, readable; '' when the row names none. */
  roleLabel(ing: CodexBlueprintIngredient): string {
    return ingredientRoleLabel(ing.role, (key) => this.translate.instant(key));
  }

  /**
   * Params are SUBSCRIBED, not snapshotted: the router reuses this page when
   * one blueprint leads to another — the header's poly search, back/forward
   * between two blueprint pages — so a snapshot read leaves the new URL over
   * the old blueprint. The first emission is synchronous, so a deep link
   * loads exactly as before.
   */
  ngOnInit(): void {
    void this.stars.earn('cx-blueprint');
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      void this.load(params.get('className') ?? '');
    });
  }

  /** Loads the blueprint the route asked for last again — the error card's retry. */
  retry(): void {
    void this.load(this.lastClassName);
  }

  private lastClassName = '';

  private async load(className: string): Promise<void> {
    this.lastClassName = className;
    const seq = ++this.loadSeq;
    this.detail.set(null);
    this.outputEntity.set(null);
    this.error.set(null);
    this.loading.set(true);
    try {
      const result = await this.svc.getBlueprint(className);
      if (seq !== this.loadSeq) return;
      this.detail.set(result);
      if (result) noteOpenedPage({ kind: 'blueprint', className: result.classNameSlug, title: this.displayName(), manufacturerCode: null });
      void this.resolveOutput(seq);
    } catch (err) {
      if (seq !== this.loadSeq) return;
      this.error.set(toErrorKey('codex', 'blueprint', err, { className }));
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }

  /**
   * Best effort: an output the catalog cannot resolve keeps its humanized name
   * and stays a plain line — the recipe itself is still complete.
   */
  private async resolveOutput(seq: number): Promise<void> {
    const out = this.outputInfo();
    if (!out?.className) return;
    try {
      const map = await this.svc.resolveEntities([out.className]);
      if (seq !== this.loadSeq) return;
      this.outputEntity.set(map.get(out.className) ?? null);
      // The recent-pages row was written with the slug name before the lookup; write it again with the real one.
      const d = this.detail();
      if (d && this.outputName()) noteOpenedPage({ kind: 'blueprint', className: d.classNameSlug, title: this.displayName(), manufacturerCode: null });
    } catch {
      /* the plain humanized line stays */
    }
  }
}
