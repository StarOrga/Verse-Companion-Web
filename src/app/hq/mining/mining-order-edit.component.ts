import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ScQtyStepperComponent } from '../../shared/qty-stepper/qty-stepper.component';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { ScSegmentOption, ScSegmentedComponent } from '../../shared/segmented-control.component';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { FriendsService } from '../../social/friends.service';
import { HQ_ROOT, codexRefinery, hqMining } from '../hq-routes';
import { estimate, refineFee, refinedScu, suggestedMinutes } from './mining-proto.calc';
import { CREW_ROLES, MINING_MATERIALS, REFINERIES, REFINING_METHODS, materialById, methodById, unitOf, usesRefinery } from './mining-proto.data';
import { MiningPayoutTableComponent } from './mining-payout-table.component';
import { MiningProtoStore, newId } from './mining-proto.store';
import { CrewMember, CrewRole, Expense, OrderLine, ShareMode, WorkOrder, WorkOrderKind } from './mining-proto.types';
import { MiningNumberPipe, SampleTagComponent } from './mining-proto.ui';

/**
 * PROTOTYPE (concept/mining-crew-ops): "Neuer Crew-Auftrag" — one page, five
 * numbered sections top to bottom (Art → Crew → Ausbeute → Raffinerie → Kosten
 * & Aufteilung), the payout table live at the end so every input shows its
 * effect. Saving writes to localStorage only.
 */
