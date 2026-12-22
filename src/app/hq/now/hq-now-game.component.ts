import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { gameWordKey, type LiveGameView } from './hq-live-game.util';

/**
 * HQ Jetzt: the live values of the game interface the player released in the VC app (`state.game`): gauges, quantum
 * travel, the tracked mission, money and the server. Ship and place go into the page's own anchor, so nothing shows
 * twice. Read-only; a value the game does not send leaves no row.
 */
@Component({
  selector: 'sc-hq-now-game',
  standalone: true,
  imports: [TranslatePipe, ScDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      <section class="game" aria-labelledby="hq-now-game">
        <h3 id="hq-now-game" class="h">{{ 'hq.now.game.title' | translate }}</h3>
        @if (v.live) {
          @let g = v.game;
          @if (g.gauges.length) {
            <ul class="gauges">
              @for (x of g.gauges; track x.key) {
                @let name = 'hq.now.game.gauge.' + x.key | translate;
                <li [class.low]="x.low" [attr.data-gauge]="x.key">
                  <span class="g-n">{{ name }}</span>
                  <span class="g-v">{{ x.pct }} %</span>
                  <span class="bar" role="meter" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="x.pct" [attr.aria-label]="name"><i [style.width.%]="x.pct"></i></span>
                </li>
              }
            </ul>
          }
          <dl>
            @if (g.quantum; as q) {
              <div data-row="quantum">
                <dt>{{ 'hq.now.game.row.quantum' | translate }}</dt>
                <dd>
                  @if (wordKey('quantum', q.state); as k) { {{ k | translate }} } @else { {{ q.state }} }
                  @if (q.destination) { <span class="sub">→ {{ q.destination }}</span> }
                  @if (q.etaSeconds !== null) { <span class="sub">· {{ 'hq.now.game.eta' | translate: { time: clock(q.etaSeconds) } }}</span> }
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
                  @if (c.endsAt) { <span class="sub line">{{ 'hq.now.game.endsAt' | translate: { at: (c.endsAt | scDate: 'datetime') } }}</span> }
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
        } @else {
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
      .gauges { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: var(--sc-space-2, 8px) var(--sc-space-3, 12px); }
      .gauges li { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: var(--sc-space-2, 8px); row-gap: 4px; align-content: end; }
      .g-n { color: var(--sc-fg-2); overflow-wrap: anywhere; }
      .g-v { color: var(--sc-fg-0); font-variant-numeric: tabular-nums; }
      .bar { grid-column: 1 / -1; display: block; height: 4px; border-radius: 2px; overflow: hidden; background: var(--sc-border); }
      .bar i { display: block; height: 100%; background: var(--sc-accent); transition: width 300ms ease; }
      .low .g-v { color: var(--sc-warning); }
      .low .bar i { background: var(--sc-warning); }
      dl { margin: 0; display: grid; gap: 4px; }
      dl > div { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: var(--sc-space-2, 8px); }
      dt { color: var(--sc-fg-2); }
      dd { margin: 0; color: var(--sc-fg-0); overflow-wrap: anywhere; }
      dd.warn { color: var(--sc-warning); }
      .sub { color: var(--sc-fg-2); margin-inline-start: 4px; }
      .sub.line { display: block; margin-inline-start: 0; }
      @media (prefers-reduced-motion: reduce) { .bar i { transition: none; } }
    `,
  ],
})
export class HqNowGameComponent {
  readonly view = input.required<LiveGameView>();
  protected readonly wordKey = gameWordKey;
  private readonly i18n = inject(TranslateService);

  /** Whole aUEC in the reader's number format. */
  protected amount(n: number): string {
    return new Intl.NumberFormat(this.i18n.getCurrentLang() || undefined, { maximumFractionDigits: 0 }).format(n);
  }

  /** Seconds as `m:ss`. */
  protected clock(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
}
