import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, computed, effect, inject, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { translateTick } from '../../shared/section-rail/translate-tick';
import { HQ_STOCK_PLACE_PARAM } from '../hq-routes';
import { placeLabel } from '../now/hq-live.util';
import { worldAir, worldPoster } from '../world/hq-world.model';
import { placeKey } from './hq-chart-places';
import type { ChartSlot } from './hq-chart.scene';
import { HqChartService } from './hq-chart.service';
import { CHART_STYLES } from './hq-chart.styles';
import { HqPlacesService } from './hq-places.service';

/**
 * The places of the stock as a row of planets: the bodies of the star chart fly into it when Storage opens. A tap
 * filters the stock below to that place (a link with the page's own `?ort=`, so it can be shared and opened in a tab).
 */
@Component({
  selector: 'sc-hq-chart-shelf',
  standalone: true,
  imports: [RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shelf().length) {
      <ul class="row" (scroll)="measure()" [attr.aria-label]="'hq.chart.places' | translate">
        <li>
          <a class="slot all" [routerLink]="[]" [queryParams]="off" queryParamsHandling="merge" [attr.aria-current]="current() ? null : 'true'">
            <span class="ball"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="4" /><ellipse cx="24" cy="24" rx="13" ry="6" /><ellipse cx="24" cy="24" rx="22" ry="11" /></svg></span>
            <b>{{ 'hq.chart.everywhere' | translate }}</b><span class="quiet num">{{ total() }}</span>
          </a>
        </li>
        @for (p of shelf(); track p.key) {
          <li>
            <a class="slot" [attr.data-slot]="p.key" [routerLink]="[]" [queryParams]="link(p)" queryParamsHandling="merge" [attr.aria-current]="current() === p.key ? 'true' : null">
              <span class="ball" [attr.data-ball]="p.key" [attr.data-body]="p.body?.id" [class.drawn]="chart.drawn() && p.body" [style.--_p]="poster(p.body?.look ?? 'deep')" [style.--_air]="air(p.body?.look ?? 'deep')"></span>
              <b>{{ title(p) }}</b>
              <span class="quiet"><span class="num" [class.warn]="p.stale">{{ p.items.length }}</span>@if (p.here) { <i class="dot" [class.live]="p.here === 'live'"></i> }</span>
            </a>
          </li>
        }
      </ul>
    }
  `,
  styles: [
    CHART_STYLES,
    `
      :host { display: block; }
      /* ds-new: shelf of planets: places as a filter row. */
      .row { display: flex; gap: var(--sc-space-2, 8px); padding: 4px 2px 8px; overflow-x: auto; scrollbar-width: none; }
      .slot { display: grid; justify-items: center; gap: 2px; width: 116px; box-sizing: border-box; padding: 6px 4px 8px; border-radius: 8px; color: var(--sc-fg-1); font-size: 0.875rem; line-height: 1.25; text-align: center; text-decoration: none; transition: background-color 160ms ease; }
      .slot:hover { background: color-mix(in srgb, var(--sc-accent) 8%, transparent); }
      .slot[aria-current] { background: linear-gradient(0deg, color-mix(in srgb, var(--sc-accent) 24%, transparent), transparent 75%); box-shadow: inset 0 -2px 0 var(--sc-accent); color: var(--sc-fg-0); }
      .slot:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
      .slot b { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
      .slot .quiet { display: inline-flex; align-items: center; gap: 6px; font-size: 0.8125rem; }
      .ball { display: grid; place-items: center; width: 60px; height: 60px; margin: 2px 0 6px; border-radius: 50%; background: var(--_p); box-shadow: 0 0 14px -4px var(--_air, transparent); }
      .ball.drawn { background: none; box-shadow: none; }
      .all .ball { box-shadow: none; }
      .all svg { width: 48px; height: 48px; fill: none; stroke: var(--sc-accent); stroke-width: 1.4; }
      .all svg circle { fill: var(--sc-accent); }
      .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--sc-fg-2); }
      .dot.live { background: var(--sc-success); box-shadow: 0 0 8px var(--sc-success); }
      @media (max-width: 720px) { .row { margin-inline: calc(-1 * var(--sc-page-gutter, 16px)); padding-inline: var(--sc-page-gutter, 16px); } .slot { width: 96px; } .ball { width: 52px; height: 52px; } }
    `,
  ],
})
export class HqChartShelfComponent {
  protected readonly chart = inject(HqChartService);
  private readonly places = inject(HqPlacesService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly i18n = inject(TranslateService);
  private readonly lang = translateTick(this.i18n);
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap);

  protected readonly poster = worldPoster;
  protected readonly air = worldAir;
  protected readonly off = { [HQ_STOCK_PLACE_PARAM]: null };
  protected readonly shelf = computed(() => this.places.places().filter((p) => p.location).sort((a, b) => b.items.length - a.items.length));
  protected readonly total = computed(() => this.shelf().reduce((n, p) => n + p.items.length, 0));
  protected readonly current = computed(() => {
    const at = this.query()?.get(HQ_STOCK_PLACE_PARAM);
    return at ? placeKey(at) : null;
  });

  constructor() {
    const measure = (): void => this.measure();
    effect(() => {
      this.shelf();
      this.lang();
      untracked(() => requestAnimationFrame(measure));
    });
    const destroyRef = inject(DestroyRef);
    this.chart.mode.set('slots');
    afterNextRender(() => {
      this.measure();
      const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
      ro?.observe(this.host);
      ro?.observe(document.body);
      addEventListener('resize', measure, { passive: true });
      destroyRef.onDestroy(() => {
        ro?.disconnect();
        removeEventListener('resize', measure);
        this.chart.leave(this);
        this.chart.slots.set([]);
      });
    });
  }

  protected link(p: { key: string; location: string | null }): Record<string, string | null> {
    return { [HQ_STOCK_PLACE_PARAM]: this.current() === p.key ? null : p.location };
  }
  protected title(p: { name: string; location: string | null }): string {
    this.lang();
    return p.location ? placeLabel(p.location, this.i18n.getCurrentLang()) : p.name;
  }

  /** Tells the stage where each planet belongs. */
  protected measure(): void {
    const box = this.host.getBoundingClientRect();
    if (box.width < 2) return;
    const slots: ChartSlot[] = [...this.host.querySelectorAll<HTMLElement>('[data-ball][data-body]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { key: 'slot:' + el.dataset['ball'], body: el.dataset['body'] ?? '', x: r.left + r.width / 2, y: r.top + scrollY + r.height / 2, r: r.width / 2 - 4 };
    });
    this.zone.run(() => {
      this.chart.depth.set(matchMedia('(max-width: 1023px)').matches ? box.bottom + scrollY + 40 : 0);
      this.chart.enter(this, { x: Math.round(box.left), y: Math.round(box.top + scrollY), w: Math.round(box.width), h: Math.round(Math.max(box.height, 120)) });
      this.chart.slots.set(slots);
    });
  }
}
