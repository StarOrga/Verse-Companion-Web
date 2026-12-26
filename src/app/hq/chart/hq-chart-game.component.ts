import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { HqGaugesComponent } from '../ui/hq-gauges.component';
import { gameWordKey, type LiveGameView } from '../now/hq-live-game.util';

/**
 * HQ Jetzt: the live values of the game interface the player released in the VC app (`state.game`): gauges, quantum
 * travel, the tracked mission, money and the server. Ship and place go into the page's own anchor, so nothing shows
 * twice. Read-only; a value the game does not send leaves no row.
 */
@Component({
  selector: 'sc-hq-chart-game',
  standalone: true,
  imports: [TranslatePipe, ScDatePipe, HqGaugesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      <section class="game" [attr.aria-label]="'hq.now.game.title' | translate">
        @if (part() !== 'dials') { <h3 class="h">{{ 'hq.now.game.title' | translate }}</h3> }
        @if (v.live) {
          @let g = v.game;
          @if (g.gauges.length && part() !== 'rows') { <sc-hq-gauges class="gauges" [gauges]="g.gauges" /> }
          @if (part() !== 'dials') {
          <dl>
            @if (g.quantum; as q) {
              <div data-row="quantum">
                <dt>{{ 'hq.now.game.row.quantum' | translate }}</dt>
                <dd>
                  @if (wordKey('quantum', q.state); as k) { {{ k | translate }} } @else { {{ q.state }} }
                  @if (q.destination) { <span class="sub">→ {{ q.destination }}</span> }
                  @if (q.etaSeconds !== null) { <span class="sub">· {{ 'hq.now.game.eta' | translate: { time: clock(eta(q)) } }}</span> }
                </dd>
              </div>
            }
            @if (g.contract; as c) {
              <div data-row="contract">
                <dt>{{ 'hq.now.game.row.contract' | translate }}</dt>
                <dd>
                  {{ c.title }}
                  @if (c.completed !== null && c.total !== null && c.total > 0) { <span class="sub">{{ c.completed }}/{{ c.total }}</span> }
                  @if (c.objective) { <span class="sub line">{{ c.objective }}</span> }
                  @if (c.endsAt) { <span class="sub line">{{ 'hq.now.game.endsAt' | translate: { at: (c.endsAt | scDate: 'datetime') } }}</span>
                    <b class="count" role="timer" aria-live="off">{{ countdown(c.endsAt) }}</b> }
                </dd>
              </div>
            }
            @if (g.uec !== null) {
              <div data-row="money"><dt>{{ 'hq.now.game.row.money' | translate }}</dt><dd>{{ amount(g.uec) }} aUEC</dd></div>
            }
            @if (g.crimeStat) {
              <div data-row="crime"><dt>{{ 'hq.now.game.row.crimeStat' | translate }}</dt><dd class="warn">{{ g.crimeStat }}</dd></div>
            }
            @if (g.jurisdiction) {
              <div data-row="jurisdiction"><dt>{{ 'hq.now.game.row.jurisdiction' | translate }}</dt><dd>{{ g.jurisdiction }}</dd></div>
            }
            @if (g.pilot || g.role) {
              <div data-row="player">
                <dt>{{ 'hq.now.game.row.player' | translate }}</dt>
                <dd>
                  {{ g.pilot }}
                  @if (g.role; as r) {
                    <span class="sub">@if (wordKey('role', r); as k) { {{ k | translate }} } @else { {{ r }} }</span>
                  }
                  @if (g.seat) { <span class="sub">{{ g.seat }}</span> }
                </dd>
              </div>
            }
            @if (g.lastLifeEvent; as l) {
              <div data-row="life">
                <dt>{{ 'hq.now.game.row.life' | translate }}</dt>
                <dd>
                  @if (wordKey('life', l.type); as k) { {{ k | translate }} } @else { {{ l.type }} }
                  @if (l.at) { <time class="sub" [attr.datetime]="l.at">{{ l.at | scDate: 'time' }}</time> }
                </dd>
              </div>
            }
            @if (g.shard || g.pingMs !== null) {
              <div data-row="net">
                <dt>{{ 'hq.now.game.row.server' | translate }}</dt>
                <dd>{{ g.shard }} @if (g.pingMs !== null) { <span class="sub">{{ g.pingMs }} ms</span> }</dd>
              </div>
            }
          </dl>
          }
        } @else if (part() !== 'dials') {
          <p class="off" role="status">{{ 'hq.now.game.off' | translate }}</p>
        }
      </section>
    }
  `,
  styles: [
    `
      :host { display: contents; }
      .game { display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); min-width: 0; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
      .h { margin: 0; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); letter-spacing: 0.08em; text-transform: uppercase; color: var(--sc-fg-2); font-weight: 400; }
      .off { margin: 0; color: var(--sc-fg-2); }
      dl { margin: 0; display: grid; gap: 4px; }
      .count { display: block; font: 600 1rem / 1.4 var(--sc-font-display); font-variant-numeric: tabular-nums; }
      dl > div { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: var(--sc-space-2, 8px); }
      dt { color: var(--sc-fg-2); }
      dd { margin: 0; color: var(--sc-fg-0); overflow-wrap: anywhere; }
      dd.warn { color: var(--sc-warning); }
      .sub { color: var(--sc-fg-2); margin-inline-start: 4px; }
      .sub.line { display: block; margin-inline-start: 0; }
    `,
  ],
})
export class HqChartGameComponent {
  readonly view = input.required<LiveGameView>();
  /** Only the instruments (`dials`, on the stage) or only the rows beside it; both by default. */
  readonly part = input<'all' | 'dials' | 'rows'>('all');
  /** When the values were written (ISO): the quantum time counts down from there. */
  readonly at = input<string | null>(null);
  /** Second hand of the two countdowns; runs only while one of them is on screen. */
  private readonly second = signal(Date.now());
  protected readonly wordKey = gameWordKey;
  private readonly i18n = inject(TranslateService);

  /** Whole aUEC in the reader's number format. */
  protected amount(n: number): string {
    return new Intl.NumberFormat(this.i18n.getCurrentLang() || undefined, { maximumFractionDigits: 0 }).format(n);
  }

  constructor() {
    effect((stop) => {
      const v = this.view();
      if (this.part() === 'dials' || !v?.live || !(v.game.contract?.endsAt || (v.game.quantum?.state === 'traveling' && v.game.quantum.etaSeconds))) return;
      untracked(() => this.second.set(Date.now()));
      const t = setInterval(() => this.second.set(Date.now()), 1000);
      stop(() => clearInterval(t));
    });
  }

  /** The app writes every few seconds: between two writes a running jump counts on by itself. */
  protected eta(q: { state: string; etaSeconds: number | null }): number {
    const left = q.etaSeconds ?? 0;
    const at = q.state === 'traveling' ? Date.parse(this.at() ?? '') : NaN;
    return Number.isFinite(at) ? Math.max(0, left - Math.max(0, this.second() - at) / 1000) : left;
  }

  /** Time to an ISO time, `h:mm:ss` above an hour, else `m:ss`. */
  protected countdown(iso: string): string {
    const left = Math.max(0, (Date.parse(iso) - this.second()) / 1000);
    const h = Math.floor(left / 3600);
    return h ? `${h}:${this.clock(left - h * 3600).padStart(5, '0')}` : this.clock(left);
  }

  /** Seconds as `m:ss`. */
  protected clock(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
}
