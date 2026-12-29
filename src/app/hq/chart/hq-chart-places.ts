import type { EinsatzStep } from '../data/hq-einsatz.service';
import type { HqInventoryItemRow } from '../data/hq-db.types';
import type { RefineryTimer } from '../plan/hq-crew-orders.util';
import { isStale } from '../stock/hq-stock-model';
import { placeInfo, placeKey, placeSub } from '../stock/hq-stock-places';
import { type ChartBody, type ChartSite, chartBodyOf, chartSiteOf } from './hq-chart.scene';

export { placeKey } from '../stock/hq-stock-places';

/**
 * The join of the HQ star chart: a PLACE exists once and collects what lies there, what is to do there, what is being
 * refined there and whether the player stands there. Pure; every source keeps its own service.
 */

export type StockRow = Pick<HqInventoryItemRow, 'location' | 'name' | 'class_name' | 'qty' | 'unit'>;

/** One stop of the running Einsatz: the open steps done in one go at one place. */
export interface ChartStop {
  /** 1-based position on the route. */
  readonly n: number;
  /** Null for a step without a place. */
  readonly place: string | null;
  readonly steps: readonly EinsatzStep[];
}

export interface ChartPlace {
  readonly key: string;
  readonly name: string;
  /** Planet or system, whatever says more. */
  readonly sub: string | null;
  readonly system: string | null;
  /** Null = known by name only: listed, not drawn. */
  readonly body: ChartBody | null;
  /** The station or jump point it is, when it stands apart from every body; then the chart shows it there. */
  readonly site: ChartSite | null;
  /** The stored location id of the stock rows (the filter value of Storage); null without stock. */
  readonly location: string | null;
  /** Largest amounts first. */
  readonly items: readonly StockRow[];
  readonly takenAt: string | null;
  readonly stale: boolean;
  readonly stops: readonly ChartStop[];
  readonly refinery: readonly RefineryTimer[];
  readonly here: 'live' | 'last' | null;
}

export interface ChartHere {
  readonly name: string;
  readonly system: string | null;
  /** Names around the place, outermost first. */
  readonly path: readonly string[];
  readonly live: boolean;
}

export interface ChartSources {
  readonly items: readonly StockRow[];
  readonly snapshots: readonly { readonly location: string; readonly taken_at: string }[];
  /** Open steps of the running Einsatz in order. */
  readonly steps: readonly EinsatzStep[];
  readonly refinery: readonly { readonly timer: RefineryTimer; readonly station: string | null; readonly system: string | null }[];
  readonly here: ChartHere | null;
  readonly now: number;
}

const capital = (s: string | null): string | null => (s ? s[0].toUpperCase() + s.slice(1) : null);
const fold = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Consecutive open steps at one place are one stop. */
export function stopsOf(steps: readonly EinsatzStep[]): ChartStop[] {
  const out: { n: number; place: string | null; steps: EinsatzStep[] }[] = [];
  for (const s of steps) {
    const place = s.location?.trim() ? placeKey(s.location) : null;
    const last = out.at(-1);
    if (last && last.place === place) last.steps.push(s);
    else out.push({ n: out.length + 1, place, steps: [s] });
  }
  return out;
}

export function buildPlaces(src: ChartSources): { places: ChartPlace[]; stops: ChartStop[] } {
  type Draft = { -readonly [K in keyof ChartPlace]: ChartPlace[K] } & { items: StockRow[]; refinery: RefineryTimer[]; stops: ChartStop[] };
  const map = new Map<string, Draft>();
  const at = (location: string, system: string | null, path: readonly string[] = []): Draft => {
    const key = placeKey(location);
    const known = map.get(key);
    if (known) {
      known.site ??= chartSiteOf(system, ...path, location);
      if (!known.body) {
        // A better informed source (the game, a planned step) puts a place on the chart that its stock row could not.
        known.body = chartBodyOf(system, ...path, location);
        known.system = known.body?.system ?? known.site?.system ?? known.system ?? capital(system);
        known.sub ??= known.body?.name ?? known.system;
      }
      return known;
    }
    const info = placeInfo(location);
    const sys = capital(info.system ?? system);
    const body = chartBodyOf(sys, ...path, info.body, info.name) ?? chartBodyOf(sys, location);
    const site = chartSiteOf(sys, ...path, info.body, info.name) ?? chartSiteOf(sys, location);
    const sub = body && fold(body.name) !== fold(info.name) ? body.name : placeSub(info);
    const made: Draft = {
      key, name: info.name, sub: sub && fold(sub) !== fold(info.name) ? sub : sys, system: body?.system ?? site?.system ?? sys, body, site, location: null,
      items: [], takenAt: null, stale: false, stops: [], refinery: [], here: null,
    };
    map.set(key, made);
    return made;
  };

  for (const row of src.items) {
    if (!row.location.trim()) continue;
    const p = at(row.location, null);
    p.location ??= row.location;
    p.items.push(row);
  }
  for (const s of src.snapshots) {
    const p = map.get(placeKey(s.location));
    // The oldest count speaks for the place: that is the one to renew.
    if (p && (!p.takenAt || s.taken_at < p.takenAt)) {
      p.takenAt = s.taken_at;
      p.stale = isStale(s.taken_at, src.now);
    }
  }
  const stops = stopsOf(src.steps);
  for (const stop of stops) {
    const first = stop.steps[0];
    if (stop.place && first.location) at(first.location, first.system).stops.push(stop);
  }
  for (const r of src.refinery) if (r.station) at(r.station, r.system).refinery.push(r.timer);
  if (src.here) at(src.here.name, src.here.system, src.here.path).here = src.here.live ? 'live' : 'last';

  const places = [...map.values()];
  for (const p of places) p.items.sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
  return { places: places.sort((a, b) => weight(b) - weight(a) || a.name.localeCompare(b.name)), stops };
}

/** What matters first: where you are, then the next stops, then finished refining, then the fullest place. */
export function weight(p: ChartPlace): number {
  return (p.here ? 1e6 : 0) + (p.stops.length ? 5e5 - p.stops[0].n * 1e3 : 0) + (p.refinery.some((r) => r.ready) ? 2e5 : p.refinery.length ? 1e5 : 0) + p.items.length;
}
