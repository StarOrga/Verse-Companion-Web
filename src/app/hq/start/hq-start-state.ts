import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { loadPerAccount } from '../../auth/account-change';
import { AuthService } from '../../auth/auth.service';
import { DesktopCapabilityService } from '../../core/desktop-capability.service';
import { SccAppLauncherService } from '../../desktop/scc-app-launcher.service';
import { HangarService } from '../../hangar/hangar.service';
import { HqInventoryService } from '../data/hq-inventory.service';
import { isEventNachschub } from '../events/event-nachschub';
import { HqOwnershipService } from '../hq-ownership.service';
import { NachschubFocusService } from '../nachschub/nachschub-focus.service';
import type { Nachschub } from '../nachschub/nachschub.model';
import { NachschubService } from '../nachschub/nachschub.service';
import { BLUEPRINT_PLACE } from '../nachschub/sammlung.model';
import { HqEinsatzService, type EinsatzStep } from '../data/hq-einsatz.service';
import { WorkOrdersService } from '../mining/data/work-orders.service';
import { readGame } from '../now/hq-live-game.util';
import { refineryTimers } from '../plan/hq-crew-orders.util';
import { worldOf } from '../world/hq-world.model';
import { HqAppConnectionService } from '../now/hq-app-connection.service';
import { hqAppAction } from '../now/hq-app-status.util';
import { HqLiveService } from '../now/hq-live.service';
import { formatLocationName, presenceAt, readContracts, readLocation, readShip } from '../now/hq-live.util';
import { buildOverview, isStale } from '../stock/hq-stock-model';
import { placeInfo, placeSub } from '../stock/hq-stock-places';
import { HqNextStep, hqNextStep, hqRecountAction } from './hq-next-step';

const DAY_MS = 86_400_000;
/** Bars of the "where it lies" list, steps of the Plan column, ships of the fleet strip. */
const TOP_PLACES = 4;
const NEXT_STEPS = 3;
const FLEET = 5;
const TICK_MS = 30_000;
/** Below this width the desktop app is nothing to start from here (same limit as `sc-hq-app-launch`). */
const NARROW_QUERY = '(max-width: 749px)';

/** One place of the Storage column's distribution. */
export interface HqStartPlace {
  readonly location: string;
  readonly sub: string | null;
  readonly count: number;
  /** Share of the largest place, 0..1 (the bar). */
  readonly share: number;
}

/** What the planet of the hero shows: the body, the place on it and the names around it. */
export interface HqStartWhere {
  readonly world: string;
  readonly place: string;
  readonly sub: string | null;
}

/** The Operation the Plan column shows. */
export interface HqStartOperation {
  readonly id: string;
  readonly name: string;
  /** Positions done / all (the Operation's own progress, as its panel on Planen counts it). */
  readonly done: number;
  readonly total: number;
  readonly einsaetze: number;
  readonly einsaetzeDone: number;
  /** Einsätze can be proposed: it has positions, none is planned yet, and it is no event Operation. */
  readonly proposable: boolean;
}

/**
 * Everything the Start page's blocks read (Next-step card, Storage and Plan columns), derived once from the services
 * the HQ pages themselves use, so a figure on Start is the figure of its page. Provided by `HqStartComponent`: it
 * lives as long as the Start page and starts the loads the page needs.
 */
@Injectable()
export class HqStartState {
  private readonly auth = inject(AuthService);
  readonly hangar = inject(HangarService);
  readonly inv = inject(HqInventoryService);
  readonly ns = inject(NachschubService);
  private readonly focus = inject(NachschubFocusService);
  private readonly ownership = inject(HqOwnershipService);
  private readonly einsaetze = inject(HqEinsatzService);
  private readonly orders = inject(WorkOrdersService);
  private readonly live = inject(HqLiveService);
  private readonly conn = inject(HqAppConnectionService);
  private readonly launcher = inject(SccAppLauncherService);
  private readonly canInstall = inject(DesktopCapabilityService).canInstall;

  /** Re-evaluates ages ("22 days old", "last seen …") while the page stays open. */
  readonly clock = signal(Date.now());
  private readonly hangarLoaded = signal(false);
  private readonly narrow = signal(typeof matchMedia === 'function' && matchMedia(NARROW_QUERY).matches);
  readonly signedIn = computed(() => !!this.auth.user());

