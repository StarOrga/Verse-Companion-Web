import { formatNumber, StatRow } from './codex-format';
import { alphaDamage, projectileRange } from './codex-equipped-stats';

function positive(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * Damage per trigger pull: the round's damage times the pellets one shot fires.
 * A shotgun's ammo record holds ONE pellet (BR-2: 11 physical), the weapon fires
 * eight of them — reading the ammo alone understates it eightfold.
 */
export function shotDamage(weaponParams: unknown, ammoPayload: unknown): number | null {
  const alpha = alphaDamage(ammoPayload);
  if (alpha === null) return null;
  return alpha * pelletsPerShot(weaponParams);
}

/**
 * Pellets one trigger pull fires: `projectilesPerShot`, else the older `pelletCount`, else 1.
 * The one reading for the weapon page and every ship-side figure, so the two never disagree.
 */
export function pelletsPerShot(weaponParams: unknown): number {
  const wp = weaponParams as { projectilesPerShot?: unknown; pelletCount?: unknown } | null | undefined;
  const num = (v: unknown) => positive(typeof v === 'string' && v.trim() !== '' ? Number(v) : v);
  return num(wp?.projectilesPerShot) ?? num(wp?.pelletCount) ?? 1;
}

/**
 * The same damage per trigger pull for a gun mounted on a ship: the round it
 * fires first, the gun's own payload as the fallback, both times the gun's
 * pellets per shot. The ship page's KPI band, rank card, loadout analysis and
 * Holotisch weapon column all read this, so a scattergun counts every pellet
 * there just as on the weapon page.
 */
export function mountShotDamage(payload: unknown, ammoPayload: unknown): number | null {
  const weaponParams = (payload as { weaponParams?: unknown } | null | undefined)?.weaponParams;
  return shotDamage(weaponParams, ammoPayload) ?? shotDamage(weaponParams, payload);
}

/**
 * The read-outs a standalone weapon page lacked: damage per shot, burst DPS,
 * projectile speed and range, derived from the weapon's fire rate and the round
 * it fires (`codex_ammunition`). Empty when the round is unknown.
 */
export function weaponBallisticRows(weaponParams: unknown, ammoPayload: unknown): StatRow[] {
  if (!ammoPayload) return [];
  const rows: StatRow[] = [];
  const shot = shotDamage(weaponParams, ammoPayload);
  if (shot !== null) rows.push({ key: 'Alpha Damage', value: formatNumber(shot, undefined, 1) });
  const rpm = positive((weaponParams as { fireRate?: unknown } | null | undefined)?.fireRate);
  if (shot !== null && rpm !== null) {
    rows.push({ key: 'Burst DPS', value: formatNumber((shot * rpm) / 60, undefined, 1) });
  }
  const ammo = ammoPayload as { speed?: number | null; lifetime?: number | null };
  const speed = positive(ammo.speed);
  if (speed !== null) rows.push({ key: 'Projectile Speed', value: formatNumber(speed), unit: 'm/s' });
  const range = projectileRange(ammo.speed, ammo.lifetime);
  if (range !== null && range > 0) rows.push({ key: 'Range', value: formatNumber(range, undefined, 0), unit: 'm' });
  return rows;
}
