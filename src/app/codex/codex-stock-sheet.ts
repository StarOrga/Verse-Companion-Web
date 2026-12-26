// The factory loadout of ONE ship record as numbers, whichever build it came from.
// -----------------------------------------------------------------------------
// PURE DOMAIN MODULE (the loader below only takes a reader). The ship page's
// baseline, the ranking cohort and the patch comparison all have to read a stock
// loadout the same way, or the page compares two calculations instead of two
// ships: every mount with what sits in it, the round each gun fires, reserve
// shield generators, and the energy dock's untouched deal (auto, no pins, SCM).

import type { CodexKind, FetchReport } from './codex.service';
import type { CodexItemPort, LoadoutEntry, ShipPayload } from './codex.types';
import { ammoClassNameFor, ammoClassNamesFor } from './codex-equipped-stats';
import { computeKpiSheet, KpiSheet, KpiShipInput } from './codex-loadout-stats';
import { computePowerSheet, withPowerSignature } from './codex-power';
import { applyPowerToOccupants } from './codex-power-effects';
import { rankTargetShipInput } from './codex-rank';
import { classifyShipModule, ShipModuleSection } from './ship-module-sections';
import type { SummaryOccupant } from './ship-summary-panels';
import { carriedByPort, nestedCarriedClassNames, stockLoadoutClassNames } from './stock-loadout';

type PartPayloads = ReadonlyMap<string, { kind: CodexKind; payload: unknown }>;
type StatGroups = Record<string, Record<string, unknown>>;

/**
 * A shield bay the game never shows the pilot: its item port carries the
 * `invisible` flag in the hull's port definition (`codex_item_ports.flags`).
 * That is the only port-level signal the game files offer for a "logical"
 * third generator (4263fed1): the Nomad's three bays are all `editable`
 * there, so this stays false for it and the resource-draw rule decides.
 * Older catalog builds ingested the flags column empty → always false.
 */
export function isPassiveShieldPort(
  ports: readonly Pick<CodexItemPort, 'portName' | 'flags'>[] | null | undefined,
  section: ShipModuleSection,
  portName: string | null | undefined,
): boolean {
  if (section !== 'shields' || !portName) return false;
  const port = ports?.find((p) => p.portName === portName);
  return !!port?.flags?.some((f) => f.replace(/^\$/, '').toLowerCase() === 'invisible');
}

/**
 * The stock loadout as occupants: every mount, its direct sub-slots (the gun in
 * a gimbal) and everything below them (the guns in a manned turret's gimbals).
 * What a mount carries counts in the mount's own section, as on the ship page.
 */
export function stockOccupants(
  entries: readonly LoadoutEntry[] | null | undefined,
  payloads: PartPayloads,
  ammo: ReadonlyMap<string, unknown>,
  ports: readonly CodexItemPort[] | null = null,
): SummaryOccupant[] {
  const out: SummaryOccupant[] = [];
  for (const e of entries ?? []) {
    const port = e.itemPortName || '—';
    const hit = e.entityClassName ? payloads.get(e.entityClassName) : undefined;
    const part = hit?.payload as { entityKind?: string; kind?: string; subType?: string; attachType?: string } | null | undefined;
    const section = classifyShipModule(port, {
      entityKind: part?.entityKind ?? hit?.kind ?? null,
      componentKind: part?.kind ?? null,
      subType: part?.subType ?? null,
      attachType: part?.attachType ?? null,
    }) as ShipModuleSection;
    const push = (className: string | null | undefined, passive: boolean): void => {
      const item = className ? payloads.get(className) : undefined;
      if (!className || !item) return;
      out.push({
        section,
        kind: item.kind,
        payload: item.payload,
        ammoPayload: ammo.get(ammoClassNameFor(className, item.payload) ?? ''),
        count: 1,
        passive,
      });
    };
    push(e.entityClassName, isPassiveShieldPort(ports, section, e.itemPortName));
    for (const className of [...carriedByPort(e).values(), ...nestedCarriedClassNames(e)]) push(className, false);
  }
  return out;
}

