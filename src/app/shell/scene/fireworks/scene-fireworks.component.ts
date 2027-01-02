import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, effect, inject, input, untracked, viewChild } from '@angular/core';
import { logWarn } from '../../../core/log';
import { onScrollTick } from '../../../core/scroll-tick';
import { AmbientMotionService } from '../../../core/ambient-motion.service';
import { OPERA_MODE } from '../../../core/opera-mode';
import { ACTS } from './firework-acts';
import { FireworkDeskService } from './firework-desk.service';
import { FireworkRenderer } from './firework-gl';
import { FireworkShow, ShowView } from './firework-show';
import { HolidayPreviewService } from './holiday-preview.service';
import { HolidayId, isNewYearsDay } from './holidays';
import { showOf } from './holidays/show-of';

/**
 * Particles in the air (desktop / phone): room for the show as it runs by itself, how many are still
 * drawn in full once the reader joins in, and the most there may ever be. Whatever is launched beyond
 * that waits its turn; nothing that burns is dropped.
 */
const AIR = { base: 90_000, full: 180_000, max: 900_000 };
const AIR_SMALL = { base: 40_000, full: 60_000, max: 240_000 };
/** Below this width the stage is a phone's: half the sparks. */
const SMALL_PX = 720;
/** Sharper than this no spark gets, only dearer. */
const MAX_DPR = 1.5;
/** Faster displays skip frames: nothing here gains from more than about 80 a second. */
const MIN_FRAME_MS = 11.5;
/** Opera mode: about 30 a second. */
const OPERA_MIN_FRAME_MS = 30;
/** After a scroll or a camera flight the planet's place is read every frame this long; at rest a few times a second. */
const FOLLOW_MS = 300;
const REST_READ_MS = 250;
/**
 * A frame slower than this counts as slow; so many in a row and the show gets lighter (fewer sparks,
 * fewer pixels). Above the 33 ms of a browser that caps itself at 30 pictures a second to save energy:
 * that is a choice, not a device that cannot keep up (#574).
 */
const SLOW_FRAME_MS = 40;
const SLOW_FRAMES = 45;
const LIGHTER = 0.45;
/** Slower than this on average and the reader's further launches wait until the sky clears: it may stutter, never freeze. */
const STRAINED_MS = 140;
/** Scrolled one stage down, the reader is in the columns: the show dims to this and sends up nothing large. */
const READING_GAIN = 0.35;

/**
 * The holidays in the Verse (easter egg): on New Year's fireworks all over the hub's big planet, from
 * towns popping on the far side of the world to giants that climb as high as the sun; on the other
 * holidays (holidays.ts) a show of their own made of the same sparks. It draws in its
 * own layer between the planet and the world's set pieces, so the outpost, the door planets and
 * every word of the page stand in front of it.
 *
 * The parent mounts it only on a holiday (holidays.ts) and never under reduced motion.
 * While the background may not run (AmbientMotionService), off the hub or before the planet stands, nothing is drawn.
 */
@Component({
  selector: 'sc-scene-fireworks',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[class.on]': 'playing()' },
  template: '<canvas #canvas></canvas>',
  styles: `
    :host { position: absolute; inset: 0; display: block; pointer-events: none; opacity: 0; transition: opacity 0.6s ease; }
    :host(.on) { opacity: 1; }
    canvas { display: block; width: 100%; height: 100%; }
  `,
})
export class SceneFireworksComponent {
  /** The world's planet: the show stands on it and rides every camera move with it. */
  readonly anchor = input.required<HTMLElement>();
  /** Whose show it is. It may change while the page is open: what is in the air burns out, the next show takes over. */
  readonly holiday = input.required<HolidayId>();
  /** The hub is on stage and its planet stands. */
  readonly playing = input(false);

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly motion = inject(AmbientMotionService);
  private readonly desk = inject(FireworkDeskService);
  private readonly preview = inject(HolidayPreviewService);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  private readonly opera = inject(OPERA_MODE);
  private readonly minFrameMs = this.opera ? OPERA_MIN_FRAME_MS : MIN_FRAME_MS;
  private renderer: FireworkRenderer | null = null;
  private show: FireworkShow | null = null;
  private frame = 0;
  private last = 0;
  private stopAt = 0;
  private view: ShowView | null = null;
  private readAt = 0;
  private followUntil = 0;
  private scroll = 0;
  private detach: (() => void) | null = null;
  private slowFrames = 0;
  private pace = 16;
  /** A phone's stage when the show began. */
  private small = false;
  /** The lighter show: this device turned out too slow for the full one, or this is Opera (from the start, for good). */
  private light = this.opera;
  /** The amount the show got lighter at. */
  private lightAt = 1;

  constructor() {
    afterNextRender(() => this.zone.runOutsideAngular(() => this.start()));
    effect(() => {
      const on = this.playing();
      untracked(() => {
        // Leaving the hub: what is in the air keeps flying while the layer fades out.
        this.stopAt = on ? 0 : performance.now() + 700;
        this.tellDesk();
        this.wake();
      });
    });
    effect(() => {
      const holiday = this.holiday();
      untracked(() => this.stage(holiday));
    });
    this.destroyRef.onDestroy(() => {
      this.detach?.();
      this.halt();
      this.renderer?.dispose();
      this.renderer = null;
    });
  }

