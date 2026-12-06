import { ScPopupComponent } from '../shared/popup/sc-popup.component';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import {
  alphaDamage,
  countermeasureStats,
  damageChannelsOf,
  formatEquippedStat,
  impactDamageChannels,
  penetrationDistance,
  projectileRange,
} from './codex-equipped-stats';
import { countermeasureKind, decoysToOutshine, isCountermeasureLauncher } from './codex-countermeasure';
import { toFiniteNumber } from '../hangar/loadout-stats';
import { pelletsPerShot } from './codex-weapon-ballistics';
import { swapAimStats, swapResourceStats } from './swap-table';
import { sustainedDps } from './codex-sustained-dps';

/** Everything the weapon detail window needs about one hardpoint occupant. */
export interface WeaponDetailEntry {
  className: string;
  name: string;
  port: string;
  size: number | null;
  grade: string | null;
  manufacturerCode: string | null;
  payload: unknown;
  /** Matching `<class>_AMMO` projectile payload, when one exists. */
  ammoPayload?: unknown;
}

/**
 * The ship's own signature under its current power setup (the energy dock's
 * IR / EM / cross-section facts) — what a countermeasure's round has to
 * outshine. Each `null` when the build carries no value for it. The values
 * already include the hull armor's signal factor, which `armorFactor`
 * reports so the sheet can say so.
 */
export interface ShipSignature {
  ir: number | null;
  em: number | null;
  crossSection: number | null;
  armorFactor?: { ir: number; em: number; crossSection: number } | null;
}

interface DetailRow {
  labelKey: string;
  /** `null` = the P4K carries no source for this at all (gold-dashed). */
  value: string | null;
}

interface DetailCard {
  titleKey: string;
  srcKey: string;
  rows: DetailRow[];
  /** Every row in this card is a KNOWN absence, not a per-item gap. */
  miss?: boolean;
}

const DAMAGE_ROW_KEY: Record<string, string> = {
  physical: 'codex.weaponDetail.row.physical',
  energy: 'codex.weaponDetail.row.energy',
  distortion: 'codex.weaponDetail.row.distortion',
  thermal: 'codex.weaponDetail.row.thermal',
  biochemical: 'codex.weaponDetail.row.biochemical',
  stun: 'codex.weaponDetail.row.stun',
};

function num(v: number | null, format: 'int' | 'dec' | 'perSec' | 'seconds' | 'mps' | 'metres' | 'metresDec'): string | null {
  return v === null ? null : formatEquippedStat({ labelKey: '', value: v, format });
}

/**
 * The weapon detail window (`ⓘ`, MASTER §10 / iteration 8 `#h3`): every value a
 * ship weapon carries in the P4K, grouped by the struct it comes from, cyan
 * when present and gold-dashed when the extract genuinely has no source. Reads
 * through the SAME helpers the picker's columns use (`swap-table.ts`,
 * `codex-equipped-stats.ts`) so a value never gets a second, diverging
 * definition. Reuses the `sc-codex-component-modal` shell's visual language
 * (backdrop, focus-on-Escape) but is its own component: the modal's payload is
 * "everything about one occupant", this one is "one fixed struct-grouped form".
 */
