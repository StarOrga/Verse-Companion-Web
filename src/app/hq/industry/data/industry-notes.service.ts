import { Injectable, effect, signal } from '@angular/core';
import { materialById, methodById, refineryById } from '../../mining/data/work-order-reference';
import { Rock } from './crack';
import { WRECK_STEPS, WreckStep } from './industry-tables';
import { HaulLine } from './worth';

/** The ship and heads somebody cracks with, by class name; '' = an empty head or slot. */
export interface RigChoice {
  readonly ship: string | null;
  readonly heads: readonly { readonly laser: string; readonly modules: readonly string[] }[];
}

/** Everything typed on the mining and salvage pages. One place, so a value typed in one step is there in the next. */
export interface IndustryNotes {
  /** Mining: the material in question. */
  readonly material: string;
  /** Selling what came out of a wreck. */
  readonly salvageMaterial: string;
  readonly minQuality: number | null;
  /** Star system the places are limited to; null = all. */
  readonly system: string | null;
  /** `system|name` of the place the reader is at (find.ts `placeKey`). */
  readonly place: string | null;
  readonly signal: string;
  readonly rock: Rock;
  readonly rigs: readonly RigChoice[];
  readonly gadget: string | null;
  readonly haul: readonly HaulLine[];
  readonly refinery: string | null;
  readonly method: string | null;
  readonly fee: number | null;
  readonly minutes: number | null;
  /** Selling: `system|name` of the trade terminal place, and the amount. */
  readonly start: string | null;
  readonly target: string | null;
  readonly sellScu: number | null;
  /** The wreck in front of the ship. */
  readonly wreck: string | null;
  readonly salvager: string | null;
  readonly stepsDone: readonly WreckStep[];
}

const KEY = 'sc-industry-notes';
const MAX_HAUL = 20;
const MAX_RIGS = 4;
const MAX_HEADS = 4;

export const EMPTY_NOTES: IndustryNotes = {
  material: 'quantanium', salvageMaterial: 'rmc', minQuality: null, system: null, place: null, signal: '',
  rock: { mass: null, resistance: null, instability: null },
  rigs: [{ ship: null, heads: [] }], gadget: null,
  haul: [], refinery: null, method: 'dinyx', fee: null, minutes: null,
  start: null, target: null, sellScu: null, wreck: null, salvager: null, stepsDone: [],
};

const str = (v: unknown, max = 120): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null);
const within = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** Stored text -> notes; anything malformed falls back to the empty value, so an old entry never breaks a page. */
export function readNotes(raw: string | null): IndustryNotes {
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(raw ?? '{}') ?? {};
  } catch {
    return EMPTY_NOTES;
  }
  const rock = (v['rock'] ?? {}) as Record<string, unknown>;
  const rigs = list(v['rigs']).slice(0, MAX_RIGS).map((r): RigChoice => ({
    ship: str(r['ship']),
    heads: list(r['heads']).slice(0, MAX_HEADS).map((h) => ({ laser: str(h['laser']) ?? '', modules: (Array.isArray(h['modules']) ? h['modules'] : []).slice(0, 4).map((m) => str(m) ?? '') })),
  }));
  const material = str(v['material']);
  const salvage = str(v['salvageMaterial']);
  const refinery = str(v['refinery']);
  const method = str(v['method']);
  return {
    material: material && materialById(material) ? material : EMPTY_NOTES.material,
    salvageMaterial: salvage && materialById(salvage)?.group === 'salvage' ? salvage : EMPTY_NOTES.salvageMaterial,
    minQuality: within(v['minQuality'], 1, 1000),
    system: str(v['system']),
    place: str(v['place']),
    signal: str(v['signal'], 12) ?? '',
    rock: { mass: within(rock['mass'], 1, 10_000_000), resistance: within(rock['resistance'], -100, 100), instability: within(rock['instability'], 0, 100_000) },
    rigs: rigs.length ? rigs : EMPTY_NOTES.rigs,
    gadget: str(v['gadget']),
    haul: list(v['haul']).slice(0, MAX_HAUL).flatMap((l) => {
      const id = str(l['materialId']);
      return id && materialById(id) ? [{ materialId: id, scu: within(l['scu'], 0, 1_000_000) ?? 0, quality: within(l['quality'], 1, 1000) }] : [];
    }),
    refinery: refineryById(refinery) ? refinery : null,
    method: methodById(method) ? method : EMPTY_NOTES.method,
    fee: within(v['fee'], 0, 9e15),
    minutes: within(v['minutes'], 1, 20_160),
    start: str(v['start']),
    target: str(v['target']),
    sellScu: within(v['sellScu'], 0.01, 1_000_000),
    wreck: str(v['wreck']),
    salvager: str(v['salvager']),
    stepsDone: WRECK_STEPS.filter((s) => Array.isArray(v['stepsDone']) && v['stepsDone'].includes(s)),
  };
}

/** The typed values of the mining and salvage pages, kept in this browser only; nothing is sent anywhere. */
@Injectable({ providedIn: 'root' })
export class IndustryNotesService {
  private readonly state = signal<IndustryNotes>(this.read());
  readonly notes = this.state.asReadonly();

  constructor() {
    effect(() => {
      const text = JSON.stringify(this.state());
      try {
        localStorage.setItem(KEY, text);
      } catch {
        /* storage off or full: the values live as long as the tab */
      }
    });
  }

  patch(change: Partial<IndustryNotes>): void {
    this.state.update((n) => ({ ...n, ...change }));
  }

  private read(): IndustryNotes {
    try {
      return readNotes(localStorage.getItem(KEY));
    } catch {
      return EMPTY_NOTES;
    }
  }
}
