import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ScSelectOption } from '../../shared/sc-select.component';
import { ScSegmentOption, ScSegmentedComponent } from '../../shared/segmented-control.component';
import { hqIndustry, hqMining, hqSession } from '../hq-routes';
import { MATERIALS } from '../mining/data/work-order-reference';
import { MINING_HQ_CRUMB, MINING_LIST_CRUMB, MINING_PLAN_CRUMB } from '../mining/mining-orders.component';
import { MINING_HOST_STYLES, wireMiningPage } from '../mining/mining.ui';
import { oreFacts } from './data/industry-tables';

/** The steps of an evening, in the order of the work. Two of them belong to both activities. */
export type IndustryActivity = 'mining' | 'salvage';
export type IndustryStep = 'find' | 'rock' | 'worth' | 'refinery' | 'sell' | 'wreck' | 'runs';
export const INDUSTRY_STEPS: Readonly<Record<IndustryActivity, readonly IndustryStep[]>> = {
  mining: ['find', 'rock', 'worth', 'refinery', 'sell'],
  salvage: ['wreck', 'refinery', 'sell', 'runs'],
};
/** Query parameter of the two shared steps: which activity their step row shows (`?for=salvage`). */
export const INDUSTRY_FOR_PARAM = 'for';
export const activityOf = (raw: string | null | undefined): IndustryActivity => (raw === 'salvage' ? 'salvage' : 'mining');

const stepLink = (activity: IndustryActivity, step: IndustryStep) => ({
  commands: [hqIndustry(step)],
  queryParams: activity === 'salvage' && INDUSTRY_STEPS.mining.includes(step) ? { [INDUSTRY_FOR_PARAM]: activity } : undefined,
});

/**
 * The frame of every mining and salvage page: header, the switch between the two activities and the row of steps, all
 * real links. The page's own content goes below.
 */