const statGroups = (ship: KpiShipInput | null | undefined): StatGroups | null => (ship?.stats ?? null) as StatGroups | null;

/** The dock's own default deal for a loadout: auto, no pins, SCM. */
function defaultPower(occupants: readonly SummaryOccupant[], ship: KpiShipInput | null | undefined, schemaVersion: number | null | undefined) {
  return computePowerSheet({ occupants, shipStats: statGroups(ship), schemaVersion: schemaVersion ?? null });
}

/** The loadout as that default deal leaves it: what an untouched page shows. */
export function defaultPoweredOccupants(
  occupants: readonly SummaryOccupant[],
  ship: KpiShipInput | null | undefined,
  schemaVersion: number | null | undefined,
): readonly SummaryOccupant[] {
  return applyPowerToOccupants(occupants, defaultPower(occupants, ship, schemaVersion));
}

/** The KPI sheet of a loadout under the dock's default deal. */
export function defaultKpiSheet(
  occupants: readonly SummaryOccupant[],
  ship: KpiShipInput | null | undefined,
  schemaVersion: number | null | undefined,
): KpiSheet {
  return computeKpiSheet(defaultPoweredOccupants(occupants, ship, schemaVersion), ship);
}

/** The same with the signature figures: one member of the ranking cohort. */
export function defaultRankSheet(
  occupants: readonly SummaryOccupant[],
  ship: KpiShipInput | null | undefined,
  schemaVersion: number | null | undefined,
): KpiSheet {
  const power = defaultPower(occupants, ship, schemaVersion);
  const sheet = computeKpiSheet(applyPowerToOccupants(occupants, power, 'kpi'), ship);
  return withPowerSignature(sheet, occupants, statGroups(ship), schemaVersion, power);
}

/** The build-scoped reads a comparison side needs. */
export interface BuildPartsReader {
  getEntityPayloads(names: string[], report?: FetchReport, buildId?: string): Promise<PartPayloads>;
  getAmmoPayloads(names: string[], report?: FetchReport, buildId?: string): Promise<ReadonlyMap<string, unknown>>;
}

/**
 * One side of the patch comparison: the ship record of ANY build, with the parts
 * and rounds of that same build.
 *
 * `known` holds the parts the page resolved for its own build. A failed read, or
 * a part `known` has and the compared build does not, is a hole in that build's
 * data (retention, a partial ingest), so this throws: the comparison then says
 * it failed instead of printing the hole as a change.
 */
export async function stockSideOfBuild(
  detail: { payload: unknown; ports: readonly CodexItemPort[] },
  build: { id: string; schemaVersion?: number | null },
  reader: BuildPartsReader,
  known: PartPayloads,
): Promise<{ kpiSheet: KpiSheet; occupants: Record<string, string | null> }> {
  const payload = detail.payload as ShipPayload;
  const entries = payload.defaultLoadout ?? [];
  const names = stockLoadoutClassNames(entries);
  const report: FetchReport = { failed: 0 };
  const payloads = await reader.getEntityPayloads(names, report, build.id);
  const ammoNames = ammoClassNamesFor(
    [...payloads.keys()].filter((cn) => (payloads.get(cn)?.payload as { entityKind?: string } | null)?.entityKind === 'weapon'),
    (cn) => payloads.get(cn)?.payload,
  );
  const ammo = ammoNames.length > 0 ? await reader.getAmmoPayloads(ammoNames, report, build.id) : new Map<string, unknown>();
  const missing = names.filter((cn) => !payloads.has(cn) && known.has(cn));
  if (report.failed > 0 || missing.length > 0 || (names.length > 0 && payloads.size === 0)) {
    throw new Error(`build ${build.id} incomplete: ${report.failed} failed read(s), ${missing.length} missing part(s)`);
  }
  const occupants: Record<string, string | null> = {};
  for (const e of entries) if (e.itemPortName) occupants[e.itemPortName] = e.entityClassName ?? null;
  const stock = stockOccupants(entries, payloads, ammo, detail.ports);
  return { kpiSheet: defaultKpiSheet(stock, rankTargetShipInput(payload), build.schemaVersion), occupants };
}
