import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AnalyticsService } from '../../core/analytics.service';
import { DataAgeComponent } from '../../shared/data-age/data-age.component';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { isWikeloReward, wikeloContractFor } from '../wikelo-contracts';

/** Unique ids for the guide's aria-controls when several cards mount. */
let buySourcesSeq = 0;

/** The RSI pledge-store list, when the page knows no pledge page of its own for the ship. */
export const RSI_PLEDGE_SHIPS_URL = 'https://robertsspaceindustries.com/en/pledge/ships?sortField=name&sortDirection=asc';

/**
 * The ship's sources besides the in-game shops (feedback #452), under the UEX table of the "Wo zu kaufen" card:
 * the RSI pledge store (a real anchor to the ship's pledge page) and, for a hull whose Wikelo variant the static
 * contract table knows, the Wikelo trade with a guide the reader opens: rank, prerequisite contract, every item
 * with its quantity, and the patch and source the list was read from (`wikelo-contracts.ts`). A Wikelo reward
 * record itself gets no RSI row: RSI never sold it. Renders nothing when neither source applies.
 */
@Component({
  selector: 'sc-codex-buy-sources',
  standalone: true,
  imports: [TranslatePipe, RouterLink, DataAgeComponent, ScActionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (showRsi() || contract()) {
      <div class="bs">
        <h3 class="bs-h">{{ 'codex.detail.buySources.title' | translate }}</h3>
        <ul class="bs-list">
          @if (showRsi()) {
            <li class="bs-row bs-rsi">
              <div class="bs-txt">
                <b>{{ 'codex.detail.buySources.rsi' | translate }}</b>
                <small>{{ 'codex.detail.buySources.rsiHint' | translate }}</small>
              </div>
              <a scAction tier="secondary" class="bs-act" [href]="rsiHref()" target="_blank" rel="noopener noreferrer nofollow"
                 (click)="sourceOpened('rsi')">
                {{ 'codex.detail.viewOnRsi' | translate }} <span aria-hidden="true">↗</span>
              </a>
            </li>
          }
          @if (contract(); as k) {
            <li class="bs-row bs-wk">
              <div class="bs-txt">
                <b>{{ 'codex.detail.buySources.wikelo' | translate }}</b>
                <small>
                  {{ 'codex.detail.buySources.wikeloHint' | translate: { contract: k.contract } }}
                  @if (rewardLink(); as slug) {
                    <a class="bs-link" [routerLink]="['/codex', 'ship', slug]">{{ k.reward }}</a>
                  } @else {
                    <span class="bs-reward">{{ k.reward }}</span>
                  }
                </small>
              </div>
              <button scAction tier="secondary" type="button" class="bs-act" [attr.aria-expanded]="guideOpen()"
                      [attr.aria-controls]="guideId" (click)="toggleGuide()">
                {{ (guideOpen() ? 'codex.detail.buySources.guideHide' : 'codex.detail.buySources.guideShow') | translate }}
                <span aria-hidden="true">{{ guideOpen() ? '▴' : '▾' }}</span>
              </button>
              <div class="bs-guide" [id]="guideId" [hidden]="!guideOpen()">
                @if (guideOpen()) {
                  <ol class="bs-steps">
                    @if (k.prerequisite) {
                      <li>{{ 'codex.detail.buySources.guidePrereq' | translate: { contract: k.prerequisite } }}</li>
                    }
                    @if (k.rank) {
                      <li>{{ 'codex.detail.buySources.guideRank' | translate: { rank: k.rank } }}</li>
                    }
                    <li>{{ 'codex.detail.buySources.guideAccept' | translate: { contract: k.contract } }}</li>
                    <li>
                      {{ 'codex.detail.buySources.guideNeeds' | translate: { count: k.needs.length } }}
                      <ul class="bs-needs">
                        @for (n of k.needs; track n.name) {
                          <li><span class="bs-qty">{{ n.qty }} ×</span> {{ n.name }}</li>
                        }
                      </ul>
                    </li>
                    <li>{{ 'codex.detail.buySources.guideDeliver' | translate: { reward: k.reward } }}</li>
                  </ol>
                  <p class="bs-src">
                    <sc-data-age [version]="k.gameVersion" [at]="k.checkedAt" source="sc-wiki" />
                    {{ 'codex.detail.buySources.guideSource' | translate }}
                    <a class="bs-link" [href]="k.sourceUrl" target="_blank" rel="noopener noreferrer">{{ 'codex.detail.buySources.sourceLink' | translate }} <span aria-hidden="true">↗</span></a>
                  </p>
                }
              </div>
            </li>
          }
        </ul>
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .bs { margin-top: var(--sc-space-4); padding-top: var(--sc-space-3); border-top: 1px solid var(--sc-border); }
    .bs-h { margin: 0 0 var(--sc-space-2); font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.07em; color: var(--sc-fg-1); }
    .bs-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sc-space-2); }
    .bs-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2) var(--sc-space-3); padding: var(--sc-space-2) var(--sc-space-3);
      border-radius: var(--sc-radius-sm); background: var(--sc-bg-1); border: 1px solid var(--sc-border); }
    .bs-txt { flex: 1 1 16rem; min-width: 0; display: flex; flex-direction: column; gap: 2px; } /* ds-ok: 2px label/hint stack, as the stat tiles of this card */
    .bs-txt b { font-size: 14px; color: var(--sc-fg-0); font-weight: 600; }
    .bs-txt small { font-size: 13px; color: var(--sc-fg-2); line-height: 1.45; overflow-wrap: anywhere; }
    .bs-reward { color: var(--sc-fg-1); }
    .bs-act { flex: 0 0 auto; }
    .bs-link { color: var(--sc-accent); text-decoration: none; }
    .bs-link:hover { text-decoration: underline; }
    .bs-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 2px; }
    .bs-guide { flex: 1 0 100%; min-width: 0; }
    .bs-steps { margin: 0; padding-inline-start: var(--sc-space-5); display: flex; flex-direction: column; gap: var(--sc-space-2);
      font-size: 13px; color: var(--sc-fg-1); line-height: 1.5; }
    .bs-needs { list-style: none; margin: var(--sc-space-1) 0 0; padding: 0; display: grid; gap: var(--sc-space-1) var(--sc-space-4);
      grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); }
    .bs-needs li { overflow-wrap: anywhere; }
    .bs-qty { display: inline-block; min-width: 3.2em; text-align: end; color: var(--sc-accent); font-family: var(--sc-font-display); }
    .bs-src { margin: var(--sc-space-3) 0 0; font-size: 13px; color: var(--sc-fg-2); font-style: italic; }
  `],
})
export class CodexBuySourcesComponent {
  /** The record's class name; picks the Wikelo contract and tells a Wikelo reward from a pledge ship. */
  readonly classNameSlug = input.required<string>();
  /** The record's display name (a Wikelo reward carries the marker in its name). */
  readonly name = input('');
  /** The ship's RSI pledge page (the reader's or the promoted link), else the pledge-store list. */
  readonly rsiHref = input<string>(RSI_PLEDGE_SHIPS_URL);

  private readonly analytics = inject(AnalyticsService);

  /** RSI sells every hull but the Wikelo rewards; whether a hull is on sale right now is RSI's to show. */
  protected readonly showRsi = computed(() => !isWikeloReward(this.name(), this.classNameSlug()));
  protected readonly contract = computed(() => wikeloContractFor(this.classNameSlug()));
  /** The reward links to its own record, unless this page is that record. */
  protected readonly rewardLink = computed(() => {
    const slug = this.contract()?.rewardSlug ?? null;
    return slug && slug.toLowerCase() !== this.classNameSlug().toLowerCase() ? slug : null;
  });

  protected readonly guideOpen = signal(false);
  protected readonly guideId = `sc-buy-sources-guide-${++buySourcesSeq}`;

  protected toggleGuide(): void {
    const open = !this.guideOpen();
    this.guideOpen.set(open);
    if (open) this.sourceOpened('wikelo_guide');
  }

  protected sourceOpened(source: 'rsi' | 'wikelo_guide'): void {
    this.analytics.track('codex:buy_source_open', { source });
  }
}
