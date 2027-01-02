import { LoadoutEntry } from '../../../codex/codex.types';
import { LaserHead, MiningGadget, MiningLaser, MiningModule } from './crack';
import { HullSize, radiusOf } from './salvage';

/** Codex rows (game data of the current build) -> what cracks rocks and takes wrecks apart. Pure. */

/** A ship with at least one mining laser, as it comes from the yard. */
export interface MiningShip {
  readonly className: string;
  readonly name: string;
  readonly crew: number | null;
  /** Every part under a hardpoint that carries a laser: all a saved fitting can change about mining. */
  readonly nodes: readonly FitNode[];
}
export interface SalvageShip {
  readonly className: string;
  readonly name: string;
  readonly crew: number | null;
  /** Largest radius of a wreck it can take apart, in metres. */
  readonly maxRadiusM: number;
}
/** A hull that can lie around as a wreck. */
export interface WreckHull {
  readonly className: string;
  readonly name: string;
  readonly radiusM: number | null;
  readonly massKg: number | null;
}
export interface IndustryGear {
  readonly lasers: readonly MiningLaser[];
  readonly modules: readonly MiningModule[];
  readonly gadgets: readonly MiningGadget[];
  readonly miners: readonly MiningShip[];
  readonly salvagers: readonly SalvageShip[];
  readonly wrecks: readonly WreckHull[];
}

/** One installed part with the way to it ("hardpoint_arm.laser.module_1"). */
export interface FitNode {
  readonly path: string;
  readonly className: string;
}

type Row = Record<string, unknown>;
const LASER = /^Mining_Laser_/;
const MODULE = /^Mining_Modules_/;
/** Heads of vehicles and suits run on another scale (0.8 instead of some thousand). */
const SHIP_LASER_POWER = 100;
const MAX_DEPTH = 8;

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const round = (v: unknown, digits = 2): number => Number(num(v).toFixed(digits));
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
const classOf = (r: Row): string => (typeof r['class_name'] === 'string' ? r['class_name'] : '');
const nameOf = (r: Row): string => (typeof r['name_localized'] === 'string' ? r['name_localized'].trim() : '');
const named = (r: Row): boolean => classOf(r) !== '' && nameOf(r) !== '';
const shortName = (r: Row): string => nameOf(r).replace(/\s+(Mining Laser|Module)$/i, '');

/** A `$SHIP` tag says that a part fits that one ship only. */
function shipTag(tags: unknown): string | null {
  const tag = Array.isArray(tags) ? tags.find((t) => typeof t === 'string' && /^\$\w+$/.test(t)) : null;
  return tag ? (tag as string).slice(1) : null;
}

export function readLasers(rows: readonly Row[]): MiningLaser[] {
  return rows
    .filter((r) => named(r) && !classOf(r).endsWith('_Arm') && num(obj(r['wp'])['mining.beamPower']) >= SHIP_LASER_POWER)
    .map((r) => {
      const wp = obj(r['wp']);
      const ports = Array.isArray(r['ports']) ? (r['ports'] as Row[]) : [];
      return {
        className: classOf(r),
        name: shortName(r),
        size: Number.isInteger(r['size']) ? (r['size'] as number) : null,
        power: round(wp['mining.beamPower'], 0),
        resistance: round(wp['mining.resistance']),
        instability: round(wp['mining.laserInstability']),
        window: round(wp['mining.optimalChargeWindowSize']),
        moduleSlots: ports.filter((p) => Array.isArray(p?.['types']) && (p['types'] as unknown[]).includes('MiningModifier')).length,
        onlyFor: shipTag(r['tags']),
      };
    })
    .sort((a, b) => (a.size ?? 9) - (b.size ?? 9) || a.name.localeCompare(b.name));
}

/** Only modules that change the crack itself; filters and collectors do not. */
export function readModules(rows: readonly Row[]): MiningModule[] {
  return rows
    .filter((r) => named(r) && r['mod'] && !classOf(r).includes('_VehicleMod_'))
    .map((r) => {
      const mod = obj(r['mod']);
      return {
        className: classOf(r),
        name: shortName(r),
        active: classOf(r).includes('_Active_'),
        power: round(mod['weaponStats.damageMultiplier']) || 1,
        resistance: round(mod['mining.resistance'], 1),
        instability: round(mod['mining.laserInstability'], 1),
        window: round(mod['mining.optimalChargeWindowSize'], 1),
      };
    })
    .filter((m) => m.power !== 1 || m.resistance || m.instability || m.window)
    .sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name));
}

