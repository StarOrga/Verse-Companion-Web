import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { MinuteClockService } from '../../core/minute-clock.service';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { codexRefinery, hqMiningNew, hqMiningOrder, hqSession } from '../hq-routes';
import { SharedWorkOrdersService } from '../mining/data/shared-work-orders.service';
import { formatDuration } from '../mining/data/work-order-payout';
import { materialById, methodById, refineryById } from '../mining/data/work-order-reference';
import { WorkOrdersService } from '../mining/data/work-orders.service';
import { MINING_SECTION_STYLES, MiningNumberPipe } from '../mining/mining.ui';
import { BoardRow, byStation, refineryBoard } from './data/board';
import { INDUSTRY_STYLES, IndustryFrameComponent, activityOf } from './industry.ui';
import { CrewSessionService } from './session/crew-session.service';

/**
 * HQ > Mining / Salvage > Refinery: what lies where and when it is ready. One board for both activities, out of the
 * reader's orders, the orders friends shared and the jobs of his shared sessions. The run time is the one typed at the
 * terminal; the desktop app also hears the game say that a job is done.
 */
@Component({
  selector: 'sc-industry-refinery',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScDatePipe, IndustryFrameComponent, ScActionDirective],
  providers: [MiningNumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-industry-frame [activity]="activity()" step="refinery">
      <div class="stack">
        @if (orders.saveError(); as e) { <p class="err" role="alert">{{ e | translate }}</p> }
        @switch (orders.state()) {
          @case ('error') {
            <div class="sc-card state error" role="alert" data-state="error">
              <p class="s-title">{{ 'mining.list.loadError' | translate }}</p><p class="hint">{{ (orders.error() ?? 'errors.generic') | translate }}</p>
              <button type="button" scAction tier="secondary" (click)="orders.load()" data-action="retry">{{ 'errors.retry' | translate }}</button>
            </div>
          }
          @case ('ready') {
            @for (g of stations(); track g.refineryId) {
              <section class="sc-card sec" [attr.data-station]="g.refineryId ?? 'none'">
                <h2 class="sec-h">{{ stationName(g.refineryId) ?? ('industry.board.noStation' | translate) }}</h2>
                <ul class="list">
                  @for (r of g.rows; track r.key) {
                    <li [attr.data-state]="r.state" [attr.data-origin]="r.origin">
                      <a class="main lnk" [routerLink]="linkOf(r)">{{ haul(r) || r.label }}</a>
                      <span class="tag" [class.on]="r.state === 'ready'">{{ 'industry.board.state.' + r.state | translate }}</span>
                      @if (r.leftMs !== null) { <span class="num">{{ 'mining.timer.left' | translate: left(r.leftMs) }}</span> }
                      @if (r.origin === 'own' && r.state === 'ready') {
                        <button type="button" scAction tier="secondary" [busy]="busy() === r.ref" (click)="collect(r)" data-action="collect">{{ 'industry.board.collect' | translate }}</button>
                      }
                      @if (r.progress !== null) { <span class="full bar" aria-hidden="true"><i [style.inline-size.%]="r.progress * 100"></i></span> }
                      <p class="full small">
                        {{ 'industry.board.origin.' + r.origin | translate }}{{ haul(r) ? ' · ' + r.label : '' }}
                        @if (methodName(r.methodId); as m) { · {{ m }} }
                        @if (r.endMs !== null) { · {{ (r.state === 'running' ? 'industry.board.readyAt' : 'industry.board.wasReadyAt') | translate: { at: (toIso(r.endMs) | scDate: 'datetime') } }} }
                        @else if (r.state === 'open') { · {{ 'industry.board.noTime' | translate }} }
                      </p>
                    </li>
                  }
                </ul>
              </section>
            } @empty {
              <div class="sc-card state" data-state="empty">
                <p class="s-title">{{ 'industry.board.empty' | translate }}</p><p class="hint">{{ 'industry.board.emptyBody' | translate }}</p>
              </div>
            }
            @if (past() && !withPast()) { <div class="acts"><button type="button" scAction tier="secondary" (click)="withPast.set(true)" data-action="past">{{ 'industry.board.showPast' | translate: { n: past() } }}</button></div> }
            <div class="acts">
              <a scAction tier="primary" [routerLink]="newLink" [queryParams]="activity() === 'salvage' ? { kind: 'salvage' } : null">{{ 'mining.list.new' | translate }}</a>
              <a scAction tier="secondary" [routerLink]="referenceLink">{{ 'mining.list.reference' | translate }}</a>
            </div>
            <p class="foot">{{ 'industry.board.clockNote' | translate }}</p>
          }
          @default { <div class="sc-card state" role="status" aria-busy="true" data-state="loading"><p class="hint">{{ 'mining.list.loading' | translate }}</p></div> }
        }
      </div>
    </sc-industry-frame>
  `,
  styles: [MINING_SECTION_STYLES, INDUSTRY_STYLES, `
    /* ds-ok: 4px bar, a non-text mark of the run time that has passed. */
    .bar { height: 4px; border-radius: 2px; background: var(--sc-bg-2); overflow: hidden; }
    .bar i { display: block; height: 100%; background: var(--sc-accent); }
  `],
})
export class IndustryRefineryComponent {
  protected readonly orders = inject(WorkOrdersService);
  private readonly shared = inject(SharedWorkOrdersService);
  private readonly sessions = inject(CrewSessionService);
  private readonly clock = inject(MinuteClockService);
  private readonly fmt = inject(MiningNumberPipe);
  readonly for = input<string | undefined>();

  protected readonly activity = computed(() => activityOf(this.for()));
  protected readonly newLink = hqMiningNew;
  protected readonly referenceLink = codexRefinery;
  protected readonly withPast = signal(false);
  protected readonly busy = signal<string | null>(null);

  private readonly board = computed(() => refineryBoard(this.orders.orders(), this.shared.orders(), this.sessions.jobs(), this.clock.now()));
  protected readonly past = computed(() => this.board().filter((r) => r.state === 'collected').length);
  protected readonly stations = computed(() => byStation(this.board().filter((r) => this.withPast() || r.state !== 'collected')));

  constructor() {
    void this.sessions.loadMine();
    // The jobs of the sessions the reader is in; each is read once here, the session's own page keeps it current.
    effect(() => {
      const mine = this.sessions.mine();
      untracked(() => mine.forEach((s) => void this.sessions.refresh(s.id)));
    });
  }

  protected stationName(id: string | null): string | null {
    return refineryById(id)?.name ?? null;
  }
  protected methodName(id: string | null): string | null {
    return methodById(id)?.name ?? null;
  }
  protected haul(r: BoardRow): string {
    return r.lines.map((l) => `${this.fmt.transform(l.qty, 2)} SCU ${materialById(l.materialId)?.name ?? l.materialId}`).join(', ');
  }
  protected left(ms: number): { h: number; m: number } {
    return formatDuration(ms);
  }
  protected toIso(ms: number): string {
    return new Date(ms).toISOString();
  }
  protected linkOf(r: BoardRow): string[] {
    return r.origin === 'session' ? [hqSession, r.ref] : hqMiningOrder(r.ref);
  }
  protected async collect(r: BoardRow): Promise<void> {
    this.busy.set(r.ref);
    await this.orders.update(r.ref, { status: 'collected' });
    this.busy.set(null);
  }
}
