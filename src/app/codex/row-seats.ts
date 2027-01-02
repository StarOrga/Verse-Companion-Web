// The draft paths behind a collapsed row of the ports list (#541).
// -----------------------------------------------------------------------------
// One row can stand for four turrets. A swap or its undo on that row, or on the
// gun seat inside it, has to reach all four, and each by its OWN port names: the
// Tiburon's turrets call the same seat `hardpoint_weapon_a` on one side and
// `hardpoint_weapon_b` on the other.

import type { GroupedSlot } from './codex-equipped-stats';
import type { LayoutChild, LayoutSlot } from './codex-hardpoint-layout.component';

type Row = GroupedSlot<LayoutSlot>;

/** Raw port names a (possibly collapsed) row stands for. */
export function rowRawPorts(row: Row): string[] {
  return row.ports.map((p) => p.rawPort).filter((p): p is string => !!p);
}

/** The same sub-slot on each hardpoint of the row: grouped mounts list the same load in the same order. */
function sameSeat(row: Row, child: LayoutChild): { port: string | undefined; kid: LayoutChild }[] {
  const at = row.slot.children?.indexOf(child) ?? -1;
  return row.ports.map((p) => ({ port: p.rawPort, kid: p.children?.[at] ?? child }));
}

/** Dotted `parentRawPort.childRawPort` paths of a sub-slot on every hardpoint of the row. */
export function seatRawPorts(row: Row, child: LayoutChild): string[] {
  return sameSeat(row, child).flatMap(({ port, kid }) =>
    port ? (kid.rawPorts.length > 0 ? kid.rawPorts : [kid.port]).map((k) => `${port}.${k}`) : [],
  );
}

/** Every draft entry of the row's own hardpoints. */
export function rowDraftPaths(row: Row): string[] {
  return row.ports.flatMap((p) => p.draftPaths ?? []);
}

/** Every draft entry of one sub-slot across the row. */
export function seatDraftPaths(row: Row, child: LayoutChild): string[] {
  return sameSeat(row, child).flatMap(({ kid }) => kid.draftPaths ?? []);
}
