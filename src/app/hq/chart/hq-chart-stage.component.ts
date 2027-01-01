import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, effect, inject, untracked, viewChild } from '@angular/core';
import { NavigationCancel, NavigationError, NavigationSkipped, NavigationStart, Router } from '@angular/router';
import { AmbientMotionService } from '../../core/ambient-motion.service';
import { isHqPose, sceneTargetOf } from '../../shell/scene/scene.model';
import { type Rgb, type SurfaceSpot, spotOf } from '../world/hq-world.model';
import { HqChartEngine } from './hq-chart.engine';
import { type ChartBody, ChartLens, type ChartPose, type ChartWindow, discsOf, mixPose, poseFor, poseGap } from './hq-chart.scene';
import { HqChartService } from './hq-chart.service';
import { ChartHandover } from './hq-chart-handover';

const FLIGHT_MS = 1150;
const ENTRANCE_MS = 1900;
/** At rest the chart breathes at 30 pictures a second, in flight and under the hand it follows the display. */
const REST_MS = 1000 / 30 - 2;
const QUALITY = [1, 0.8, 0.62, 0.5] as const;
const LATE = 12;
/**
 * In flight a picture later than this counts as late. Above the 33 ms of a browser that caps itself at 30 pictures a
 * second to save energy: that is a choice, not a device that cannot hold the rate (#574).
 */
const LATE_MS = 40;
/** A driver still busy after this long gets its planets painted with CSS until it is done, ms. */
const PATIENCE_MS = 250;
/** As long as the canvas takes to fade in (styles below). */
const FADE_MS = 700;
/** Found once per visit: the next HQ page starts where this device already settled. */
let settled = 0;

/**
 * The one canvas behind all five pages of the HQ star chart. It lives in the HQ frame, so a page change is a flight of
 * the same camera and never a new picture. Pauses when hidden or scrolled away; reduced motion and processor-drawn
 * WebGL get still pictures with camera cuts.
 */
@Component({
  selector: 'sc-hq-chart-stage',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[class.limb]': "chart.mode() === 'limb'" },
  template: `<canvas #cv></canvas>`,
  styles: [
    `
      :host { position: absolute; z-index: 0; top: 0; left: 0; pointer-events: none; overflow: hidden; }
      canvas { display: block; width: 100%; height: 100%; opacity: 0; transition: opacity 700ms ease; }
      :host(.on) canvas { opacity: 1; }
      /* The limb is a horizon, not a ground: it sinks into the dark below the figures. */
      :host(.limb) { -webkit-mask-image: linear-gradient(#000 30%, rgb(0 0 0 / 0.16) 68%); mask-image: linear-gradient(#000 30%, rgb(0 0 0 / 0.16) 68%); }
      @media (max-width: 1023px) { :host { -webkit-mask-image: linear-gradient(#000 82%, transparent); mask-image: linear-gradient(#000 82%, transparent); } :host(.limb) { -webkit-mask-image: linear-gradient(#000 55%, transparent); mask-image: linear-gradient(#000 55%, transparent); } }
      @media (prefers-reduced-motion: reduce) { canvas { transition: none; } }
    `,
  ],
})
export class HqChartStageComponent {
  protected readonly chart = inject(HqChartService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly cv = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  private readonly zone = inject(NgZone);
  private readonly motion = inject(AmbientMotionService);

  private engine: HqChartEngine | null = null;
  private still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private raf = 0;
  private seen = true;
  private last = 0;
  private late = 0;
  /** Something was still missing in the last picture: its time says nothing about the device. */
  private open = true;
  private stand: ReturnType<typeof setTimeout> | undefined;
  private size = { w: 0, h: 0 };
  private pose: ChartPose | null = null;
  private flight: { from: ChartPose; at: number; ms: number; sys: string } | null = null;
  private goal: ChartPose | null = null;
  private pointer = { x: 0, y: 0, sx: 0, sy: 0 };

  constructor() {
    const destroyRef = inject(DestroyRef);
    // Leaving the HQ: the picture moves over to the shell's scene before the page under it goes.
    const nav = inject(Router).events.subscribe((e) => {
      if (e instanceof NavigationStart && !isHqPose(sceneTargetOf(e.url).pose)) this.handOver();
      else if (e instanceof NavigationStart || e instanceof NavigationCancel || e instanceof NavigationError || e instanceof NavigationSkipped) this.takeBack();
    });
    this.chart.poke = () => this.wake();
    // Everything a picture depends on; a change starts a flight or, at rest, one more frame.
    effect(() => {
      this.chart.window();
      this.chart.mode();
      this.chart.system();
      this.chart.focus();
      this.chart.route();
      this.chart.slots();
      this.chart.depth();
      untracked(() => this.zone.runOutsideAngular(() => this.aim()));
    });
    afterNextRender(() => this.zone.runOutsideAngular(() => this.start(destroyRef)));
    destroyRef.onDestroy(() => {
      nav.unsubscribe();
      cancelAnimationFrame(this.raf);
      clearTimeout(this.gone);
      clearTimeout(this.stand);
      const engine = this.engine;
      this.engine = null;
      if (this.handover) this.handover.finish(() => engine?.destroy());
      else engine?.destroy();
      this.chart.poke = () => undefined;
    });
  }

  private start(destroyRef: DestroyRef): void {
    const accent = parseRgb(getComputedStyle(this.host).getPropertyValue('--sc-accent'));
    this.engine = HqChartEngine.create(this.cv().nativeElement, {
      accent, maxDpr: matchMedia('(max-width: 1023px)').matches ? 2 : 1.75,
      onLost: () => {
        clearTimeout(this.stand);
        this.zone.run(() => this.chart.drawn.set(false));
      },
      onReady: () => {
        clearTimeout(this.stand);
        // The CSS planets stay under the hand-over, so none of them blinks.
        if (!this.chart.drawn()) this.stand = setTimeout(() => this.zone.run(() => this.chart.drawn.set(true)), FADE_MS);
        this.host.classList.add('on');
        this.wake();
      },
    });
    this.zone.run(() => this.chart.drawn.set(!!this.engine));
    if (this.engine) this.stand = setTimeout(() => this.zone.run(() => this.chart.drawn.set(false)), PATIENCE_MS);
    // The box may have been measured before there was an engine: it has to hear its size again.
    this.size = { w: 0, h: 0 };
    if (!this.engine || this.engine.software) this.still = true;
    this.chart.still = this.still;
    const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((all) => ((this.seen = all[all.length - 1].isIntersecting), this.wake())) : null;
    io?.observe(this.host);
    const wake = (): void => this.wake();
    const move = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse') return;
      this.pointer.x = e.clientX / innerWidth - 0.5;
      this.pointer.y = e.clientY / innerHeight - 0.5;
    };
    const fit = (): void => (this.aim(), this.wake());
    document.addEventListener('visibilitychange', wake);
    addEventListener('resize', fit, { passive: true });
    addEventListener('pointermove', move, { passive: true });
    destroyRef.onDestroy(() => {
      io?.disconnect();
      document.removeEventListener('visibilitychange', wake);
      removeEventListener('resize', fit);
      removeEventListener('pointermove', move);
    });
    this.aim();
  }

