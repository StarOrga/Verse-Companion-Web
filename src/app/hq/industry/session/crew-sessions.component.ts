import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScDatePipe } from '../../../core/locale/sc-date.pipe';
import { ScActionDirective } from '../../../shared/action/sc-action.directive';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';
import { ScSelectComponent, ScSelectOption } from '../../../shared/sc-select.component';
import { ScSegmentOption, ScSegmentedComponent } from '../../../shared/segmented-control.component';
import { HqEinsatzService } from '../../data/hq-einsatz.service';
import { hqSession } from '../../hq-routes';
import { CREW_ROLES } from '../../mining/data/work-order-reference';
import { CrewRole } from '../../mining/data/work-order.types';
import { MINING_HQ_CRUMB, MINING_LIST_CRUMB, MINING_PLAN_CRUMB } from '../../mining/mining-orders.component';
import { MINING_HOST_STYLES, MINING_SECTION_STYLES, wireMiningPage } from '../../mining/mining.ui';
import { INDUSTRY_STYLES } from '../industry.ui';
import { CrewSessionService } from './crew-session.service';
import { CREW_SESSION_NAME_MAX, CrewSessionKind, formatCrewCode, readCrewCode } from './crew-session.types';

/**
 * HQ > Shared session (`/hq/session`): join with a code, start one, and the open sessions the reader is in. An
 * invitation is a link with the code behind the `#` (it reaches no server log): it fills the field, joining stays a click.
 */
