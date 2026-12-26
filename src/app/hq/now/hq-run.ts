import { Injectable, computed, inject, signal } from '@angular/core';
import { type Einsatz, type EinsatzStep, HqEinsatzService } from '../data/hq-einsatz.service';
import { HqSuppliesService } from '../hq-supplies.service';
import { NachschubFocusService } from '../nachschub/nachschub-focus.service';
import { NachschubService } from '../nachschub/nachschub.service';
import { gatherStopIndex } from '../nachschub/nachschub-target.util';
import { routeFilterKey } from '../plan/route/route-filter.store';
import type { RouteSharedStop } from '../plan/route/route-graphic.component';
import type { RouteGraphStep } from '../plan/route/route-layout';
import { currentEinsatz } from './hq-now-path';

/** Steps shown after the next one. */
const UPCOMING = 4;

/**
 * What the player is doing right now: the Nachschub in focus, the Einsatz of it that runs, its steps, and the two ways
 * to change them (done, undone). One place for it, because both HQ views run the same steps: Jetzt of the classic view
 * provides its own, the star chart shares the root one between its pages.
 */
@Injectable({ providedIn: 'root' })
export class HqRun {
  private readonly focus = inject(NachschubFocusService);
  private readonly ns = inject(NachschubService);
  private readonly einsatzSvc = inject(HqEinsatzService);
  private readonly supplies = inject(HqSuppliesService);

  private readonly pickedEinsatz = signal<string | null>(null);

  readonly selectedId = computed(() => this.focus.selected()?.id ?? null);
  /** The Nachschub Jetzt serves (the one in focus in Planen). */
  readonly nachschub = computed(() => this.focus.current());
  /** The focused Nachschub finished and sits in the archive: Jetzt keeps its route and says so (it does not jump to another one). */
  readonly archivedFocus = computed(() => this.nachschub()?.status === 'archived');
  /** Its Einsatz bundle; without a Nachschub bundle the current loose Einsatz (planned the older way) still runs here. */
  readonly bundle = computed<Einsatz[]>(() => {
    const n = this.nachschub();
    const own = n ? this.einsatzSvc.ofPackage(n.id) : [];
    if (own.length) return own;
    const loose = currentEinsatz(this.einsatzSvc.upcoming().filter((e) => !e.packageId));
    return loose ? [loose] : [];
  });
  readonly activeEinsatz = computed<Einsatz | null>(() => {
    const list = this.bundle();
    return list.find((e) => e.id === this.pickedEinsatz()) ?? list.find((e) => e.steps.some((s) => s.state === 'todo')) ?? list[list.length - 1] ?? null;
  });
  readonly activeIndex = computed(() => this.bundle().findIndex((e) => e.id === this.activeEinsatz()?.id));
  readonly steps = computed<readonly EinsatzStep[]>(() => [...(this.activeEinsatz()?.steps ?? [])].sort((a, b) => a.ord - b.ord));
  readonly total = computed(() => this.steps().length);
  readonly doneCount = computed(() => this.steps().filter((s) => s.state === 'done').length);
  readonly shownStep = computed(() => Math.min(this.doneCount() + 1, this.total()));
  readonly nextStep = computed(() => this.steps().find((s) => s.state === 'todo') ?? null);
  readonly upcoming = computed(() => {
    const next = this.nextStep();
    return this.steps().filter((s) => s.state === 'todo' && s.ord !== next?.ord).slice(0, UPCOMING);
  });
  /** The step finished last, so one tap takes it back (by hand or by the SCC-App). */
  readonly lastDone = computed(() =>
    this.steps()
      .filter((s) => s.state === 'done' && s.doneAt)
      .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''))[0] ?? null,
  );
  readonly graphSteps = computed<RouteGraphStep[]>(() =>
    this.steps().map((s) => ({ ord: s.ord, kind: s.kind, label: s.label, location: s.location, system: s.system, state: s.state })),
  );
  readonly filterKey = computed(() => routeFilterKey(this.nachschub()?.id ?? null, this.activeEinsatz()?.id ?? null));
  readonly switchable = computed(() =>
    this.ns.active().map((n) => {
      const p = this.ns.evaluation(n.id)?.progress ?? { done: 0, total: 0 };
      return { id: n.id, name: n.name, done: p.done, total: p.total };
    }),
  );
  /** Places of this route that another active Nachschub also needs (a quiet clickable hint on the route). */
  readonly sharedStops = computed<RouteSharedStop[]>(() => {
    const mine = this.nachschub();
    const here = new Set(this.steps().filter((s) => s.state === 'todo' && s.location).map((s) => (s.location as string).toLowerCase()));
    if (!mine || !here.size) return [];
    const out: RouteSharedStop[] = [];
    for (const n of this.ns.active()) {
      if (n.id === mine.id) continue;
      for (const e of this.einsatzSvc.ofPackage(n.id)) {
        for (const s of e.steps) {
          const loc = (s.location ?? '').toLowerCase();
          if (s.state === 'todo' && loc && here.has(loc) && !out.some((o) => o.location.toLowerCase() === loc)) {
            out.push({ location: s.location as string, nachschubId: n.id, name: n.name });
          }
        }
      }
    }
    return out;
  });

  otherNachschubAt(location: string | null): string | null {
    if (!location) return null;
    return this.sharedStops().find((s) => s.location.toLowerCase() === location.toLowerCase())?.name ?? null;
  }

  choose(id: string): void {
    this.focus.select(id);
    this.pickedEinsatz.set(null);
  }

  pickEinsatz(id: string): void {
    this.pickedEinsatz.set(id);
  }

  /** "Schritt erledigt": ticks the step (the SCC-App ticks the same steps by itself, both land in the same state). */
  finish(ord: number): void {
    const e = this.activeEinsatz();
    if (!e) return;
    this.syncGather(e, ord, true);
    this.einsatzSvc.toggleStep(e.id, ord);
  }

  undoLast(ord: number): void {
    const e = this.activeEinsatz();
    if (!e) return;
    this.syncGather(e, ord, false);
    this.einsatzSvc.unmarkStep(e.id, ord);
  }

  /** A pickup step of a gather line ticks (or un-ticks) that stop on the line, so Planen shows the same progress. */
  private syncGather(e: Einsatz, ord: number, done: boolean): void {
    const st = e.steps.find((x) => x.ord === ord);
    if (!st?.supplyId || st.kind !== 'pickup' || (st.state === 'done') === done) return;
    const line = this.supplies.items().find((i) => i.id === st.supplyId);
    const idx = line?.gather ? gatherStopIndex(line.gather, st.location, done) : null;
    if (line && idx !== null) this.supplies.tickGatherStop(line.id, idx, done);
  }
}