  // ── Storage ────────────────────────────────────────────────────────────────────────────────────────────────
  readonly ships = computed(() => this.hangar.ships().filter((s) => s.status === 'owned').length);
  readonly sets = computed(() => this.ownership.configs().length + this.hangar.roleLoadouts().length);
  readonly items = computed(() => this.inv.items().length);
  /** The blueprint list is stored like a place but is none: it never counts as "where most of it lies". */
  private readonly placed = computed(() => this.inv.items().filter((i) => i.location !== BLUEPRINT_PLACE));
  private readonly overview = computed(() =>
    buildOverview(this.placed(), this.inv.snapshots().filter((s) => s.location !== BLUEPRINT_PLACE).map((s) => ({ location: s.location, takenAt: s.taken_at })), TOP_PLACES, this.clock()),
  );
  /** Where the stock lies: the largest places with their number of entries. */
  readonly places = computed<HqStartPlace[]>(() => {
    const top = this.overview().top;
    return top.map((t) => ({ location: t.location, sub: placeSub(placeInfo(t.location)), count: t.count, share: t.count / top[0].count }));
  });
  /** The place that holds the most entries. */
  readonly topPlace = computed(() => this.places()[0] ?? null);
  /** The first ships of the hangar, the pinned ones ahead. */
  readonly fleet = computed(() =>
    this.hangar
      .ships()
      .filter((s) => s.status === 'owned')
      .sort((a, b) => (a.pinnedRank ?? 99) - (b.pinnedRank ?? 99))
      .slice(0, FLEET)
      .map((s) => ({ id: s.id, className: s.shipClassName })),
  );
  /** Entries without a place. */
  readonly unplaced = computed(() => this.overview().free);
  /** Age in whole days of the oldest stale count; 0 = none is stale. */
  readonly staleDays = computed(() => {
    const now = this.clock();
    // Only a place that holds something can be recounted: not the blueprint list, not a place emptied since.
    const stocked = new Set(this.placed().map((i) => i.location));
    const oldest = this.inv
      .snapshots()
      .filter((s) => stocked.has(s.location) && isStale(s.taken_at, now))
      .reduce<number | null>((min, s) => {
        const t = Date.parse(s.taken_at);
        return min === null || t < min ? t : min;
      }, null);
    return oldest === null ? 0 : Math.floor((now - oldest) / DAY_MS);
  });
  readonly stock = computed<'loading' | 'error' | 'ready'>(() => {
    if (this.items() > 0 || !this.signedIn()) return 'ready';
    // Ships alone do not make a stock read that failed or still runs a count of zero entries.
    if (!this.inv.loaded()) return this.inv.error() ? 'error' : 'loading';
    if (this.ships() > 0) return 'ready';
    if (this.hangar.error()) return 'error';
    return this.hangarLoaded() ? 'ready' : 'loading';
  });
  readonly stockError = computed(() => this.hangar.error() ?? this.inv.error());
  readonly storageEmpty = computed(() => this.stock() === 'ready' && this.ships() === 0 && this.items() === 0);

  // ── Plan ───────────────────────────────────────────────────────────────────────────────────────────────────
  readonly plan = computed<'loading' | 'error' | 'ready'>(() => {
    if (this.ns.loaded() || !this.signedIn()) return 'ready';
    return this.ns.error() ? 'error' : 'loading';
  });
  /** Active Operations (the count beside "Plan"). */
  readonly operations = computed(() => this.ns.active().length);
  private operationOf(n: Nachschub): HqStartOperation {
    const progress = this.ns.evaluation(n.id)?.progress ?? { done: 0, total: this.ns.linesOf(n.id).length };
    const e = this.ns.einsatzProgress(n.id);
    return {
      id: n.id,
      name: n.name,
      done: progress.done,
      total: progress.total,
      einsaetze: e.total,
      einsaetzeDone: e.done,
      proposable: e.total === 0 && progress.total > 0 && !isEventNachschub(n),
    };
  }
  /** The Operation in focus (the one Planen shows), else the first active one. */
  readonly operation = computed<HqStartOperation | null>(() => {
    const n = this.focus.selected() ?? this.ns.active()[0] ?? null;
    return n ? this.operationOf(n) : null;
  });
  /** The open steps of the shown Operation in the order its Einsätze run them. */
  readonly steps = computed<EinsatzStep[]>(() => {
    const op = this.operation();
    if (!op) return [];
    return this.einsaetze
      .ofPackage(op.id)
      .flatMap((e) => [...e.steps].sort((a, b) => a.ord - b.ord))
      .filter((s) => s.state === 'todo')
      .slice(0, NEXT_STEPS);
  });
  /** The other active Operations, by name and progress. */
  readonly others = computed<HqStartOperation[]>(() => {
    const shown = this.operation()?.id;
    return this.ns.active().filter((n) => n.id !== shown).map((n) => this.operationOf(n));
  });
  /** Refinery jobs of the crew orders, the first one ready on top. */
  readonly refinery = computed(() => refineryTimers(this.orders.orders(), this.clock()));
  /** The first active Operation that still needs its Einsätze. */
  private readonly operationWithoutEinsaetze = computed(() => {
    const shown = this.operation();
    if (shown?.proposable) return shown;
    return this.ns.active().map((n) => this.operationOf(n)).find((o) => o.proposable) ?? null;
  });