  private handover: ChartHandover | null = null;

  private handOver(): void {
    if (this.handover || this.still || !this.engine?.ready) return;
    this.handover = ChartHandover.begin(this.host, this.cv().nativeElement);
    // The moved canvas shows its picture at once, not with the next frame of the resting loop.
    const win = this.chart.window();
    if (this.handover && win && this.goal) this.picture(performance.now(), win);
  }

  private takeBack(): void {
    this.handover?.cancel();
    this.handover = null;
  }

  /** The canvas covers the window from the page's top left corner on, wherever the HQ frame itself stands. */
  private place(): void {
    const origin = this.host.offsetParent?.getBoundingClientRect();
    if (!origin) return;
    const w = document.documentElement.clientWidth;
    const h = Math.max(1, Math.round(this.chart.depth() || innerHeight));
    this.host.style.left = `${-origin.left}px`;
    this.host.style.top = `${-(origin.top + scrollY)}px`;
    this.host.style.width = `${w}px`;
    this.host.style.height = `${h}px`;
    if (w !== this.size.w || h !== this.size.h) {
      this.size = { w, h };
      this.engine?.resize(w, h, QUALITY[settled]);
    }
  }

  private aim(): void {
    const win = this.chart.window();
    clearTimeout(this.gone);
    if (!win) {
      // Between two pages the chart is without an opening for a moment; without one for longer it steps back.
      this.gone = setTimeout(() => this.host.classList.remove('on'), 300);
      return;
    }
    if (this.engine?.ready) this.host.classList.add('on');
    this.place();
    const sys = this.chart.system();
    const goal = poseFor(this.chart.mode(), sys, this.chart.focus(), win);
    const now = performance.now();
    if (!this.pose) {
      this.pose = this.still ? goal : { ...goal, dist: goal.dist * 1.7, yaw: goal.yaw - 0.75, pitch: goal.pitch + 0.35 };
      this.flight = this.still ? null : { from: this.pose, at: now, ms: ENTRANCE_MS, sys: sys.id };
    } else if (this.flight?.sys !== sys.id && this.lastSys !== sys.id) {
      // Another star: arrive from outside instead of crossing nothing.
      this.pose = { ...goal, dist: goal.dist * 1.6, yaw: goal.yaw - 0.4 };
      this.flight = this.still ? null : { from: this.pose, at: now, ms: ENTRANCE_MS * 0.8, sys: sys.id };
    } else if (this.goal && poseGap(this.goal, goal) > 0.002) {
      this.flight = this.still ? null : { from: this.pose, at: now, ms: FLIGHT_MS, sys: sys.id };
    }
    if (this.still) this.pose = goal;
    this.goal = goal;
    this.lastSys = sys.id;
    this.wake();
  }
  private gone: ReturnType<typeof setTimeout> | undefined;
  private lastSys: string | null = null;

