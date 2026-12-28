import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, computed, effect, inject, input, untracked, viewChildren } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { translateTick } from '../../shared/section-rail/translate-tick';
import { placeLabel } from '../now/hq-live.util';
import { spotOf, worldAir, worldPoster } from '../world/hq-world.model';
import type { ChartPlace } from './hq-chart-places';
import { projectSpot } from './hq-chart.engine';
import { type ChartMode, bodyById } from './hq-chart.scene';
import { HqChartService, type ChartShot } from './hq-chart.service';
import { facingOf } from './hq-chart-stage.component';
import { HqPlacesService } from './hq-places.service';

/** Places named at one body before the rest is a number. */
const PER_BODY = 3;
/** A phone has room for the one that matters most. */
const PER_BODY_NARROW = 1;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
const hit = (a: Box, b: Box): boolean => a.x < b.x + b.w + 6 && b.x < a.x + a.w + 6 && a.y < b.y + b.h + 4 && b.y < a.y + a.h + 4;

interface BodyLabel {
  readonly id: string;
  readonly name: string;
  readonly places: readonly ChartPlace[];
  readonly more: number;
}

/**
 * The opening of a page through which the star chart is seen: tells the stage its box, carries the names of the bodies
 * and the places on them, and hands the reader's drag to the camera. The names follow the camera from the stage's own
 * report, outside of change detection. Every place is a button of its own, so the chart works without a pointer.
 */