@Component({
  selector: 'sc-crew-sessions',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScDatePipe, PageHeaderComponent, ScActionDirective, ScSelectComponent, ScSegmentedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header data-phone-crumb [crumbs]="crumbs" [title]="'industry.session.title' | translate" [subtitle]="'industry.session.subtitle' | translate" [rememberAs]="'industry.session.title' | translate" />
    <div class="stack">
      @if (svc.actionError(); as e) { <p class="err" role="alert">{{ e | translate }}</p> }
      <div class="cols">
        <section class="sc-card sec" aria-labelledby="cs-join" data-block="join">
          <h2 id="cs-join" class="sec-h">{{ 'industry.session.join.title' | translate }}</h2>
          <form class="stack" (submit)="$event.preventDefault(); join()">
            <div class="fields">
              <label class="field"><span class="f-label">{{ 'industry.session.join.code' | translate }}</span>
                <input class="sc-input code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-2345" [value]="code()" (input)="code.set($any($event.target).value)" data-in="code" /></label>
              <div class="field"><span class="f-label">{{ 'industry.session.join.role' | translate }}</span>
                <sc-select [options]="roles" [value]="role()" placeholderKey="industry.session.join.roleAny" [ariaLabel]="'industry.session.join.role' | translate" (valueChange)="role.set($any($event))" data-in="role" /></div>
            </div>
            <div class="acts"><button type="submit" scAction [tier]="parsed() ? 'primary' : 'secondary'" [busy]="busy() === 'join'" [disabled]="!parsed()" data-action="join">{{ 'industry.session.join.go' | translate }}</button></div>
            <p class="hint">{{ 'industry.session.join.hint' | translate }}</p>
          </form>
        </section>

        <section class="sc-card sec" aria-labelledby="cs-new" data-block="create">
          <h2 id="cs-new" class="sec-h">{{ 'industry.session.create.title' | translate }}</h2>
          <form class="stack" (submit)="$event.preventDefault(); create()">
            <div class="fields">
              <label class="field"><span class="f-label">{{ 'industry.session.create.name' | translate }}</span>
                <input class="sc-input" [maxLength]="nameMax" [value]="name()" (input)="name.set($any($event.target).value)" data-in="name" /></label>
              <div class="field"><span class="f-label">{{ 'industry.session.create.einsatz' | translate }}</span>
                <sc-select [options]="einsaetze()" [value]="einsatzId()" placeholderKey="industry.session.create.noEinsatz" [filterable]="true" [ariaLabel]="'industry.session.create.einsatz' | translate" (valueChange)="pickedEinsatz.set($event)" data-in="einsatz" /></div>
            </div>
            <sc-segmented variant="chips" [options]="kinds" [value]="kind()" [ariaLabel]="'industry.session.create.kind' | translate" (valueChange)="kind.set($any($event))" />
            <div class="acts"><button type="submit" scAction [tier]="parsed() ? 'secondary' : 'primary'" [busy]="busy() === 'create'" [disabled]="!name().trim()" data-action="create">{{ 'industry.session.create.go' | translate }}</button></div>
            <p class="hint">{{ 'industry.session.create.hint' | translate }}</p>
          </form>
        </section>
      </div>

      <section class="sc-card sec" aria-labelledby="cs-mine" data-block="mine">
        <h2 id="cs-mine" class="sec-h">{{ 'industry.session.mine' | translate }}</h2>
        @switch (svc.mineState()) {
          @case ('error') {
            <div class="state error" role="alert" data-state="error"><p class="hint">{{ (svc.mineError() ?? 'errors.generic') | translate }}</p>
              <button type="button" scAction tier="secondary" (click)="svc.loadMine()" data-action="retry">{{ 'errors.retry' | translate }}</button></div>
          }
          @case ('ready') {
            <ul class="list">
              @for (s of svc.mine(); track s.id) {
                <li><a class="main lnk" [routerLink]="[base, s.id]">{{ s.name }}</a><span class="tag">{{ 'industry.activity.' + s.kind | translate }}</span>
                  <span class="small">{{ 'industry.session.changed' | translate: { at: (s.changedAt | scDate: 'datetime') } }}</span></li>
              } @empty { <li class="hint" data-state="empty">{{ 'industry.session.none' | translate }}</li> }
            </ul>
          }
          @default { <p class="hint" role="status" aria-busy="true" data-state="loading">{{ 'industry.session.loading' | translate }}</p> }
        }
      </section>
    </div>
  `,
  styles: [MINING_HOST_STYLES, MINING_SECTION_STYLES, INDUSTRY_STYLES, `
    sc-page-header { display: block; margin-bottom: 24px; }
    .code { font-variant-numeric: tabular-nums; letter-spacing: 0.08em; text-transform: uppercase; }
  `],
})
export class CrewSessionsComponent {
  protected readonly svc = inject(CrewSessionService);
  private readonly einsatz = inject(HqEinsatzService);
  private readonly router = inject(Router);
  private readonly fragment = toSignal(inject(ActivatedRoute).fragment, { initialValue: null });

  /** `?einsatz=<id>`: start the session for this operation (the operation page links here). */
  readonly for = input<string | undefined>(undefined, { alias: 'einsatz' });

  protected readonly crumbs = [MINING_HQ_CRUMB, MINING_PLAN_CRUMB, MINING_LIST_CRUMB];
  protected readonly base = hqSession;
  protected readonly nameMax = CREW_SESSION_NAME_MAX;
  protected readonly roles: readonly ScSelectOption[] = CREW_ROLES.map((r) => ({ value: r, labelKey: `mining.role.${r}` }));
  protected readonly kinds: readonly ScSegmentOption[] = (['mining', 'salvage'] as const).map((k) => ({ value: k, labelKey: `industry.activity.${k}` }));

  protected readonly code = signal('');
  protected readonly role = signal<CrewRole | null>(null);
  protected readonly name = signal('');
  protected readonly kind = signal<CrewSessionKind>('mining');
  protected readonly pickedEinsatz = signal<string | null | undefined>(undefined);
  protected readonly busy = signal<'join' | 'create' | null>(null);
  protected readonly parsed = computed(() => readCrewCode(this.code()));
  protected readonly einsaetze = computed<readonly ScSelectOption[]>(() => this.einsatz.upcoming().map((e) => ({ value: e.id, labelKey: '', label: e.title || '—' })));
  protected readonly einsatzId = computed(() => {
    const picked = this.pickedEinsatz();
    return picked === undefined ? (this.einsaetze().find((e) => e.value === this.for())?.value ?? null) : picked;
  });

  constructor() {
    wireMiningPage();
    this.svc.actionError.set(null);
    void this.svc.loadMine();
    effect(() => {
      const code = readCrewCode(this.fragment());
      if (!code) return;
      this.code.set(formatCrewCode(code));
      // Read once: the code does not stay in the address, the history or a screenshot of it.
      void this.router.navigate([], { queryParamsHandling: 'preserve', replaceUrl: true });
    });
    // A session started from an operation carries its name, until the reader types one.
    effect(() => {
      const e = this.einsatz.upcoming().find((x) => x.id === this.for());
      if (e?.title) this.name.update((n) => n || e.title.slice(0, CREW_SESSION_NAME_MAX));
    });
  }

  protected async join(): Promise<void> {
    const code = this.parsed();
    if (!code || this.busy()) return;
    this.busy.set('join');
    const s = await this.svc.join(code, this.role());
    this.busy.set(null);
    if (s) void this.router.navigate([hqSession, s.id]);
  }
  protected async create(): Promise<void> {
    if (!this.name().trim() || this.busy()) return;
    this.busy.set('create');
    const s = await this.svc.create(this.name().trim(), this.kind(), this.einsatzId());
    this.busy.set(null);
    if (s) void this.router.navigate([hqSession, s.id]);
  }
}