  private wake(): void {
    if (!this.raf) this.zone.runOutsideAngular(() => (this.raf = requestAnimationFrame(this.tick)));
  }

  private readonly tick = (now: number): void => {
    this.raf = 0;
    const win = this.chart.window();
    if (!win || !this.goal || !this.seen || document.hidden) {
      this.last = 0;
      return;
    }
    const busy = !!this.flight || this.chart.drag.held;
    const gap = this.last ? now - this.last : 16;
    if (!this.still && !busy && this.last && gap < REST_MS) {
      this.wake();
      return;
    }
    this.last = now;
    if (!this.still && !this.open) this.judge(gap, busy);
    const open = (this.open = this.picture(now, win));
    if (!this.still || open || this.chart.drag.held) this.wake();
  };

  /** A device that cannot hold the rate gets fewer pixels; on the last step it gets still pictures. */
  private judge(gap: number, busy: boolean): void {
    // Behind another window (a game on the same GPU) late pictures are not this device's verdict, and it would stay for good.
    if (gap > 400 || !this.motion.focused()) return;
    this.late = gap > (busy ? LATE_MS : REST_MS * 1.6) ? this.late + 1 : Math.max(0, this.late - 0.5);
    if (this.late < LATE) return;
    this.late = 0;
    if (settled < QUALITY.length - 1) this.engine?.resize(this.size.w, this.size.h, QUALITY[++settled]);
    else {
      this.still = this.chart.still = true;
      this.flight = null;
    }
  }

  /** Draws one picture; true while it is not complete yet. */
  private picture(now: number, win: ChartWindow): boolean {
    const goal = this.goal as ChartPose;
    if (this.flight) {
      const k = Math.min(1, (now - this.flight.at) / this.flight.ms);
      this.pose = mixPose(this.flight.from, goal, ease(k));
      if (k >= 1) this.flight = null;
    } else this.pose = goal;
    const d = this.chart.drag;
    if (!d.held && !this.still) {
      d.yaw *= 0.94;
      d.pitch *= 0.94;
    }
    const p = this.pointer;
    p.sx += (p.x - p.sx) * 0.06;
    p.sy += (p.y - p.sy) * 0.06;
    const t = this.still ? 0 : now / 1000;
    const free = 1 - this.pose.slots;
    const pose: ChartPose = {
      ...this.pose,
      yaw: this.pose.yaw + d.yaw + free * (Math.sin(t / 23) * 0.05 + (this.still ? 0 : p.sx * 0.07)),
      pitch: Math.min(1.35, Math.max(0.06, this.pose.pitch + d.pitch + free * (this.still ? 0 : p.sy * 0.04))),
    };
    const lens = new ChartLens(pose, win);
    const sys = this.chart.system();
    const focus = this.chart.focus();
    const discs = discsOf(sys, lens, win, this.chart.slots(), focus?.id ?? null);
    const place = this.chart.focusPlace();
    const facing = (b: ChartBody): SurfaceSpot => facingOf(b, t, focus?.id === b.id && place ? spotOf(place.name) : null);
    const open = this.engine?.draw({ now, still: this.still, system: sys, lens, win, discs, route: this.chart.route(), focus: focus?.id ?? null, facing }) ?? false;
    this.chart.report({ lens, discs, moving: !!this.flight });
    return open;
  }
}

const ease = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

/** The side of a body that looks at the reader: the marked place a little towards the light, else a slow turn. */
export function facingOf(b: ChartBody, t: number, spot: SurfaceSpot | null): SurfaceSpot {
  if (spot) return { lon: spot.lon + 14 + Math.sin(t / 19) * 5, lat: spot.lat - 12 + Math.sin(t / 27) * 1.6 };
  return { lon: ((b.x * 47 + b.z * 31) % 360) + t * 1.1, lat: 8 };
}

/** "#22d3ee" or "rgb(...)" as 0..1; the HQ cyan when the token says something else. */
export function parseRgb(css: string): Rgb {
  const hex = /^#([0-9a-f]{6})$/i.exec(css.trim());
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16) / 255) as unknown as Rgb;
  const n = css.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  return css.includes('rgb') && n?.length === 3 ? (n.map((v) => v / 255) as unknown as Rgb) : [0.29, 0.82, 0.95];
}