@Component({
  selector: 'sc-hq-chart-window',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group', '[attr.aria-label]': 'aria()', '[class.free]': 'turnable()', '(pointerdown)': 'grab($event)' },
  template: `
    @if (!chart.drawn()) {
      <!-- No WebGL: the same bodies as shaded discs. -->
      @for (b of chart.system().bodies; track b.id) {
        <i class="orb" [attr.data-orb]="b.id" [style.background]="poster(b.look)" [style.--_air]="air(b.look)"></i>
      }
    }
    @if (names()) {
      @for (l of labels(); track l.id) {
        <div #label class="label" [attr.data-body]="l.id" [class.quiet]="!l.places.length">
          <span class="body">{{ l.name }}</span>
          @for (p of l.places; track p.key) {
            <button type="button" class="place" [attr.data-place]="p.key" [attr.aria-pressed]="places.selected()?.key === p.key" [class.here]="p.here" (click)="chart.show(p.key)">
              @if (p.stops.length) { <b class="step" [attr.aria-label]="'hq.chart.stop' | translate: { n: p.stops[0].n }">{{ p.stops[0].n }}</b> }
              <span class="name">{{ title(p) }}</span>
              @if (p.items.length) { <span class="n">{{ p.items.length }}</span> }
              @if (p.refinery.length) { <i class="ref" [class.done]="p.refinery[0].ready"></i> }
            </button>
          }
          @if (l.more) { <span class="more">+{{ l.more }}</span> }
        </div>
      }
    } @else if (mode() === 'close' && chart.focusPlace(); as p) {
      <div #label class="mark" [attr.data-mark]="p.key" [class.live]="p.here === 'live'"><i></i><span>{{ title(p) }}</span></div>
    }
    @if (names() && chart.systems().length > 1) {
      <div class="systems" role="group" [attr.aria-label]="'hq.chart.systems' | translate">
        @for (s of chart.systems(); track s) {
          <button type="button" [attr.aria-pressed]="chart.system().id === s" (click)="chart.pickSystem(s)">{{ s }}</button>
        }
      </div>
    }
  `,
  styles: [
    `
      :host { position: relative; display: block; min-width: 0; min-height: 0; }
      :host(.free) { cursor: grab; touch-action: pan-y; }
      :host(.free:active) { cursor: grabbing; }
      .label, .mark, .orb { position: absolute; top: 0; left: 0; will-change: transform; }
      .orb { width: 100px; height: 100px; margin: -50px 0 0 -50px; border-radius: 50%; box-shadow: 0 0 12px -2px var(--_air); }
      /* ds-new: name plate of a body on the star chart: the planet in the quiet colour, each place a pill under it. */
      .label { display: flex; flex-direction: column; align-items: center; gap: 4px; width: max-content; max-width: 220px; visibility: hidden; pointer-events: none; }
      .body { color: var(--sc-fg-2); font: 500 0.8125rem / 1.2 var(--sc-font-display); letter-spacing: 0.14em; text-transform: uppercase; text-shadow: 0 0 6px #000, 0 1px 2px #000; }
      .place {
        display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: 28px; padding: 2px 10px; pointer-events: auto; cursor: pointer;
        border: 1px solid color-mix(in srgb, var(--sc-accent) 28%, transparent); border-radius: 999px;
        background: color-mix(in srgb, var(--surface-canvas) 70%, rgb(0 0 0 / 0.75)); color: var(--sc-fg-0); font: 500 0.8125rem / 1.2 var(--sc-font-body); transition: border-color 160ms ease, background-color 160ms ease;
      }
      .place:hover { border-color: var(--sc-accent); }
      .place[aria-pressed='true'] { border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 24%, var(--surface-canvas)); }
      .place:focus-visible, .systems button:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
      .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .n { color: var(--sc-fg-2); font-variant-numeric: tabular-nums; }
      .step { display: grid; place-items: center; min-width: 18px; height: 18px; margin-left: -5px; border-radius: 999px; background: var(--sc-accent); color: var(--surface-canvas); font: 700 0.8125rem / 1 var(--sc-font-display); }
      .place.here::before { content: ''; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--sc-success); box-shadow: 0 0 8px var(--sc-success); }
      .ref { flex: none; width: 8px; height: 8px; border-radius: 2px; border: 1px solid var(--sc-warning); transform: rotate(45deg); }
      .ref.done { background: var(--sc-warning); }
      .more { color: var(--sc-fg-2); font-size: 0.8125rem; }
      /* The place on the planet in the close view: a lit point with a stem to its name. */
      .mark { width: 0; height: 0; visibility: hidden; pointer-events: none; }
      .mark i { position: absolute; width: 12px; height: 12px; margin: -6px 0 0 -6px; box-sizing: border-box; border: 2px solid #fff; border-radius: 50%; background: var(--_c, var(--sc-accent)); box-shadow: 0 0 0 6px color-mix(in srgb, var(--_c, var(--sc-accent)) 28%, transparent), 0 0 24px var(--_c, var(--sc-accent)); }
      .mark.live { --_c: var(--sc-success); }
      .mark span { position: absolute; left: 28px; bottom: 14px; width: max-content; max-width: 40vw; color: var(--sc-fg-0); font: 600 1rem / 1.2 var(--sc-font-display); letter-spacing: 0.02em; text-shadow: 0 0 8px #000, 0 1px 3px #000; }
      .mark span::before { content: ''; position: absolute; left: -24px; bottom: -8px; width: 22px; height: 1px; background: var(--sc-fg-1); transform: rotate(-32deg); transform-origin: left bottom; }
      @media (max-width: 719px) { .mark span { display: none; } }
      .systems { position: absolute; top: 0; right: 0; display: flex; gap: 4px; }
      .systems button { min-height: 32px; padding: 0 12px; border: 1px solid transparent; border-radius: 999px; background: none; color: var(--sc-fg-2); font: 500 0.875rem / 1 var(--sc-font-display); cursor: pointer; }
      .systems button:hover { color: var(--sc-fg-0); }
      .systems button[aria-pressed='true'] { border-color: color-mix(in srgb, var(--sc-accent) 45%, transparent); color: var(--sc-accent); }
      @media (pointer: coarse) { .place { min-height: 44px; } .systems button { min-height: 44px; } .label { gap: 0; } .place { border-width: 0; background: none; padding: 0 8px; text-shadow: 0 0 6px #000, 0 1px 2px #000; } .place[aria-pressed='true'] { background: color-mix(in srgb, var(--sc-accent) 30%, var(--surface-canvas)); } }
    `,
  ],
})
export class HqChartWindowComponent {
  protected readonly chart = inject(HqChartService);
  protected readonly places = inject(HqPlacesService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly i18n = inject(TranslateService);
  private readonly lang = translateTick(this.i18n);
  readonly mode = input.required<ChartMode>();

  private readonly labelEls = viewChildren<ElementRef<HTMLElement>>('label');
  protected readonly names = computed(() => this.mode() === 'overview' || this.mode() === 'plan');
  protected readonly turnable = computed(() => this.mode() !== 'slots' && this.mode() !== 'limb');
  protected readonly labels = computed<BodyLabel[]>(() => {
    const sys = this.chart.system();
    const win = this.chart.window();
    const n = win && (win.w < 560 || win.h < 300) ? PER_BODY_NARROW : PER_BODY;
    const by = new Map<string, ChartPlace[]>();
    for (const p of this.places.places()) if (p.body && p.system === sys.id) by.set(p.body.id, [...(by.get(p.body.id) ?? []), p]);
    return sys.bodies
      .filter((b) => !b.parent || by.has(b.id))
      .map((b) => {
        const all = by.get(b.id) ?? [];
        return { id: b.id, name: b.name, places: all.slice(0, n), more: Math.max(0, all.length - n) };
      });
  });
  protected readonly aria = computed(() => (this.lang(), this.i18n.instant('hq.chart.aria') as string));
  private readonly sides = new WeakMap<HTMLElement, number>();
  private boxes = new Map<HTMLElement, { w: number; h: number }>();

  constructor() {
    const destroyRef = inject(DestroyRef);
    effect(() => {
      const m = this.mode();
      untracked(() => this.chart.mode.set(m));
    });
    // New names have new sizes: measured once, not on every picture.
    effect(() => {
      this.labelEls();
      this.labels();
      this.lang();
      untracked(() => {
        this.boxes = new Map();
        this.chart.poke();
      });
    });
    let stop: (() => void) | null = null;
    let ro: ResizeObserver | null = null;
    const measure = (): void => this.measure();
    afterNextRender(() => {
      this.measure();
      stop = this.chart.watch((s) => this.follow(s));
      ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
      ro?.observe(this.host);
      ro?.observe(document.body);
      addEventListener('resize', measure, { passive: true });
    });
    destroyRef.onDestroy(() => {
      stop?.();
      ro?.disconnect();
      removeEventListener('resize', measure);
      this.chart.drag.held = false;
      this.chart.leave(this);
    });
  }

  protected title(p: ChartPlace): string {
    this.lang();
    return p.location ? placeLabel(p.location, this.i18n.getCurrentLang()) : p.name;
  }
  protected readonly poster = worldPoster;
  protected readonly air = worldAir;

  private measure(): void {
    const r = this.host.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const next = { x: Math.round(r.left), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) };
    const narrow = matchMedia('(max-width: 1023px)').matches;
    this.zone.run(() => {
      this.chart.depth.set(narrow ? next.y + next.h + 24 : 0);
      this.chart.enter(this, next);
    });
  }

