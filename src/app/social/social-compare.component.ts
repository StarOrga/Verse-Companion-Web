import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ScSelectComponent, ScSelectOption } from '../shared/sc-select.component';
import { edgeLabel } from './friends.types';
import { SocialService } from './social.service';
import { CompareRow, SocialStats, compareRows } from './social.types';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { HintTipComponent } from '../shared/hint-tip/hint-tip.component';

/**
 * Me versus one friend (C07): how each of us uses SCC and what each does.
 * Only numbers the server really knows. Web page use has no data (telemetry is
 * anonymous by design), so it is not shown; "active days" is the closest real
 * number. A weaker value renders in --sc-warning, never --sc-danger.
 *
 * Used on the Social page (a picker over all friends) and on the friend page
 * (`fixed` = the numbers already loaded with `friend_overview`).
 */
@Component({
  selector: 'sc-social-compare',
  standalone: true,
  imports: [ScActionDirective, TranslatePipe, ScSelectComponent, NgTemplateOutlet, HintTipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sc-card section" [class.vs-card]="!!fixed()" id="social-compare">
      @if (fixed()) {
        <div class="vs-head">
          <h2>{{ 'social.comparePanel.title' | translate }}</h2>
          <sc-hint-tip [text]="('social.comparePanel.hint' | translate) + ' ' + ('social.comparePanel.webNote' | translate)" placement="below" />
        </div>
        <ng-container [ngTemplateOutlet]="versus" />
      } @else {
        <h2>{{ 'social.comparePanel.title' | translate }}</h2>
        <p class="hint">{{ 'social.comparePanel.hint' | translate }}</p>
      }

      @if (!fixed()) {
        @if (social.loadError(); as key) {
          <div class="load-error" role="alert">
            <span>{{ key | translate }}</span>
            <button type="button" scAction tier="secondary" (click)="reload()">{{ 'errors.retry' | translate }}</button>
          </div>
        } @else if (!social.compare()) {
          <p class="empty-inline">{{ 'social.comparePanel.loading' | translate }}</p>
        } @else if (friendOptions().length === 0) {
          <p class="empty-inline">{{ 'social.comparePanel.noFriends' | translate }}</p>
        } @else {
          <div class="pick">
            <span class="inline-label">{{ 'social.comparePanel.with' | translate }}</span>
            <sc-select [options]="friendOptions()" [value]="selectedId()" [allowEmpty]="false"
                       [ariaLabel]="'social.comparePanel.with' | translate"
                       (valueChange)="selected.set($event)" />
          </div>
          <ng-container [ngTemplateOutlet]="table" />
        }
      }
    </div>

    <!-- Friend page: a mirrored versus board instead of the long table (#505). -->
    <ng-template #versus>
      @if (current(); as c) {
        <p class="tally" [attr.aria-label]="'social.comparePanel.tally' | translate: { me: tally().me, friend: tally().friend, name: c.name }">
          <span class="who me">{{ 'social.comparePanel.me' | translate }}</span>
          <span class="score" [class.lead]="tally().me > tally().friend" aria-hidden="true">{{ tally().me }}</span>
          <span class="colon" aria-hidden="true">:</span>
          <span class="score" [class.lead]="tally().friend > tally().me" aria-hidden="true">{{ tally().friend }}</span>
          <span class="who fr">{{ c.name }}</span>
        </p>
        <table class="vs">
          <thead class="sc-sr-only">
            <tr>
              <th scope="col">{{ 'social.comparePanel.me' | translate }}</th>
              <td></td>
              <th scope="col">{{ 'social.comparePanel.metric' | translate }}</th>
              <td></td>
              <th scope="col">{{ c.name }}</th>
            </tr>
          </thead>
          <tbody>
            @for (r of c.rows; track r.metric) {
              <tr>
                <td class="val me" [class.ahead]="r.standing === 'ahead'" [class.behind]="r.standing === 'behind'">{{ r.me }}</td>
                <td class="bar me" aria-hidden="true">
                  <i [class.ahead]="r.standing === 'ahead'" [class.behind]="r.standing === 'behind'" [style.inline-size.%]="share(r.me, r.friend)"></i>
                </td>
                <th scope="row">{{ r.labelKey | translate }}</th>
                <td class="bar fr" aria-hidden="true">
                  <i [class.ahead]="r.standing === 'behind'" [class.behind]="r.standing === 'ahead'" [style.inline-size.%]="share(r.friend, r.me)"></i>
                </td>
                <td class="val fr" [class.behind]="r.standing === 'ahead'" [class.ahead]="r.standing === 'behind'">
                  @if (r.friend === null) { <span class="hidden-val">{{ 'social.comparePanel.hidden' | translate }}</span> }
                  @else { {{ r.friend }} }
                </td>
              </tr>
            }
            <tr>
              <td class="val me">{{ (c.me.desktop_connected ? 'social.comparePanel.yes' : 'social.comparePanel.no') | translate }}</td>
              <td class="bar me" aria-hidden="true"></td>
              <th scope="row">{{ 'social.comparePanel.desktop' | translate }}</th>
              <td class="bar fr" aria-hidden="true"></td>
              <td class="val fr">
                @if (c.friend) { {{ (c.friend.desktop_connected ? 'social.comparePanel.yes' : 'social.comparePanel.no') | translate }} }
                @else { <span class="hidden-val">{{ 'social.comparePanel.hidden' | translate }}</span> }
              </td>
            </tr>
          </tbody>
        </table>
        @if (!c.friend) {
          <p class="hint">{{ 'social.comparePanel.friendHides' | translate }}</p>
        }
      }
    </ng-template>

    <ng-template #table>
      @if (current(); as c) {
        <table class="cmp">
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">{{ 'social.comparePanel.metric' | translate }}</span></th>
              <th scope="col">{{ 'social.comparePanel.me' | translate }}</th>
              <th scope="col">{{ c.name }}</th>
            </tr>
          </thead>
          <tbody>
            @for (r of c.rows; track r.metric) {
              <tr>
                <th scope="row">{{ r.labelKey | translate }}</th>
                <td [class.ahead]="r.standing === 'ahead'" [class.behind]="r.standing === 'behind'">{{ r.me }}</td>
                <td [class.behind]="r.standing === 'ahead'" [class.ahead]="r.standing === 'behind'">
                  @if (r.friend === null) { <span class="hidden-val">{{ 'social.comparePanel.hidden' | translate }}</span> }
                  @else { {{ r.friend }} }
                </td>
              </tr>
            }
            <tr>
              <th scope="row">{{ 'social.comparePanel.desktop' | translate }}</th>
              <td>{{ (c.me.desktop_connected ? 'social.comparePanel.yes' : 'social.comparePanel.no') | translate }}</td>
              <td>
                @if (c.friend) { {{ (c.friend.desktop_connected ? 'social.comparePanel.yes' : 'social.comparePanel.no') | translate }} }
                @else { <span class="hidden-val">{{ 'social.comparePanel.hidden' | translate }}</span> }
              </td>
            </tr>
          </tbody>
        </table>
        @if (!c.friend) {
          <p class="hint">{{ 'social.comparePanel.friendHides' | translate }}</p>
        }
        <p class="hint">{{ 'social.comparePanel.webNote' | translate }}</p>
      }
    </ng-template>
  `,
  styles: [`
    :host { display: block; }
    h2 { margin: 0 0 6px; font-size: 1rem; font-family: var(--sc-font-display); letter-spacing: 0.04em; }
    .hint { color: var(--sc-fg-2); margin: 8px 0 0; }
    .empty-inline { color: var(--sc-fg-2); font-style: italic; margin: 10px 0 0; }
    .load-error {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      padding: 10px 14px; border-radius: 4px; margin-top: 10px;
      background: rgba(248, 113, 113, 0.1); border: 1px solid var(--sc-danger); color: var(--sc-danger);
    }
    .pick { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 12px; }
    .inline-label {
      color: var(--sc-fg-2); font-family: var(--sc-font-display); font-size: max(0.78rem, var(--sc-fs-floor));
      letter-spacing: 0.06em; text-transform: uppercase;
    }
    .cmp { width: 100%; border-collapse: collapse; margin-top: 12px; }
    .cmp th, .cmp td { padding: 8px 6px; border-bottom: 1px solid var(--sc-border); text-align: right; font-variant-numeric: tabular-nums; }
    .cmp th[scope='row'], .cmp thead th:first-child { text-align: left; font-weight: 400; color: var(--sc-fg-1); }
    .cmp thead th { color: var(--sc-fg-2); font-family: var(--sc-font-display); font-size: max(0.78rem, var(--sc-fs-floor)); letter-spacing: 0.06em; text-transform: uppercase; overflow-wrap: anywhere; }
    .cmp tr:last-child th, .cmp tr:last-child td { border-bottom: 0; }
    td.ahead { color: var(--sc-success); }
    td.behind { color: var(--sc-warning); }
    .hidden-val { color: var(--sc-fg-2); font-style: italic; }
    /* Versus board (friend page, #505). */
    .vs-card { display: flex; flex-direction: column; }
    .vs-head { display: flex; align-items: center; gap: 8px; }
    .vs-head h2 { margin: 0; }
    .tally {
      display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto minmax(0, 1fr); align-items: baseline; gap: 12px;
      margin: 8px 0 4px; font-family: var(--sc-font-display); font-variant-numeric: tabular-nums;
    }
    .who { color: var(--sc-fg-2); font-size: max(0.8rem, var(--sc-fs-floor)); letter-spacing: 0.06em; text-transform: uppercase; overflow-wrap: anywhere; }
    .who.me { text-align: right; }
    /* ds-ok: the tally is the board's headline number, display size above the text scale on purpose */
    .score { font-size: 2.25rem; line-height: 1; color: var(--sc-fg-1); }
    .score.lead { color: var(--sc-accent); }
    .colon { color: var(--sc-fg-2); font-size: 1.5rem; line-height: 1; }
    .vs { width: 100%; border-collapse: collapse; margin-top: 8px; font-variant-numeric: tabular-nums; }
    .vs td, .vs th { padding: 4px 8px; border-bottom: 1px solid var(--sc-border); }
    .vs tr:last-child td, .vs tr:last-child th { border-bottom: 0; }
    .vs th[scope='row'] {
      inline-size: 1%; white-space: nowrap; text-align: center; font-weight: 400; color: var(--sc-fg-1);
      font-size: max(0.85rem, var(--sc-fs-floor));
    }
    .val { inline-size: 3.5rem; font-weight: 600; }
    .val.me { text-align: right; }
    .val.fr { text-align: left; }
    .val.ahead { color: var(--sc-success); }
    .val.behind { color: var(--sc-warning); }
    .bar { inline-size: 50%; }
    .bar i {
      display: block; block-size: 8px; border-radius: 2px; min-inline-size: 0;
      background: var(--sc-fg-2); opacity: 0.6; transition: inline-size 240ms ease;
    }
    .bar.me i { margin-inline-start: auto; }
    .bar i.ahead { background: var(--sc-success); opacity: 1; }
    .bar i.behind { background: var(--sc-warning); opacity: 0.8; }
    @media (prefers-reduced-motion: reduce) { .bar i { transition: none; } }
    @media (max-width: 560px) {
      .vs th[scope='row'] { white-space: normal; inline-size: auto; }
      .val { inline-size: 2.5rem; }
      .bar { inline-size: 20%; }
    }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  `],
})
export class SocialCompareComponent implements OnInit {
  readonly social = inject(SocialService);

  /** Friend page: the numbers `friend_overview` already carries. Skips the picker and the load. */
  readonly fixed = input<{ me: SocialStats; friend: SocialStats | null; name: string } | null>(null);

  readonly selected = signal<string | null>(null);

  readonly friendOptions = computed<ScSelectOption[]>(() =>
    (this.social.compare()?.friends ?? []).map((f) => ({ value: f.user_id, labelKey: '', label: edgeLabel(f) }) as ScSelectOption),
  );
  readonly selectedId = computed(() => this.selected() ?? this.friendOptions()[0]?.value ?? null);

  readonly current = computed<{ name: string; me: SocialStats; friend: SocialStats | null; rows: CompareRow[] } | null>(() => {
    const fx = this.fixed();
    if (fx) return { name: fx.name, me: fx.me, friend: fx.friend, rows: compareRows(fx.me, fx.friend) };
    const c = this.social.compare();
    const f = c?.friends.find((x) => x.user_id === this.selectedId());
    if (!c || !f) return null;
    return { name: edgeLabel(f), me: c.me, friend: f.stats, rows: compareRows(c.me, f.stats) };
  });

  /** Rows each side leads in (`even` and hidden rows count for nobody). */
  readonly tally = computed(() => {
    const rows = this.current()?.rows ?? [];
    return {
      me: rows.filter((r) => r.standing === 'ahead').length,
      friend: rows.filter((r) => r.standing === 'behind').length,
    };
  });

  /** Bar length in % of the larger of the two values; a non-zero value never vanishes. */
  share(value: number | null, other: number | null): number {
    const v = value ?? 0;
    const max = Math.max(v, other ?? 0);
    if (max <= 0 || v <= 0) return 0;
    return Math.max(6, Math.round((v / max) * 100));
  }

  ngOnInit(): void {
    if (!this.fixed()) void this.social.loadCompare();
  }

  reload(): void {
    void this.social.loadCompare();
  }
}