/** The game data has no numbers for gadgets; its own item text does. */
export function readGadgets(rows: readonly Row[]): MiningGadget[] {
  const percent = (text: string, label: string): number =>
    Number(new RegExp(`(?:^|\\\\n|\\n)\\s*(?:Laser )?${label}:\\s*([+-]?\\d+(?:\\.\\d+)?)%`, 'i').exec(text)?.[1] ?? 0);
  return rows
    .filter((r) => named(r) && typeof r['text'] === 'string')
    .map((r) => {
      const text = r['text'] as string;
      return { className: classOf(r), name: nameOf(r), resistance: percent(text, 'Resistance'), instability: percent(text, 'Instability'), window: percent(text, 'Optimal Charge Window Size') };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A stock loadout as a flat list of installed parts. */
export function fitNodes(loadout: unknown): FitNode[] {
  const out: FitNode[] = [];
  const walk = (entries: unknown, prefix: string, depth: number): void => {
    if (!Array.isArray(entries) || depth > MAX_DEPTH) return;
    for (const e of entries as (LoadoutEntry | null)[]) {
      const port = e?.itemPortName?.trim();
      if (!e || !port) continue;
      const path = prefix ? `${prefix}.${port}` : port;
      if (e.entityClassName) out.push({ path, className: e.entityClassName });
      walk(e.entries, path, depth + 1);
    }
  };
  walk(loadout, '', 0);
  return out;
}

/**
 * A saved fitting on top of the stock parts. A top-level port replaces everything under it, `port.sub` only the part
 * at that path and what it carries; an entry without a class empties the port. Port names compare without case; an
 * entry under a port the ship does not have is ignored.
 */
export function applyFitting(nodes: readonly FitNode[], fitting: readonly { readonly portName: string; readonly className: string | null }[]): FitNode[] {
  let out = [...nodes];
  const byDepth = [...fitting].sort((a, b) => a.portName.split('.').length - b.portName.split('.').length);
  for (const { portName, className } of byDepth) {
    const path = portName.toLowerCase();
    const parent = path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : null;
    const at = out.find((n) => n.path.toLowerCase() === path);
    if (!at && !out.some((n) => n.path.toLowerCase() === parent)) continue;
    out = out.filter((n) => n.path.toLowerCase() !== path && !n.path.toLowerCase().startsWith(`${path}.`));
    if (className) out.push({ path: at?.path ?? portName, className });
  }
  return out;
}

/** The laser heads among installed parts, each with its modules and its empty module slots. */
export function headsOf(nodes: readonly FitNode[], gear: Pick<IndustryGear, 'lasers' | 'modules'>): LaserHead[] {
  return nodes.flatMap((n): LaserHead[] => {
    const laser = gear.lasers.find((l) => l.className === n.className);
    if (!laser) return [];
    const modules = nodes
      .filter((m) => MODULE.test(m.className) && m.path.startsWith(`${n.path}.`))
      .map((m) => gear.modules.find((x) => x.className === m.className) ?? null);
    return [{ laser, modules: fillSlots(modules, laser.moduleSlots) }];
  });
}

/** Exactly as many module slots as the laser has. */
export const fillSlots = (modules: readonly (MiningModule | null)[], slots: number): (MiningModule | null)[] =>
  Array.from({ length: slots }, (_, i) => modules[i] ?? null);

/** One entry per ship name: mission and paint variants repeat the name of their hull, the shortest class name is the hull. */
function onePerName<T extends { readonly className: string; readonly name: string }>(ships: readonly T[]): T[] {
  const byName = new Map<string, T>();
  for (const s of ships) {
    const hit = byName.get(s.name);
    if (!hit || s.className.length < hit.className.length) byName.set(s.name, s);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export interface GearRows {
  readonly lasers: readonly Row[];
  readonly modules: readonly Row[];
  readonly gadgets: readonly Row[];
  /** Ships for mining or salvage with their stock loadout. */
  readonly ships: readonly Row[];
  /** Salvage controllers with the largest radius they fracture. */
  readonly controllers: readonly Row[];
  /** Every ship with its box and mass. */
  readonly hulls: readonly Row[];
}

export function readGear(rows: GearRows): IndustryGear {
  const lasers = readLasers(rows.lasers);
  const known = new Set(lasers.map((l) => l.className));
  const radius = new Map(rows.controllers.filter((c) => num(c['radius']) > 0).map((c) => [classOf(c), round(c['radius'])]));
  const miners: MiningShip[] = [];
  const salvagers: SalvageShip[] = [];
  for (const s of rows.ships) {
    if (!named(s)) continue;
    const base = { className: classOf(s), name: nameOf(s), crew: num(s['crew_size']) || null };
    const nodes = fitNodes(s['loadout']);
    const top = (n: FitNode) => n.path.split('.')[0];
    const laserPorts = new Set(nodes.filter((n) => LASER.test(n.className) && known.has(n.className)).map(top));
    if (laserPorts.size) miners.push({ ...base, nodes: nodes.filter((n) => laserPorts.has(top(n))) });
    const maxRadiusM = Math.max(0, ...nodes.map((n) => radius.get(n.className) ?? 0));
    if (maxRadiusM > 0) salvagers.push({ ...base, maxRadiusM });
  }
  const wrecks = rows.hulls.filter(named).map((h): WreckHull => {
    const dim = obj(h['dim']);
    const size: HullSize = { length: num(dim['length']), width: num(dim['width']), height: num(dim['height']) };
    return { className: classOf(h), name: nameOf(h), radiusM: radiusOf(size), massKg: num(h['mass']) > 0 ? Math.round(num(h['mass'])) : null };
  });
  return {
    lasers,
    modules: readModules(rows.modules),
    gadgets: readGadgets(rows.gadgets),
    miners: onePerName(miners),
    salvagers: onePerName(salvagers),
    wrecks: onePerName(wrecks),
  };
}
