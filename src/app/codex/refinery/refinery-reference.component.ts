import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { CODEX_ROOT_CRUMB } from '../../shared/page-header/nav-origin.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { ScSegmentOption, ScSegmentedComponent } from '../../shared/segmented-control.component';
import { hqMining } from '../../hq/hq-routes';
import {
  BASE_RECOVERY, DATA_SOURCES, FEE_PER_SCU, MINING_MATERIALS, MINUTES_PER_SCU, MaterialGroup, MiningMaterial, REFINERIES,
  REFINING_METHODS, RefiningMethod, YIELD_FACTOR, materialById, methodById, refineryById,
} from '../../hq/mining/mining-proto.data';
import { MiningNumberPipe, SampleTagComponent } from '../../hq/mining/mining-proto.ui';

type RefTab = 'materials' | 'methods' | 'refineries' | 'sources';

/**
 * PROTOTYPE (concept/mining-crew-ops): Codex ▸ Raffinerie & Material — the
 * static half of mining: materials, the nine refining methods, station bonuses
 * and a yield calculator. All numbers are SAMPLE until the uploader projects
 * `RefiningProcess` / `ResourceType` and the UEX proxy delivers prices and
 * bonuses; the "Datenquellen" tab says where each will come from.
 */
@Component({
  selector: 'sc-refinery-reference',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective, PageHeaderComponent, ScSelectComponent, ScSegmentedComponent, MiningNumberPipe, SampleTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header [crumbs]="crumbs" [eyebrow]="'mining.ref.eyebrow' | translate" [title]="'mining.ref.title' | translate"
      [subtitle]="'mining.ref.subtitle' | translate">
      <a phActions scAction tier="secondary" [routerLink]="ordersLink">{{ 'mining.ref.toOrders' | translate }}</a>
    </sc-page-header>

    <!-- Yield calculator: the one question first -->
    <section class="sc-card calc" aria-labelledby="rf-calc">
      <h2 id="rf-calc" class="sec-h">{{ 'mining.ref.calc.title' | translate }} <sc-sample-tag /></h2>
      <div class="calc-grid">
        <div class="field">
          <span class="f-label">{{ 'mining.edit.material' | translate }}</span>
          <sc-select [options]="oreOptions" [value]="cMat()" [allowEmpty]="false" [ariaLabel]="'mining.edit.material' | translate" (valueChange)="cMat.set($event ?? 'quantanium')" />
        </div>
        <label class="field">
          <span class="f-label">{{ 'mining.ref.calc.raw' | translate }}</span>
          <span class="qty"><input class="sc-input" type="number" min="0" max="9999" [value]="cScu()" (input)="cScu.set(num($any($event.target).value))" /><span class="unit">{{ 'mining.unit.scu' | translate }}</span></span>
        </label>
        <div class="field">
          <span class="f-label">{{ 'mining.edit.method' | translate }}</span>
          <sc-select [options]="methodOptions" [value]="cMethod()" [allowEmpty]="false" [ariaLabel]="'mining.edit.method' | translate" (valueChange)="cMethod.set($event ?? 'dinyx')" />
        </div>
        <div class="field">
          <span class="f-label">{{ 'mining.edit.refinery' | translate }}</span>
          <sc-select [options]="refineryOptions" [value]="cRef()" [allowEmpty]="false" [ariaLabel]="'mining.edit.refinery' | translate" (valueChange)="cRef.set($event ?? 'hur-l2')" />
        </div>
      </div>
      @let r = calc();
      <dl class="result">
        <div><dt>{{ 'mining.detail.refined' | translate }}</dt><dd>{{ r.refined | mpNum }} <small>{{ 'mining.unit.scu' | translate }}</small></dd></div>
        <div><dt>{{ 'mining.payout.fee' | translate }}</dt><dd>{{ r.fee | mpNum }} <small>aUEC</small></dd></div>
        <div><dt>{{ 'mining.edit.timer' | translate }}</dt><dd>{{ r.minutes | mpNum }} <small>{{ 'mining.unit.min' | translate }}</small></dd></div>
        <div class="net"><dt>{{ 'mining.ref.calc.profit' | translate }}</dt><dd>{{ r.profit | mpNum }} <small>aUEC</small></dd></div>
      </dl>
      <p class="hint">{{ 'mining.ref.calc.formula' | translate: { base: base * 100 } }}</p>
    </section>

    <div class="tabs">
      <sc-segmented [options]="tabs" [value]="tab()" [ariaLabel]="'mining.ref.tabsAria' | translate" (valueChange)="tab.set($any($event))" />
    </div>

    @switch (tab()) {
      @case ('materials') {
        <section class="sc-card sec" aria-labelledby="rf-mat">
          <div class="sec-top">
            <h2 id="rf-mat" class="sec-h">{{ 'mining.ref.tab.materials' | translate }}</h2>
            <sc-segmented variant="chips" [options]="groups" [value]="group()" [ariaLabel]="'mining.ref.groupAria' | translate" (valueChange)="group.set($any($event))" />
            <sc-sample-tag />
          </div>
          <div class="sc-table-scroll">
            <table>
              <thead><tr>
                <th scope="col">{{ 'mining.edit.material' | translate }}</th>
                <th scope="col">{{ 'mining.ref.from' | translate }}</th>
                <th scope="col">{{ 'mining.ref.rarity' | translate }}</th>
                <th scope="col" class="num">{{ 'mining.ref.price' | translate }}</th>
                <th scope="col">{{ 'mining.ref.best' | translate }}</th>
              </tr></thead>
              <tbody>
                @for (m of materials(); track m.id) {
                  <tr>
                    <th scope="row">
                      {{ m.name }}
                      @if (m.noteKey) { <span class="note">{{ m.noteKey | translate }}</span> }
                    </th>
                    <td><span class="chips">@for (k of m.kinds; track k) { <span class="chip">{{ 'mining.kind.' + k | translate }}</span> }</span></td>
                    <td><span class="dots" [attr.aria-label]="'mining.ref.rarityOf' | translate: { n: m.rarity }">@for (d of five; track d) { <i [class.on]="d <= m.rarity"></i> }</span></td>
                    <td class="num">{{ m.price | mpNum }}</td>
                    <td>
                      @if (bestFor(m); as b) { <span class="best">{{ b.name }} <b class="up">+{{ b.bonus * 100 | mpNum }} %</b></span> }
                      @else { <span class="muted">{{ m.group === 'ore' ? '–' : ('mining.ref.noRefine' | translate) }}</span> }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
      @case ('methods') {
        <section class="sc-card sec" aria-labelledby="rf-met">
          <div class="sec-top"><h2 id="rf-met" class="sec-h">{{ 'mining.ref.tab.methods' | translate }}</h2><sc-sample-tag /></div>
          <p class="hint">{{ 'mining.ref.methodsHint' | translate }}</p>
          <div class="sc-table-scroll">
            <table>
              <thead><tr>
                <th scope="col">{{ 'mining.edit.method' | translate }}</th>
                <th scope="col">{{ 'mining.ref.yield' | translate }}</th>
                <th scope="col">{{ 'mining.ref.cost' | translate }}</th>
                <th scope="col">{{ 'mining.ref.speed' | translate }}</th>
                <th scope="col" class="num">{{ 'mining.ref.factor' | translate }}</th>
                <th scope="col" class="num">{{ 'mining.ref.feePerScu' | translate }}</th>
              </tr></thead>
              <tbody>
                @for (me of methods; track me.id) {
                  <tr>
                    <th scope="row">{{ me.name }}</th>
                    <td><span class="meter" [attr.data-tier]="me.yieldTier">{{ 'mining.tier.' + me.yieldTier | translate }}</span></td>
                    <td><span class="meter" [attr.data-tier]="me.costTier">{{ 'mining.tierCost.' + me.costTier | translate }}</span></td>
                    <td><span class="meter" [attr.data-tier]="me.speedTier">{{ 'mining.tierSpeed.' + me.speedTier | translate }}</span></td>
                    <td class="num">× {{ factorOf(me) | mpNum: 2 }}</td>
                    <td class="num">{{ feeOf(me) | mpNum }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
      @case ('refineries') {
        <section class="sc-card sec" aria-labelledby="rf-ref">
          <div class="sec-top"><h2 id="rf-ref" class="sec-h">{{ 'mining.ref.tab.refineries' | translate }}</h2><sc-sample-tag /></div>
          <ul class="stations">
            @for (s of refineries; track s.id) {
              <li class="station">
                <span class="st-name">{{ s.name }}</span>
                <span class="st-sys">{{ 'mining.ref.system.' + s.system | translate }}</span>
                <span class="chips">
                  @for (b of bonusesOf(s.bonus); track b.id) {
                    <span class="chip" [class.up]="b.v > 0" [class.down]="b.v < 0">{{ b.name }} {{ b.v > 0 ? '+' : '−' }}{{ abs(b.v) * 100 | mpNum }} %</span>
                  }
                </span>
              </li>
            }
          </ul>
        </section>
      }
      @case ('sources') {
        <section class="sc-card sec" aria-labelledby="rf-src">
          <h2 id="rf-src" class="sec-h">{{ 'mining.ref.tab.sources' | translate }}</h2>
          <p class="hint">{{ 'mining.ref.sourcesHint' | translate }}</p>
          <ul class="sources">
            @for (d of sources; track d.topicKey) {
              <li>
                <span class="src-state" [attr.data-state]="d.state">{{ 'mining.ref.state.' + d.state | translate }}</span>
                <span class="src-topic">{{ d.topicKey | translate }}</span>
                <code>{{ d.source }}</code>
              </li>
            }
          </ul>
        </section>
      }
    }
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .sc-table-scroll { max-width: 100%; min-width: 0; }
    .calc, .sec { display: flex; flex-direction: column; gap: 12px; padding: 16px 20px; margin-top: 16px; min-width: 0; }
    .sec-h { display: flex; align-items: center; gap: 12px; margin: 0; font-family: var(--sc-font-display); font-size: 1.0625rem; color: var(--sc-fg-0); font-weight: 600; }
    .calc .sec-h sc-sample-tag { margin-left: auto; }
    .sec-top { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
    .sec-top sc-sample-tag { margin-left: auto; }
    .calc-grid { display: grid; grid-template-columns: 1.2fr 0.8fr 1.2fr 1.4fr; gap: 12px; }
    .field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .f-label { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .qty { display: inline-flex; align-items: center; gap: 8px; }
    .qty .sc-input { text-align: right; font-variant-numeric: tabular-nums; }
    .unit { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .result { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 0; }
    .result div { display: flex; flex-direction: column; gap: 2px; padding: 8px 12px; border: 1px solid var(--sc-border); border-radius: 4px; background: var(--sc-bg-1); }
    .result dt { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .result dd { margin: 0; color: var(--sc-fg-0); font-weight: 600; font-variant-numeric: tabular-nums; }
    .result small { color: var(--sc-fg-2); font-weight: 400; }
    .result .net { border-color: var(--sc-accent); }
    .result .net dd { color: var(--sc-accent); font-size: 1.125rem; }
    .hint { margin: 0; color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); max-width: var(--sc-measure); }
    .tabs { margin-top: 24px; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--sc-border); white-space: nowrap; vertical-align: middle; }
    thead th { color: var(--sc-fg-2); font-weight: 400; font-size: max(0.8125rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.06em; }
    tbody th { color: var(--sc-fg-0); font-weight: 600; }
    td { color: var(--sc-fg-1); }
    .num { text-align: right; }
    .note { display: block; font-weight: 400; color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); white-space: normal; }
    .chips { display: inline-flex; gap: 4px; flex-wrap: wrap; }
    .chip { padding: 0 8px; border: 1px solid var(--sc-border); border-radius: 999px; font-size: max(0.8125rem, var(--sc-fs-floor)); color: var(--sc-fg-1); line-height: 1.6; white-space: nowrap; }
    .chip.up { border-color: color-mix(in srgb, var(--sc-success) 60%, transparent); color: var(--sc-success); }
    .chip.down { border-color: color-mix(in srgb, var(--sc-warning) 60%, transparent); color: var(--sc-warning); }
    .dots { display: inline-flex; gap: 4px; }
    /* ds-ok: rarity dots are a non-text mark (6px), like the class pips elsewhere. */
    .dots i { width: 6px; height: 6px; border-radius: 999px; background: var(--sc-bg-3); }
    .dots i.on { background: var(--sc-accent); }
    .best b.up { color: var(--sc-success); font-weight: 600; }
    .muted { color: var(--sc-fg-2); }
    .meter { display: inline-flex; align-items: center; gap: 8px; }
    .meter::before { content: ''; width: 48px; height: 4px; border-radius: 999px;
      background: linear-gradient(90deg, var(--sc-accent) var(--w), var(--sc-bg-3) var(--w)); }
    .meter[data-tier='1'] { --w: 100%; }
    .meter[data-tier='2'] { --w: 66%; }
    .meter[data-tier='3'] { --w: 33%; }
    .stations { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; }
    .station { display: grid; grid-template-columns: minmax(220px, 1.2fr) 120px minmax(0, 2fr); gap: 12px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--sc-border); }
    .st-name { color: var(--sc-fg-0); font-weight: 600; }
    .st-sys { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .sources { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .sources li { display: grid; grid-template-columns: 140px minmax(0, 1fr) minmax(0, 1.4fr); gap: 12px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--sc-border); }
    .src-state { justify-self: start; padding: 0 8px; border-radius: 999px; border: 1px solid currentColor; font-size: max(0.8125rem, var(--sc-fs-floor)); line-height: 1.6; }
    .src-state[data-state='have'] { color: var(--sc-success); }
    .src-state[data-state='raw'] { color: var(--sc-accent); }
    .src-state[data-state='live'] { color: var(--sc-fg-1); }
    .src-state[data-state='crowd'] { color: var(--sc-warning); }
    .src-topic { color: var(--sc-fg-0); }
    code { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); overflow-wrap: anywhere; }
    @media (max-width: 960px) {
      .calc-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .result { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 720px) {
      .calc, .sec { padding: 12px 16px; }
      .station { grid-template-columns: 1fr; gap: 4px; }
      .sources li { grid-template-columns: 1fr; gap: 4px; }
    }
  `],
})
export class RefineryReferenceComponent {
  protected readonly crumbs = [CODEX_ROOT_CRUMB];
  protected readonly ordersLink = hqMining;
  protected readonly base = BASE_RECOVERY;
  protected readonly five = [1, 2, 3, 4, 5];
  protected readonly methods = REFINING_METHODS;
  protected readonly refineries = REFINERIES;
  protected readonly sources = DATA_SOURCES;
  protected readonly tabs: readonly ScSegmentOption[] = (['materials', 'methods', 'refineries', 'sources'] as const).map((t) => ({ value: t, labelKey: `mining.ref.tab.${t}` }));
  protected readonly groups: readonly ScSegmentOption[] = (['all', 'ore', 'gem', 'salvage'] as const).map((g) => ({ value: g, labelKey: `mining.ref.group.${g}` }));
  protected readonly oreOptions: readonly ScSelectOption[] = MINING_MATERIALS.filter((m) => m.group === 'ore').map((m) => ({ value: m.id, labelKey: '', label: m.name }));
  protected readonly methodOptions: readonly ScSelectOption[] = REFINING_METHODS.map((m) => ({ value: m.id, labelKey: '', label: m.name }));
  protected readonly refineryOptions: readonly ScSelectOption[] = REFINERIES.map((r) => ({ value: r.id, labelKey: '', label: r.name }));

  protected readonly tab = signal<RefTab>('materials');
  protected readonly group = signal<MaterialGroup | 'all'>('all');
  protected readonly cMat = signal('quantanium');
  protected readonly cScu = signal(32);
  protected readonly cMethod = signal('dinyx');
  protected readonly cRef = signal('hur-l2');

  protected readonly materials = computed(() => MINING_MATERIALS.filter((m) => this.group() === 'all' || m.group === this.group()));
  protected readonly calc = computed(() => {
    const me = methodById(this.cMethod());
    const bonus = refineryById(this.cRef())?.bonus[this.cMat()] ?? 0;
    const scu = this.cScu();
    const refined = me ? Math.floor(scu * BASE_RECOVERY * (1 + bonus) * YIELD_FACTOR[me.yieldTier]) : 0;
    const fee = me ? Math.round(scu * FEE_PER_SCU[me.costTier]) : 0;
    const minutes = me ? Math.max(5, Math.round(scu * MINUTES_PER_SCU[me.speedTier])) : 0;
    const profit = Math.round(refined * (materialById(this.cMat())?.price ?? 0)) - fee;
    return { refined, fee, minutes, profit };
  });

  protected bestFor(m: MiningMaterial): { name: string; bonus: number } | null {
    if (m.group !== 'ore') return null;
    let best: { name: string; bonus: number } | null = null;
    for (const r of REFINERIES) {
      const b = r.bonus[m.id] ?? 0;
      if (b > 0 && (!best || b > best.bonus)) best = { name: r.name.split(' ')[0], bonus: b };
    }
    return best;
  }
  protected bonusesOf(bonus: Readonly<Record<string, number>>) {
    return Object.entries(bonus).map(([id, v]) => ({ id, v, name: materialById(id)?.name ?? id })).sort((a, b) => b.v - a.v);
  }
  protected factorOf(me: RefiningMethod) { return BASE_RECOVERY * YIELD_FACTOR[me.yieldTier]; }
  protected feeOf(me: RefiningMethod) { return FEE_PER_SCU[me.costTier]; }
  protected abs(v: number) { return Math.abs(v); }
  protected num(v: string) { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(9999, n) : 0; }
}