  // ── Now / app ──────────────────────────────────────────────────────────────────────────────────────────────
  readonly gameLive = this.conn.gameLive;
  readonly appStatus = this.conn.status;
  /** The live data has answered: before that no app state is claimed. */
  readonly appSettled = this.conn.settled;
  readonly lastSignAt = this.conn.lastSignAt;
  /** Time of the life sign the live state stands on ("as of …"). */
  readonly liveAt = computed(() => presenceAt(this.live.state()) ?? this.live.stateUpdatedAt());
  /** Released game values of the running session (gauges, quantum, mission, money); null without them. */
  readonly game = computed(() => {
    const g = readGame(this.live.state(), this.live.events(), this.clock());
    return g?.live ? g.game : null;
  });
  /** The place the planet shows: where the game says the player is, else where they were last. Null = nothing known. */
  readonly where = computed<HqStartWhere | null>(() => {
    const path = this.game()?.place ?? [];
    if (path.length) return { world: worldOf(...path), place: path[path.length - 1], sub: path.slice(0, -1).reverse().join(' · ') || null };
    const at = readLocation(this.live.state());
    if (!at) return null;
    const info = placeInfo(at.name);
    const sub = [info.body, info.system ?? at.system].filter((x, i, l): x is string => !!x && l.indexOf(x) === i).join(' · ');
    return { world: worldOf(info.system, info.body, info.name), place: formatLocationName(at.name), sub: sub || null };
  });
  /** What the stale step offers: start / download the app, or the manual recount in Storage. */
  readonly recount = computed(() => hqRecountAction(hqAppAction(this.appStatus()), this.canInstall(), this.narrow()));

  readonly next = computed<HqNextStep>(() => {
    const at = readLocation(this.live.state());
    const op = this.operationWithoutEinsaetze();
    return hqNextStep({
      live: this.gameLive(),
      place: at ? formatLocationName(at.name) : null,
      system: at?.system ?? null,
      ship: readShip(this.live.state()),
      contracts: readContracts(this.live.state()).map((c) => c.name),
      // The inventory counts too: ships alone would claim "all set" a moment before a stale count arrives.
      settled: this.stock() !== 'loading' && this.plan() !== 'loading' && (this.inv.loaded() || !!this.inv.error() || !this.signedIn()),
      failed: this.stock() === 'error' || this.plan() === 'error',
      storageEmpty: this.storageEmpty(),
      staleDays: this.stock() === 'ready' ? this.staleDays() : 0,
      unplaced: this.stock() === 'ready' ? this.unplaced() : 0,
      operationWithoutEinsaetze: op ? { id: op.id, name: op.name } : null,
    });
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    const ticker = setInterval(() => this.clock.set(Date.now()), TICK_MS);
    destroyRef.onDestroy(() => clearInterval(ticker));
    if (typeof matchMedia === 'function') {
      const mq = matchMedia(NARROW_QUERY);
      const on = () => this.narrow.set(mq.matches);
      mq.addEventListener('change', on);
      destroyRef.onDestroy(() => mq.removeEventListener('change', on));
    }
    loadPerAccount(() => {
      this.hangarLoaded.set(false);
      void this.loadStock();
      void this.ns.ensureLoaded();
      if (this.orders.state() === 'idle') void this.orders.load();
    });
    // The running game seen here means the app is on this machine's account: the action may say "start" from now
    // on, also once the game is closed again.
    effect(() => {
      if (this.gameLive()) untracked(() => this.launcher.rememberLaunch());
    });
  }

  async loadStock(): Promise<void> {
    if (!this.inv.loaded()) void this.inv.load();
    if (this.hangar.ships().length === 0 && this.hangar.roleLoadouts().length === 0) await this.hangar.loadAll();
    this.hangarLoaded.set(true);
  }
}
