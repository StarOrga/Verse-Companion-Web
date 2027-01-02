// What a row of the "remote turrets" block really is, and when two are one row.
// -----------------------------------------------------------------------------
// The block holds everything that turns without a gunner inside. On the Idris-M
// (feedback #541, LIVE 5.0.0) that is four gun turrets, eleven automatic
// point-defence turrets and two turrets that only carry a camera. The game calls
// the cameras "Remote Turret" and the extract has no record for the four gun
// turrets, so the list read "4× AEGS Idris AI Turret Top Left" above "2× S4
// Remote Turret": a ship with two remote turrets instead of four.
//
// Three rules, all read from the data and none naming a ship:
//   * ROLE: a point-defence turret says so in its `subType`; a camera turret
//     names its camera in the class and carries nothing.
//   * NAME: a camera turret is called one, and a turret without a catalog name is
//     a "remote turret" instead of a class name that states one side for all.
//   * GROUP: turrets a reader cannot tell apart (name, size, grade, load) are one
//     row, whatever side or deck their class names spell.

import { shipPortFamily } from './ship-module-sections';

export type RemoteTurretRole = 'turret' | 'pointDefense' | 'camera';

/** Reading order inside the block: what is crewed from a station first, the cameras last. */
const ROLE_RANK: Readonly<Record<RemoteTurretRole, number>> = { turret: 0, pointDefense: 1, camera: 2 };

// `AEGS_Idris_Remote_Camera_Turret_Upper`, `RSI_Polaris_SCItem_Remote_Turret_HangarCam`.
const CAMERA_CLASS = /cam(era)?(_|$)/i;

export function remoteTurretRole(turret: {
  className: string | null;
  subType?: string | null;
  /** Sub-slots the turret shows, filled or open. */
  slots: number;
}): RemoteTurretRole {
  if (/^pdcturret$/i.test((turret.subType ?? '').trim())) return 'pointDefense';
  if (turret.slots === 0 && CAMERA_CLASS.test(turret.className ?? '')) return 'camera';
  return 'turret';
}

/**
 * The i18n key of the name a turret row shows instead of its own, or null when its
 * own name is right. `name` equals the class name when the catalog knows none.
 */
export function remoteTurretNameKey(
  role: RemoteTurretRole,
  className: string | null,
  name: string | null,
): string | null {
  if (!className) return null;
  if (role === 'camera') return 'codex.detail.stageCameraTurret';
  return name === className && /turret/i.test(className) ? 'codex.detail.stageRemoteTurret' : null;
}

/**
 * The stock identity of a turret row. The sub-port names are part of it,
 * side-neutral like everything else: a swap on a grouped row addresses the same
 * seat on every turret it stands for.
 */
export function remoteTurretGroupKey(turret: {
  role: RemoteTurretRole;
  name: string | null;
  size: number | null;
  grade: string | null;
  /** What it carries, side-neutral (`variantKey` of the row). */
  load: string;
  subPorts: readonly string[];
  stats: string;
}): string {
  return [
    'remote',
    turret.role,
    turret.name ?? '',
    turret.size ?? '',
    turret.grade ?? '',
    turret.load,
    turret.subPorts.map(shipPortFamily).sort().join('+'),
    turret.stats,
  ].join('|');
}

/** Stable order by role; rows of one role keep the order the ship lists them in. */
export function sortRemoteTurrets<T extends { turretRole?: RemoteTurretRole }>(slots: readonly T[]): T[] {
  const rank = (s: T): number => ROLE_RANK[s.turretRole ?? 'turret'];
  return [...slots].sort((a, b) => rank(a) - rank(b));
}
