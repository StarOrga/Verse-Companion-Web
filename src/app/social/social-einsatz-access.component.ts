import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { ScConfirmService } from '../shared/dialog/sc-confirm.service';
import { SocialService } from './social.service';
import { TeamsService } from './teams.service';
import { friendPath } from './social.types';

/** One audience of the Einsatz. `id`: the share for a friend or a friend list, the group for a real group. */
interface Access {
  kind: 'friend' | 'list' | 'team';
  id: string;
  name: string;
  /** i18n key of what a name stands for; a friend needs none. */
  kindKey: string | null;
  path: string[] | null;
}

/**
 * Who may see one of the reader's Einsätze (friends, own friend lists, real
 * groups), each with a button that takes the access back.
 */
@Component({
  selector: 'sc-social-einsatz-access',
  standalone: true,
  imports: [TranslatePipe, RouterLink, ScActionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h4 id="einsatz-access">{{ 'social.einsatz.accessTitle' | translate }}</h4>
    @if (loadError(); as key) {
      <div class="load-error" role="alert">
        <span>{{ key | translate }}</span>
        <button type="button" scAction tier="secondary" (click)="load()">{{ 'errors.retry' | translate }}</button>
      </div>
    }
    @if (error(); as key) { <p class="err" role="alert">{{ key | translate }}</p> }
    @if (rows(); as list) {
      @if (list.length > 0) {
        <ul aria-labelledby="einsatz-access">
          @for (a of list; track a.kind + a.id) {
            <li>
              <span class="who">
                @if (a.path) { <a [routerLink]="a.path">{{ a.name }}</a> } @else { {{ a.name }} }
                @if (a.kindKey) { <span class="kind">{{ a.kindKey | translate }}</span> }
              </span>
              <button type="button" scAction tier="secondary" tone="danger" [disabled]="busy()"
                      [attr.aria-label]="'social.einsatz.revokeFor' | translate: { name: a.name }" (click)="revoke(a)">
                {{ 'social.einsatz.revoke' | translate }}
              </button>
            </li>
          }
        </ul>
      } @else if (!loadError()) {
        <p class="empty-inline">{{ 'social.einsatz.accessNone' | translate }}</p>
      }
    }
  `,
  styles: [`
    :host { display: block; margin-top: 16px; }
    h4 { margin: 0; font-size: 0.9rem; color: var(--sc-fg-2); font-weight: 400; }
    ul { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; }
    li { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; border-bottom: 1px solid var(--sc-border); padding: 8px 0; }
    .who { display: inline-flex; align-items: baseline; flex-wrap: wrap; gap: 8px; min-width: 0; overflow-wrap: anywhere; }
    .kind, .empty-inline { color: var(--sc-fg-2); }
    .empty-inline { font-style: italic; margin: 8px 0 0; }
    a { color: var(--sc-accent); }
    a:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
    .load-error, .err {
      padding: 8px 12px; border-radius: 4px; margin: 8px 0 0;
      background: rgba(248, 113, 113, 0.1); border: 1px solid var(--sc-danger); color: var(--sc-danger);
    }
    .load-error { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  `],
})
export class SocialEinsatzAccessComponent {
  private readonly social = inject(SocialService);
  private readonly teams = inject(TeamsService);
  private readonly confirmSvc = inject(ScConfirmService);

  readonly einsatzId = input.required<string>();
  readonly title = input.required<string>();
  /** Raised by the parent after an invite: the list is read again. */
  readonly version = input(0);
  /** Somebody lost access, so a crew slot may be free again. */
  readonly revoked = output<void>();

  protected readonly rows = signal<Access[] | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = computed(() => this.social.busy() || this.teams.busy());

  constructor() {
    effect(() => {
      this.einsatzId();
      untracked(() => {
        this.rows.set(null);
        this.error.set(null);
      });
    });
    effect(() => {
      this.einsatzId();
      this.version();
      untracked(() => void this.load());
    });
  }

  private request = 0;

  /** Both lists or an error: half a list must never read as "nobody else". */
  async load(): Promise<void> {
    const request = ++this.request;
    const id = this.einsatzId();
    const [shares, teams] = await Promise.all([this.social.listShares('einsatz', id), this.teams.einsatzShares(id)]);
    if (request !== this.request || !shares || !teams) return;
    this.loadError.set(shares.kind === 'error' ? shares.key : teams.kind === 'error' ? teams.key : null);
    const people = (shares.kind === 'ok' ? (shares.data ?? []) : []).map((s): Access =>
      s.shared_with
        ? {
            kind: 'friend', id: s.share_id, kindKey: null,
            name: s.friend_name || s.friend_handle || '—',
            path: friendPath({ user_id: s.shared_with, username: s.friend_handle }),
          }
        : { kind: 'list', id: s.share_id, kindKey: `social.group.kind.${s.group_kind}`, name: s.group_name ?? '—', path: null },
    );
    const groups = (teams.kind === 'ok' ? (teams.data ?? []) : []).map((t): Access =>
      ({ kind: 'team', id: t.group_id, kindKey: 'social.einsatz.accessGroup', name: t.name, path: null }),
    );
    this.rows.set([...people, ...groups]);
  }

  protected async revoke(a: Access): Promise<void> {
    const einsatzId = this.einsatzId();
    const ok = await this.confirmSvc.confirm({
      titleKey: 'social.einsatz.revokeTitle',
      messageKey: a.kind === 'friend' ? 'social.einsatz.revokeFriend' : 'social.einsatz.revokeGroup',
      params: { name: a.name, title: this.title() },
      confirmKey: 'social.einsatz.revoke',
      tone: 'danger',
    });
    if (!ok) return;
    this.error.set(null);
    const done = a.kind === 'team' ? await this.teams.unshareEinsatz(einsatzId, a.id) : await this.social.revokeShare(a.id, 'einsatz');
    if (einsatzId !== this.einsatzId()) return;
    if (done) this.revoked.emit();
    else if (a.kind === 'team') this.error.set(this.teams.error() ?? 'errors.generic'); // the card shows SocialService's own error
    await this.load(); // after a failure too: the share may be gone already
  }
}
