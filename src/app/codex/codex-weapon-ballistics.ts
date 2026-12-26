import { formatNumber, StatRow } from './codex-format';
import { projectileRange, shotDamage } from './codex-equipped-stats';

export { mountShotDamage, pelletsPerShot, shotDamage } from './codex-equipped-stats';

function positive(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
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
