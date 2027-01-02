import { ChangeDetectionStrategy, Component, ElementRef, Injector, OnInit, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { HqEinsatzService } from '../hq/data/hq-einsatz.service';
import { HQ_EINSATZ_PARAM } from '../hq/hq-routes';
import { EinsatzSessionsComponent } from '../hq/industry/session/einsatz-sessions.component';
import { ScDatePipe } from '../core/locale/sc-date.pipe';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { ScSelectComponent, ScSelectOption } from '../shared/sc-select.component';
import { ScStepComponent, StepKind } from '../shared/step/sc-step.component';
import { edgeLabel } from './friends.types';
import { SocialService } from './social.service';
import { SocialEinsatzAccessComponent } from './social-einsatz-access.component';
import { SocialEinsatzSlotsComponent } from './social-einsatz-slots.component';
import { TeamsService } from './teams.service';
import { EinsatzCrew, RSVP_ANSWERS, RsvpAnswer, ShareAudience, ShareVerdict, SharedEinsatz, friendPath } from './social.types';

/** Takes no more answers, so nobody new is invited either. */
const isOver = (e: { status: string } | null): boolean => e?.status === 'done' || e?.status === 'archived';

type Audience = 'friend' | 'list' | 'team';

/** The picked option while it still exists (a friend or a group can go away meanwhile), else the first. */
function pickedOf(options: readonly ScSelectOption[], picked: string | null): string | null {
  return (options.find((o) => o.value === picked) ?? options[0])?.value ?? null;
}

/**
 * A shared Einsatz as the shared goal (#938). No goal entity of its own: the
 * owner picks one of their Einsatz and a friend, the friend gets the existing
 * share, and the crew view (`get_einsatz_crew`) shows slots and answers.
 * Every invitee sees every answer and slot by name (round 2 decision: names
 * for all); the server hides only people blocked with the viewer.
 */
@Component({
  selector: 'sc-social-einsatz',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, TranslatePipe, ScDatePipe, ScStepComponent, ScSelectComponent, ScActionDirective, SocialEinsatzSlotsComponent, SocialEinsatzAccessComponent, EinsatzSessionsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sc-card section" id="social-einsatz">
      <h2>{{ 'social.einsatz.title' | translate }}</h2>
      <p class="hint">{{ 'social.einsatz.hint' | translate }}</p>

      <ng-template #rsvpList let-crew>
        @if (crew.rsvps && crew.rsvps.length > 0) {
          <ul class="rsvps">
            @for (r of crew.rsvps; track r.user_id) {
              <li>
                <span class="who">{{ r.display_name ?? r.username }}</span>
                <span [class]="'ans-' + r.answer">{{ 'social.rsvp.' + r.answer | translate }}</span>
              </li>
            }
          </ul>
        } @else {
          <p class="empty-inline">{{ 'social.einsatz.noAnswers' | translate }}</p>
        }
      </ng-template>

      <ng-template #loadFailed let-key let-retry="retry">
        <div class="load-error" role="alert">
          <span>{{ key | translate }}</span>
          <button type="button" scAction tier="secondary" (click)="retry()">{{ 'errors.retry' | translate }}</button>
        </div>
      </ng-template>

      <h3>{{ 'social.einsatz.mine' | translate }}</h3>
      @if (audienceError(); as key) {
        <ng-container *ngTemplateOutlet="loadFailed; context: { $implicit: key, retry: reloadAudience }" />
      }
      @if (einsatzOptions().length === 0) {
        <p class="empty-inline">{{ 'social.einsatz.noneOwn' | translate }}</p>
      } @else if (audienceOptions().length === 0) {
        @if (!audienceError()) {
          <p class="empty-inline">{{ 'social.einsatz.noFriends' | translate }}</p>
        }
      } @else {
        <div class="pick">
          <sc-select [options]="einsatzOptions()" [value]="einsatzId()" [allowEmpty]="false"
                     [ariaLabel]="'social.einsatz.pickEinsatz' | translate" (valueChange)="pickEinsatz($event)" />
          @if (!closed()) {
            @if (audienceOptions().length > 1) {
              <sc-select [options]="audienceOptions()" [value]="audienceKind()" [allowEmpty]="false"
                         [ariaLabel]="'social.einsatz.pickAudience' | translate" (valueChange)="pickAudience($event)" />
            }
            @switch (audienceKind()) {
              @case ('team') {
                <sc-select [options]="teamOptions()" [value]="teamId()" [allowEmpty]="false"
                           [ariaLabel]="'social.einsatz.pickGroup' | translate" (valueChange)="team.set($event)" />
              }
              @case ('list') {
                <sc-select [options]="listOptions()" [value]="listId()" [allowEmpty]="false"
                           [ariaLabel]="'social.einsatz.pickList' | translate" (valueChange)="list.set($event)" />
              }
              @default {
                <sc-select [options]="friendOptions()" [value]="friendId()" [allowEmpty]="false"
                           [ariaLabel]="'social.einsatz.pickFriend' | translate" (valueChange)="friend.set($event)" />
              }
            }
            <button type="button" scAction tier="secondary" [busy]="social.busy()" (click)="invite()">
              {{ 'social.einsatz.invite' | translate }}
            </button>
          }
        </div>
        @if (closed()) {
          <p class="hint">{{ 'social.einsatz.closedNote' | translate }}</p>
        }
        @if (invited(); as v) {
          <p class="ok" role="status">{{ (v.verdict === 'created' ? 'social.einsatz.invitedName' : 'social.einsatz.alreadyName') | translate: { name: v.name } }}</p>
        }
        @if (social.error(); as key) { <p class="err" role="alert">{{ key | translate }}</p> }
        <sc-social-einsatz-access [einsatzId]="einsatzId()!" [title]="einsatzTitle()" [version]="shareVersion()" (revoked)="reloadCrew()" />
        @if (crewError(); as key) {
          <ng-container *ngTemplateOutlet="loadFailed; context: { $implicit: key, retry: reloadCrew }" />
        }
        @if (ownCrew(); as crew) {
          @if (!closed()) {
            <sc-social-einsatz-slots [einsatzId]="einsatzId()!" [crew]="crew" (saved)="onSlotsSaved($event)" />
          }
          <div class="crew" role="group" [attr.aria-label]="'social.einsatz.crew' | translate">
            <p class="counts">{{ 'social.einsatz.counts' | translate: crew.counts }}</p>
            <ng-container *ngTemplateOutlet="rsvpList; context: { $implicit: crew }" />
            <ul class="slots">
              @for (s of crew.slots; track s.id) {
                <li [class.open]="!s.taken">
                  <span>{{ s.label }}</span>
                  <span class="state">{{ s.taken ? (s.taker?.display_name ?? s.taker?.username ?? ('social.einsatz.taken' | translate)) : ('social.einsatz.open' | translate) }}</span>
                </li>
              }
            </ul>
          </div>
        }
      }

      <h3>{{ 'social.einsatz.withMe' | translate }}</h3>
      @if (social.loadErrors().einsaetze; as key) {
        <ng-container *ngTemplateOutlet="loadFailed; context: { $implicit: key, retry: reloadShared }" />
      } @else if (social.sharedEinsaetze().length === 0) {
        <p class="empty-inline">{{ 'social.einsatz.noneShared' | translate }}</p>
      }
      @if (social.sharedEinsaetze().length > 0) {
        <ul class="shared">
          @for (e of social.sharedEinsaetze(); track e.einsatz_id) {
            <li class="shared-row" [class.asked]="e.einsatz_id === asked()" [attr.data-einsatz]="e.einsatz_id">
              <strong>{{ e.title }}</strong>
              <span class="by">
                {{ 'social.einsatz.from' | translate }}
                <a [routerLink]="ownerPath(e)">{{ e.owner_name || e.owner_handle || '—' }}</a>
              </span>
              @if (e.group_names?.length) { <span class="by">{{ 'social.einsatz.viaGroups' | translate: { names: e.group_names!.join(', ') } }}</span> }
              @if (e.planned_at) { <span class="by when">{{ e.planned_at | scDate: 'datetime' }}</span> }
              @if (e.steps.length > 0) {
                <div class="steps" role="list" [attr.aria-label]="'social.einsatz.steps' | translate">
                  @for (s of e.steps; track s.ord) {
                    <sc-step [kind]="stepKind(s.kind)" [state]="s.state" [label]="s.label" [qty]="s.qty" [location]="s.location" />
                  }
                </div>
              }
              <p class="counts">{{ 'social.einsatz.counts' | translate: e.crew.counts }}</p>
              <ng-container *ngTemplateOutlet="rsvpList; context: { $implicit: e.crew }" />
              <ul class="slots">
                @for (s of e.crew.slots; track s.id) {
                  <li [class.open]="!s.taken">
                    <span>{{ s.label }}</span>
                    <span class="state">{{ s.mine ? ('social.einsatz.you' | translate) : s.taken ? (s.taker?.display_name ?? s.taker?.username ?? ('social.einsatz.taken' | translate)) : ('social.einsatz.open' | translate) }}</span>
                    @if (!s.taken && e.status !== 'done') {
                      <button type="button" scAction tier="secondary" (click)="take(e.einsatz_id, e.crew, s.id)">{{ 'social.einsatz.take' | translate }}</button>
                    }
                    @if (s.mine && e.status !== 'done') {
                      <button type="button" scAction tier="secondary" class="release" (click)="release(e.einsatz_id, e.crew)">{{ 'social.einsatz.release' | translate }}</button>
                    }
                  </li>
                }
              </ul>
              @if (e.status !== 'done') {
                <div class="answers" role="group" [attr.aria-label]="'social.einsatz.answer' | translate">
                  @for (a of answers; track a) {
                    <button type="button" scAction tier="secondary" [attr.aria-pressed]="e.crew.my_answer === a"
                            [class.on]="e.crew.my_answer === a" (click)="answer(e.einsatz_id, a, e.crew.my_slot)">
                      {{ 'social.rsvp.' + a | translate }}
                    </button>
                  }
                </div>
                <sc-einsatz-sessions [einsatzId]="e.einsatz_id" />
              }
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    h2 { margin: 0 0 6px; font-size: 1rem; font-family: var(--sc-font-display); letter-spacing: 0.04em; }
    h3 { margin: 16px 0 6px; font-size: 0.9rem; color: var(--sc-fg-1); }
    .hint, .empty-inline { color: var(--sc-fg-2); margin: 8px 0 0; }
    .empty-inline { font-style: italic; }
    .load-error, .err {
      padding: 10px 14px; border-radius: 4px; margin-top: 10px;
      background: rgba(248, 113, 113, 0.1); border: 1px solid var(--sc-danger); color: var(--sc-danger);
    }
    .load-error { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .ok { color: var(--sc-success); }
    .pick, .answers { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 12px; }
    .counts { color: var(--sc-fg-1); font-variant-numeric: tabular-nums; margin: 10px 0 4px; }
    ul { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .rsvps li, .slots li { display: flex; align-items: center; gap: 10px; justify-content: space-between; flex-wrap: wrap; border-bottom: 1px solid var(--sc-border); padding: 6px 0; }
    .slots li.open .state { color: var(--sc-warning); }
    .ans-yes { color: var(--sc-success); }
    .ans-no { color: var(--sc-fg-2); }
    .shared-row { padding: 10px 0; border-bottom: 1px solid var(--sc-border); }
    .shared-row.asked { border-left: 2px solid var(--sc-accent); padding-left: 12px; }
    .by { color: var(--sc-fg-2); margin-left: 8px; }
    .by a { color: var(--sc-accent); }
    .by a:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
    .steps { display: flex; flex-direction: column; margin-top: 8px; }
    .answers .on { border-color: var(--sc-accent); color: var(--sc-accent); }
    @media (pointer: coarse) { .answers button, .slots button { min-height: 48px; } }
  `],
})
export class SocialEinsatzComponent implements OnInit {
  readonly social = inject(SocialService);
  private readonly hq = inject(HqEinsatzService);
  private readonly teams = inject(TeamsService);

  readonly answers = RSVP_ANSWERS;

  /** `/social?einsatz=<id>`: the one shared operation the reader came for (the desktop app links to it). */
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap);
  protected readonly asked = computed(() => this.query()?.get(HQ_EINSATZ_PARAM) ?? null);

  readonly einsatz = signal<string | null>(null);
  readonly friend = signal<string | null>(null);
  readonly invited = signal<{ verdict: ShareVerdict; name: string } | null>(null);
  /** The crew always carries the Einsatz it was read for, so labels of one can never be saved to another. */
  private readonly crewRead = signal<{ einsatzId: string; crew: EinsatzCrew | null; error: string | null } | null>(null);
  readonly ownCrew = computed(() => this.readOf(this.einsatzId())?.crew ?? null);
  readonly crewError = computed(() => this.readOf(this.einsatzId())?.error ?? null);

  /** The finished ones come last: friends still see them, so the owner must reach their access list. */
  readonly einsatzOptions = computed<ScSelectOption[]>(() => {
    const items = this.hq.items();
    return [
      ...items.filter((e) => !isOver(e)).map((e) => ({ value: e.id, labelKey: '', label: e.title })),
      ...items.filter(isOver).map((e) => ({ value: e.id, labelKey: 'social.einsatz.closedOption', labelParams: { title: e.title } })),
    ];
  });
  readonly friendOptions = computed<ScSelectOption[]>(() =>
    (this.social.compare()?.friends ?? []).map((f) => ({ value: f.user_id, labelKey: '', label: edgeLabel(f) }) as ScSelectOption),
  );
  readonly einsatzId = computed(() => {
    const options = this.einsatzOptions();
    return (options.find((o) => o.value === this.einsatz()) ?? options[0])?.value ?? null;
  });
  private readonly shown = computed(() => this.hq.items().find((e) => e.id === this.einsatzId()) ?? null);
  readonly einsatzTitle = computed(() => this.shown()?.title ?? '');
  readonly closed = computed(() => isOver(this.shown()));
  /** Raised by an invite, so the access list reads again. */
  readonly shareVersion = signal(0);
  readonly friendId = computed(() => pickedOf(this.friendOptions(), this.friend()));

  // Audience: one friend, one private friend list or one real group (#903). Same invite path, same button.
  readonly audience = signal<Audience>('friend');
  readonly list = signal<string | null>(null);
  readonly team = signal<string | null>(null);
  /** An empty list reaches nobody, so it is not offered. */
  readonly listOptions = computed<ScSelectOption[]>(() =>
    this.social.groups().filter((g) => g.members.length > 0).map((g) => ({ value: g.id, labelKey: '', label: g.name })),
  );
  readonly listId = computed(() => pickedOf(this.listOptions(), this.list()));
  readonly teamOptions = computed<ScSelectOption[]>(() =>
    this.teams.teams().map((t) => ({ value: t.id, labelKey: '', label: t.name }) as ScSelectOption),
  );
  readonly teamId = computed(() => pickedOf(this.teamOptions(), this.team()));
  /** Only the kinds that have anything to pick. */
  readonly audienceOptions = computed<ScSelectOption[]>(() => [
    ...(this.friendOptions().length > 0 ? [{ value: 'friend', labelKey: 'social.einsatz.audienceFriend' }] : []),
    ...(this.listOptions().length > 0 ? [{ value: 'list', labelKey: 'social.einsatz.audienceList' }] : []),
    ...(this.teamOptions().length > 0 ? [{ value: 'team', labelKey: 'social.einsatz.audienceGroup' }] : []),
  ]);
  readonly audienceKind = computed(() => (pickedOf(this.audienceOptions(), this.audience()) ?? 'friend') as Audience);

  /** Whatever Einsatz is shown, picked or preselected, brings its crew. */
  constructor() {
    effect(() => {
      const id = this.audienceOptions().length > 0 ? this.einsatzId() : null;
      if (id) untracked(() => void this.loadOwnCrew());
    });
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const injector = inject(Injector);
    let shownFor: string | null = null;
    effect(() => {
      const id = this.asked();
      if (!id || id === shownFor || !this.social.sharedEinsaetze().some((e) => e.einsatz_id === id)) return;
      shownFor = id;
      afterNextRender(() => host.querySelector('.shared-row.asked')?.scrollIntoView({ block: 'center' }), { injector });
    });
  }

  ngOnInit(): void {
    this.reload();
  }

  /** Who can be invited comes from three loads; each failure counts, a full other one hides none. */
  readonly audienceError = computed(() => this.social.loadErrors().compare ?? this.social.loadErrors().groups ?? this.teams.loadError());

  reload(): void {
    this.reloadAudience();
    this.reloadShared();
  }

  protected readonly reloadAudience = (): void => {
    void this.social.loadCompare();
    void this.social.loadGroups();
    void this.teams.load();
  };

  protected readonly reloadShared = (): void => {
    void this.social.loadSharedEinsaetze();
  };

  pickEinsatz(id: string | null): void {
    this.einsatz.set(id);
    this.invited.set(null);
  }

  protected readonly reloadCrew = (): void => void this.loadOwnCrew();

  private readOf(id: string | null) {
    const read = this.crewRead();
    return read && read.einsatzId === id ? read : null;
  }

  private crewRequest = 0;

  /** Only the newest request may write: a slow answer for the Einsatz shown before is dropped. */
  private async loadOwnCrew(): Promise<void> {
    const id = this.einsatzId();
    if (!id) return;
    const request = ++this.crewRequest;
    const res = await this.social.crew(id);
    if (!res || request !== this.crewRequest) return;
    this.crewRead.set({
      einsatzId: id,
      crew: res.kind === 'ok' ? res.data : this.ownCrew(),
      error: res.kind === 'ok' ? null : res.key,
    });
  }

  pickAudience(kind: string | null): void {
    this.audience.set((kind ?? 'friend') as Audience);
    this.invited.set(null);
  }

  private picked(): { to: ShareAudience; name: string } | null {
    const kind = this.audienceKind();
    const [options, id] =
      kind === 'team' ? [this.teamOptions(), this.teamId()]
        : kind === 'list' ? [this.listOptions(), this.listId()]
          : [this.friendOptions(), this.friendId()];
    if (!id) return null;
    const to = kind === 'team' ? { teamId: id } : kind === 'list' ? { groupId: id } : { friendId: id };
    return { to, name: options.find((o) => o.value === id)?.label ?? '' };
  }

  async invite(): Promise<void> {
    const id = this.einsatzId();
    const picked = this.picked();
    if (!id || !picked) return;
    const verdict = await this.social.inviteToEinsatz(id, picked.to);
    if (id !== this.einsatzId()) return;
    this.invited.set(verdict && { verdict, name: picked.name });
    if (!verdict) return;
    this.shareVersion.update((v) => v + 1);
    await this.loadOwnCrew();
  }

  onSlotsSaved({ einsatzId, crew }: { einsatzId: string; crew: EinsatzCrew }): void {
    if (einsatzId !== this.einsatzId()) return;
    this.crewRequest++; // a read started before the save is older than this answer
    this.crewRead.set({ einsatzId, crew, error: null });
  }

  async answer(id: string, a: RsvpAnswer, slot: string | null): Promise<void> {
    await this.social.respond(id, a, slot);
  }

  /** Taking a slot is a yes for whoever has not answered or said no: a "no" would free it again. */
  async take(id: string, crew: EinsatzCrew, slotId: string): Promise<void> {
    await this.social.respond(id, crew.my_answer === 'maybe' ? 'maybe' : 'yes', slotId);
  }

  /** Gives the slot back, the answer stays. */
  async release(id: string, crew: EinsatzCrew): Promise<void> {
    await this.social.respond(id, crew.my_answer ?? 'yes', null);
  }

  protected ownerPath(e: SharedEinsatz): string[] {
    return friendPath({ user_id: e.owner_id, username: e.owner_handle });
  }

  protected stepKind(kind: string): StepKind {
    return kind as StepKind;
  }
}