@Component({
  selector: 'sc-industry-frame',
  standalone: true,
  imports: [RouterLink, TranslatePipe, PageHeaderComponent, ScActionDirective, ScSegmentedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header data-phone-crumb [crumbs]="crumbs" [title]="'industry.title.' + activity() | translate"
      [subtitle]="'industry.step.' + step() + '.sub' | translate" [rememberAs]="'industry.step.' + step() + '.label' | translate">
      <a phActions scAction tier="secondary" [routerLink]="sessionLink" data-link="session">{{ 'industry.toSession' | translate }}</a>
      <a phActions scAction tier="secondary" [routerLink]="ordersLink" data-link="orders">{{ 'industry.toOrders' | translate }}</a>
    </sc-page-header>
    <div class="nav">
      <sc-segmented [options]="activities" [value]="activity()" [ariaLabel]="'industry.activityAria' | translate" data-nav="activity" />
      <sc-segmented variant="chips" [options]="steps()" [value]="step()" [ariaLabel]="'industry.stepsAria' | translate" data-nav="steps" />
    </div>
    <ng-content />
  `,
  styles: [MINING_HOST_STYLES, `
    sc-page-header { display: block; margin-bottom: 16px; }
    .nav { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; margin-bottom: 16px; }
  `],
})
export class IndustryFrameComponent {
  readonly activity = input.required<IndustryActivity>();
  readonly step = input.required<IndustryStep>();

  protected readonly crumbs = [MINING_HQ_CRUMB, MINING_PLAN_CRUMB, MINING_LIST_CRUMB];
  protected readonly ordersLink = hqMining;
  protected readonly sessionLink = hqSession;
  protected readonly activities: readonly ScSegmentOption[] = (['mining', 'salvage'] as const).map((a) => ({
    value: a, labelKey: `industry.activity.${a}`, link: stepLink(a, INDUSTRY_STEPS[a][0]),
  }));
  protected readonly steps = computed<readonly ScSegmentOption[]>(() =>
    INDUSTRY_STEPS[this.activity()].map((s) => ({ value: s, labelKey: `industry.step.${s}.label`, link: stepLink(this.activity(), s) })),
  );

  constructor() {
    wireMiningPage();
  }
}

/** The ores and gems that can be mined, as select entries under their kind. */
export const ORE_OPTIONS: readonly ScSelectOption[] = (['ship', 'roc', 'fps'] as const).flatMap((kind) =>
  MATERIALS.filter((m) => oreFacts(m.id)?.kind === kind).map((m) => ({ value: m.id, labelKey: '', label: m.name, groupKey: `mining.kind.${kind}` })),
);

/** A typed number of a form field: null for an empty or unusable one, and never outside the bounds. */
export function typed(raw: string, min: number, max: number): number | null {
  const n = Number(raw.trim().replace(',', '.'));
  return raw.trim() !== '' && Number.isFinite(n) && n >= min && n <= max ? n : null;
}

/** What the mining and salvage pages share: cards, fields, the one big answer, lists. On top of MINING_SECTION_STYLES. */
export const INDUSTRY_STYLES = `
  :host { display: block; min-width: 0; }
  .stack { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
  .cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
  .fields { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 16px; min-width: 0; }
  .field { display: flex; flex-direction: column; gap: 4px; min-width: 180px; flex: 1 1 180px; }
  .field.narrow { min-width: 120px; flex: 0 1 160px; }
  /* Inputs as tall and round as the selects beside them; a button in the row sits on their middle. */
  .field .sc-input { min-height: 48px; border-radius: 8px; }
  .fields > .sc-action { margin-bottom: 6px; }
  .f-label { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .line { margin: 0; color: var(--sc-fg-1); }
  .small { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
  .lnk { color: var(--sc-accent); text-decoration: none; }
  .lnk:hover { text-decoration: underline; }
  .lnk:focus-visible { outline: 1px solid transparent; border-radius: 2px; box-shadow: var(--sc-focus-ring); }
  .warn { color: var(--sc-warning); }
  /* ds-new: answer block - one large verdict with its reason below, the left edge in the verdict's colour; StarUI has no "answer" yet. */
  .answer { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; border-left: 2px solid var(--sc-border); background: var(--sc-bg-1); }
  .answer[data-verdict='yes'] { border-left-color: var(--sc-success); }
  .answer[data-verdict='tight'], .answer[data-verdict='no'] { border-left-color: var(--sc-warning); }
  .answer p { margin: 0; }
  .verdict { color: var(--sc-fg-0); font-family: var(--sc-font-display); font-size: 1.25rem; font-weight: 600; }
  [data-verdict='yes'] > .verdict { color: var(--sc-success); }
  [data-verdict='tight'] > .verdict, [data-verdict='no'] > .verdict { color: var(--sc-warning); }
  .list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
  .list > li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; padding: 8px 0; border-top: 1px solid var(--sc-border); min-width: 0; }
  .list > li:first-child { border-top: 0; }
  .list .main { flex: 1 1 220px; min-width: 0; color: var(--sc-fg-0); font-weight: 600; overflow-wrap: anywhere; }
  .list .num { color: var(--sc-fg-0); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .list .full { flex: 1 1 100%; margin: 0; }
  /* ds-new: tag pill on the app's border token, like the trade routes' nearness tag; StarUI has no tag yet. */
  .tag { padding: 0 8px; border: 1px solid var(--sc-border); border-radius: 999px; color: var(--sc-fg-2); white-space: nowrap;
    font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); line-height: 22px; font-weight: 400; }
  .tag.on { color: var(--sc-accent); border-color: currentColor; }
  .tag.warn { color: var(--sc-warning); border-color: color-mix(in srgb, var(--sc-warning) 50%, transparent); }
  .foot { margin: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); max-width: var(--sc-measure); }
  .foot a { color: var(--sc-accent); }
  @media (max-width: 900px) { .cols { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 720px) { .field, .field.narrow { flex: 1 1 100%; } }
`;
