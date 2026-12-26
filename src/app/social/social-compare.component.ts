import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { LocaleService } from '../core/locale/locale.service';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { ScSelectComponent, ScSelectOption } from '../shared/sc-select.component';
import { edgeLabel } from './friends.types';
import { SocialDuelComponent } from './social-duel.component';
import { SocialService } from './social.service';
import { SocialStats, infoRows } from './social.types';

/**
 * Me versus one friend (C07, #1414): the scored duel, and below it the plain
 * numbers that never earn points (ships can be bought, active days measure the
 * use of Verse Companion).
 *
 * Used on the Social page (a picker over all friends) and on the friend page
 * (`fixed` = the friend and the numbers already loaded with `friend_overview`).
 */
@Component({
  selector: 'sc-social-compare',
  standalone: true,
  imports: [ScActionDirective, TranslatePipe, ScSelectComponent, SocialDuelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sc-card section" id="social-compare">
      <h2>{{ 'social.duel.title' | translate }}</h2>

      @if (!fixed()) {
        @if (social.loadErrors().compare; as key) {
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
        }
      }

      @if (current(); as c) {
        <sc-social-duel [friendId]="c.id" [name]="c.name" [surface]="fixed() ? 'friend' : 'social'">
          @if (c.friend; as f) {
            <h3>{{ 'social.duel.also' | translate: { name: c.name } }}</h3>
            <dl class="also">
              @for (r of c.rows; track r.metric) {
                <div>
                  <dt>{{ r.labelKey | translate }}</dt>
                  <dd>{{ num(r.me) }} / @if (r.friend === null) { <i>{{ 'social.comparePanel.hidden' | translate }}</i> } @else { {{ num(r.friend) }} }</dd>
                </div>
              }
              <div>
                <dt>{{ 'social.comparePanel.desktop' | translate }}</dt>
                <dd>{{ yesNo(c.me.desktop_connected) | translate }} / @if (f.desktop_connected === null) { <i>{{ 'social.comparePanel.hidden' | translate }}</i> } @else { {{ yesNo(f.desktop_connected) | translate }} }</dd>
              </div>
            </dl>
          }
        </sc-social-duel>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    h2 { margin: 0; font-size: 1rem; font-family: var(--sc-font-display); letter-spacing: 0.04em; }
    h3 { margin: 0 0 8px; font-family: inherit; color: var(--sc-fg-2); font-size: max(0.85rem, var(--sc-fs-floor)); font-weight: 400; }
    .empty-inline { color: var(--sc-fg-2); font-style: italic; margin: 12px 0 0; }
    .load-error {
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
      padding: 12px 16px; border-radius: 4px; margin-top: 12px; border: 1px solid var(--sc-danger); color: var(--sc-danger);
      background: color-mix(in srgb, var(--sc-danger) 10%, transparent);
    }
    .pick { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 12px; }
    .inline-label {
      color: var(--sc-fg-2); font-family: var(--sc-font-display); font-size: max(0.8125rem, var(--sc-fs-floor));
      letter-spacing: 0.06em; text-transform: uppercase;
    }
    .also { display: grid; gap: 4px; margin: 0; font-size: max(0.9rem, var(--sc-fs-floor)); }
    .also div { display: flex; justify-content: space-between; gap: 12px; }
    dt { color: var(--sc-fg-1); }
    dd { margin: 0; text-align: end; font-variant-numeric: tabular-nums; }
    dd i { color: var(--sc-fg-2); }
  `],
})
export class SocialCompareComponent implements OnInit {
  readonly social = inject(SocialService);
  private readonly locale = inject(LocaleService);

  /** Friend page: the friend and the numbers `friend_overview` already carries. Skips the picker and the load. */
  readonly fixed = input<{ id: string; me: SocialStats; friend: SocialStats | null; name: string } | null>(null);

  readonly selected = signal<string | null>(null);

  readonly friendOptions = computed<ScSelectOption[]>(() =>
    (this.social.compare()?.friends ?? []).map((f) => ({ value: f.user_id, labelKey: '', label: edgeLabel(f) }) as ScSelectOption),
  );
  readonly selectedId = computed(() => this.selected() ?? this.friendOptions()[0]?.value ?? null);

  readonly current = computed(() => {
    const pair = this.fixed() ?? this.picked();
    return pair && { ...pair, rows: pair.friend ? infoRows(pair.me, pair.friend) : [] };
  });

  private readonly picked = computed(() => {
    const c = this.social.compare();
    const f = c?.friends.find((x) => x.user_id === this.selectedId());
    return c && f ? { id: f.user_id, name: edgeLabel(f), me: c.me, friend: f.stats } : null;
  });

  private readonly format = computed(() => new Intl.NumberFormat(this.locale.intlLocale()));

  num(n: number): string {
    return this.format().format(n);
  }

  yesNo(on: boolean | null): string {
    return on ? 'social.comparePanel.yes' : 'social.comparePanel.no';
  }

  ngOnInit(): void {
    if (!this.fixed()) void this.social.loadCompare();
  }

  reload(): void {
    void this.social.loadCompare();
  }
}