  /** Puts names (and, without WebGL, the discs) where the camera sees their bodies. */
  private follow(s: ChartShot): void {
    const win = this.chart.window();
    if (!win) return;
    const by = new Map(s.discs.map((d) => [d.key, d] as const));
    if (!this.chart.drawn()) {
      for (const el of this.host.querySelectorAll<HTMLElement>('.orb')) {
        const d = by.get(el.dataset['orb'] ?? '');
        el.style.visibility = d ? 'visible' : 'hidden';
        if (d) el.style.transform = `translate(${d.x - win.x}px, ${d.y - win.y}px) scale(${d.r / 50})`;
      }
    }
    // The system switch in the corner is taken too.
    const placed: Box[] = this.names() && this.chart.systems().length > 1 ? [{ x: win.w - 230, y: 0, w: 230, h: 40 }] : [];
    // The planets themselves (and the star): a name does not cover a neighbour.
    const sun = s.lens.at(0, 0, 0);
    const solid = [{ x: sun.x, y: sun.y, r: 16, key: '' }, ...s.discs.filter((d) => d.r > 14)].map((d) => ({ key: d.key, x: d.x - win.x - d.r * 0.8, y: d.y - win.y - d.r * 0.8, w: d.r * 1.6, h: d.r * 1.6 }));
    const list = this.labelEls().map((r) => r.nativeElement).map((el) => ({ el, d: by.get(el.dataset['body'] ?? this.chart.focus()?.id ?? '') }));
    list.sort((a, b) => (a.d ? a.d.y + a.d.r : 0) - (b.d ? b.d.y + b.d.r : 0));
    for (const { el, d } of list) {
      if (!d || d.alpha < 0.3) {
        el.style.visibility = 'hidden';
        continue;
      }
      if (el.dataset['mark'] !== undefined) {
        const place = this.chart.focusPlace();
        const spot = spotOf(place?.name ?? '');
        const at = projectSpot(spot, facingOf(d.body, this.still() ? 0 : performance.now() / 1000, spot));
        el.style.visibility = at.front && !s.moving ? 'visible' : 'hidden';
        el.style.transform = `translate(${(d.x - win.x + at.x * d.r).toFixed(1)}px, ${(d.y - win.y + at.y * d.r).toFixed(1)}px)`;
        continue;
      }
      let box = this.boxes.get(el);
      if (!box) this.boxes.set(el, (box = { w: el.offsetWidth, h: el.offsetHeight }));
      // Under its body, else above, beside, or pushed down; the side it had is tried first, so nothing jumps.
      const [cx, cy] = [d.x - win.x, d.y - win.y];
      const spots = [
        [cx - box.w / 2, cy + d.r + 6], [cx - box.w / 2, cy - d.r - box.h - 6], [cx + d.r + 10, cy - box.h / 2], [cx - d.r - box.w - 10, cy - box.h / 2],
      ].map(([a, b]) => ({ x: Math.min(win.w - box.w, Math.max(0, a)), y: Math.min(win.h - box.h, Math.max(0, b)), w: box.w, h: box.h }));
      const last = this.sides.get(el) ?? 0;
      const order = [last, 0, 1, 2, 3];
      // No free side: the one that hides the least of the neighbours.
      const cover = (i: number): number => solid.reduce((sum, o) => sum + (o.key === d.key ? 0 : Math.max(0, Math.min(spots[i].x + box.w, o.x + o.w) - Math.max(spots[i].x, o.x)) * Math.max(0, Math.min(spots[i].y + box.h, o.y + o.h) - Math.max(spots[i].y, o.y))), 0);
      const side = order.find((i) => !solid.some((o) => o.key !== d.key && hit(spots[i], o)) && !placed.some((o) => hit(spots[i], o))) ?? order.filter((i) => !placed.some((o) => hit(spots[i], o))).sort((a, b) => cover(a) - cover(b))[0];
      const x = spots[side ?? 0].x;
      let y = spots[side ?? 0].y;
      if (side !== undefined) this.sides.set(el, side);
      else for (const p of placed) if (hit({ x, y, ...box }, p)) y = p.y + p.h + 4;
      y = Math.min(win.h - box.h, Math.max(0, y));
      placed.push({ x, y, ...box });
      el.style.visibility = 'visible';
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }
  private readonly reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private still(): boolean {
    return this.reduced || this.chart.still;
  }

  /** Turns the chart by hand: sideways around the star, up and down over its plane. */
  protected grab(e: PointerEvent): void {
    if (!this.turnable() || e.button || (e.target as Element).closest('button')) return;
    const d = this.chart.drag;
    const start = { x: e.clientX, y: e.clientY, yaw: d.yaw, pitch: d.pitch };
    const touch = e.pointerType !== 'mouse';
    const move = (m: PointerEvent): void => {
      if (m.pointerId !== e.pointerId) return;
      d.held = true;
      d.yaw = start.yaw - (m.clientX - start.x) * 0.006;
      if (!touch) d.pitch = start.pitch + (m.clientY - start.y) * 0.004;
      this.chart.poke();
    };
    const end = (m: PointerEvent): void => {
      if (m.pointerId !== e.pointerId) return;
      d.held = false;
      this.chart.poke();
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
    };
    this.zone.runOutsideAngular(() => {
      addEventListener('pointermove', move, { passive: true });
      addEventListener('pointerup', end);
      addEventListener('pointercancel', end);
    });
  }
}

/** The world of a place for small pictures (lists); null when it stands on no body. */
export const worldOfPlace = (p: ChartPlace | null): string | null => (p?.body ? (bodyById(p.body.id)?.look ?? null) : null);
