import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ScDatePipe } from '../../../core/locale/sc-date.pipe';
import { logWarn } from '../../../core/log';
import { ScActionDirective } from '../../../shared/action/sc-action.directive';
import { ScConfirmService } from '../../../shared/dialog/sc-confirm.service';
import { PageCrumb } from '../../../shared/page-header/nav-origin.service';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';
import { ScSelectComponent, ScSelectOption } from '../../../shared/sc-select.component';
import { ScSegmentOption, ScSegmentedComponent } from '../../../shared/segmented-control.component';
import { FriendsService } from '../../../social/friends.service';
import { hqIndustry, hqMiningOrder, hqSession } from '../../hq-routes';
import { formatDuration } from '../../mining/data/work-order-payout';
import { WorkOrderPricesService } from '../../mining/data/work-order-prices.service';
import { CREW_ROLES, MATERIALS, REFINERIES, REFINING_METHODS, isRefinable, materialById, methodById, refineryById } from '../../mining/data/work-order-reference';
import { MAX_AUEC, ShareMode, WorkOrder } from '../../mining/data/work-order.types';
import { WorkOrdersService } from '../../mining/data/work-orders.service';
import { MINING_HQ_CRUMB, MINING_PLAN_CRUMB } from '../../mining/mining-orders.component';
import { MINING_HOST_STYLES, MINING_SECTION_STYLES, MiningNumberPipe, wireMiningPage } from '../../mining/mining.ui';
import { IndustryGearService } from '../data/industry-gear.service';
import { IndustryNotesService } from '../data/industry-notes.service';
import { parseSignal } from '../data/scan';
import { INDUSTRY_STYLES, ORE_OPTIONS, typed } from '../industry.ui';
import { CREW_POLL_MS, CrewSessionService } from './crew-session.service';
import { CrewSessionEntry, CrewSessionMember, EntryContent, JobData, RockData, WreckData, crewShares, formatCrewCode } from './crew-session.types';
import { orderMadeOf, orderOfJob } from './session-orders';

type EntryType = EntryContent['type'];
const TYPES: readonly EntryType[] = ['rock', 'job', 'wreck'];

/**
 * HQ > Shared session > one evening (`/hq/session/:id`): code and link, members with role and share, and the marked
 * rocks, refinery jobs and wrecks. It asks every five seconds for what changed while it is on screen. Shares are
 * percentages, never money; closing leads the owner to one crew work order per job, and the payout lives there.
 */
