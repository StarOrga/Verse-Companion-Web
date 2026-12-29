import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, computed, effect, inject, input, untracked, viewChildren } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { translateTick } from '../../shared/section-rail/translate-tick';
import { placeLabel } from '../now/hq-live.util';
import { spotOf, worldAir, worldPoster } from '../world/hq-world.model';
import type { ChartPlace } from './hq-chart-places';
import { projectSpot } from './hq-chart.engine';
import { CHART_SYSTEMS, type ChartMode, bodyById } from './hq-chart.scene';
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

/** A station or jump point of the system with what the reader has there. */
interface SignLabel {
  readonly id: string;
  readonly name: string;
  readonly gate: boolean;
  /** Gates: the system it opens on the chart; null for one the chart does not know. */
  readonly to: string | null;
  readonly places: readonly ChartPlace[];
}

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
      @for (m of signs(); track m.id) {
        <i #sign class="sign" [attr.data-sign]="m.id" [class.gate]="m.gate" [class.way]="m.to" (click)="m.to && chart.pickSystem(m.to)" (pointerenter)="point(m.id)" (pointerleave)="point(null)"></i>
        <div #label class="label site" [attr.data-body]="m.id" [attr.data-rank]="m.gate ? 1 : m.places.length ? 1 : 2">
          @if (m.to) {
            <button type="button" class="jump" [attr.data-gate]="m.to" [attr.aria-label]="'hq.chart.gate' | translate: { system: m.name }" (click)="chart.pickSystem(m.to)">{{ tight() ? m.name : ('hq.chart.gate' | translate: { system: m.name }) }}</button>
          } @else {
            <span class="spot">{{ m.gate && !tight() ? ('hq.chart.gate' | translate: { system: m.name }) : m.name }}</span>
          }
          @for (p of m.places; track p.key) {
            <button type="button" class="place" [attr.data-place]="p.key" [attr.aria-pressed]="places.selected()?.key === p.key" [class.here]="p.here" (click)="chart.show(p.key)">
              @if (p.stops.length) { <b class="step" [attr.aria-label]="'hq.chart.stop' | translate: { n: p.stops[0].n }">{{ p.stops[0].n }}</b> }
              <span class="name">{{ title(p) }}</span>
              @if (p.items.length) { <span class="n">{{ p.items.length }}</span> }
              @if (p.refinery.length) { <i class="ref" [class.done]="p.refinery[0].ready"></i> }
            </button>
          }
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
      .label { display: flex; flex-direction: column; align-items: center; gap: 4px; width: max-content; max-width: 220px; visibility: hidden; pointer-events: none; z-index: 1; }
      .body { color: var(--sc-fg-2); font: 500 0.8125rem / 1.2 var(--sc-font-display); letter-spacing: 0.14em; text-transform: uppercase; text-shadow: 0 0 6px #000, 0 1px 2px #000; }
      .place {
        display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: 28px; padding: 2px 10px; pointer-events: auto; cursor: pointer;
        border: 1px solid color-mix(in srgb, var(--sc-accent) 28%, transparent); border-radius: 999px;
        background: color-mix(in srgb, var(--surface-canvas) 70%, rgb(0 0 0 / 0.75)); color: var(--sc-fg-0); font: 500 0.8125rem / 1.2 var(--sc-font-body); transition: border-color 160ms ease, background-color 160ms ease;
      }
      .place:hover { border-color: var(--sc-accent); }
      .place[aria-pressed='true'] { border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 24%, var(--surface-canvas)); }
      .place:focus-visible, .jump:focus-visible, .systems button:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
      .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .n { color: var(--sc-fg-2); font-variant-numeric: tabular-nums; }
      .step { display: grid; place-items: center; min-width: 18px; height: 18px; margin-left: -5px; border-radius: 999px; background: var(--sc-accent); color: var(--surface-canvas); font: 700 0.8125rem / 1 var(--sc-font-display); }
      .place.here::before { content: ''; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--sc-success); box-shadow: 0 0 8px var(--sc-success); }
      .ref { flex: none; width: 8px; height: 8px; border-radius: 2px; border: 1px solid var(--sc-warning); transform: rotate(45deg); }
      .ref.done { background: var(--sc-warning); }
      /* ds-new: signs of the star chart: a small diamond for a station, a lit ring for a jump point. */
      .sign { position: absolute; top: 0; left: 0; width: 7px; height: 7px; margin: -4px 0 0 -4px; visibility: hidden; will-change: transform; }
      .sign::before { content: ''; position: absolute; inset: 0; border: 1px solid var(--sc-fg-1); background: color-mix(in srgb, var(--sc-accent) 45%, #000); transform: rotate(45deg); }
      .sign::after { content: ''; position: absolute; inset: -8px; }
      .sign.gate { width: 18px; height: 18px; margin: -9px 0 0 -9px; }
      .sign.way { cursor: pointer; }
      .sign.gate::before { border: 2px solid var(--sc-accent); border-radius: 50%; background: radial-gradient(circle, var(--sc-accent) 0 18%, transparent 60%); box-shadow: 0 0 10px var(--sc-accent), inset 0 0 6px var(--sc-accent); transform: none; }
      .label.site { gap: 2px; }
      .spot, .jump { color: var(--sc-fg-2); font: 500 0.8125rem / 1.2 var(--sc-font-display); letter-spacing: 0.04em; text-shadow: 0 0 6px #000, 0 1px 2px #000; }
      .jump { min-height: 24px; padding: 0 8px; border: 0; border-radius: 999px; background: none; color: var(--sc-accent); pointer-events: auto; cursor: pointer; }
      .jump:hover { text-decoration: underline; text-underline-offset: 3px; }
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
      @media (pointer: coarse) { .place, .jump { min-height: 44px; } .systems button { min-height: 44px; } .label { gap: 0; } .place { border-width: 0; background: none; padding: 0 8px; text-shadow: 0 0 6px #000, 0 1px 2px #000; } .place[aria-pressed='true'] { background: color-mix(in srgb, var(--sc-accent) 30%, var(--surface-canvas)); } }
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
  private readonly signEls = viewChildren<ElementRef<HTMLElement>>('sign');
  protected readonly names = computed(() => this.mode() === 'overview' || this.mode() === 'plan');
  protected readonly turnable = computed(() => this.mode() !== 'slots' && this.mode() !== 'limb');
  protected readonly labels = computed<BodyLabel[]>(() => {
    const sys = this.chart.system();
    const win = this.chart.window();
    const n = win && (win.w < 560 || win.h < 300) ? PER_BODY_NARROW : PER_BODY;
    const by = new Map<string, ChartPlace[]>();
    for (const p of this.places.places()) if (p.body && !p.site && p.system === sys.id) by.set(p.body.id, [...(by.get(p.body.id) ?? []), p]);
    return sys.bodies
      .filter((b) => !b.parent || by.has(b.id))
      .map((b) => {
        const all = by.get(b.id) ?? [];
        return { id: b.id, name: b.name, places: all.slice(0, n), more: Math.max(0, all.length - n) };
      });
  });
  /** Little room (a phone): jump points carry only the name of the system behind them. */
  protected readonly tight = computed(() => (this.chart.window()?.w ?? 0) < 560);
  protected readonly signs = computed<SignLabel[]>(() => {
    const sys = this.chart.system();
    const at = this.places.places().filter((p) => p.site?.system === sys.id);
    return sys.sites.map((x) => ({ id: x.id, name: x.name, gate: x.kind === 'gate', to: CHART_SYSTEMS.find((s) => s.id === x.to)?.id ?? null, places: at.filter((p) => p.site?.id === x.id).slice(0, PER_BODY) }));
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
      this.signs();
      this.tight();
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

  /** The sign under the pointer shows its name even where others stand in the way. */
  private pointed: string | null = null;
  protected point(id: string | null): void {
    this.pointed = id;
    this.chart.poke();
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
    const solid = [{ x: sun.x, y: sun.y, r: 16, key: '' }, ...s.discs.filter((d) => d.r > 14)].map((d) => ({ n: 1, key: d.key, x: d.x - win.x - d.r * 0.8, y: d.y - win.y - d.r * 0.8, w: d.r * 1.6, h: d.r * 1.6 }));
    // Stations and jump points: a sign each, gone while a planet stands before it.
    const near = s.lens.pose.around * (1 - s.lens.pose.slots);
    const signs = new Map((this.names() ? this.chart.system().sites : []).map((x) => {
      const p = s.lens.at(x.x, x.y, x.z);
      const hidden = p.depth < 0.5 || s.discs.some((d) => d.depth < p.depth && Math.hypot(d.x - p.x, d.y - p.y) < d.r);
      return [x.id, { key: x.id, x: p.x, y: p.y, r: x.kind === 'gate' ? 11 : 6, alpha: hidden ? 0 : near }] as const;
    }));
    for (const { nativeElement: el } of this.signEls()) {
      const at = signs.get(el.dataset['sign'] ?? '');
      el.style.visibility = at && at.alpha > 0.3 ? 'visible' : 'hidden';
      if (at) el.style.transform = `translate(${(at.x - win.x).toFixed(1)}px, ${(at.y - win.y).toFixed(1)}px)`;
    }
    for (const g of this.chart.system().sites) {
      const at = g.kind === 'gate' ? signs.get(g.id) : null;
      if (at?.alpha) solid.push({ n: 5, key: g.id, x: at.x - win.x - 11, y: at.y - win.y - 11, w: 22, h: 22 });
    }
    const list = this.labelEls().map((r) => r.nativeElement).map((el) => {
      const key = el.dataset['body'] ?? this.chart.focus()?.id ?? '';
      return { el, rank: Number(el.dataset['rank'] ?? 0), d: signs.get(key) ?? by.get(key) };
    });
    // Planets choose their place first, then jump points and the reader's stations, then the other stations.
    list.sort((a, b) => a.rank - b.rank || (a.d ? a.d.y + a.d.r : 0) - (b.d ? b.d.y + b.d.r : 0));
    for (const { el, rank, d } of list) {
      if (!d || d.alpha < 0.3) {
        el.style.visibility = 'hidden';
        continue;
      }
      if (el.dataset['mark'] !== undefined) {
        const place = this.chart.focusPlace();
        const spot = spotOf(place?.name ?? '');
        if (!('body' in d)) continue;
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
      // A planet's name may touch its own disc, a jump point's name never its small ring.
      const own = (o: { key: string; n: number }): boolean => o.key === d.key && o.n === 1;
      const cover = (i: number): number => solid.reduce((sum, o) => sum + (own(o) ? 0 : o.n * Math.max(0, Math.min(spots[i].x + box.w, o.x + o.w) - Math.max(spots[i].x, o.x)) * Math.max(0, Math.min(spots[i].y + box.h, o.y + o.h) - Math.max(spots[i].y, o.y))), 0);
      const side = order.find((i) => !solid.some((o) => !own(o) && hit(spots[i], o)) && !placed.some((o) => hit(spots[i], o))) ?? order.filter((i) => !placed.some((o) => hit(spots[i], o)) && !solid.some((o) => o.key === d.key && !own(o) && hit(spots[i], o))).sort((a, b) => cover(a) - cover(b))[0];
      const free = side !== undefined && !solid.some((o) => !own(o) && hit(spots[side], o));
      if (rank === 2 && this.pointed !== d.key && (this.tight() || !free)) {
        // A name nobody needs right now gives way; its sign stays and shows it under the pointer.
        el.style.visibility = 'hidden';
        continue;
      }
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
