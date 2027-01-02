import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AnalyticsService } from '../../core/analytics.service';
import { logWarn } from '../../core/log';
import { HangarService } from '../../hangar/hangar.service';
import { HangarShipConfig } from '../../hangar/hangar.types';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { DataAgeComponent } from '../../shared/data-age/data-age.component';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { hqIndustry } from '../hq-routes';
import { materialById } from '../mining/data/work-order-reference';
import { MINING_SECTION_STYLES, MiningNumberPipe } from '../mining/mining.ui';
import { LaserHead, Rock, crackRock } from './data/crack';
import { sharesAt } from './data/find';
import { MiningShip, applyFitting, fillSlots, headsOf } from './data/gear';
import { IndustryGearService } from './data/industry-gear.service';
import { IndustryNotesService, RigChoice } from './data/industry-notes.service';
import { MiningPlacesService } from './data/mining-places.service';
import { SignalHit, parseSignal, resolveSignal } from './data/scan';
import { INDUSTRY_STYLES, IndustryFrameComponent, typed } from './industry.ui';

const MAX_RIGS = 4;

/**
 * HQ > Mining > Check a rock: which ore the signal on the scanner means and how many rocks it is, and whether the
 * crew's ships crack it. The ships of the own hangar come first, with their active fitting. The formula is not
 * official; the page says so and calls a close call "tight".
 */