@Component({
  selector: 'sc-mining-order-edit',
  standalone: true,
  imports: [
    RouterLink, TranslatePipe, ScActionDirective, PageHeaderComponent, ScQtyStepperComponent, ScSelectComponent,
    ScSegmentedComponent, ScTooltipDirective, MiningPayoutTableComponent, MiningNumberPipe, SampleTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header
      [crumbs]="crumbs"
      [eyebrow]="'mining.list.title' | translate"
      [title]="'mining.edit.title' | translate"
      [subtitle]="'mining.edit.subtitle' | translate" />

    <form class="form" (submit)="$event.preventDefault(); save()">
      <!-- 1 · Art -->
      <section class="sc-card sec" aria-labelledby="mo-kind">
        <h2 id="mo-kind" class="sec-h"><span class="n">1</span>{{ 'mining.edit.sec.kind' | translate }}</h2>
        <sc-segmented [options]="kinds" [value]="kind()" [ariaLabel]="'mining.edit.sec.kind' | translate" (valueChange)="setKind($any($event))" />
        <p class="hint">{{ 'mining.edit.kindHint.' + kind() | translate }}</p>
        <label class="field">
          <span class="f-label">{{ 'mining.edit.name' | translate }}</span>
          <input class="sc-input" type="text" maxlength="60" [value]="name()" (input)="name.set($any($event.target).value)"
            [placeholder]="'mining.edit.namePlaceholder' | translate" />
        </label>
      </section>

      <!-- 2 · Crew -->
      <section class="sc-card sec" aria-labelledby="mo-crew">
        <h2 id="mo-crew" class="sec-h"><span class="n">2</span>{{ 'mining.edit.sec.crew' | translate }}</h2>
        <ul class="crew">
          @for (m of crew(); track m.id) {
            <li class="crew-row">
              <span class="who">
                <span class="avatar" aria-hidden="true">{{ initial(m) }}</span>
                <span class="who-name">{{ m.isOwner ? ('mining.crew.you' | translate) : m.name }}</span>
                @if (!m.isOwner && !m.userId) { <span class="guest">{{ 'mining.crew.guest' | translate }}</span> }
              </span>
              <sc-select class="role" [options]="roleOptions" [value]="m.role" [allowEmpty]="false"
                [ariaLabel]="'mining.crew.roleOf' | translate: { name: m.isOwner ? ('mining.crew.you' | translate) : m.name }"
                (valueChange)="patchMember(m.id, { role: $any($event) })" />
              @if (shareMode() === 'custom') {
                <sc-qty-stepper [value]="m.shares" [min]="0" [max]="20"
                  [lessLabel]="'mining.crew.sharesLess' | translate" [moreLabel]="'mining.crew.sharesMore' | translate"
                  [groupLabel]="'mining.crew.shares' | translate" (valueChange)="patchMember(m.id, { shares: $event })" />
              }
              @if (!m.isOwner) {
                <button type="button" scAction tier="tertiary" tone="danger" [attr.aria-label]="'mining.crew.remove' | translate: { name: m.name }"
                  [scTooltip]="'mining.crew.remove' | translate: { name: m.name }" scTooltipTier="label" (click)="removeMember(m.id)">
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" /></svg>
                </button>
              }
            </li>
          }
        </ul>
        <div class="add-row">
          <sc-select class="grow" [options]="friendOptions()" [value]="pickedFriend()" [placeholderKey]="friendOptions().length ? 'mining.crew.pickFriend' : 'mining.crew.noFriends'"
            [disabled]="!friendOptions().length" [ariaLabel]="'mining.crew.pickFriend' | translate" (valueChange)="pickedFriend.set($event)" />
          <button type="button" scAction tier="secondary" [disabled]="!pickedFriend()" (click)="addFriend()">{{ 'mining.crew.addFriend' | translate }}</button>
        </div>
        <div class="add-row">
          <input class="sc-input grow" type="text" maxlength="40" [value]="guestName()" (input)="guestName.set($any($event.target).value)"
            (keydown.enter)="$event.preventDefault(); addGuest()" [placeholder]="'mining.crew.guestPlaceholder' | translate"
            [attr.aria-label]="'mining.crew.guestPlaceholder' | translate" />
          <button type="button" scAction tier="secondary" [disabled]="!guestName().trim()" (click)="addGuest()">{{ 'mining.crew.addGuest' | translate }}</button>
        </div>
      </section>

      <!-- 3 · Ausbeute -->
      <section class="sc-card sec" aria-labelledby="mo-lines">
        <h2 id="mo-lines" class="sec-h"><span class="n">3</span>{{ 'mining.edit.sec.lines' | translate }} <sc-sample-tag /></h2>
        <ul class="lines">
          @for (l of lines(); track $index; let i = $index) {
            <li class="line-row">
              <sc-select class="grow" [options]="materialOptions()" [value]="l.materialId" [allowEmpty]="false"
                [ariaLabel]="'mining.edit.material' | translate" (valueChange)="patchLine(i, { materialId: $event ?? l.materialId })" />
              <label class="qty">
                <input class="sc-input" type="number" min="0" [attr.max]="unit() === 'cscu' ? 99999 : 9999" [value]="l.scu"
                  (input)="patchLine(i, { scu: toNum($any($event.target).value) })" [attr.aria-label]="'mining.edit.qty' | translate" />
                <span class="unit">{{ 'mining.unit.' + unit() | translate }}</span>
              </label>
              <span class="yield">
                @if (refines()) {
                  → {{ refinedOf(l) | mpNum }} {{ 'mining.unit.scu' | translate }}
                }
                <span class="worth">{{ worthOf(l) | mpNum }} aUEC</span>
              </span>
              <button type="button" scAction tier="tertiary" tone="danger" [disabled]="lines().length === 1"
                [attr.aria-label]="'mining.edit.removeLine' | translate" [scTooltip]="'mining.edit.removeLine' | translate" scTooltipTier="label" (click)="removeLine(i)">
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" /></svg>
              </button>
            </li>
          }
        </ul>
        <button type="button" scAction tier="secondary" (click)="addLine()">{{ 'mining.edit.addLine' | translate }}</button>
      </section>

      <!-- 4 · Raffinerie (ship only) -->
      @if (refines()) {
        <section class="sc-card sec" aria-labelledby="mo-ref">
          <h2 id="mo-ref" class="sec-h"><span class="n">4</span>{{ 'mining.edit.sec.refinery' | translate }} <sc-sample-tag /></h2>
          <div class="grid2">
            <div class="field">
              <span class="f-label">{{ 'mining.edit.refinery' | translate }}</span>
              <sc-select [options]="refineryOptions" [value]="refineryId()" [allowEmpty]="false" [ariaLabel]="'mining.edit.refinery' | translate" (valueChange)="refineryId.set($event)" />
            </div>
            <div class="field">
              <span class="f-label">{{ 'mining.edit.method' | translate }}</span>
              <sc-select [options]="methodOptions" [value]="methodId()" [allowEmpty]="false" [ariaLabel]="'mining.edit.method' | translate" (valueChange)="methodId.set($event)" />
            </div>
          </div>
          @if (method(); as me) {
            <p class="method-facts">
              <span>{{ 'mining.ref.yield' | translate }} <b>{{ 'mining.tier.' + me.yieldTier | translate }}</b></span>
              <span>{{ 'mining.ref.cost' | translate }} <b>{{ 'mining.tierCost.' + me.costTier | translate }}</b></span>
              <span>{{ 'mining.ref.speed' | translate }} <b>{{ 'mining.tierSpeed.' + me.speedTier | translate }}</b></span>
              <a class="ref-link" [routerLink]="refineryLink">{{ 'mining.edit.compareMethods' | translate }}</a>
            </p>
          }
          <div class="timer-row">
            <label class="field">
              <span class="f-label">{{ 'mining.edit.timer' | translate }}</span>
              <span class="qty">
                <input class="sc-input" type="number" min="0" max="9999" [value]="minutes() || ''" [placeholder]="suggested()" (input)="minutes.set(toNum($any($event.target).value))" />
                <span class="unit">{{ 'mining.unit.min' | translate }}</span>
              </span>
            </label>
            <button type="button" scAction tier="secondary" (click)="minutes.set(suggested())">
              {{ 'mining.edit.useSuggestion' | translate: { min: suggested() } }}
            </button>
          </div>
          <p class="hint">{{ 'mining.edit.timerHint' | translate }}</p>
        </section>
      }

      <!-- 5 · Kosten & Aufteilung -->
      <section class="sc-card sec" aria-labelledby="mo-split">
        <h2 id="mo-split" class="sec-h"><span class="n">{{ refines() ? 5 : 4 }}</span>{{ 'mining.edit.sec.split' | translate }}</h2>
        <h3 class="sub-h">{{ 'mining.edit.expenses' | translate }}</h3>
        @if (expenses().length) {
          <ul class="lines">
            @for (e of expenses(); track e.id) {
              <li class="line-row exp">
                <span class="grow">{{ e.label }}</span>
                <span class="worth">{{ e.amount | mpNum }} aUEC</span>
                <span class="claim">{{ 'mining.edit.paidBy' | translate: { name: memberName(e.claimantId) ?? ('mining.crew.you' | translate) } }}</span>
                <button type="button" scAction tier="tertiary" tone="danger" [attr.aria-label]="'mining.edit.removeExpense' | translate"
                  [scTooltip]="'mining.edit.removeExpense' | translate" scTooltipTier="label" (click)="removeExpense(e.id)">
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" /></svg>
                </button>
              </li>
            }
          </ul>
        }
        <div class="add-row exp-add">
          <input class="sc-input grow" type="text" maxlength="40" [value]="expLabel()" (input)="expLabel.set($any($event.target).value)"
            [placeholder]="'mining.edit.expenseLabel' | translate" [attr.aria-label]="'mining.edit.expenseLabel' | translate" />
          <span class="qty">
            <input class="sc-input" type="number" min="0" [value]="expAmount() || ''" (input)="expAmount.set(toNum($any($event.target).value))"
              [attr.aria-label]="'mining.edit.expenseAmount' | translate" placeholder="0" />
            <span class="unit">aUEC</span>
          </span>
          <sc-select [options]="claimantOptions()" [value]="expClaimant() ?? crew()[0]?.id ?? null" [allowEmpty]="false" [ariaLabel]="'mining.edit.claimant' | translate" (valueChange)="expClaimant.set($event)" />
          <button type="button" scAction tier="secondary" [disabled]="!expLabel().trim() || !expAmount()" (click)="addExpense()">{{ 'mining.edit.addExpense' | translate }}</button>
        </div>

        <h3 class="sub-h">{{ 'mining.edit.splitMode' | translate }}</h3>
        <sc-segmented variant="chips" [options]="splitModes" [value]="shareMode()" [ariaLabel]="'mining.edit.splitMode' | translate" (valueChange)="shareMode.set($any($event))" />
        <p class="hint">{{ 'mining.split.hint.' + shareMode() | translate }}</p>
        <sc-mining-payout-table [order]="draft()" [est]="est()" />
      </section>

      <div class="actions sc-dock-phone">
        <a scAction tier="secondary" [routerLink]="listLink">{{ 'mining.edit.cancel' | translate }}</a>
        <button type="submit" scAction tier="primary" [disabled]="!canSave()">{{ 'mining.edit.save' | translate }}</button>
      </div>
    </form>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .sc-table-scroll { max-width: 100%; min-width: 0; }
    .form { display: grid; gap: 16px; margin-top: 16px; }
    .sec { display: flex; flex-direction: column; gap: 12px; padding: 16px 20px; min-width: 0; }
    .sec-h { display: flex; align-items: center; gap: 12px; margin: 0; font-family: var(--sc-font-display); font-size: 1.0625rem; color: var(--sc-fg-0); font-weight: 600; }
    .sec-h sc-sample-tag { margin-left: auto; }
    .n { display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 999px; border: 1px solid var(--sc-accent); color: var(--sc-accent); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .sub-h { margin: 8px 0 0; font-size: max(0.8125rem, var(--sc-fs-floor)); color: var(--sc-fg-2); text-transform: uppercase; letter-spacing: 0.06em; font-weight: 400; }
    .hint { margin: 0; color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); max-width: var(--sc-measure); }
    .field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .f-label { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .crew, .lines { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .crew-row, .line-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 0; border-bottom: 1px solid var(--sc-border); }
    .who { display: flex; align-items: center; gap: 8px; flex: 1 1 180px; min-width: 0; }
    .avatar { display: inline-grid; place-items: center; width: 32px; height: 32px; border-radius: 999px; background: var(--sc-bg-3); color: var(--sc-accent); font-weight: 600; }
    .who-name { color: var(--sc-fg-0); overflow-wrap: anywhere; }
    .guest { padding: 0 8px; border: 1px solid var(--sc-border); border-radius: 999px; color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .role { width: 180px; }
    .sec > button[scAction] { align-self: flex-start; }
    .add-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .grow { flex: 1 1 200px; min-width: 0; }
    .qty { display: inline-flex; align-items: center; gap: 8px; }
    .qty .sc-input { width: 112px; text-align: right; font-variant-numeric: tabular-nums; }
    .unit { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); min-width: 3ch; }
    .yield { display: flex; flex-direction: column; align-items: flex-end; min-width: 120px; color: var(--sc-fg-1); font-variant-numeric: tabular-nums; }
    .worth { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); font-variant-numeric: tabular-nums; }
    .claim { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .method-facts { display: flex; gap: 16px; flex-wrap: wrap; margin: 0; color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .method-facts b { color: var(--sc-fg-0); font-weight: 600; }
    .ref-link { color: var(--sc-accent); margin-left: auto; }
    .timer-row { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
    .actions { display: flex; justify-content: flex-end; gap: 8px; }
    @media (max-width: 720px) {
      .sec { padding: 12px 16px; }
      .grid2 { grid-template-columns: 1fr; }
      .role { width: auto; flex: 1 1 140px; }
      .yield { min-width: 0; align-items: flex-start; }
      .ref-link { margin-left: 0; }
    }
  `],
})
export class MiningOrderEditComponent {
  private readonly store = inject(MiningProtoStore);
  private readonly router = inject(Router);
  private readonly friends = inject(FriendsService);

  protected readonly listLink = hqMining;
  protected readonly refineryLink = codexRefinery;
  protected readonly crumbs = [
    { labelKey: 'hq.title', link: HQ_ROOT },
    { labelKey: 'mining.list.title', link: hqMining },
  ];
  protected readonly kinds: readonly ScSegmentOption[] = (['ship', 'roc', 'fps', 'salvage'] as const).map((k) => ({ value: k, labelKey: `mining.kind.${k}` }));
  protected readonly splitModes: readonly ScSegmentOption[] = (['equal', 'role', 'custom'] as const).map((k) => ({ value: k, labelKey: `mining.split.${k}` }));
  protected readonly roleOptions: readonly ScSelectOption[] = CREW_ROLES.map((r) => ({ value: r, labelKey: `mining.role.${r}` }));
  protected readonly refineryOptions: readonly ScSelectOption[] = REFINERIES.map((r) => ({ value: r.id, labelKey: '', label: r.name }));
  protected readonly methodOptions: readonly ScSelectOption[] = REFINING_METHODS.map((m) => ({ value: m.id, labelKey: '', label: m.name }));

  protected readonly kind = signal<WorkOrderKind>('ship');
  protected readonly name = signal('');
  protected readonly crew = signal<readonly CrewMember[]>([{ id: newId(), name: '', userId: null, isOwner: true, role: 'pilot', shares: 1, paid: false }]);
  protected readonly lines = signal<readonly OrderLine[]>([{ materialId: 'quantanium', scu: 12 }]);
  protected readonly refineryId = signal<string | null>(REFINERIES[0].id);
  protected readonly methodId = signal<string | null>('dinyx');
  protected readonly minutes = signal(0);
  protected readonly expenses = signal<readonly Expense[]>([]);
  protected readonly shareMode = signal<ShareMode>('equal');

  protected readonly pickedFriend = signal<string | null>(null);
  protected readonly guestName = signal('');
  protected readonly expLabel = signal('');
  protected readonly expAmount = signal(0);
  protected readonly expClaimant = signal<string | null>(null);

  protected readonly refines = computed(() => usesRefinery(this.kind()));
  protected readonly unit = computed(() => unitOf(this.kind()));
  protected readonly method = computed(() => methodById(this.methodId()));
  protected readonly materialOptions = computed<readonly ScSelectOption[]>(() =>
    MINING_MATERIALS.filter((m) => m.kinds.includes(this.kind())).map((m) => ({ value: m.id, labelKey: '', label: m.name })),
  );
  protected readonly friendOptions = computed<readonly ScSelectOption[]>(() => {
    const taken = new Set(this.crew().map((m) => m.userId).filter(Boolean));
    return this.friends.graph().friends
      .filter((f) => !taken.has(f.user_id))
      .map((f) => ({ value: f.user_id, labelKey: '', label: f.display_name || f.username || '—' }));
  });
  protected readonly claimantOptions = computed<readonly ScSelectOption[]>(() =>
    this.crew().map((m) => (m.isOwner ? { value: m.id, labelKey: 'mining.crew.you' } : { value: m.id, labelKey: '', label: m.name })),
  );

  protected readonly draft = computed<WorkOrder>(() => ({
    id: 'draft',
    createdAt: new Date().toISOString(),
    kind: this.kind(),
    name: this.name().trim() || this.defaultName(),
    crew: this.crew(),
    lines: this.lines().filter((l) => l.scu > 0),
    refineryId: this.refines() ? this.refineryId() : null,
    methodId: this.refines() ? this.methodId() : null,
    refineStartedAt: null,
    refineMinutes: this.refines() ? this.minutes() || this.suggested() : 0,
    expenses: this.expenses(),
    shareMode: this.shareMode(),
    soldFor: null,
    status: this.refines() ? 'refining' : 'collected',
  }));
  protected readonly est = computed(() => estimate(this.draft()));
  protected readonly suggested = computed(() => suggestedMinutes({ kind: this.kind(), lines: this.lines(), methodId: this.methodId() }));
  protected readonly fee = computed(() => refineFee(this.draft()));
  protected readonly canSave = computed(() => this.draft().lines.length > 0 && this.crew().length > 0);

  constructor() {
    if (!this.friends.graph().friends.length) void this.friends.load();
  }

  protected setKind(k: WorkOrderKind): void {
    this.kind.set(k);
    const first = MINING_MATERIALS.find((m) => m.kinds.includes(k));
    this.lines.set([{ materialId: first?.id ?? '', scu: unitOf(k) === 'cscu' ? 100 : 12 }]);
    const defaultRole: CrewRole = k === 'salvage' ? 'salvager' : k === 'ship' ? 'pilot' : 'miner';
    this.crew.update((c) => c.map((m) => (m.isOwner ? { ...m, role: defaultRole } : m)));
  }

  protected initial(m: CrewMember): string {
    return (m.isOwner ? '★' : m.name.trim().charAt(0) || '?').toUpperCase();
  }

  protected patchMember(id: string, patch: Partial<CrewMember>): void {
    this.crew.update((c) => c.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }
  protected removeMember(id: string): void {
    this.crew.update((c) => c.filter((m) => m.id !== id));
    this.expenses.update((e) => e.filter((x) => x.claimantId !== id));
  }
  protected addFriend(): void {
    const f = this.friends.graph().friends.find((x) => x.user_id === this.pickedFriend());
    if (!f) return;
    this.crew.update((c) => [...c, { id: newId(), name: f.display_name || f.username || '—', userId: f.user_id, isOwner: false, role: this.defaultRole(), shares: 1, paid: false }]);
    this.pickedFriend.set(null);
  }
  protected addGuest(): void {
    const n = this.guestName().trim();
    if (!n) return;
    this.crew.update((c) => [...c, { id: newId(), name: n, userId: null, isOwner: false, role: this.defaultRole(), shares: 1, paid: false }]);
    this.guestName.set('');
  }

  protected patchLine(i: number, patch: Partial<OrderLine>): void {
    this.lines.update((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }
  protected addLine(): void {
    const used = new Set(this.lines().map((l) => l.materialId));
    const next = MINING_MATERIALS.find((m) => m.kinds.includes(this.kind()) && !used.has(m.id));
    this.lines.update((ls) => [...ls, { materialId: next?.id ?? ls[0].materialId, scu: 0 }]);
  }
  protected removeLine(i: number): void {
    this.lines.update((ls) => ls.filter((_, j) => j !== i));
  }
  protected refinedOf(l: OrderLine): number {
    return refinedScu(this.draft(), l);
  }
  protected worthOf(l: OrderLine): number {
    return Math.round(refinedScu(this.draft(), l) * (materialById(l.materialId)?.price ?? 0));
  }

  protected addExpense(): void {
    const claimant = this.expClaimant() ?? this.crew()[0]?.id;
    if (!claimant || !this.expLabel().trim() || !this.expAmount()) return;
    this.expenses.update((e) => [...e, { id: newId(), label: this.expLabel().trim(), amount: Math.round(this.expAmount()), claimantId: claimant }]);
    this.expLabel.set('');
    this.expAmount.set(0);
  }
  protected removeExpense(id: string): void {
    this.expenses.update((e) => e.filter((x) => x.id !== id));
  }
  protected memberName(id: string): string | null {
    const m = this.crew().find((x) => x.id === id);
    return m ? (m.isOwner ? null : m.name) : '—';
  }

  protected toNum(v: string): number {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  protected save(): void {
    if (!this.canSave()) return;
    const d = this.draft();
    const id = this.store.create({ ...d, refineStartedAt: this.refines() ? new Date().toISOString() : null });
    void this.router.navigate([hqMining, id]);
  }

  private defaultRole(): CrewRole {
    return this.kind() === 'salvage' ? 'salvager' : this.kind() === 'ship' ? 'turret' : 'miner';
  }
  private defaultName(): string {
    const top = [...this.lines()].sort((a, b) => b.scu - a.scu)[0];
    return materialById(top?.materialId ?? '')?.name ?? '—';
  }
}