@Component({
  selector: 'sc-codex-weapon-detail',
  standalone: true,
  imports: [TranslatePipe, ScPopupComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (entry(); as e) {
      <sc-popup [closeBeside]="true" kind="dialog" [title]="e.name" [eyebrow]="eyebrow()" initialFocus="container" (closed)="closed.emit()">
        <div class="wd-body">
          <p class="note info">{{ 'codex.weaponDetail.intro' | translate }}</p>

          <div class="val-grid">
            @for (card of cards(); track card.titleKey) {
              <section class="val-card" [class.miss]="card.miss">
                <h4>{{ card.titleKey | translate }}</h4>
                @for (row of card.rows; track row.labelKey) {
                  <div class="row">
                    <span class="k">{{ row.labelKey | translate }}</span>
                    <span class="v" [class.gapv]="row.value === null">{{ row.value ?? (dashText() | translate) }}</span>
                  </div>
                }
                <p class="src">{{ card.srcKey | translate }}</p>
              </section>
            }
          </div>
        </div>
      </sc-popup>
    }
  `,
  styles: [`
    :host { display: contents; }
    .wd-body { display: flex; flex-direction: column; gap: 12px; }
    .note.info { margin: 0; font-size: max(0.76rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }

    .val-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--sc-gap-2, 10px); }
    .val-card { background: var(--sc-bg-2); border: 1px solid var(--sc-border); border-radius: var(--radius-md, 4px);
      padding: 10px; display: grid; gap: 2px; align-content: start; }
    .val-card h4 { margin: 0 0 4px; font-size: max(11px, var(--sc-fs-floor)); letter-spacing: 0.12em; text-transform: uppercase; color: var(--sc-accent); }
    .val-card.miss { border: 1px dashed color-mix(in srgb, var(--sc-warn) 40%, transparent);
      background: color-mix(in srgb, var(--sc-warn) 4%, transparent); }
    .val-card.miss h4 { color: var(--sc-warn); }
    .row { display: grid; grid-template-columns: 1fr auto; gap: 6px; }
    .row .k { font-size: 12px; color: var(--sc-fg-2); }
    .row .v { font-size: 13px; color: var(--sc-fg-0); font-variant-numeric: tabular-nums; text-align: right; }
    .row .v.gapv { color: var(--sc-fg-2); }
    .val-card.miss .row .v { color: var(--sc-warn); }
    .src { margin: 4px 0 0; font-size: max(11px, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .val-card.miss .src { color: var(--sc-warn); opacity: 0.8; }
  `],
})
export class CodexWeaponDetailComponent {
  readonly entry = input<WeaponDetailEntry | null>(null);
  /** The ship's signature, for the countermeasure recommendation (#242). */
  readonly shipSignature = input<ShipSignature | null>(null);
  readonly closed = output<void>();

  private readonly i18n = inject(TranslateService);
  /** Re-run the computed on a language switch so the resolved strings below follow (#50). */
  private readonly lang = signal(this.i18n.getCurrentLang());

  constructor() {
    this.i18n.onLangChange.pipe(takeUntilDestroyed()).subscribe((e) => this.lang.set(e.lang));

    // Focus in, Tab trap, Escape and focus return: [scDialog] (audit S15).
  }

  /** Rail eyebrow: "Weapon · S3 · Nose". */
  eyebrow(): string {
    const e = this.entry();
    if (!e) return '';
    this.lang();
    return [this.i18n.instant('codex.weaponDetail.eyebrow'), e.size != null ? 'S' + e.size : null, e.port].filter(Boolean).join(' · ');
  }

  dashText(): string {
    return 'codex.weaponDetail.value.dash';
  }

  readonly cards = computed<DetailCard[]>(() => {
    const e = this.entry();
    this.lang();
    if (!e) return [];
    const payload = e.payload;
    const ammo = e.ammoPayload;
    const weaponParams = (payload as { weaponParams?: Record<string, unknown> } | null | undefined)
      ?.weaponParams;
    const ammoP = ammo as { speed?: number | null; lifetime?: number | null } | undefined;

    // damageChannels — the channels the round (or, failing that, the weapon
    // itself) actually deals, verbatim from AmmoParams.impactDamage.
    const dealt = new Map(impactDamageChannels(ammo ?? null).map((c) => [c.channel, c.value]));
    if (dealt.size === 0) {
      for (const c of impactDamageChannels(payload)) dealt.set(c.channel, c.value);
    }
    const damageChannels: DetailRow[] = Object.entries(DAMAGE_ROW_KEY).map(([channel, labelKey]) => ({
      labelKey,
      value: dealt.has(channel) ? num(dealt.get(channel)!, 'dec') : null,
    }));

    const fireRate = toFiniteNumber(weaponParams?.['fireRate'] ?? null);
    const projectilesPerShot = toFiniteNumber(
      (weaponParams?.['projectilesPerShot'] ?? weaponParams?.['pelletCount'] ?? null) as
        | number
        | null,
    );
    // Damage per trigger pull: the round record holds ONE pellet, a shotgun
    // fires several per shot (same rule as `shotDamage`, codex-weapon-ballistics.ts).
    const pelletAlpha = alphaDamage(ammo ?? null) ?? alphaDamage(payload);
    const alpha =
      pelletAlpha === null ? null : pelletAlpha * pelletsPerShot(weaponParams);
    const range = projectileRange(ammoP?.speed, ammoP?.lifetime);
    const penetration = penetrationDistance(ammo ?? null);

    const fireBallistics: DetailRow[] = [
      { labelKey: 'codex.weaponDetail.row.fireRate', value: num(fireRate, 'int') },
      { labelKey: 'codex.weaponDetail.row.projectilesPerShot', value: num(projectilesPerShot, 'int') },
      { labelKey: 'codex.weaponDetail.row.projectileSpeed', value: num(toFiniteNumber(ammoP?.speed ?? null), 'mps') },
      { labelKey: 'codex.weaponDetail.row.lifetime', value: num(toFiniteNumber(ammoP?.lifetime ?? null), 'seconds') },
      { labelKey: 'codex.weaponDetail.row.range', value: num(range, 'metres') },
    ];

    // derived — burst = alpha × fire rate; sustained counts the regen /
    // reload / overheat pauses (`codex-sustained-dps.ts`, #343) and stays a
    // dash while the payload carries no cycle, never a copy of burst.
    // Alpha/Durchschlag join them here (concept #h3: Abgeleitet = Alpha ·
    // Burst-DPS · Dauer-DPS · Durchschlag), not under Feuer & Ballistik.
    const dps = alpha !== null && fireRate !== null ? (alpha * fireRate) / 60 : null;
    const sustained = sustainedDps(dps, fireRate, weaponParams).value;
    const derived: DetailRow[] = [
      { labelKey: 'codex.weaponDetail.row.alpha', value: num(alpha, 'dec') },
      { labelKey: 'codex.weaponDetail.row.burstDps', value: num(dps, 'dec') },
      { labelKey: 'codex.weaponDetail.row.sustainedDps', value: num(sustained, 'dec') },
      { labelKey: 'codex.weaponDetail.row.penetration', value: num(penetration, 'metresDec') },
    ];

    const res = swapResourceStats(payload);
    const irValue = res['codex.picker.col.ir'];
    const powerSignature: DetailRow[] = [
      { labelKey: 'codex.weaponDetail.row.powerDraw', value: fmt(res['codex.picker.col.power']) },
      { labelKey: 'codex.weaponDetail.row.emOnline', value: fmt(res['codex.picker.col.em']) },
      {
        labelKey: 'codex.weaponDetail.row.irOnline',
        value: irValue?.value === 0 ? (this.i18n.instant('codex.weaponDetail.value.none') as string) : fmt(irValue),
      },
    ];

    const durability: DetailRow[] = [
      { labelKey: 'codex.weaponDetail.row.hp', value: fmt(res['codex.equipped.health']) },
      { labelKey: 'codex.weaponDetail.row.distortionPool', value: fmt(res['codex.equipped.distortion']) },
      { labelKey: 'codex.weaponDetail.row.distortionRegen', value: null },
    ];

    const physical: DetailRow[] = [
      { labelKey: 'codex.weaponDetail.row.mass', value: fmt(res['codex.picker.col.mass']) },
      { labelKey: 'codex.weaponDetail.row.size', value: e.size != null ? `S${e.size}` : null },
      { labelKey: 'codex.weaponDetail.row.grade', value: e.grade ?? null },
      // `AttachDef.Class` (e.g. "Civilian") is not a field the extract carries
      // anywhere today — showing the manufacturer code under a "Klasse" label
      // would read as a wrong answer, not a gap, so this stays a gap until the
      // extractor grows a source for it (MASTER §10 / B §3.5).
      { labelKey: 'codex.weaponDetail.row.itemClass', value: null },
    ];

    const attachments: DetailRow[] = [
      { labelKey: 'codex.weaponDetail.row.itemPorts', value: null },
      { labelKey: 'codex.weaponDetail.row.factoryFit', value: null },
    ];

    const aim = swapAimStats(payload);
    const aiming: DetailRow[] = [
      { labelKey: 'codex.weaponDetail.row.aimYaw', value: fmt(aim['codex.picker.col.aimYaw']) },
      { labelKey: 'codex.weaponDetail.row.aimRate', value: fmt(aim['codex.picker.col.aimRate']) },
    ];

    const isEnergy = damageChannelsOf(payload, ammo ?? null).every((d) => /energy|laser/i.test(d));
    const missing: DetailRow[] = [
      { labelKey: 'codex.weaponDetail.row.spread', value: null },
      { labelKey: 'codex.weaponDetail.row.recoil', value: null },
      {
        labelKey: 'codex.weaponDetail.row.magazine',
        value: isEnergy ? (this.i18n.instant('codex.weaponDetail.value.magazineEnergy') as string) : null,
      },
      { labelKey: 'codex.weaponDetail.row.overheat', value: null },
    ];

    // A countermeasure launcher throws signature, not damage (#242): its
    // damage / derived cards are all dashes, and the "missing" card lists
    // gun-only gaps. They step aside for the round's signature and the count
    // needed against this ship — and come back on their own the day a
    // launcher's round carries real damage.
    if (isCountermeasureLauncher(payload)) {
      const hasDamage = dealt.size > 0;
      return [
        ...(hasDamage
          ? [{ titleKey: 'codex.weaponDetail.card.damageChannels', srcKey: 'codex.weaponDetail.src.damage', rows: damageChannels }]
          : []),
        ...this.countermeasureCards(e.className, payload, ammo),
        { titleKey: 'codex.weaponDetail.card.fireBallistics', srcKey: 'codex.weaponDetail.src.fire', rows: fireBallistics },
        ...(hasDamage
          ? [{ titleKey: 'codex.weaponDetail.card.derived', srcKey: 'codex.weaponDetail.src.derived', rows: derived }]
          : []),
        { titleKey: 'codex.weaponDetail.card.powerSignature', srcKey: 'codex.weaponDetail.src.power', rows: powerSignature },
        { titleKey: 'codex.weaponDetail.card.durability', srcKey: 'codex.weaponDetail.src.durability', rows: durability },
        { titleKey: 'codex.weaponDetail.card.physical', srcKey: 'codex.weaponDetail.src.physical', rows: physical },
      ];
    }

    return [
      { titleKey: 'codex.weaponDetail.card.damageChannels', srcKey: 'codex.weaponDetail.src.damage', rows: damageChannels },
      { titleKey: 'codex.weaponDetail.card.fireBallistics', srcKey: 'codex.weaponDetail.src.fire', rows: fireBallistics },
      { titleKey: 'codex.weaponDetail.card.derived', srcKey: 'codex.weaponDetail.src.derived', rows: derived },
      { titleKey: 'codex.weaponDetail.card.powerSignature', srcKey: 'codex.weaponDetail.src.power', rows: powerSignature },
      { titleKey: 'codex.weaponDetail.card.durability', srcKey: 'codex.weaponDetail.src.durability', rows: durability },
      { titleKey: 'codex.weaponDetail.card.physical', srcKey: 'codex.weaponDetail.src.physical', rows: physical },
      { titleKey: 'codex.weaponDetail.card.attachments', srcKey: 'codex.weaponDetail.src.attachments', rows: attachments },
      { titleKey: 'codex.weaponDetail.card.aiming', srcKey: 'codex.weaponDetail.src.aiming', rows: aiming },
      { titleKey: 'codex.weaponDetail.card.missing', srcKey: 'codex.weaponDetail.src.missing', rows: missing, miss: true },
    ];
  });

  /**
   * The two countermeasure cards (#242): what one round puts into the sky
   * (read through `countermeasureStats`, the same helper the hardpoint row
   * uses), then how many of them it takes to outshine THIS ship on each
   * signature channel. A value the extract does not carry says so in words —
   * nothing is estimated.
   */
  private countermeasureCards(className: string, payload: unknown, ammo: unknown): DetailCard[] {
    const noData = this.i18n.instant('codex.weaponDetail.value.noData') as string;
    const stats = new Map(countermeasureStats(ammo ?? null, payload).map((s) => [s.labelKey, s]));
    const val = (key: string): string =>
      stats.has(key) ? formatEquippedStat(stats.get(key)!) : noData;
    const round: DetailRow[] = [
      { labelKey: 'codex.weaponDetail.row.cmCapacity', value: val('codex.equipped.cmCapacity') },
      { labelKey: 'codex.weaponDetail.row.cmIr', value: val('codex.equipped.cmInfrared') },
      { labelKey: 'codex.weaponDetail.row.cmEm', value: val('codex.equipped.cmElectromagnetic') },
      { labelKey: 'codex.weaponDetail.row.cmCs', value: val('codex.equipped.cmCrossSection') },
    ];
    // Only a noise round builds a cloud — a decoy has no radius to miss.
    if (stats.has('codex.equipped.cmRadius')) {
      round.push({ labelKey: 'codex.weaponDetail.row.cmRadius', value: val('codex.equipped.cmRadius') });
    }
    if (stats.has('codex.equipped.cmCloudLifetime')) {
      round.push({ labelKey: 'codex.weaponDetail.row.cmCloudLifetime', value: val('codex.equipped.cmCloudLifetime') });
    }
    round.push({ labelKey: 'codex.weaponDetail.row.cmLifetime', value: val('codex.equipped.cmLifetime') });

    const ship = this.shipSignature();
    const channels: { ship: number | null; roundKey: string; shipLabel: string; needLabel: string }[] = [
      { ship: ship?.ir ?? null, roundKey: 'codex.equipped.cmInfrared', shipLabel: 'codex.weaponDetail.row.shipIr', needLabel: 'codex.weaponDetail.row.cmNeedIr' },
      { ship: ship?.em ?? null, roundKey: 'codex.equipped.cmElectromagnetic', shipLabel: 'codex.weaponDetail.row.shipEm', needLabel: 'codex.weaponDetail.row.cmNeedEm' },
      { ship: ship?.crossSection ?? null, roundKey: 'codex.equipped.cmCrossSection', shipLabel: 'codex.weaponDetail.row.shipCs', needLabel: 'codex.weaponDetail.row.cmNeedCs' },
    ];
    const recommend: DetailRow[] = [];
    for (const c of channels) {
      const n = decoysToOutshine(c.ship, stats.get(c.roundKey)?.value ?? null);
      recommend.push(
        { labelKey: c.shipLabel, value: c.ship != null ? num(c.ship, 'int') : noData },
        {
          labelKey: c.needLabel,
          value: n != null ? (this.i18n.instant('codex.weaponDetail.value.cmCount', { n }) as string) : noData,
        },
      );
    }

    const factor = ship?.armorFactor;
    if (factor && (factor.ir !== 1 || factor.em !== 1 || factor.crossSection !== 1)) {
      const f = (v: number): string => num(Math.round(v * 100) / 100, 'dec') ?? '';
      recommend.push({
        labelKey: 'codex.weaponDetail.row.armorSignal',
        value: this.i18n.instant('codex.weaponDetail.value.armorSignal', {
          ir: f(factor.ir),
          em: f(factor.em),
          cs: f(factor.crossSection),
        }) as string,
      });
    }

    const kind = countermeasureKind(className, ammo);
    return [
      {
        titleKey: kind === 'noise' ? 'codex.weaponDetail.card.cmNoise' : 'codex.weaponDetail.card.cmDecoy',
        srcKey: 'codex.weaponDetail.src.countermeasure',
        rows: round,
      },
      { titleKey: 'codex.weaponDetail.card.cmRecommend', srcKey: 'codex.weaponDetail.src.cmRecommend', rows: recommend },
    ];
  }
}

function fmt(v: { value: number; format: string } | undefined): string | null {
  if (!v) return null;
  return formatEquippedStat({ labelKey: '', value: v.value, format: v.format as never });
}
