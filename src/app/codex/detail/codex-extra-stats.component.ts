// The schema-9 value blocks of the beta item page (Etappe D): armour resistances and carry capacity,
// ship-shield resistances, weapon fire modes, the mining laser and the mining module. Every block renders
// only when its keys are in the payload — a build extracted before schema 9 shows none of them.
// Rendered by codex-detail.component.ts in the item-stage (Holotisch) path only; the classic item view
// (detail/codex-detail-classic.component.ts) and the ship page stay as they are.
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { HintTipComponent } from '../../shared/hint-tip/hint-tip.component';
import { formatNumber, humanizeKey } from '../codex-format';
import {
  armorCapacityScu, armorResistances, bandNegative, bandPct, channelLabelKey, fireModes, miningLaserValues,
  miningModuleValues, shieldResistances,
} from './codex-extra-stats';

@Component({
  selector: 'sc-codex-extra-stats',
  standalone: true,
  imports: [TranslatePipe, HintTipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (armor().length > 0 || capacity()) {
      <section class="sc-card xs-block" data-block="armor">
        <h2>{{ 'codex.extraStats.armor.title' | translate }}<sc-hint-tip class="xs-tip" [text]="'codex.extraStats.armor.hint' | translate" /></h2>
        @if (armor().length > 0) {
          <table class="xs-table">
            <thead><tr>
              <th scope="col">{{ 'codex.extraStats.channel' | translate }}</th>
              <th scope="col" class="num">{{ 'codex.extraStats.armor.protection' | translate }}</th>
              <th scope="col" class="num">{{ 'codex.extraStats.armor.threshold' | translate }}</th>
            </tr></thead>
            <tbody>
              @for (r of armor(); track r.channel) {
                <tr [attr.data-ch]="r.channel">
                  <th scope="row">{{ chLabel(r.channel) | translate }}</th>
                  <td class="num" [class.worse]="r.protectionPct !== null && r.protectionPct < 0">
                    @if (r.protectionPct !== null) { {{ pct(r.protectionPct) }}<span class="u"> %</span> }
                  </td>
                  <td class="num">@if (r.threshold !== null) { {{ fmt(r.threshold) }} }</td>
                </tr>
              }
            </tbody>
          </table>
        }
        @if (capacity(); as c) {
          <p class="xs-line" data-row="capacity"><span class="xs-k">{{ 'codex.extraStats.armor.capacity' | translate }}</span>
            <span class="xs-v">{{ fmt(c) }}<span class="u"> SCU</span></span></p>
        }
      </section>
    }

    @if (shield().length > 0) {
      <section class="sc-card xs-block" data-block="shield">
        <h2>{{ 'codex.extraStats.shield.title' | translate }}<sc-hint-tip class="xs-tip" [text]="'codex.extraStats.shield.hint' | translate" /></h2>
        <table class="xs-table">
          <thead><tr>
            <th scope="col">{{ 'codex.extraStats.channel' | translate }}</th>
            <th scope="col" class="num">{{ 'codex.extraStats.shield.resistance' | translate }}</th>
            <th scope="col" class="num">{{ 'codex.extraStats.shield.absorption' | translate }}</th>
          </tr></thead>
          <tbody>
            @for (r of shield(); track r.channel) {
              <tr [attr.data-ch]="r.channel">
                <th scope="row">{{ chLabel(r.channel) | translate }}</th>
                <td class="num" [class.worse]="neg(r.resistance)">@if (r.resistance; as b) { {{ band(b) }}<span class="u"> %</span> }</td>
                <td class="num">@if (r.absorption; as b) { {{ band(b) }}<span class="u"> %</span> }</td>
              </tr>
            }
          </tbody>
        </table>
      </section>
    }

    @if (modes().length > 0) {
      <section class="sc-card xs-block" data-block="fireModes">
        <h2>{{ 'codex.extraStats.fireModes.title' | translate }}</h2>
        <ul class="xs-modes">
          @for (m of modes(); track $index) {
            <li class="xs-mode">
              <span class="xs-mode-name">{{ m.labelKey ? (m.labelKey | translate) : m.name }}@if (m.charged) { <em>· {{ 'codex.extraStats.fireModes.charged' | translate }}</em> }</span>
              <span class="xs-mode-vals">
                @if (m.fireRate !== null) { <span>{{ fmt(m.fireRate) }}<span class="u"> rpm</span></span> }
                @if (m.shotCount !== null && m.shotCount > 1) { <span>{{ 'codex.extraStats.fireModes.shots' | translate: { n: fmt(m.shotCount) } }}</span> }
                @if (m.pelletCount !== null && m.pelletCount > 1) { <span>{{ 'codex.extraStats.fireModes.pellets' | translate: { n: fmt(m.pelletCount) } }}</span> }
                @if (m.cooldownTime !== null && m.cooldownTime > 0) { <span>{{ 'codex.extraStats.fireModes.cooldown' | translate: { s: fmt(m.cooldownTime) } }}</span> }
                @if (m.spinUpTime !== null && m.spinUpTime > 0) { <span>{{ 'codex.extraStats.fireModes.spinUp' | translate: { s: fmt(m.spinUpTime) } }}</span> }
                @if (m.heatPerShot !== null) { <span>{{ 'codex.extraStats.fireModes.heat' | translate: { n: fmt(m.heatPerShot) } }}</span> }
              </span>
            </li>
          }
        </ul>
      </section>
    }

    @for (blk of miningBlocks(); track blk.id) {
      <section class="sc-card xs-block" [attr.data-block]="blk.id">
        <h2>{{ blk.titleKey | translate }}<sc-hint-tip class="xs-tip" [text]="'codex.extraStats.mining.hint' | translate" /></h2>
        <div class="xs-grid">
          @for (r of blk.rows; track r.key) {
            <div class="xs-stat" [attr.data-key]="r.key"><span class="xs-k">{{ r.labelKey ? (r.labelKey | translate) : r.label }}</span>
              <span class="xs-v">{{ r.value }}@if (r.unit) {<span class="u"> {{ r.unit }}</span>}</span></div>
          }
        </div>
      </section>
    }
  `,
  styles: [`
    :host { display: contents; }
    /* Card chrome of the item page: a 4px corner, no glow (same as its sibling cards). */
    .xs-block { padding: 16px; border-radius: 4px; box-shadow: none; }
    /* ds-ok: the title matches the sibling cards' .block h2 on this page (10.5px, tracked caps) */
    .xs-block h2 { margin: 0 0 12px; font-size: max(10.5px, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.14em; font-weight: 600;
      color: var(--sc-accent); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .xs-tip { text-transform: none; letter-spacing: normal; font-weight: 400; }
    .xs-table { width: 100%; border-collapse: collapse; font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .xs-table th, .xs-table td { padding: 4px 8px; text-align: start; border-bottom: 1px solid color-mix(in srgb, var(--sc-border) 60%, transparent); }
    .xs-table thead th { color: var(--sc-fg-2); font-weight: 500; }
    .xs-table tbody th { color: var(--sc-fg-1); font-weight: 400; }
    .xs-table td { color: var(--sc-fg-0); font-family: var(--sc-font-display); font-variant-numeric: tabular-nums; }
    .xs-table .num { text-align: end; }
    /* A worse comparison value (a shield that takes more, armour that lets more through): warning, never danger. */
    .xs-table td.worse { color: var(--sc-warning); }
    .u { color: var(--sc-fg-2); font-family: var(--sc-font-body, inherit); }
    .xs-line { margin: 12px 0 0; display: flex; justify-content: space-between; gap: 12px; font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .xs-k { color: var(--sc-fg-2); overflow-wrap: anywhere; }
    .xs-v { color: var(--sc-fg-0); font-family: var(--sc-font-display); }
    .xs-modes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .xs-mode { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; padding: 8px 12px; border: 1px solid var(--sc-border);
      border-radius: 4px; background: var(--sc-bg-1); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .xs-mode-name { color: var(--sc-fg-0); font-weight: 600; }
    .xs-mode-name em { font-style: normal; font-weight: 400; color: var(--sc-fg-2); }
    .xs-mode-vals { display: flex; flex-wrap: wrap; gap: 4px 12px; color: var(--sc-fg-1); font-variant-numeric: tabular-nums; }
    .xs-grid { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); }
    .xs-stat { display: flex; flex-direction: column; gap: 4px; padding: 8px; border-radius: 4px; background: var(--sc-bg-1);
      border: 1px solid var(--sc-border); min-width: 0; font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .xs-stat .xs-v { font-size: 1.05rem; }
  `],
})
export class CodexExtraStatsComponent {
  /** The detail kind (`item`, `component`, `weapon` …). */
  readonly kind = input.required<string>();
  readonly payload = input<unknown>(null);

  protected readonly armor = computed(() => (this.kind() === 'item' ? armorResistances(this.payload()) : []));
  protected readonly capacity = computed(() => (this.kind() === 'item' ? armorCapacityScu(this.payload()) : null));
  protected readonly shield = computed(() => (this.kind() === 'component' ? shieldResistances(this.payload()) : []));
  protected readonly modes = computed(() => (this.kind() === 'weapon' ? fireModes(this.payload()) : []));
  protected readonly miningBlocks = computed(() => {
    const out: { id: string; titleKey: string; rows: ReturnType<typeof miningLaserValues> }[] = [];
    const laser = this.kind() === 'weapon' ? miningLaserValues(this.payload()) : [];
    if (laser.length > 0) out.push({ id: 'miningLaser', titleKey: 'codex.extraStats.mining.laserTitle', rows: laser });
    const mod = this.kind() === 'item' ? miningModuleValues(this.payload()) : [];
    if (mod.length > 0) out.push({ id: 'miningModule', titleKey: 'codex.extraStats.mining.moduleTitle', rows: mod });
    return out;
  });

  protected fmt(v: number): string {
    return formatNumber(v);
  }
  protected pct(v: number): string {
    return v < 0 ? `−${formatNumber(Math.abs(v), undefined, 1)}` : formatNumber(v, undefined, 1);
  }
  protected band = bandPct;
  protected neg = bandNegative;
  /** A known channel's i18n key; an unknown one passes its humanized name through the pipe unchanged. */
  protected chLabel(ch: string): string {
    return channelLabelKey(ch) ?? humanizeKey(ch);
  }
}
