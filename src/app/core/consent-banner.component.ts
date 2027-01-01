import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterRenderEffect, inject } from '@angular/core';
import { setRootVar } from './root-var';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { TranslatePipe } from '@ngx-translate/core';
import { ConsentService } from './consent.service';

/**
 * First-visit browser-storage notice (issue #130). Rendered until the user
 * decides; the choice is revisitable any time under Settings → Storage.
 * Deliberately compact — the app stores no cookies and no tracking state,
 * so this is an information + opt-in bar, not a cookie-wall.
 */
@Component({
  selector: 'sc-consent-banner',
  standalone: true,
  imports: [ScActionDirective, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!consent.decided()) {
      <div class="consent" role="dialog" aria-live="polite" [attr.aria-label]="'consent.banner.title' | translate">
        <div class="text">
          <strong>{{ 'consent.banner.title' | translate }}</strong>
          <span>{{ 'consent.banner.text' | translate }}</span>
        </div>
        <div class="actions">
          <button type="button" scAction tier="primary" (click)="consent.acceptAll()">
            {{ 'consent.banner.acceptAll' | translate }}
          </button>
          <button type="button" scAction tier="secondary" (click)="consent.essentialOnly()">
            {{ 'consent.banner.essentialOnly' | translate }}
          </button>
        </div>
      </div>
    }
  `,
  styles: [`
    .consent {
      position: fixed;
      left: var(--sc-mid, 50%);
      bottom: 16px;
      transform: translateX(-50%);
      /* Global notice band — the top rung of the ladder documented in
         sc-feedback-fab, above that launcher (1400) rather than below it.
         The two share the bottom edge, and on a phone this bar spans almost
         the full width, so a launcher that outranked it would drop its 56px
         disc straight onto these buttons. A storage decision the user has not
         made yet owns the screen; the launcher waits its turn. */
      z-index: 1500;
      display: flex;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
      max-width: min(720px, calc(100vw - 32px));
      padding: 12px 16px;
      background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1));
      border: 1px solid var(--sc-border);
      border-radius: 8px;
      box-shadow: 0 6px 24px rgba(0, 0, 0, 0.5);
    }
    .text {
      flex: 1 1 320px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .text strong {
      font-family: var(--sc-font-display);
      font-size: max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor));
      letter-spacing: 0.05em;
      color: var(--sc-fg-0);
    }
    .text span { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor)); line-height: 1.45; }
    .actions { display: flex; gap: 8px; flex: 0 0 auto; }
    @media (max-width: 560px) {
      /* Compact on a phone: less air, the safe area under it, so the page above stays as tall as possible. */
      /* Full width: left: 50% shrank the box to half the screen, so the text wrapped into a tall column. */
      .consent { left: 8px; right: 8px; transform: none; max-width: none; bottom: calc(8px + var(--sc-safe-bottom, 0px)); gap: 8px; padding: 8px 12px; }
      .text { flex-basis: 100%; }
      /* One line per label (a wrapped label doubled the bar's height): the two share a row while both fit, a longer translation takes a row of its own. */
      .actions { flex: 1 1 100%; flex-wrap: wrap; }
      .actions .sc-action { flex: 1 1 auto; justify-content: center; white-space: nowrap; }
    }
  `],
})
export class ConsentBannerComponent {
  readonly consent = inject(ConsentService);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // The bar is fixed over the page: publish the room it takes so the page ends above it (styles.scss, body)
    // instead of the bar covering the last actions and the footer.
    let ro: ResizeObserver | null = null;
    let observed: HTMLElement | null = null;
    afterRenderEffect(() => {
      const bar = this.consent.decided() ? null : host.querySelector<HTMLElement>('.consent');
      if (bar && bar === observed) return;
      ro?.disconnect();
      ro = null;
      observed = null;
      if (!bar || typeof ResizeObserver === 'undefined') {
        setRootVar('--sc-consent-h', '0px');
        return;
      }
      observed = bar;
      ro = new ResizeObserver(() => setRootVar('--sc-consent-h', `${bar.offsetHeight + 32}px`));
      ro.observe(bar);
    });
    inject(DestroyRef).onDestroy(() => {
      ro?.disconnect();
      setRootVar('--sc-consent-h', '0px');
    });
  }
}