@Component({
  selector: 'sc-industry-rock',
  standalone: true,
  imports: [RouterLink, TranslatePipe, DataAgeComponent, IndustryFrameComponent, MiningNumberPipe, ScActionDirective, ScSelectComponent, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-industry-frame activity="mining" step="rock">
      <div class="cols">
        <section class="sc-card sec" aria-labelledby="ir-sig" data-block="signal">
          <h2 id="ir-sig" class="sec-h">{{ 'industry.scan.title' | translate }}</h2>
          <div class="fields">
            <label class="field">
              <span class="f-label">{{ 'industry.scan.signal' | translate }}</span>
              <input class="sc-input" inputmode="numeric" autocomplete="off" maxlength="12" [value]="notes().signal" placeholder="7170" (input)="store.patch({ signal: $any($event.target).value })" data-in="signal" />
            </label>
            <div class="field">
              <span class="f-label" scTooltipTier="info" [scTooltip]="'industry.scan.placeTip' | translate">{{ 'industry.here.place' | translate }}</span>
              <sc-select [options]="placeSelect()" [value]="notes().place" placeholderKey="industry.here.any" [filterable]="true" [disabled]="places.state() !== 'ready'"
                [ariaLabel]="'industry.here.place' | translate" (valueChange)="store.patch({ place: $event })" data-in="place" />
            </div>
          </div>
          <div aria-live="polite" class="stack">
            @if (answer().exact[0]; as best) {
              <div class="answer" data-verdict="yes" [attr.data-hit]="best.id">
                <p class="verdict">{{ hitName(best) }}</p>
                <p class="line">{{ countKey(best) | translate: { n: best.rocks } }}</p>
                @if (!best.usual) { <p class="small warn">{{ 'industry.scan.unusual' | translate: { n: best.cluster[1] } }}</p> }
                @if (best.here === 0) { <p class="small warn">{{ 'industry.scan.notHere' | translate }}</p> }
                @if (best.kind === 'ship') {
                  <div class="acts"><button type="button" scAction tier="secondary" (click)="take(best)" data-action="take">{{ 'industry.scan.take' | translate: { name: hitName(best) } }}</button></div>
                }
              </div>
            }
            @if (answer().value && !answer().exact.length) {
              <p class="hint" data-state="no-hit">{{ (answer().near.length ? 'industry.scan.near' : 'industry.scan.none') | translate }}</p>
            }
            @if (others().length) {
              <div>
                @if (answer().exact.length) { <p class="small">{{ 'industry.scan.also' | translate }}</p> }
                <ul class="list" data-list="candidates">
                  @for (h of others(); track h.id) {
                    <li><span class="main">{{ hitName(h) }}</span><span class="num">{{ countKey(h) | translate: { n: h.rocks } }}</span>
                      @if (h.off) { <span class="small">{{ 'industry.scan.would' | translate: { n: (h.signalSum | mpNum) } }}</span> }</li>
                  }
                </ul>
              </div>
            }
            @if (!answer().value) { <p class="hint">{{ 'industry.scan.hint' | translate }}</p> }
          </div>
          @let s = places.signalStand();
          <p class="foot"><sc-data-age [version]="s.gameVersion" [at]="s.at" [source]="s.source" explain /></p>
        </section>

        <section class="sc-card sec" aria-labelledby="ir-crack" data-block="crack">
          <h2 id="ir-crack" class="sec-h">{{ 'industry.crack.title' | translate }}</h2>
          <div class="fields">
            <label class="field narrow"><span class="f-label">{{ 'industry.crack.mass' | translate }}</span>
              <input class="sc-input" type="number" inputmode="decimal" min="1" [value]="notes().rock.mass ?? ''" (input)="setRock({ mass: num($any($event.target).value, 1, 10000000) })" data-in="mass" /></label>
            <label class="field narrow"><span class="f-label">{{ 'industry.crack.resistance' | translate }}</span>
              <input class="sc-input" type="number" inputmode="decimal" min="-100" max="100" [value]="notes().rock.resistance ?? ''" (input)="setRock({ resistance: num($any($event.target).value, -100, 100) })" data-in="resistance" /></label>
            <label class="field narrow"><span class="f-label">{{ 'industry.crack.instability' | translate }}</span>
              <input class="sc-input" type="number" inputmode="decimal" min="0" [value]="notes().rock.instability ?? ''" (input)="setRock({ instability: num($any($event.target).value, 0, 100000) })" data-in="instability" /></label>
          </div>
          @switch (gearSvc.state()) {
            @case ('error') {
              <div class="state error" role="alert" data-state="error">
                <p class="s-title">{{ 'industry.crack.gearError' | translate }}</p>
                <p class="hint">{{ (gearSvc.error() ?? 'errors.generic') | translate }}</p>
                <button type="button" scAction tier="secondary" (click)="gearSvc.load()" data-action="retry">{{ 'errors.retry' | translate }}</button>
              </div>
            }
            @case ('ready') {
              @for (rig of notes().rigs; track $index; let i = $index) {
                <div class="rig" [attr.data-rig]="i">
                  <div class="fields">
                    <div class="field">
                      <span class="f-label">{{ 'industry.crack.ship' | translate: { n: i + 1 } }}</span>
                      <sc-select [options]="shipOptions()" [value]="rig.ship" placeholderKey="industry.crack.shipNone" [filterable]="true" [ariaLabel]="'industry.crack.ship' | translate: { n: i + 1 }"
                        (valueChange)="pickShip(i, $event)" [attr.data-in]="'ship-' + i" />
                    </div>
                    @if (notes().rigs.length > 1) {
                      <button type="button" scAction tier="secondary" (click)="removeRig(i)" [attr.data-action]="'remove-' + i">{{ 'industry.crack.removeShip' | translate }}</button>
                    }
                  </div>
                  @for (h of heads()[i]; track $index; let j = $index) {
                    <div class="fields head">
                      <div class="field">
                        <span class="f-label">{{ 'industry.crack.laser' | translate: { n: j + 1 } }}</span>
                        <sc-select [options]="laserOptions(rig, j)" [value]="h.laser?.className ?? null" placeholderKey="industry.crack.empty" [filterable]="true"
                          [ariaLabel]="'industry.crack.laser' | translate: { n: j + 1 }" (valueChange)="pickLaser(i, j, $event)" />
                      </div>
                      @for (m of h.modules; track $index; let k = $index) {
                        <div class="field">
                          <span class="f-label">{{ 'industry.crack.module' | translate: { n: k + 1 } }}</span>
                          <sc-select [options]="moduleOptions()" [value]="m?.className ?? null" placeholderKey="industry.crack.empty" [filterable]="true"
                            [ariaLabel]="'industry.crack.module' | translate: { n: k + 1 }" (valueChange)="pickModule(i, j, k, $event)" />
                        </div>
                      }
                    </div>
                  }
                </div>
              }
              <div class="fields">
                <div class="field">
                  <span class="f-label" scTooltipTier="info" [scTooltip]="'industry.crack.gadgetTip' | translate">{{ 'industry.crack.gadget' | translate }}</span>
                  <sc-select [options]="gadgetOptions()" [value]="notes().gadget" placeholderKey="industry.crack.gadgetNone" [ariaLabel]="'industry.crack.gadget' | translate"
                    (valueChange)="store.patch({ gadget: $event })" data-in="gadget" />
                </div>
                @if (notes().rigs.length < maxRigs) {
                  <button type="button" scAction tier="secondary" (click)="addRig()" data-action="add-ship">{{ 'industry.crack.addShip' | translate }}</button>
                }
              </div>
              <div aria-live="polite">
                @if (crack(); as c) {
                  <div class="answer" [attr.data-verdict]="c.verdict">
                    <p class="verdict">{{ 'industry.crack.verdict.' + c.verdict | translate }}</p>
                    @if (c.needed !== null) {
                      <p class="line">{{ 'industry.crack.power' | translate: { have: (c.power | mpNum), need: (c.needed | mpNum) } }}</p>
                    } @else { <p class="line">{{ 'industry.crack.nothingThrough' | translate }}</p> }
                    @if (c.maxMass > 0) { <p class="small">{{ 'industry.crack.maxMass' | translate: { n: (c.maxMass | mpNum) } }}</p> }
                    @if (c.withoutActive; as w) { <p class="small">{{ 'industry.crack.withoutActive' | translate: { verdict: ('industry.crack.verdict.' + w | translate) } }}</p> }
                    @for (h of c.helps; track h.gadget.className) { <p class="small">{{ 'industry.crack.helps.' + h.verdict | translate: { name: h.gadget.name } }}</p> }
                    @if (c.rigsNeeded !== null && c.rigsNeeded > 1) { <p class="small">{{ 'industry.crack.together' | translate: { n: c.rigsNeeded } }}</p> }
                    @if (c.instability !== null) { <p class="small">{{ 'industry.crack.instabilityNow' | translate: { n: (c.instability | mpNum) } }}</p> }
                  </div>
                } @else { <p class="hint" data-state="incomplete">{{ 'industry.crack.hint' | translate }}</p> }
              </div>
              <p class="foot">{{ 'industry.crack.unofficial' | translate }} <sc-data-age [version]="gearSvc.stand().version" [at]="gearSvc.stand().at" source="scc-web" /></p>
            }
            @default { <p class="hint" role="status" aria-busy="true" data-state="loading">{{ 'industry.crack.loading' | translate }}</p> }
          }
        </section>
      </div>
      <p class="foot credit">{{ 'industry.wikiCredit' | translate }} <a href="https://api.star-citizen.wiki" target="_blank" rel="noopener noreferrer">api.star-citizen.wiki</a>
        · <a [routerLink]="worthLink">{{ 'industry.scan.toWorth' | translate }}</a></p>
    </sc-industry-frame>
  `,
  styles: [MINING_SECTION_STYLES, INDUSTRY_STYLES, `
    .rig { display: flex; flex-direction: column; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sc-border); }
    .head { padding-left: 12px; border-left: 2px solid var(--sc-border); }
    .head .field { min-width: 140px; }
    .credit { margin-top: 16px; }
  `],
})
export class IndustryRockComponent {
  protected readonly store = inject(IndustryNotesService);
  protected readonly places = inject(MiningPlacesService);
  protected readonly gearSvc = inject(IndustryGearService);
  private readonly hangar = inject(HangarService);
  private readonly analytics = inject(AnalyticsService);
  private readonly router = inject(Router);

  protected readonly notes = this.store.notes;
  protected readonly worthLink = hqIndustry('worth');
  protected readonly maxRigs = MAX_RIGS;
  protected readonly num = typed;
  /** The reader's saved fittings; empty while they load or could not be read: the stock fitting stands in. */
  private readonly configs = signal<readonly HangarShipConfig[]>([]);

  protected readonly placeSelect = computed<ScSelectOption[]>(() =>
    this.places.options().map((o) => ({ value: o.key, labelKey: '', label: `${o.name} · ${o.parent && o.parent !== o.name ? `${o.parent}, ` : ''}${o.system}` })),
  );
  protected readonly answer = computed(() => resolveSignal(parseSignal(this.notes().signal), this.places.signals(), sharesAt(this.places.materials(), this.notes().place)));
  protected readonly others = computed(() => (this.answer().exact.length ? this.answer().exact.slice(1) : this.answer().near));

  private readonly owned = computed(() => new Set(this.hangar.ships().filter((s) => s.status === 'owned').map((s) => s.shipClassName)));
  protected readonly shipOptions = computed<ScSelectOption[]>(() => {
    const miners = this.gearSvc.gear()?.miners ?? [];
    const entry = (group: 'own' | 'all') => (m: MiningShip): ScSelectOption => ({ value: m.className, labelKey: '', label: m.name, groupKey: `industry.ships.${group}` });
    const own = miners.filter((m) => this.owned().has(m.className));
    return [...own.map(entry('own')), ...miners.filter((m) => !own.includes(m)).map(entry('all'))];
  });
  protected readonly moduleOptions = computed<ScSelectOption[]>(() =>
    (this.gearSvc.gear()?.modules ?? []).map((m) => ({ value: m.className, labelKey: '', label: m.name, groupKey: `industry.crack.modules.${m.active ? 'active' : 'passive'}` })),
  );
  protected readonly gadgetOptions = computed<ScSelectOption[]>(() => (this.gearSvc.gear()?.gadgets ?? []).map((g) => ({ value: g.className, labelKey: '', label: g.name })));

  /** The chosen heads per ship, resolved against the current build; a part it no longer knows reads as empty. */
  protected readonly heads = computed<readonly (readonly LaserHead[])[]>(() => {
    const gear = this.gearSvc.gear();
    return this.notes().rigs.map((r) => r.heads.map((h) => {
      const laser = gear?.lasers.find((l) => l.className === h.laser) ?? null;
      return { laser, modules: fillSlots(h.modules.map((c) => gear?.modules.find((m) => m.className === c) ?? null), laser?.moduleSlots ?? 0) };
    }));
  });
  protected readonly crack = computed(() => {
    const gear = this.gearSvc.gear();
    return gear ? crackRock(this.notes().rock, { heads: this.heads().flat(), gadget: gear.gadgets.find((g) => g.className === this.notes().gadget) ?? null }, gear.gadgets) : null;
  });

  constructor() {
    void this.places.load();
    void this.gearSvc.load();
    void this.hangar.loadAll({ reuse: true });
    void this.hangar.listAllConfigs().then(
      (c) => this.configs.set(c),
      (err: unknown) => logWarn('hq', 'mining fittings could not be read', err),
    );
  }

  protected hitName(h: SignalHit): string {
    return h.materials.length === 1 ? (materialById(h.id)?.name ?? h.id) : h.materials.length ? h.materials.map((m) => materialById(m)?.name ?? m).join(' / ') : (h.name ? `≈ ${h.name}` : '–');
  }
  protected countKey(h: SignalHit): string {
    return `industry.scan.count.${h.kind === 'debris' ? (h.id === 'panel' ? 'panel' : 'wreck') : 'rock'}${h.rocks === 1 ? 'One' : ''}`;
  }
  /** The ore goes along to the next step, as a line of the haul. */
  protected take(h: SignalHit): void {
    const n = this.notes();
    const haul = n.haul.some((l) => l.materialId === h.id) ? n.haul : [...n.haul.filter((l) => l.scu > 0), { materialId: h.id, scu: 0, quality: null }];
    this.store.patch({ material: h.id, haul });
    void this.router.navigateByUrl(this.worthLink);
  }

  protected setRock(change: Partial<Rock>): void {
    this.store.patch({ rock: { ...this.notes().rock, ...change } });
  }

  private setRig(i: number, rig: RigChoice): void {
    this.store.patch({ rigs: this.notes().rigs.map((r, j) => (j === i ? rig : r)) });
  }
  protected addRig(): void {
    this.store.patch({ rigs: [...this.notes().rigs, { ship: null, heads: [] }] });
  }
  protected removeRig(i: number): void {
    this.store.patch({ rigs: this.notes().rigs.filter((_, j) => j !== i) });
  }
  /** A ship brings the lasers of the reader's active fitting, or those it comes with. */
  protected pickShip(i: number, className: string | null): void {
    const gear = this.gearSvc.gear();
    const ship = gear?.miners.find((m) => m.className === className);
    if (!gear || !ship) return this.setRig(i, { ship: null, heads: [] });
    const own = this.hangar.ships().find((s) => s.shipClassName === ship.className && s.status === 'owned');
    const fitting = own && this.configs().find((c) => c.hangarShipId === own.id && c.isActive && !c.isWish);
    const heads = headsOf(fitting ? applyFitting(ship.nodes, fitting.loadout) : ship.nodes, gear);
    this.setRig(i, { ship: ship.className, heads: heads.map((h) => ({ laser: h.laser?.className ?? '', modules: h.modules.map((m) => m?.className ?? '') })) });
    this.analytics.track('hq:industry_rig_select', { owned: !!own, fitted: !!fitting, ships: this.notes().rigs.length });
  }
  /** Heads of the size this arm came with, without those made for another ship. */
  protected laserOptions(rig: RigChoice, head: number): ScSelectOption[] {
    const gear = this.gearSvc.gear();
    const ship = gear?.miners.find((m) => m.className === rig.ship);
    if (!gear || !ship) return [];
    const stock = headsOf(ship.nodes, gear);
    const size = (stock[head] ?? stock[0])?.laser?.size ?? null;
    return gear.lasers
      .filter((l) => (size === null || l.size === size) && (!l.onlyFor || ship.className.startsWith(l.onlyFor)))
      .map((l) => ({ value: l.className, labelKey: '', label: l.name }));
  }
  protected pickLaser(i: number, j: number, className: string | null): void {
    const rig = this.notes().rigs[i];
    this.setRig(i, { ...rig, heads: rig.heads.map((h, x) => (x === j ? { ...h, laser: className ?? '' } : h)) });
  }
  protected pickModule(i: number, j: number, k: number, className: string | null): void {
    const rig = this.notes().rigs[i];
    this.setRig(i, {
      ...rig,
      heads: rig.heads.map((h, x) => (x === j ? { ...h, modules: Array.from({ length: Math.max(h.modules.length, k + 1) }, (_, y) => (y === k ? (className ?? '') : (h.modules[y] ?? ''))) } : h)),
    });
  }
}