  private start(): void {
    this.small = innerWidth <= SMALL_PX;
    try {
      this.renderer = new FireworkRenderer(this.canvas().nativeElement, this.air().base, this.air().max);
    } catch (err) {
      logWarn('shell.scene', 'no WebGL for the fireworks, the sky stays quiet', err);
      return;
    }
    this.zone.run(() => this.stage(this.holiday()));
    const resize = (): void => {
      this.fit();
      this.follow();
    };
    this.fit();
    addEventListener('resize', resize);
    const offScroll = onScrollTick({ read: () => this.read(performance.now()), write: () => this.follow() });
    const offMotion = this.motion.onChange((running) => (running ? this.wake() : this.halt()));
    this.destroyRef.onDestroy(() => {
      removeEventListener('resize', resize);
      offScroll();
      offMotion();
    });
    this.tellDesk();
    this.wake();
  }

  /** Puts a holiday's show on the stage and hands its desk to the reader. */
  private stage(holiday: HolidayId): void {
    if (!this.renderer) return; // start() stages it
    const show = showOf(holiday, this.renderer.launch, this.renderer.air);
    show.density = this.density();
    show.full = this.air().full;
    this.show = show;
    this.detach?.();
    this.desk.begin(holiday, this.preview.holiday() === null);
    this.detach = this.desk.attach((act) => show.press(act));
  }

  private fit(): void {
    const c = this.canvas().nativeElement;
    this.renderer?.resize(c.clientWidth, c.clientHeight, this.light ? 1 : Math.min(MAX_DPR, devicePixelRatio || 1));
    this.view = null;
  }

  private follow(): void {
    this.followUntil = performance.now() + FOLLOW_MS;
  }

  /** Where the planet stands on the canvas. */
  private read(now: number): void {
    const a = this.anchor().getBoundingClientRect(), c = this.canvas().nativeElement.getBoundingClientRect();
    const next: ShowView = { cx: a.left + a.width / 2 - c.left, cy: a.top + a.width / 2 - c.top, r: a.width / 2, w: c.width, h: c.height };
    const v = this.view;
    if (v && (Math.abs(v.cx - next.cx) > 0.3 || Math.abs(v.cy - next.cy) > 0.3 || Math.abs(v.r - next.r) > 0.3)) this.follow();
    this.view = next;
    this.scroll = scrollY / (innerHeight || 1);
    this.readAt = now;
    // Read again and again, so that midnight arrives on a page that is already open.
    this.show!.newDay = this.holiday() === 'newYear' && isNewYearsDay(new Date());
    this.tellDesk();
  }

  /** The desk stands only where the show does: on the hub, before the reader scrolls into the columns. */
  private tellDesk(): void {
    const inView = this.playing() && this.reading() < 0.5;
    if (inView !== this.desk.inView()) this.zone.run(() => this.desk.inView.set(inView));
  }

  /** 0 at the top of the page .. 1 in the columns. */
  private reading(): number {
    return Math.min(1, this.scroll * 1.4);
  }

  private wake(): void {
    if (!this.renderer || this.frame || !this.runs(performance.now())) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  /**
   * Drops the pending frame. A hidden page keeps it and delivers it only once it shows again: the
   * loop would then go on with one step as long as the whole absence, and judge the device by it.
   */
  private halt(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.slowFrames = 0;
  }

  private runs(now: number): boolean {
    return this.motion.running() && (this.playing() || now < this.stopAt);
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    const { renderer, show } = this;
    if (!renderer || !show || !this.runs(now)) return;
    this.frame = requestAnimationFrame(this.tick);
    const ms = this.last ? now - this.last : 16;
    if (ms < this.minFrameMs) return;
    this.last = now;
    this.lighten(ms);
    if (!this.view || now < this.followUntil || now - this.readAt > REST_READ_MS) this.read(now);
    const v = this.view!;
    const real = Math.min(0.1, ms / 1000), dt = real * this.desk.tempo();
    const reading = this.reading(), on = this.desk.on();
    for (const act of ACTS) {
      const next = on[act] && (reading < 0.5 || act === 'twinkle' || act === 'rocket');
      // Switched off by hand: what was pressed and still waits is meant too.
      if (!on[act] && show.on[act]) show.hush(act);
      show.on[act] = next;
    }
    show.amount = this.desk.amount();
    this.pace += (Math.min(ms, 1000) - this.pace) * 0.2;
    show.strained = this.pace > STRAINED_MS;
    if (this.playing()) show.step(dt, v);
    renderer.draw(dt, v, 1 - (1 - READING_GAIN) * reading, real);
  };

  private air(): typeof AIR {
    return this.small || this.opera ? AIR_SMALL : AIR;
  }

  private density(): number {
    return (this.small ? 0.5 : 1) * (this.light ? LIGHTER : 1);
  }

  /**
   * A device that cannot keep up gets a lighter show, once, instead of a stuttering page. If that
   * was at more than the day's own number, taking the number back gives it a second chance.
   */
  private lighten(ms: number): void {
    const show = this.show!, amount = this.desk.amount();
    if (this.light && this.lightAt > 1 && amount < this.lightAt) this.setLight(false);
    // Only the show itself is judged, not a sky the reader has filled.
    if (this.light || (show.joined && this.renderer!.air.used > show.full * 0.5)) return;
    // Behind or beside another window (a game, a throttling browser) slow frames are not this device's
    // verdict, and the lighter show would stay for good (#564).
    if (!this.motion.focused()) {
      this.slowFrames = 0;
      return;
    }
    this.slowFrames = ms > SLOW_FRAME_MS && ms < 250 ? this.slowFrames + 1 : 0;
    if (this.slowFrames < SLOW_FRAMES) return;
    this.lightAt = amount;
    this.setLight(true);
  }

  private setLight(on: boolean): void {
    this.light = on;
    this.slowFrames = 0;
    this.show!.density = this.density();
    this.fit();
  }
}
