import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { MinuteClockService } from '../../core/minute-clock.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { newClientId } from '../data/hq-supplies-sync';
import { formatDuration } from '../mining/data/work-order-payout';
import { MAX_AUEC } from '../mining/data/work-order.types';
import { MINING_SECTION_STYLES, MiningNumberPipe } from '../mining/mining.ui';
import { IndustryGearService } from './data/industry-gear.service';
import { IndustryNotesService } from './data/industry-notes.service';
import { RunWreck, SalvageRun, runSummary, wreckStats } from './data/salvage';
import { RUN_WRECKS_MAX, SalvageRunsService } from './data/salvage-runs.service';
import { INDUSTRY_STYLES, IndustryFrameComponent, typed } from './industry.ui';

const SHOWN = 10;

/** HQ > Salvage > Run log: a run from start to end with its wrecks, and what comes out of that per hour and per wreck type. */
@Component({
  selector: 'sc-industry-runs',
  standalone: true,
  imports: [TranslatePipe, ScDatePipe, IndustryFrameComponent, MiningNumberPipe, ScActionDirective, ScSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-industry-frame activity="salvage" step="runs">
      <div class="stack">
        @if (svc.saveError(); as e) { <p class="err" role="alert">{{ e | translate }}</p> }
        @switch (svc.state()) {
          @case ('error') {
            <div class="sc-card state error" role="alert" data-state="error">
              <p class="s-title">{{ 'industry.runs.loadError' | translate }}</p><p class="hint">{{ (svc.error() ?? 'errors.generic') | translate }}</p>
              <button type="button" scAction tier="secondary" (click)="svc.load()" data-action="retry">{{ 'errors.retry' | translate }}</button>
            </div>
          }
          @case ('ready') {
            <section class="sc-card sec" aria-labelledby="in-now" data-block="now">
              <h2 id="in-now" class="sec-h">{{ 'industry.runs.now' | translate }}</h2>
              @if (running(); as run) {
                @let s = sum(run);
                <p class="line">{{ 'industry.runs.since' | translate: { at: (run.startedAt | scDate: 'time') } }} · {{ 'industry.runs.time' | translate: dur(s.ms) }} · {{ 'industry.runs.wrecks' | translate: { n: run.wrecks.length } }} · {{ s.scu | mpNum: 1 }} SCU</p>
                <div class="fields">
                  <div class="field"><span class="f-label">{{ 'industry.wreck.wreck' | translate }}</span>
                    <sc-select [options]="wrecks()" [value]="wreckClass()" placeholderKey="industry.wreck.none" [filterable]="true" [ariaLabel]="'industry.wreck.wreck' | translate" (valueChange)="store.patch({ wreck: $event })" data-in="wreck" /></div>
                  <label class="field narrow"><span class="f-label">RMC (SCU)</span><input class="sc-input" type="number" inputmode="decimal" min="0" [value]="rmc() ?? ''" (input)="rmc.set(num($any($event.target).value, 0, 1000000))" data-in="rmc" /></label>
                  <label class="field narrow"><span class="f-label">{{ 'industry.runs.cm' | translate }}</span><input class="sc-input" type="number" inputmode="decimal" min="0" [value]="cm() ?? ''" (input)="cm.set(num($any($event.target).value, 0, 1000000))" data-in="cm" /></label>
                  <label class="field narrow"><span class="f-label">{{ 'industry.runs.parts' | translate }}</span><input class="sc-input" type="number" inputmode="numeric" min="0" [value]="parts() ?? ''" (input)="parts.set(num($any($event.target).value, 0, maxAuec))" data-in="parts" /></label>
                </div>
                <div class="acts">
                  <button type="button" scAction tier="primary" [busy]="busy()" [disabled]="!canAdd()" (click)="addWreck(run)" data-action="add">{{ 'industry.runs.add' | translate }}</button>
                  <button type="button" scAction tier="secondary" [busy]="busy()" (click)="stop(run)" data-action="stop">{{ 'industry.runs.stop' | translate }}</button>
                </div>
              } @else {
                <p class="hint">{{ 'industry.runs.hint' | translate }}</p>
                <div class="acts"><button type="button" scAction tier="primary" [busy]="busy()" (click)="start()" data-action="start">{{ 'industry.runs.start' | translate }}</button></div>
              }
            </section>

            @if (stats().length) {
              <section class="sc-card sec" aria-labelledby="in-stats" data-block="stats">
                <h2 id="in-stats" class="sec-h">{{ 'industry.runs.stats' | translate }}</h2>
                <ul class="list">
                  @for (s of stats(); track s.shipClass) {
                    <li><span class="main">{{ s.label || s.shipClass }}</span><span class="tag">{{ 'industry.runs.times' | translate: { n: s.count } }}</span>
                      <span class="num">{{ s.rmc | mpNum: 1 }} SCU RMC</span><span class="num">{{ s.cm | mpNum: 1 }} SCU CM</span>@if (s.parts) { <span class="num">{{ 'industry.runs.partsValue' | translate: { n: (s.parts | mpNum) } }}</span> }</li>
                  }
                </ul>
              </section>
            }

            <section class="sc-card sec" aria-labelledby="in-list" data-block="list">
              <h2 id="in-list" class="sec-h">{{ 'industry.runs.list' | translate }}</h2>
              <ul class="list">
                @for (r of shown(); track r.id) {
                  @let s = sum(r);
                  <li [attr.data-run]="r.id">
                    <span class="main">{{ r.startedAt | scDate: 'datetime' }}</span>
                    <span class="num">{{ s.scu | mpNum: 1 }} SCU</span>
                    <span class="num">{{ 'industry.runs.perHour' | translate: { n: (s.scuPerHour | mpNum: 1), unit: 'SCU' } }}</span>
                    @if (r.auec !== null) { <span class="num">{{ 'industry.runs.perHour' | translate: { n: (s.auecPerHour | mpNum), unit: 'aUEC' } }}</span> }
                    <p class="full small">{{ 'industry.runs.time' | translate: dur(s.ms) }} · {{ 'industry.runs.wrecks' | translate: { n: r.wrecks.length } }}{{ names(r) }}</p>
                    <div class="full acts">
                      <label class="sale"><span class="small">{{ 'industry.runs.sold' | translate }}</span>
                        <input class="sc-input" type="number" inputmode="numeric" min="0" [value]="r.auec ?? ''" (change)="sell(r, $any($event.target).value)" /></label>
                      <button type="button" scAction tier="secondary" tone="danger" (click)="remove(r)">{{ 'industry.runs.remove' | translate }}</button>
                    </div>
                  </li>
                } @empty { <li class="hint" data-state="empty">{{ 'industry.runs.empty' | translate }}</li> }
              </ul>
              @if (ended().length > shown().length) { <div class="acts"><button type="button" scAction tier="secondary" (click)="all.set(true)" data-action="more">{{ 'industry.runs.more' | translate: { n: ended().length - shown().length } }}</button></div> }
            </section>
          }
          @default { <div class="sc-card state" role="status" aria-busy="true" data-state="loading"><p class="hint">{{ 'industry.runs.loading' | translate }}</p></div> }
        }
      </div>
    </sc-industry-frame>
  `,
  styles: [MINING_SECTION_STYLES, INDUSTRY_STYLES, `
    .sale { display: inline-flex; align-items: center; gap: 8px; }
    .sale .sc-input { width: 160px; }
  `],
})
export class IndustryRunsComponent {
  protected readonly svc = inject(SalvageRunsService);
  protected readonly store = inject(IndustryNotesService);
  private readonly gear = inject(IndustryGearService);
  private readonly clock = inject(MinuteClockService);
  private readonly confirm = inject(ScConfirmService);

  protected readonly num = typed;
  protected readonly maxAuec = MAX_AUEC;
  protected readonly rmc = signal<number | null>(null);
  protected readonly cm = signal<number | null>(null);
  protected readonly parts = signal<number | null>(null);
  protected readonly busy = signal(false);
  protected readonly all = signal(false);

  protected readonly wreckClass = computed(() => this.store.notes().wreck);
  protected readonly wrecks = computed<readonly ScSelectOption[]>(() => (this.gear.gear()?.wrecks ?? []).map((w) => ({ value: w.className, labelKey: '', label: w.name })));
  protected readonly running = computed(() => this.svc.runs().find((r) => r.endedAt === null) ?? null);
  protected readonly ended = computed(() => this.svc.runs().filter((r) => r.endedAt !== null));
  protected readonly shown = computed(() => (this.all() ? this.ended() : this.ended().slice(0, SHOWN)));
  protected readonly stats = computed(() => wreckStats(this.svc.runs()));
  protected readonly canAdd = computed(() => (this.rmc() !== null || this.cm() !== null || this.parts() !== null || this.wreckClass() !== null) && (this.running()?.wrecks.length ?? 0) < RUN_WRECKS_MAX);

  constructor() {
    void this.svc.load();
    void this.gear.load();
  }

  protected sum(r: SalvageRun) {
    return runSummary(r, this.clock.now());
  }
  protected dur(ms: number): { h: number; m: number } {
    return formatDuration(ms);
  }
  protected names(r: SalvageRun): string {
    const list = [...new Set(r.wrecks.map((w) => w.label).filter(Boolean))];
    return list.length ? `: ${list.join(', ')}` : '';
  }

  protected start(): Promise<void> {
    return this.run(() => this.svc.start(this.store.notes().salvager));
  }
  protected stop(r: SalvageRun): Promise<void> {
    return this.run(() => this.svc.save({ ...r, endedAt: new Date().toISOString() }));
  }
  protected addWreck(r: SalvageRun): Promise<void> {
    const shipClass = this.wreckClass();
    const wreck: RunWreck = {
      id: newClientId(), shipClass, label: this.wrecks().find((w) => w.value === shipClass)?.label ?? '', rmcScu: this.rmc(), cmScu: this.cm(), partsAuec: this.parts(),
    };
    return this.run(async () => {
      if (!(await this.svc.save({ ...r, wrecks: [...r.wrecks, wreck] }))) return;
      this.rmc.set(null);
      this.cm.set(null);
      this.parts.set(null);
      this.store.patch({ wreck: null, stepsDone: [] });
    });
  }
  protected async sell(r: SalvageRun, raw: string): Promise<void> {
    await this.svc.save({ ...r, auec: raw.trim() === '' ? null : Math.round(typed(raw, 0, MAX_AUEC) ?? 0) });
  }
  protected async remove(r: SalvageRun): Promise<void> {
    if (await this.confirm.confirm({ titleKey: 'industry.runs.removeTitle', messageKey: 'industry.runs.removeBody', confirmKey: 'industry.runs.remove', tone: 'danger' })) await this.svc.remove(r.id);
  }

  private async run(job: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await job();
    } finally {
      this.busy.set(false);
    }
  }
}
