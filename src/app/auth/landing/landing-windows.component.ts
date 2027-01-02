import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

/**
 * `<sc-landing-windows>`: three real views of the app, floating over the planet of the start page like
 * panes on a ship's canopy (owner, 2027-01-02: "Drei echte Ansichten"). The Holotable with a ship in
 * 3D, the star chart of the HQ and the payout of a crew order.
 *
 * The pictures are captures of the running app (public/img/landing): the ship without its backdrop, so
 * the planet shines through the pane; the order is an invented example, shown in German or English.
 * They are fixed in size before they load, and everything that moves is a compositor transform: a slow
 * drift, and a few pixels of parallax behind the pointer. Reduced motion shows the resting frame.
 *
 * Two forms: a stage of overlapping panes beside the text, and from 860px down single panes in the
 * page's own flow (`display: contents`; the page places them with `--lw-*-row`).
 */
@Component({
  selector: 'sc-landing-windows',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group' },
  template: `
    <figure class="w holo" style="--i: 0">
      <div class="pane"><i class="rings" aria-hidden="true"></i><i class="corners" aria-hidden="true"></i></div>
      <div class="drift">
        <img class="ship" width="960" height="816" decoding="async" fetchpriority="high"
             src="img/landing/holotable-960.webp"
             srcset="img/landing/holotable-480.webp 480w, img/landing/holotable-960.webp 960w"
             sizes="(max-width: 860px) 62vw, 34vw"
             [alt]="'auth.landing.windows.holo.alt' | translate" />
      </div>
      <figcaption>{{ 'auth.landing.windows.holo.label' | translate }}</figcaption>
    </figure>

    <figure class="w chart" style="--i: 1">
      <div class="pane"><i class="corners" aria-hidden="true"></i></div>
      <figcaption>{{ 'auth.landing.windows.chart.label' | translate }}</figcaption>
      <img class="view" width="880" height="468" decoding="async" loading="lazy"
           src="img/landing/hq-chart-880.webp"
           srcset="img/landing/hq-chart-440.webp 440w, img/landing/hq-chart-880.webp 880w"
           sizes="(max-width: 860px) 92vw, 26vw"
           [alt]="'auth.landing.windows.chart.alt' | translate" />
    </figure>

    <figure class="w order" style="--i: 2">
      <div class="pane"><i class="corners" aria-hidden="true"></i></div>
      <figcaption>{{ 'auth.landing.windows.order.label' | translate }}</figcaption>
      <img class="view" width="720" height="680" decoding="async" loading="lazy"
           [src]="order() + '-720.webp'"
           [srcset]="order() + '-360.webp 360w, ' + order() + '-720.webp 720w'"
           sizes="(max-width: 860px) 92vw, 20vw"
           [alt]="'auth.landing.windows.order.alt' | translate" />
    </figure>
  `,
  styles: [`
    :host {
      position: relative;
      display: block;
      aspect-ratio: 1.14;
      --lw-glass: color-mix(in srgb, var(--sc-bg-0) 62%, transparent);
      --lw-line: color-mix(in srgb, var(--sc-accent) 30%, transparent);
    }
    i { display: block; font-style: normal; }
    .w {
      position: absolute;
      margin: 0;
      /* The pointer moves the near panes further than the far ones. */
      translate: calc(var(--lw-x, 0) * var(--depth) * 1px) calc(var(--lw-y, 0) * var(--depth) * 1px);
      transition: translate 420ms cubic-bezier(0.2, 0.7, 0.2, 1);
    }
    /* ds-new: canopy pane, a tilted glass frame with corner brackets for a real view of the app (start page only).
       Glass: the planet behind stays visible at the rim and steps back behind the view. No
       backdrop-filter: it would blur the living planet again in every frame. */
    .pane {
      position: absolute;
      inset: 0;
      overflow: hidden;
      border: 1px solid var(--lw-line);
      border-radius: 4px;
      background:
        linear-gradient(112deg, rgba(190, 238, 255, 0.10) 0%, transparent 22%, transparent 78%, rgba(190, 238, 255, 0.05) 100%),
        linear-gradient(180deg, color-mix(in srgb, var(--sc-bg-1) 62%, transparent), var(--lw-glass));
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45), inset 0 0 40px color-mix(in srgb, var(--sc-accent) 9%, transparent);
    }
    .corners { position: absolute; inset: -1px; }
    .corners::before, .corners::after {
      content: '';
      position: absolute;
      width: 20px;
      height: 20px;
      border: 2px solid var(--sc-accent);
      opacity: 0.85;
    }
    .corners::before { top: 0; left: 0; border-right: 0; border-bottom: 0; border-top-left-radius: 4px; }
    .corners::after { right: 0; bottom: 0; border-left: 0; border-top: 0; border-bottom-right-radius: 4px; }

    figcaption {
      position: relative;
      display: flex;
      align-items: baseline;
      gap: 8px;
      padding: 12px 16px 8px;
      font: 500 max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor)) / 1.2 var(--sc-font-display);
      letter-spacing: 0.06em;
      color: var(--sc-fg-0);
      text-shadow: 0 1px 8px var(--sc-bg-0);
      text-wrap: balance;
      line-break: strict;
    }
    figcaption::before { content: ''; flex: none; width: 12px; height: 2px; translate: 0 -4px; border-radius: 2px; background: var(--sc-accent); box-shadow: 0 0 8px var(--sc-accent); }
    img { display: block; height: auto; }

    /* The Holotable: the ship stands out of its pane. */
    .holo { --depth: 9; left: 10%; top: 0; width: 90%; height: 62%; transform: perspective(1100px) rotateY(-9deg) rotateX(2deg); }
    .rings {
      position: absolute;
      inset: -12% 0 -28%;
      background:
        repeating-radial-gradient(ellipse 50% 42% at 50% 62%, transparent 0 15%, color-mix(in srgb, var(--sc-accent) 26%, transparent) 15.4% 15.8%, transparent 16.2% 24%),
        radial-gradient(ellipse 46% 40% at 50% 62%, color-mix(in srgb, var(--sc-accent) 20%, transparent), transparent 72%);
      mask-image: radial-gradient(ellipse 60% 62% at 50% 58%, #000 30%, transparent 78%);
    }
    .drift { position: absolute; left: 13%; top: -4%; width: 76%; }
    .ship { width: 100%; filter: drop-shadow(0 0 18px color-mix(in srgb, var(--sc-accent) 34%, transparent)); }

    .view { position: relative; }
    .chart { --depth: 16; left: -4%; top: 51%; width: 58%; transform: perspective(1000px) rotateY(8deg); }
    .chart .view { width: 100%; mask-image: linear-gradient(180deg, transparent, #000 5%), linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent); mask-composite: intersect; }

    .order { --depth: 24; right: -1%; top: 52%; width: 41%; transform: perspective(1000px) rotateY(-11deg); }
    .order .view { width: 94%; margin: 0 3% 4px; mask-image: linear-gradient(180deg, #000 88%, transparent); }

    @media (prefers-reduced-motion: no-preference) {
      .w { animation: lw-in 0.7s cubic-bezier(0.16, 1, 0.3, 1) calc(1250ms + var(--i) * 130ms) both; }
      .drift { animation: lw-drift 9s ease-in-out 2.2s infinite alternate; }
      :host-context(html.sc-motion-paused) .drift { animation-play-state: paused; }
    }
    @keyframes lw-in { from { opacity: 0; scale: 0.94; } }
    @keyframes lw-drift { from { translate: 0 0; } to { translate: 0 -10px; } }

    /* Stacked: the ship hovers over the planet without a pane, the two others are plain figures further down. */
    @media (max-width: 860px) {
      :host { display: contents; }
      .w { position: relative; inset: auto; width: auto; height: auto; transform: none; translate: none; }
      .holo { order: var(--lw-ship-order, 0); grid-column: 1 / -1; display: grid; place-items: center; height: clamp(150px, 27dvh, 280px); margin: 0 var(--lg-side, 16px); }
      .holo .pane { border: 0; background: none; box-shadow: none; overflow: visible; }
      .holo .corners { display: none; }
      .holo .drift { position: relative; inset: auto; width: min(60vw, 31dvh, 320px); }
      .holo figcaption { position: absolute; inset: auto 0 8px auto; padding: 0; }
      .chart, .order { order: var(--lw-view-order, 0); margin: 0 var(--lg-side, 16px) 24px; }
    }
    @media (min-width: 620px) and (max-width: 860px) {
      .chart { align-self: start; margin-right: 12px; }
      .order { align-self: start; margin-left: 12px; }
    }
  `],
})
export class LandingWindowsComponent {
  private readonly translate = inject(TranslateService);
  private readonly langChange = toSignal(this.translate.onLangChange, { initialValue: null });

  /** The crew order carries words: a German capture for German, the English one for every other language. */
  protected readonly order = computed(() => {
    const lang = this.langChange()?.lang ?? this.translate.getCurrentLang();
    return `img/landing/crew-order-${lang === 'de' ? 'de' : 'en'}`;
  });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const zone = inject(NgZone);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const roams = typeof matchMedia === 'function'
        && matchMedia('(prefers-reduced-motion: no-preference) and (hover: hover) and (min-width: 861px)').matches;
      if (!roams) return;
      let frame = 0;
      let at: PointerEvent | null = null;
      const paint = (): void => {
        frame = 0;
        if (!at) return;
        host.style.setProperty('--lw-x', (0.5 - at.clientX / window.innerWidth).toFixed(3));
        host.style.setProperty('--lw-y', (0.5 - at.clientY / window.innerHeight).toFixed(3));
      };
      const onMove = (ev: PointerEvent): void => {
        at = ev;
        if (!frame) frame = requestAnimationFrame(paint);
      };
      zone.runOutsideAngular(() => window.addEventListener('pointermove', onMove, { passive: true }));
      destroyRef.onDestroy(() => {
        window.removeEventListener('pointermove', onMove);
        cancelAnimationFrame(frame);
      });
    });
  }
}
