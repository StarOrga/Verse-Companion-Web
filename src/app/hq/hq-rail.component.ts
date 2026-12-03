import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { SectionRailComponent, SectionRailGo, SectionRailItem } from '../shared/section-rail/section-rail.component';
import { translateTick } from '../shared/section-rail/translate-tick';
import { EventHqService } from './events/event-hq.service';
import { HQ_PAGE_ICONS, HqPageNavService, hqPageHotkey } from './hq-page-nav.service';
import type { HqPageId } from './hq-routes';
import { HqAppConnectionService } from './now/hq-app-connection.service';

/**
 * The left-edge rail of the HQ (concept D4; kept by round 4 of the HQ redesign: "die leiste links am bildschirm rand
 * koennen wir behalten"): the five HQ pages as slim vertical real anchors at the page edge, outside the content
 * column; the label shows on hover and focus. Since the redesign a stop is the page's ROUTE (`/hq/plan`), the page in
 * view carries `aria-current="page"` from the route, and the Now stop carries a green live dot while the game sends
 * live data (it took over from the "Now" pill). The look is the shared {@link SectionRailComponent}; this wrapper only
 * feeds it. Desktop only at the edge (>= 1024px): narrower viewports get the bottom bar ({@link HqPageBarComponent}),
 * so the shared rail's compact strip stays hidden here. The page's hotkey shows on a long hover (info tier).
 */
@Component({
  selector: 'sc-hq-rail',
  standalone: true,
  imports: [TranslatePipe, SectionRailComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<sc-section-rail [items]="items()" [ariaLabel]="'hq.rail.label' | translate" (go)="onGo($event)" />`,
  styles: [
    `
      :host { display: none; }
      @media (min-width: 1024px) { :host { display: block; } }
    `,
  ],
})
export class HqRailComponent {
  private readonly events = inject(EventHqService);
  private readonly nav = inject(HqPageNavService);
  private readonly conn = inject(HqAppConnectionService);
  private readonly translate = inject(TranslateService);

  /** Ticks when the language or its strings change, so the computed names below follow. */
  private readonly lang = translateTick(this.translate);

  protected readonly items = computed<SectionRailItem[]>(() => {
    this.lang();
    const live = this.conn.gameLive();
    return this.nav.pages.map((p) => {
      const key = hqPageHotkey(p);
      const name = this.translate.instant('hq.pages.' + p) as string;
      return {
        id: p,
        href: this.nav.href(p),
        label: name,
        icon: HQ_PAGE_ICONS[p],
        active: this.nav.active() === p,
        ariaLabel: this.translate.instant('hq.rail.goto', { page: name }) as string,
        current: 'page',
        shortcut: key ? String(key) : null,
        hint: key ? (this.translate.instant('hq.hotkey', { key }) as string) : null,
        dot: p === 'planen' && this.events.hasOpen() ? (this.translate.instant('hq.events.dot') as string) : null,
        live: p === 'jetzt' && live ? (this.translate.instant('hq.rail.live') as string) : null,
      };
    });
  });

  constructor() {
    this.events.ensure();
  }

  protected onGo(ev: SectionRailGo): void {
    this.nav.go(ev.event, ev.item.id as HqPageId);
  }
}