@Component({
  selector: 'sc-crew-session',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScDatePipe, MiningNumberPipe, PageHeaderComponent, ScActionDirective, ScSelectComponent, ScSegmentedComponent],
  providers: [MiningNumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (state(); as st) {
      <sc-page-header data-phone-crumb [crumbs]="crumbs" [eyebrow]="'industry.activity.' + st.session.kind | translate" [title]="st.session.name"
        [subtitle]="(open() ? 'industry.session.openSub' : 'industry.session.closedSub') | translate" [rememberAs]="st.session.name" />
      <div class="stack">
        @if (svc.actionError() ?? pollError(); as e) { <p class="err" role="alert">{{ e | translate }}</p> }
        <div class="cols">
          <section class="sc-card sec" aria-labelledby="cn-code" data-block="code">
            <h2 id="cn-code" class="sec-h">{{ (open() ? 'industry.session.invite' : 'industry.session.closed') | translate }}</h2>
            @if (open() && st.session.code; as code) {
              <p class="code" data-out="code">{{ format(code) }}</p>
              <div class="acts">
                <button type="button" scAction tier="primary" (click)="copy(code)" data-action="copy">{{ (copied() ? 'industry.session.copied' : 'industry.session.copy') | translate }}</button>
                @if (owner()) { <button type="button" scAction tier="secondary" [busy]="busy() === 'code'" (click)="renew()" data-action="renew">{{ 'industry.session.renew' | translate }}</button> }
              </div>
              <p class="hint">{{ 'industry.session.inviteHint' | translate }}</p>
            } @else { <p class="hint">{{ 'industry.session.closedBody' | translate }}</p> }
            <div class="acts">
              @if (st.session.einsatzId && owner()) { <a scAction tier="secondary" routerLink="/hq/plan" [queryParams]="{ einsatz: st.session.einsatzId }">{{ 'industry.session.toEinsatz' | translate }}</a> }
              @if (open() && owner()) { <button type="button" scAction tier="secondary" tone="danger" [busy]="busy() === 'close'" (click)="close()" data-action="close">{{ 'industry.session.close' | translate }}</button> }
              @if (open() && !owner()) { <button type="button" scAction tier="secondary" tone="danger" [busy]="busy() === 'leave'" (click)="leave()" data-action="leave">{{ 'industry.session.leave' | translate }}</button> }
            </div>
          </section>

          <section class="sc-card sec" aria-labelledby="cn-who" data-block="members">
            <h2 id="cn-who" class="sec-h">{{ 'industry.session.members' | translate: { n: here().length } }}</h2>
            @if (owner() && open()) {
              <sc-segmented variant="chips" [options]="modes" [value]="st.session.shareMode" [ariaLabel]="'industry.session.shareMode' | translate" (valueChange)="setMode($any($event))" data-in="mode" />
            } @else { <p class="small">{{ 'industry.session.shareMode' | translate }}: {{ 'mining.split.' + st.session.shareMode | translate }}</p> }
            <ul class="list">
              @for (m of st.members; track m.userId) {
                <li [attr.data-member]="m.userId" [class.gone]="m.leftAt">
                  <span class="main">{{ m.name || '–' }}@if (m.userId === svc.me()) { <span class="small"> ({{ 'mining.crew.you' | translate }})</span> }</span>
                  @if (m.userId === st.session.ownerId) { <span class="tag">{{ 'industry.session.owner' | translate }}</span> }
                  @if (m.leftAt) { <span class="small">{{ 'industry.session.left' | translate }}</span> }
                  @else {
                    @if (m.userId === svc.me() && open()) {
                      <sc-select class="role" [options]="roles" [value]="m.role" [allowEmpty]="false" [ariaLabel]="'industry.session.join.role' | translate" (valueChange)="setRole($event!)" data-in="role" />
                    } @else { <span class="tag">{{ 'mining.role.' + m.role | translate }}</span> }
                    @if (st.session.shareMode === 'custom' && owner() && open()) {
                      <input class="sc-input units" type="number" inputmode="decimal" min="0" max="9999.99" step="0.25" [value]="m.shares" [attr.aria-label]="'industry.session.units' | translate: { name: m.name }" (change)="setUnits(m, $any($event.target).value)" />
                    }
                    <span class="num" data-out="share">{{ share(m) * 100 | mpNum: 1 }} %</span>
                    @if (owner() && open() && m.userId !== svc.me()) { <button type="button" scAction tier="secondary" tone="danger" (click)="removeMember(m)">{{ 'industry.session.removeMember' | translate }}</button> }
                  }
                </li>
              }
            </ul>
            <p class="hint">{{ 'industry.session.shareHint' | translate }}</p>
          </section>
        </div>

        @if (open()) {
          <section class="sc-card sec" aria-labelledby="cn-add" data-block="add">
            <h2 id="cn-add" class="sec-h">{{ 'industry.session.add' | translate }}</h2>
            <sc-segmented variant="chips" [options]="forms" [value]="form()" [ariaLabel]="'industry.session.add' | translate" (valueChange)="pickedForm.set($any($event))" data-in="form" />
            @switch (form()) {
              @case ('rock') {
                <div class="fields">
                  <label class="field narrow"><span class="f-label">{{ 'industry.scan.signal' | translate }}</span><input class="sc-input" inputmode="numeric" maxlength="12" [value]="signalText()" (input)="signalText.set($any($event.target).value)" data-in="signal" /></label>
                  <div class="field"><span class="f-label">{{ 'industry.material' | translate }}</span><sc-select [options]="ores" [value]="ore()" placeholderKey="industry.session.unknownOre" [filterable]="true" [ariaLabel]="'industry.material' | translate" (valueChange)="ore.set($event)" data-in="ore" /></div>
                  <label class="field narrow"><span class="f-label">{{ 'industry.session.rocks' | translate }}</span><input class="sc-input" type="number" inputmode="numeric" min="1" max="99" [value]="rocks() ?? ''" (input)="rocks.set(num($any($event.target).value, 1, 99))" /></label>
                  <label class="field narrow"><span class="f-label">{{ 'industry.crack.mass' | translate }}</span><input class="sc-input" type="number" inputmode="decimal" min="0" [value]="mass() ?? ''" (input)="mass.set(num($any($event.target).value, 0, 10000000))" /></label>
                  <label class="field narrow"><span class="f-label">{{ 'industry.crack.resistance' | translate }}</span><input class="sc-input" type="number" inputmode="decimal" min="-100" max="100" [value]="resistance() ?? ''" (input)="resistance.set(num($any($event.target).value, -100, 100))" /></label>
                  <label class="field"><span class="f-label">{{ 'industry.session.note' | translate }}</span><input class="sc-input" maxlength="200" [value]="note()" (input)="note.set($any($event.target).value)" data-in="note" /></label>
                </div>
              }
              @case ('job') {
                @if (ownJobs().length) {
                  <div class="fields"><div class="field"><span class="f-label">{{ 'industry.session.fromOrder' | translate }}</span>
                    <sc-select [options]="ownJobs()" [value]="null" placeholderKey="industry.session.fromOrderNone" [ariaLabel]="'industry.session.fromOrder' | translate" (valueChange)="shareOrder($event)" data-in="order" /></div></div>
                }
                <div class="fields">
                  <div class="field"><span class="f-label">{{ 'mining.edit.refinery' | translate }}</span><sc-select [options]="refineries" [value]="refinery()" placeholderKey="industry.worth.noRefinery" [filterable]="true" [ariaLabel]="'mining.edit.refinery' | translate" (valueChange)="refinery.set($event)" data-in="refinery" /></div>
                  <div class="field"><span class="f-label">{{ 'mining.edit.method' | translate }}</span><sc-select [options]="methods" [value]="method()" placeholderKey="industry.crack.empty" [ariaLabel]="'mining.edit.method' | translate" (valueChange)="method.set($event)" /></div>
                  <label class="field narrow"><span class="f-label">{{ 'industry.session.minutes' | translate }}</span><input class="sc-input" type="number" inputmode="numeric" min="1" [value]="minutes() ?? ''" (input)="minutes.set(num($any($event.target).value, 1, 20160))" data-in="minutes" /></label>
                  <label class="field narrow"><span class="f-label">{{ 'industry.worth.fee' | translate }}</span><input class="sc-input" type="number" inputmode="numeric" min="0" [value]="fee() ?? ''" (input)="fee.set(num($any($event.target).value, 0, maxAuec))" /></label>
                  <div class="field"><span class="f-label">{{ 'industry.material' | translate }}</span><sc-select [options]="jobMaterials()" [value]="jobMaterial()" placeholderKey="industry.crack.empty" [filterable]="true" [ariaLabel]="'industry.material' | translate" (valueChange)="jobMaterial.set($event)" data-in="job-material" /></div>
                  <label class="field narrow"><span class="f-label">{{ 'industry.worth.raw' | translate }}</span><input class="sc-input" type="number" inputmode="decimal" min="0" [value]="jobScu() ?? ''" (input)="jobScu.set(num($any($event.target).value, 0.01, 1000000))" data-in="job-scu" /></label>
                </div>
              }
              @default {
                <div class="fields">
                  <div class="field"><span class="f-label">{{ 'industry.wreck.wreck' | translate }}</span><sc-select [options]="wrecks()" [value]="wreckClass()" placeholderKey="industry.wreck.none" [filterable]="true" [ariaLabel]="'industry.wreck.wreck' | translate" (valueChange)="wreckClass.set($event)" data-in="wreck" /></div>
                  <label class="field narrow"><span class="f-label">RMC (SCU)</span><input class="sc-input" type="number" inputmode="decimal" min="0" [value]="rmc() ?? ''" (input)="rmc.set(num($any($event.target).value, 0, 1000000))" /></label>
                  <label class="field narrow"><span class="f-label">{{ 'industry.runs.cm' | translate }}</span><input class="sc-input" type="number" inputmode="decimal" min="0" [value]="cm() ?? ''" (input)="cm.set(num($any($event.target).value, 0, 1000000))" /></label>
                </div>
              }
            }
            <div class="acts"><button type="button" scAction tier="secondary" [busy]="busy() === 'add'" [disabled]="!content()" (click)="add()" data-action="add">{{ 'industry.session.addGo' | translate }}</button></div>
            <p class="hint">{{ 'industry.session.addHint' | translate }}</p>
          </section>
        }

        @for (g of groups(); track g.type) {
          <section class="sc-card sec" [attr.data-block]="g.type">
            <h2 class="sec-h">{{ 'industry.session.entries.' + g.type | translate }}</h2>
            <ul class="list">
              @for (e of g.entries; track e.id) {
                <li [attr.data-entry]="e.id" [class.done]="e.doneAt">
                  <label class="main check"><input type="checkbox" [checked]="!!e.doneAt" [disabled]="!open()" (change)="svc.done(id(), e.id, $any($event.target).checked)" [attr.aria-label]="'industry.session.done' | translate: { name: title(e) }" /><span>{{ title(e) }}</span></label>
                  @if (timer(e); as t) { <span class="num">{{ t.key | translate: t.params }}</span> }
                  @if (open() && (owner() || e.authorId === svc.me())) { <button type="button" scAction tier="secondary" tone="danger" (click)="removeEntry(e)">{{ 'industry.session.removeEntry' | translate }}</button> }
                  @if (!open() && owner() && e.type === 'job') {
                    @if (madeOf(e.data); as o) { <a class="lnk" [routerLink]="orderLink(o.id)" data-link="order">{{ 'industry.session.orderMade' | translate }} ›</a> }
                    @else { <button type="button" scAction tier="secondary" [busy]="busy() === e.id" (click)="makeOrder(e.id, e.data)" data-action="order">{{ 'industry.session.makeOrder' | translate }}</button> }
                  }
                  <p class="full small">{{ detail(e) }}{{ detail(e) ? ' · ' : '' }}{{ nameOf(e.authorId) }} · {{ e.changedAt | scDate: 'time' }}</p>
                </li>
              }
            </ul>
          </section>
        } @empty { <p class="hint" data-state="empty">{{ 'industry.session.noEntries' | translate }}</p> }
        <div class="acts"><a scAction tier="secondary" [routerLink]="boardLink">{{ 'industry.session.toBoard' | translate }}</a></div>
      </div>
    } @else {
      <sc-page-header data-phone-crumb [crumbs]="crumbs" [title]="'industry.session.title' | translate" />
      @if (loadError(); as e) {
        <div class="sc-card state error" role="alert" data-state="error">
          <p class="s-title">{{ e | translate }}</p>
          <div class="acts"><button type="button" scAction tier="secondary" (click)="poll()" data-action="retry">{{ 'errors.retry' | translate }}</button>
            <a scAction tier="secondary" [routerLink]="listLink">{{ 'industry.session.toList' | translate }}</a></div>
        </div>
      } @else { <div class="sc-card state" role="status" aria-busy="true" data-state="loading"><p class="hint">{{ 'industry.session.loading' | translate }}</p></div> }
    }
  `,
  styles: [MINING_HOST_STYLES, MINING_SECTION_STYLES, INDUSTRY_STYLES, `
    sc-page-header { display: block; margin-bottom: 24px; }
    /* ds-new: join code - two groups of four large characters, read out loud from across a room; StarUI has no code display. */
    .code { margin: 0; font-family: var(--sc-font-display); font-size: 2rem; letter-spacing: 0.08em; color: var(--sc-accent); font-variant-numeric: tabular-nums; }
    .role { min-width: 160px; font-weight: 400; }
    .units { width: 96px; }
    .gone { opacity: 0.6; }
    .check { display: inline-flex; align-items: center; gap: 12px; min-height: 36px; cursor: pointer; }
    .done .check span { text-decoration: line-through; color: var(--sc-fg-2); }
  `],
})
export class CrewSessionComponent {
  protected readonly svc = inject(CrewSessionService);
  private readonly orders = inject(WorkOrdersService);
  private readonly prices = inject(WorkOrderPricesService);
  private readonly friends = inject(FriendsService);
  private readonly gear = inject(IndustryGearService);
  private readonly confirm = inject(ScConfirmService);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslateService);
  private readonly fmt = inject(MiningNumberPipe);
  /** What was typed on "Check a rock" is offered as the start of a marked rock. */
  private readonly typedRock = inject(IndustryNotesService).notes();

  /** Route param of `/hq/session/:id`. */
  readonly id = input.required<string>();

  protected readonly crumbs: readonly PageCrumb[] = [MINING_HQ_CRUMB, MINING_PLAN_CRUMB, { labelKey: 'industry.session.title', link: hqSession }];
  protected readonly listLink = hqSession;
  protected readonly boardLink = hqIndustry('refinery');
  protected readonly orderLink = hqMiningOrder;
  protected readonly format = formatCrewCode;
  protected readonly num = typed;
  protected readonly maxAuec = MAX_AUEC;
  protected readonly ores = ORE_OPTIONS;
  protected readonly roles: readonly ScSelectOption[] = CREW_ROLES.map((r) => ({ value: r, labelKey: `mining.role.${r}` }));
  protected readonly modes: readonly ScSegmentOption[] = (['equal', 'role', 'custom'] as const).map((k) => ({ value: k, labelKey: `mining.split.${k}` }));
  protected readonly forms: readonly ScSegmentOption[] = TYPES.map((k) => ({ value: k, labelKey: `industry.session.form.${k}` }));
  protected readonly refineries: readonly ScSelectOption[] = REFINERIES.map((r) => ({ value: r.id, labelKey: '', label: r.name }));
  protected readonly methods: readonly ScSelectOption[] = REFINING_METHODS.map((m) => ({ value: m.id, labelKey: '', label: m.name }));

  protected readonly state = computed(() => this.svc.stateOf(this.id()));
  protected readonly open = computed(() => this.state()?.session.state === 'open');
  protected readonly owner = computed(() => this.state()?.session.ownerId === this.svc.me());
  protected readonly here = computed(() => this.state()?.members.filter((m) => !m.leftAt) ?? []);
  private readonly shareMap = computed(() => crewShares(this.state()?.members ?? [], this.state()?.session.shareMode ?? 'equal'));
  protected readonly groups = computed(() => {
    const list = this.state()?.entries ?? [];
    return TYPES.map((type) => ({ type, entries: list.filter((e) => e.type === type) })).filter((g) => g.entries.length);
  });

  protected readonly loadError = signal<string | null>(null);
  /** A read that failed while the page already shows something: the last state stays, with a line. */
  protected readonly pollError = signal<string | null>(null);
  protected readonly busy = signal<string | null>(null);
  protected readonly copied = signal(false);

  protected readonly pickedForm = signal<EntryType | null>(null);
  protected readonly form = computed<EntryType>(() => this.pickedForm() ?? (this.state()?.session.kind === 'salvage' ? 'wreck' : 'rock'));
  protected readonly signalText = signal(this.typedRock.signal);
  protected readonly ore = signal<string | null>(null);
  protected readonly rocks = signal<number | null>(null);
  protected readonly mass = signal(this.typedRock.rock.mass);
  protected readonly resistance = signal(this.typedRock.rock.resistance);
  protected readonly note = signal('');
  protected readonly refinery = signal<string | null>(null);
  protected readonly method = signal<string | null>(null);
  protected readonly minutes = signal<number | null>(null);
  protected readonly fee = signal<number | null>(null);
  protected readonly jobMaterial = signal<string | null>(null);
  protected readonly jobScu = signal<number | null>(null);
  protected readonly wreckClass = signal<string | null>(null);
  protected readonly rmc = signal<number | null>(null);
  protected readonly cm = signal<number | null>(null);

  protected readonly wrecks = computed<readonly ScSelectOption[]>(() => (this.gear.gear()?.wrecks ?? []).map((w) => ({ value: w.className, labelKey: '', label: w.name })));
  protected readonly jobMaterials = computed<readonly ScSelectOption[]>(() =>
    MATERIALS.filter((m) => m.id !== 'inert' && isRefinable(m) && (m.group === 'salvage') === (this.state()?.session.kind === 'salvage')).map((m) => ({ value: m.id, labelKey: '', label: m.name })),
  );
  /** The reader's own jobs that still lie in a refinery. */
  protected readonly ownJobs = computed<readonly ScSelectOption[]>(() =>
    this.orders.orders().filter((o) => (o.status === 'refining' || o.status === 'ready') && o.refineStartedAt).map((o) => ({ value: o.id, labelKey: '', label: [o.name, refineryById(o.refineryId)?.name].filter(Boolean).join(' · ') })),
  );
  /** What the form holds, or null while it says nothing yet. */
  protected readonly content = computed<EntryContent | null>(() => {
    switch (this.form()) {
      case 'rock': {
        const data: RockData = { signal: parseSignal(this.signalText()), mass: this.mass(), resistance: this.resistance(), instability: null, materialId: this.ore(), rocks: this.rocks(), note: this.note().trim() };
        return data.signal !== null || data.materialId || data.mass !== null || data.note ? { type: 'rock', data } : null;
      }
      case 'job': {
        const material = this.jobMaterial();
        const scu = this.jobScu();
        if (!this.refinery() && !(material && scu)) return null;
        const data: JobData = { refineryId: this.refinery(), methodId: this.method(), startedAt: '', minutes: this.minutes(), fee: this.fee(), lines: material && scu ? [{ materialId: material, scu, quality: null }] : [] };
        return { type: 'job', data };
      }
      default: {
        const shipClass = this.wreckClass();
        const data: WreckData = { shipClass, label: this.wrecks().find((w) => w.value === shipClass)?.label ?? '', rmcScu: this.rmc(), cmScu: this.cm(), partsAuec: null };
        return shipClass ? { type: 'wreck', data } : null;
      }
    }
  });

  constructor() {
    wireMiningPage();
    this.svc.actionError.set(null);
    void this.gear.load();
    void this.prices.load();
    if (!this.friends.graph().friends.length) void this.friends.load();
    effect(() => {
      this.id();
      untracked(() => void this.poll());
    });
    const tick = () => this.tick();
    const timer = setInterval(tick, CREW_POLL_MS);
    document.addEventListener('visibilitychange', tick);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    });
  }

  private polling = false;
  /** Asks for what changed, while the page is on screen and the session is open (contract rule 10). */
  private tick(): void {
    if (document.visibilityState === 'visible' && this.open() && !this.polling) void this.poll();
  }
  protected async poll(): Promise<void> {
    this.polling = true;
    const id = this.id();
    const error = await this.svc.refresh(id);
    this.polling = false;
    if (id !== this.id()) return;
    this.loadError.set(this.state() ? null : error);
    this.pollError.set(this.state() ? error : null);
  }

  protected share(m: CrewSessionMember): number {
    return this.shareMap().get(m.userId) ?? 0;
  }
  protected nameOf(userId: string): string {
    return this.state()?.members.find((m) => m.userId === userId)?.name || '–';
  }
  protected title(e: CrewSessionEntry): string {
    if (e.type === 'rock') {
      const ore = e.data.materialId ? (materialById(e.data.materialId)?.name ?? e.data.materialId) : null;
      if (ore) return (e.data.rocks && e.data.rocks > 1 ? `${e.data.rocks} × ` : '') + ore;
      return e.data.signal !== null ? this.i18n.instant('industry.session.signalOf', { n: this.fmt.transform(e.data.signal) }) : e.data.note || '–';
    }
    if (e.type === 'job') return e.data.lines.map((l) => `${this.fmt.transform(l.scu, 2)} SCU ${materialById(l.materialId)?.name ?? l.materialId}`).join(', ') || refineryById(e.data.refineryId)?.name || '–';
    return e.data.label || e.data.shipClass || '–';
  }
  protected detail(e: CrewSessionEntry): string {
    const t = (key: string, n: number | null): string => (n === null ? '' : this.i18n.instant(`industry.session.${key}`, { n: this.fmt.transform(n, 1) }));
    const parts =
      e.type === 'rock' ? [e.data.materialId ? t('signalOf', e.data.signal) : '', t('massOf', e.data.mass), t('resistanceOf', e.data.resistance), e.data.materialId || e.data.signal !== null ? e.data.note : '']
      : e.type === 'job' ? [e.data.lines.length ? refineryById(e.data.refineryId)?.name : '', methodById(e.data.methodId)?.name]
      : [e.data.rmcScu !== null ? `${this.fmt.transform(e.data.rmcScu, 2)} SCU RMC` : '', e.data.cmScu !== null ? `${this.fmt.transform(e.data.cmScu, 2)} SCU CM` : ''];
    return parts.filter(Boolean).join(' · ');
  }
  protected timer(e: CrewSessionEntry): { key: string; params?: { h: number; m: number } } | null {
    if (e.type !== 'job' || !e.data.minutes || e.doneAt) return null;
    const left = Date.parse(e.data.startedAt) + e.data.minutes * 60_000 - Date.now();
    return left > 0 ? { key: 'mining.timer.left', params: formatDuration(left) } : { key: 'mining.timer.done' };
  }

  protected async copy(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(`${location.origin}${hqSession}#${code}`);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch (err) {
      logWarn('hq', 'session link could not be copied', err);
    }
  }
  protected renew(): Promise<void> {
    return this.run('code', () => this.svc.newCode(this.id()));
  }
  private async run(what: string, job: () => Promise<unknown>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(what);
    try {
      await job();
    } finally {
      this.busy.set(null);
    }
  }

  protected setMode(mode: ShareMode): void {
    void this.svc.shares(this.id(), mode, null);
  }
  protected setUnits(m: CrewSessionMember, raw: string): void {
    const units = typed(raw, 0, 9999.99);
    if (units !== null) void this.svc.shares(this.id(), 'custom', { [m.userId]: units });
  }
  protected setRole(role: string): void {
    void this.svc.role(this.id(), role as CrewSessionMember['role']);
  }

  protected add(): Promise<void> {
    const content = this.content();
    return this.run('add', async () => {
      if (!content) return;
      // A job typed here starts now: it was just handed in at the terminal.
      const entry: EntryContent = content.type === 'job' ? { type: 'job', data: { ...content.data, startedAt: new Date().toISOString() } } : content;
      if (!(await this.svc.put(this.id(), entry))) return;
      this.signalText.set('');
      this.note.set('');
      for (const s of [this.ore, this.refinery, this.method, this.jobMaterial, this.wreckClass]) s.set(null);
      for (const s of [this.rocks, this.mass, this.resistance, this.minutes, this.fee, this.jobScu, this.rmc, this.cm]) s.set(null);
    });
  }
  /** An own order goes in under its own id, so sharing it again updates the entry instead of adding one. */
  protected shareOrder(orderId: string | null): void {
    const o = orderId ? this.orders.byId(orderId) : undefined;
    if (!o?.refineStartedAt) return;
    const data: JobData = {
      refineryId: o.refineryId, methodId: o.methodId, startedAt: o.refineStartedAt, minutes: o.refineMinutes || null, fee: o.refineFeeTyped ? o.refineFee : null,
      lines: o.lines.map((l) => ({ materialId: l.materialId, scu: l.qty, quality: null })),
    };
    void this.run('add', () => this.svc.put(this.id(), { type: 'job', data }, o.id));
  }

  protected async removeEntry(e: CrewSessionEntry): Promise<void> {
    if (await this.confirm.confirm({ titleKey: 'industry.session.removeEntryTitle', params: { name: this.title(e) }, confirmKey: 'industry.session.removeEntry', tone: 'danger' })) await this.svc.removeEntry(this.id(), e.id, e.type);
  }
  protected async removeMember(m: CrewSessionMember): Promise<void> {
    if (await this.confirm.confirm({ titleKey: 'industry.session.removeMemberTitle', messageKey: 'industry.session.removeMemberBody', params: { name: m.name }, confirmKey: 'industry.session.removeMember', tone: 'danger' })) await this.svc.removeMember(this.id(), m.userId);
  }
  protected async leave(): Promise<void> {
    if (!(await this.confirm.confirm({ titleKey: 'industry.session.leaveTitle', messageKey: 'industry.session.leaveBody', confirmKey: 'industry.session.leave', tone: 'danger' }))) return;
    await this.run('leave', async () => {
      if (await this.svc.leave(this.id())) void this.router.navigateByUrl(hqSession);
    });
  }
  protected async close(): Promise<void> {
    if (!(await this.confirm.confirm({ titleKey: 'industry.session.closeTitle', messageKey: 'industry.session.closeBody', confirmKey: 'industry.session.close', tone: 'danger' }))) return;
    await this.run('close', () => this.svc.close(this.id()));
  }

  protected madeOf(job: JobData): WorkOrder | null {
    return orderMadeOf(job, this.orders.orders());
  }
  /** The work order of one job, with the crew of the session; the reader lands on it to check it. */
  protected makeOrder(entryId: string, job: JobData): Promise<void> {
    return this.run(entryId, async () => {
      const state = this.state();
      if (!state) return;
      const friends = new Set(this.friends.graph().friends.map((f) => f.user_id));
      const made = await this.orders.create(orderOfJob(state, job, this.orders.draft(state.session.kind === 'salvage' ? 'salvage' : 'ship'), friends, this.orders.orders(), (id) => this.prices.priceOf(id)));
      if (made) void this.router.navigate(hqMiningOrder(made.id));
      else this.svc.actionError.set(this.orders.saveError() ?? 'errors.generic');
    });
  }
}
