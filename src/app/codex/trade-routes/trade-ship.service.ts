import { Injectable, inject } from '@angular/core';
import { logWarn } from '../../core/log';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { BoxSize, sizesThatFit } from '../cargo/cargo-boxes';
import { CodexService } from '../codex.service';
import { LoadoutEntry, LocalizedText } from '../codex.types';
import { stockLoadoutClassNames } from '../stock-loadout';
import { QuantumDrive } from './travel.util';

/** A ship of the current build that carries cargo. */
export interface CargoShip {
  readonly className: string;
  readonly name: string;
  readonly scu: number;
}

/** What a route needs to know about one ship, beyond its cargo space. */
export interface ShipFit {
  /** The quantum drive it comes with; null = the build names none (a ground vehicle). */
  readonly driveClass: string | null;
  /** Quantum tank in SCU; null = unknown. */
  readonly quantumFuel: number | null;
  /** Box sizes its cargo grids take; null while the build does not place every grid, so nothing is ruled out. */
  readonly boxSizes: readonly BoxSize[] | null;
  /** The cargo view of its page has something to show. */
  readonly hasGrids: boolean;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** One component row → the drive, or null when a figure the time needs is missing. */
export function readDrive(r: Record<string, unknown>): QuantumDrive | null {
  const q = (r['q'] ?? null) as Record<string, unknown> | null;
  const speed = num(q?.['params.driveSpeed']);
  const one = num(q?.['params.stageOneAccelRate']);
  const two = num(q?.['params.stageTwoAccelRate']);
  const name = typeof r['name_localized'] === 'string' ? r['name_localized'] : null;
  if (!name || typeof r['class_name'] !== 'string' || !speed || !one || !two) return null;
  return {
    className: r['class_name'],
    name,
    size: num(r['size']) ?? 0,
    speed,
    spoolSec: num(q?.['params.spoolUpTime']) ?? 0,
    cooldownSec: num(q?.['params.cooldownTime']) ?? 0,
    stageOneAccel: one,
    stageTwoAccel: two,
    engageSpeed: num(q?.['params.engageSpeed']) ?? 0,
    fuelPerGm: num(q?.['quantumFuelRequirement']),
  };
}

/** One ship row → its fit. */
export function readShipFit(r: Record<string, unknown>, drives: ReadonlySet<string>): ShipFit {
  const grids = (Array.isArray(r['grids']) ? r['grids'] : []).filter((g): g is { dims: number[] } => Array.isArray((g as { dims?: unknown })?.dims));
  const scu = num(r['cargo_scu']);
  const located = num(r['located']) ?? 0;
  const classes = stockLoadoutClassNames(Array.isArray(r['loadout']) ? (r['loadout'] as LoadoutEntry[]) : []);
  return {
    driveClass: classes.find((c) => drives.has(c)) ?? null,
    quantumFuel: num(r['quantum_fuel']),
    boxSizes: grids.length && scu !== null && located >= Math.round(scu) ? sizesThatFit(grids) : null,
    hasGrids: grids.length > 0,
  };
}

/**
 * The ships and quantum drives of the current Codex build for the trade route finder (public read). Every answer is
 * kept for the build; a failed read is logged, answers empty and is asked again next time: a route without them has
 * no travel time, nothing else breaks.
 */
@Injectable({ providedIn: 'root' })
export class TradeShipService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly codex = inject(CodexService);
  private readonly memo = new Map<string, Promise<unknown>>();

  /** Every ship with a cargo space, largest first. */
  cargoShips(): Promise<readonly CargoShip[]> {
    return this.once('ships', [], async (build) => {
      const { data, error } = await this.sb.client
        .from('codex_ships')
        .select('class_name, name_localized, name:payload->name, cargo_scu:payload->cargoScu')
        .eq('build_id', build)
        .gt('payload->cargoScu', 0);
      if (error) throw error;
      const byName = new Map<string, CargoShip>();
      for (const r of (data ?? []) as unknown as Record<string, unknown>[]) {
        const scu = Math.floor(num(r['cargo_scu']) ?? 0);
        const name = (r['name_localized'] as string | null) ?? (r['name'] as LocalizedText | null)?.en ?? null;
        // Mission and paint variants repeat the name of their hull: one entry each is enough to fly with.
        if (!name || scu < 1 || (byName.get(name)?.className.length ?? Infinity) <= String(r['class_name']).length) continue;
        byName.set(name, { className: String(r['class_name']), name, scu });
      }
      return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
    });
  }

  /** Every quantum drive a player can fit, by size, fastest first. */
  drives(): Promise<readonly QuantumDrive[]> {
    return this.once('drives', [], async (build) => {
      const { data, error } = await this.sb.client
        .from('codex_components')
        .select('class_name, name_localized, size, q:payload->stats->SCItemQuantumDriveParams')
        .eq('build_id', build)
        .eq('attach_type', 'QuantumDrive');
      if (error) throw error;
      return ((data ?? []) as unknown as Record<string, unknown>[])
        .flatMap((r) => readDrive(r) ?? [])
        .sort((a, b) => a.size - b.size || b.speed - a.speed || a.name.localeCompare(b.name));
    });
  }

  /** What one ship brings along; null when the build does not know it. */
  fit(className: string): Promise<ShipFit | null> {
    return this.once(`fit:${className}`, null, async (build) => {
      const [drives, { data, error }] = await Promise.all([
        this.drives(),
        this.sb.client
          .from('codex_ships')
          .select('class_name, cargo_scu:payload->cargoScu, quantum_fuel:payload->fuel->quantum, located:payload->interior->cargoScuLocated, grids:payload->interior->cargoGrids, loadout:payload->defaultLoadout')
          .eq('build_id', build)
          .eq('class_name', className)
          .maybeSingle(),
      ]);
      if (error) throw error;
      return data ? readShipFit(data as unknown as Record<string, unknown>, new Set(drives.map((d) => d.className))) : null;
    });
  }

  private once<T>(key: string, empty: T, read: (buildId: string) => Promise<T>): Promise<T> {
    const hit = this.memo.get(key) as Promise<T> | undefined;
    if (hit) return hit;
    const run = (async () => {
      const build = await this.codex.loadCurrentBuild();
      if (!build) throw new Error('no codex build');
      return read(build.id);
    })().catch((err: unknown) => {
      this.memo.delete(key);
      logWarn('codex', `trade routes: ${key.split(':')[0]} could not be read`, err);
      return empty;
    });
    this.memo.set(key, run);
    return run;
  }
}
