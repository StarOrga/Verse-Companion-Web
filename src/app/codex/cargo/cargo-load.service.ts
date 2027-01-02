import { Injectable, computed, signal } from '@angular/core';
import { isBoxSize } from './cargo-boxes';

/** One load a player takes along: what, how much, in which boxes, and where it leaves the ship again. */
export interface CargoLoad {
  readonly id: string;
  readonly commodity: string;
  readonly scu: number;
  /** Box sizes to pack it in, ascending; null = any. */
  readonly sizes: readonly number[] | null;
  readonly from: string | null;
  /** Where it is unloaded; null = no stop named. */
  readonly to: string | null;
}

const KEY = 'sc-cargo-loads';
/** More loads than a run has stops; keeps a forgotten list from growing. */
export const MAX_LOADS = 12;

const str = (v: unknown, max = 120): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null);

/** Stored text → loads; anything malformed is dropped, so an old or hand-edited entry never breaks a page. */
export function readLoads(raw: string | null): readonly CargoLoad[] {
  let list: unknown;
  try {
    list = JSON.parse(raw ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list
    .flatMap((l: Partial<Record<keyof CargoLoad, unknown>> | null): CargoLoad[] => {
      const id = str(l?.id);
      const commodity = str(l?.commodity);
      const scu = typeof l?.scu === 'number' && Number.isFinite(l.scu) ? Math.floor(l.scu) : 0;
      if (!l || !id || !commodity || scu < 1) return [];
      const sizes = Array.isArray(l.sizes) ? l.sizes.filter(isBoxSize) : [];
      return [{ id, commodity, scu, sizes: sizes.length ? sizes : null, from: str(l.from), to: str(l.to) }];
    })
    .slice(0, MAX_LOADS);
}

/**
 * The loads taken along from the trade route finder to the cargo view of a ship. Kept in this browser only
 * (`localStorage`), so they survive the way from one page to the other and a reload; nothing is sent anywhere.
 */
@Injectable({ providedIn: 'root' })
export class CargoLoadService {
  private readonly list = signal<readonly CargoLoad[]>(this.read());
  readonly loads = this.list.asReadonly();
  readonly scu = computed(() => this.list().reduce((s, l) => s + l.scu, 0));
  readonly full = computed(() => this.list().length >= MAX_LOADS);

  has(id: string): boolean {
    return this.list().some((l) => l.id === id);
  }

  /** Adds a load, or replaces the one with the same id. */
  put(load: CargoLoad): void {
    const rest = this.list();
    this.write(rest.some((l) => l.id === load.id) ? rest.map((l) => (l.id === load.id ? load : l)) : [...rest, load].slice(0, MAX_LOADS));
  }

  remove(id: string): void {
    this.write(this.list().filter((l) => l.id !== id));
  }

  clear(): void {
    this.write([]);
  }

  private write(loads: readonly CargoLoad[]): void {
    this.list.set(loads);
    try {
      localStorage.setItem(KEY, JSON.stringify(loads));
    } catch {
      // No storage (private window): the loads last as long as this tab.
    }
  }

  private read(): readonly CargoLoad[] {
    try {
      return readLoads(localStorage.getItem(KEY));
    } catch {
      return [];
    }
  }
}
