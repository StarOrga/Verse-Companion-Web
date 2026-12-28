import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../../auth/auth.service';
import type { EinsatzStep } from '../data/hq-einsatz.service';
import { HqInventoryService } from '../data/hq-inventory.service';
import { refineryById } from '../mining/data/work-order-reference';
import { WorkOrdersService } from '../mining/data/work-orders.service';
import { HqAppConnectionService } from '../now/hq-app-connection.service';
import { readGame } from '../now/hq-live-game.util';
import { HqLiveService } from '../now/hq-live.service';
import { readLocation } from '../now/hq-live.util';
import { HqRun } from '../now/hq-run';
import { NachschubService } from '../nachschub/nachschub.service';
import { BLUEPRINT_PLACE } from '../nachschub/sammlung.model';
import { refineryTimers } from '../plan/hq-crew-orders.util';
import { type ChartHere, buildPlaces } from './hq-chart-places';

/**
 * The places of the HQ star chart, joined once for all five pages, and the one that is selected. A selection survives
 * the way from page to page: pick New Babbage on Start and Storage, Now and Plan open on it.
 */
@Injectable({ providedIn: 'root' })
export class HqPlacesService {
  private readonly auth = inject(AuthService);
  private readonly inv = inject(HqInventoryService);
  private readonly orders = inject(WorkOrdersService);
  private readonly nachschub = inject(NachschubService);
  private readonly live = inject(HqLiveService);
  private readonly conn = inject(HqAppConnectionService);
  private readonly run = inject(HqRun);

  /** Minutes matter here (stale counts, refining): the chart's page moves it. */
  readonly clock = signal(Date.now());
  readonly game = computed(() => {
    const g = readGame(this.live.state(), this.live.events(), this.clock());
    return g?.live ? g.game : null;
  });
  /** When the game last spoke: remaining times count from there, not from the page's clock. */
  readonly heardAt = computed(() => Date.parse(this.live.stateUpdatedAt() ?? '') || this.clock());
  private readonly here = computed<ChartHere | null>(() => {
    const path = this.game()?.place ?? [];
    const at = readLocation(this.live.state());
    if (path.length) return { name: path[path.length - 1], system: at?.system ?? null, path: path.slice(0, -1), live: true };
    return at ? { name: at.name, system: at.system, path: [], live: this.conn.gameLive() } : null;
  });
  /** Plan looks at an Einsatz of its own choice: its steps instead of the running one's. */
  readonly shown = signal<readonly EinsatzStep[] | null>(null);
  private readonly built = computed(() =>
    buildPlaces({
      items: this.inv.items().filter((i) => i.location !== BLUEPRINT_PLACE),
      snapshots: this.inv.snapshots(),
      steps: this.shown() ?? (this.run.archivedFocus() ? [] : this.run.steps().filter((s) => s.state === 'todo')),
      refinery: refineryTimers(this.orders.orders(), this.clock()).map((timer) => {
        const r = refineryById(timer.order.refineryId);
        return { timer, station: r?.name ?? null, system: r?.system ?? null };
      }),
      here: this.here(),
      now: this.clock(),
    }),
  );
  /** Every place that holds, needs or refines something, or where the player is; what matters first. */
  readonly places = computed(() => this.built().places);
  /** Open steps of the running Einsatz, joined per place. */
  readonly stops = computed(() => this.built().stops);
  readonly byKey = computed(() => new Map(this.places().map((p) => [p.key, p] as const)));
  readonly current = computed(() => this.places().find((p) => p.here) ?? null);

  private readonly picked = signal<string | null>(null);
  readonly selected = computed(() => this.byKey().get(this.picked() ?? '') ?? null);

  select(key: string | null): void {
    this.picked.set(key && key === this.picked() ? null : key);
  }

  /** Starts what the chart reads; each service loads once. */
  load(): void {
    this.clock.set(Date.now());
    if (!this.auth.user()) return;
    if (!this.inv.loaded()) void this.inv.load();
    void this.nachschub.ensureLoaded();
    if (this.orders.state() === 'idle') void this.orders.load();
  }
}
