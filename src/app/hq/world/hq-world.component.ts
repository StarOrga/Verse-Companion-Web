import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { logWarn } from '../../core/log';
import { HqWorldEngine, WorldDisc } from './hq-world.engine';
import { spotOf, worldAir, worldPoster, type WorldId } from './hq-world.model';

/** The accent (`--sc-accent`, #52c1e6) for the survey grid; the shader needs numbers, not a token. */
const ACCENT = [0.32, 0.76, 0.9] as const; // color-literal-ok: mirrors --sc-accent for WebGL

/**
 * `<sc-hq-world [world]="…" [place]="…">` — the living planet of the HQ: the body the player is at, with the place
 * marked on it. Decorative (the place is always written beside it as text), so it is hidden from assistive tech.
 *
 * Cost: one small WebGL context while on screen, 30 frames a second, nothing while scrolled away or in a hidden tab,
 * one still frame under prefers-reduced-motion. Before the first frame and without WebGL2 a CSS disc in the body's
 * colours stands in its place, so nothing jumps.
 *
 * ds-new: HQ planet (shared with the app's Headquarters view, candidate for StarUI once both carry it).
 */
@Component({
  selector: 'sc-hq-world',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[class.on]': 'ready()', '[style.--_air]': 'air()' },
  template: `
    <i class="poster" [style.background]="poster()" [style.left.%]="posterBox().left" [style.top.%]="posterBox().top" [style.width.%]="posterBox().width"></i>
    <canvas #cv></canvas>
    @if (marked()) {
      <span #mark class="mark" [class.live]="live()"><i></i><i></i></span>
    }
  `,
  styles: [
    `
      :host { position: absolute; inset: 0; overflow: hidden; pointer-events: none; contain: strict; }
      canvas { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 0.9s ease; }
      :host(.on) canvas { opacity: 1; }
      .poster { position: absolute; aspect-ratio: 1; border-radius: 50%; opacity: 0.55; box-shadow: 0 0 60px -12px var(--_air); transition: opacity 0.9s ease 0.2s; }
      :host(.on) .poster { opacity: 0; }
      /* The place: a lit point with two rings that run out (compositor-only motion). */
      .mark { position: absolute; left: 0; top: 0; width: 0; height: 0; opacity: 0; transition: opacity 0.4s ease; will-change: transform; }
      .mark.front { opacity: 1; }
      .mark::before { content: ''; position: absolute; inset: -4px; border-radius: 50%; background: var(--sc-fg-0); box-shadow: 0 0 0 2px var(--sc-accent), 0 0 16px 4px color-mix(in srgb, var(--sc-accent) 70%, transparent); }
      .mark.live::before { box-shadow: 0 0 0 2px var(--sc-success), 0 0 16px 4px color-mix(in srgb, var(--sc-success) 70%, transparent); }
      .mark i { position: absolute; inset: -26px; border: 1px solid var(--sc-accent); border-radius: 50%; opacity: 0; }
      .mark.live i { border-color: var(--sc-success); animation: hq-ping 3.2s cubic-bezier(0.2, 0.6, 0.3, 1) infinite; }
      .mark.live i:last-child { animation-delay: 1.6s; }
      @keyframes hq-ping { 0% { transform: scale(0.15); opacity: 0.9; } 100% { transform: scale(1); opacity: 0; } }
      @media (prefers-reduced-motion: reduce) {
        canvas, .poster, .mark { transition: none; }
        .mark i { inset: -12px; opacity: 0.6; animation: none !important; }
      }
    `,
  ],
})
export class HqWorldComponent {
  /** Body to draw ({@link worldOf}). */
  readonly world = input.required<WorldId>();
  /** Name of the marked place; null = no marker. */
  readonly place = input<string | null>(null);
  /** The game runs: the marker is green and pings. */
  readonly live = input(false);
  /** Where the disc stands (shares of the height; x is a share of the WIDTH here so layouts read naturally). */
  readonly disc = input<WorldDisc>({ x: 0.5, y: 0.5, r: 0.42 });
  readonly grid = input(0.16);

  protected readonly ready = signal(false);
  protected readonly poster = computed(() => worldPoster(this.world()));
  protected readonly air = computed(() => worldAir(this.world()));
  protected readonly marked = computed(() => this.place() !== null);
  private readonly aspect = signal(1);
  protected readonly posterBox = computed(() => {
    const d = this.disc();
    const w = (2 * d.r * 100) / this.aspect();
    return { left: d.x * 100 - w / 2, top: (d.y - d.r) * 100, width: w };
  });

  private readonly cv = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  private readonly mark = viewChild<ElementRef<HTMLElement>>('mark');
  private readonly engine = signal<HqWorldEngine | null>(null);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const zone = inject(NgZone);
    const destroyRef = inject(DestroyRef);

    effect(() => {
      const e = this.engine();
      if (!e) return;
      const d = this.disc();
      e.setLayout({ x: d.x * this.aspect(), y: d.y, r: d.r }, this.grid());
      e.show(this.world(), spotOf(this.place() ?? this.world()));
    });

    afterNextRender(() => {
      const canvas = this.cv().nativeElement;
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const phone = matchMedia('(pointer: coarse)').matches;
      let seen = false;
      let engine: HqWorldEngine | null = null;
      const run = (): void => engine?.setRunning(seen && !document.hidden);
      const measure = (): void => {
        const r = host.getBoundingClientRect();
        if (!r.width || !r.height) return;
        if (Math.abs(r.width / r.height - this.aspect()) > 0.001) this.aspect.set(r.width / r.height);
        engine?.resize(r.width, r.height);
      };
      const boot = (): void => {
        engine = HqWorldEngine.create(canvas, {
          accent: ACCENT,
          still,
          maxDpr: phone ? 1.75 : 2,
          onFrame: (m) => {
            const el = this.mark()?.nativeElement;
            if (!el) return;
            const k = host.clientHeight / (canvas.height || 1);
            el.style.transform = `translate3d(${(m.x * k).toFixed(1)}px, ${(m.y * k).toFixed(1)}px, 0)`;
            el.classList.toggle('front', m.front);
          },
          onReady: () => zone.run(() => this.ready.set(true)),
          onLost: () => zone.run(() => this.ready.set(false)),
        });
        if (!engine) logWarn('hq.world', 'no WebGL2, keeping the still planet');
        measure();
        zone.run(() => this.engine.set(engine));
        run();
      };
      zone.runOutsideAngular(() => {
        const ro = new ResizeObserver(measure);
        ro.observe(host);
        const io = new IntersectionObserver(([e]) => { seen = !!e?.isIntersecting; run(); });
        io.observe(host);
        document.addEventListener('visibilitychange', run);
        // The page's text and figures paint first; the planet's shaders compile when the browser is idle.
        const idle = typeof requestIdleCallback === 'function' ? requestIdleCallback(boot, { timeout: 1200 }) : (setTimeout(boot, 200) as unknown as number);
        destroyRef.onDestroy(() => {
          if (typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
          else clearTimeout(idle);
          ro.disconnect();
          io.disconnect();
          document.removeEventListener('visibilitychange', run);
          engine?.destroy();
        });
      });
    });
  }
}
