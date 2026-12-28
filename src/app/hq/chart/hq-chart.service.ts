import { Injectable, computed, inject, signal } from '@angular/core';
import { type ChartBody, type ChartDisc, type ChartLens, type ChartMode, type ChartSite, type ChartSlot, type ChartSpot, type ChartWindow, systemById } from './hq-chart.scene';
import { HqPlacesService } from './hq-places.service';

interface Placed {
  readonly body: ChartBody | null;
  readonly site: ChartSite | null;
}
/** The chart can show it: on a body, or as a station or jump point of its own. */
const onChart = (p: Placed | null | undefined): boolean => !!(p?.body || p?.site);
/** Where the route touches a place. */
const spot = (p: Placed | null | undefined): ChartSpot | null => p?.site ?? p?.body ?? null;

/** What the stage tells the window for every picture it draws. */
export interface ChartShot {
  readonly lens: ChartLens;
  readonly discs: readonly ChartDisc[];
  /** The camera still flies. */
  readonly moving: boolean;
}

/**
 * Between the one canvas behind the HQ and the page in front of it: the page says which view it needs, where its opening
 * is and what it is about; the stage flies there and reports every picture back, outside of change detection.
 */
@Injectable({ providedIn: 'root' })
export class HqChartService {
  private readonly places = inject(HqPlacesService);

  readonly mode = signal<ChartMode>('overview');
  private readonly pickedSystem = signal<string | null>(null);
  /** The system on screen: the picked one, else the one of the place that matters. */
  readonly system = computed(() => {
    const known = this.places.places();
    const lead = this.places.selected() ?? known.find(onChart);
    return systemById(this.pickedSystem() ?? lead?.system);
  });
  /** Systems with something of the reader's in them, and the one a jump point led to, for the switch. */
  readonly systems = computed(() => [...new Set([...this.places.places().filter(onChart).map((p) => p.system as string), ...[this.pickedSystem()].filter((s) => s !== null)])]);
  /** The body the page is about. */
  readonly focus = computed<ChartBody | null>(() => {
    const list = [this.places.selected(), this.places.current(), ...this.places.places()];
    // At a jump point no planet is the subject: the close view shows the whole system.
    if (this.mode() === 'close' && !this.places.selected() && this.places.current()?.site?.kind === 'gate') return null;
    const own = list.find((p) => p?.body && p.system === this.system().id)?.body;
    // The horizon of Statistics needs a planet even before anything is known: the largest one.
    return own ?? (this.mode() === 'limb' ? [...this.system().bodies].sort((x, y) => y.size - x.size)[0] : null);
  });
  /** The place on that body which shows its marker. */
  readonly focusPlace = computed(() => {
    const list = [this.places.selected(), this.places.current(), ...this.places.places()];
    return list.find((p) => p?.body && p.body.id === this.focus()?.id) ?? null;
  });
  readonly route = computed<readonly (readonly [ChartSpot, ChartSpot])[]>(() => {
    const map = this.places.byKey();
    const bodies = [spot(this.places.current()), ...this.places.stops().map((s) => (s.place ? spot(map.get(s.place)) : null))].filter((b): b is ChartSpot => !!b);
    const legs: [ChartSpot, ChartSpot][] = [];
    for (let i = 1; i < bodies.length; i++) {
      const [a, b] = [bodies[i - 1], bodies[i]];
      if (a.id !== b.id && a.system === this.system().id && b.system === a.system) legs.push([a, b]);
    }
    return legs;
  });

  /** The page's opening, canvas px; null while no page shows the chart. */
  readonly window = signal<ChartWindow | null>(null);
  readonly slots = signal<readonly ChartSlot[]>([]);
  /** Height the canvas needs, px from the top of the page (phones scroll it away with the page). */
  readonly depth = signal(0);
  /** False without WebGL: the window paints its planets with CSS. */
  readonly drawn = signal(true);

  /** Still pictures only (reduced motion, processor-drawn WebGL): set by the stage. */
  still = false;
  /** Turn by the reader's hand, radians; the stage lets it glide back. */
  readonly drag = { yaw: 0, pitch: 0, held: false };
  /** The stage's own wake-up call. */
  poke: () => void = () => undefined;
  private shot: ChartShot | null = null;
  private readonly watchers = new Set<(s: ChartShot) => void>();

  private owner: object | null = null;

  /** A page's opening; the one that spoke last counts (pages overlap for a moment while they change). */
  enter(owner: object, win: ChartWindow): void {
    this.owner = owner;
    const old = this.window();
    if (!old || old.x !== win.x || old.y !== win.y || old.w !== win.w || old.h !== win.h) this.window.set(win);
  }

  leave(owner: object): void {
    if (this.owner !== owner) return;
    this.owner = null;
    this.window.set(null);
  }

  pickSystem(id: string): void {
    this.places.select(null);
    this.pickedSystem.set(id);
  }

  /** Selecting a place also turns to its system. */
  show(key: string | null): void {
    this.places.select(key);
    const p = this.places.selected();
    if (p && onChart(p)) this.pickedSystem.set(p.system);
  }

  watch(fn: (s: ChartShot) => void): () => void {
    this.watchers.add(fn);
    if (this.shot) fn(this.shot);
    this.poke();
    return () => this.watchers.delete(fn);
  }

  report(s: ChartShot): void {
    this.shot = s;
    for (const fn of this.watchers) fn(s);
  }
}
