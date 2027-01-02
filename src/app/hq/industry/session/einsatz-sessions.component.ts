import { ChangeDetectionStrategy, Component, booleanAttribute, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { logWarn } from '../../../core/log';
import { HQ_EINSATZ_PARAM, hqSession } from '../../hq-routes';
import { CrewSessionService } from './crew-session.service';

interface Row {
  readonly id: string;
  readonly name: string;
  /** People in it; null = not known here. */
  readonly members: number | null;
  /** The reader is in it: the link opens it. Else it leads to joining, with the code filled in. */
  readonly code: string | null;
}

/**
 * The open shared sessions of one operation, where the operation itself is shown: on the reader's own one (Planen) with
 * a way to start one, and on an operation somebody shared with him (Social), where he joins without typing the code.
 * Renders nothing while there is nothing to say; a failed read says nothing either, the session page has the error state.
 */
@Component({
  selector: 'sc-einsatz-sessions',
  standalone: true,
  imports: [RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rows().length || canStart()) {
      <ul [attr.aria-label]="'industry.session.open' | translate">
        @for (s of rows(); track s.id) {
          <li><a [routerLink]="s.code ? [base] : [base, s.id]" [fragment]="s.code ?? undefined" [attr.data-session]="s.id">
            <span class="nm">{{ s.name }}</span>
            <span class="go">{{ (s.code ? 'industry.session.join.go' : 'industry.session.openOne') | translate }} ›</span>
            @if (s.members !== null) { <span class="sub">{{ 'industry.session.people' | translate: { n: s.members } }}</span> }
          </a></li>
        } @empty {
          <li><a [routerLink]="[base]" [queryParams]="startParams()" data-session="new"><span class="go">{{ 'industry.session.startFor' | translate }} ›</span></a></li>
        }
      </ul>
    }
  `,
  styles: [
    `
      :host { display: block; min-width: 0; }
      ul { list-style: none; margin: 0; padding: var(--sc-space-2, 8px) 0 0; display: grid; gap: var(--sc-space-1, 4px); }
      a { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-1, 4px) var(--sc-space-2, 8px); min-height: 24px; color: inherit; text-decoration: none; border-radius: 4px; }
      a:hover .go { text-decoration: underline; }
      a:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
      .nm { color: var(--sc-fg-0); font-weight: 600; overflow-wrap: anywhere; }
      .go { color: var(--sc-accent); }
      .nm, .go, .sub { font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
      .sub { color: var(--sc-fg-2); }
      @media (pointer: coarse) { a { min-height: 44px; } }
    `,
  ],
})
export class EinsatzSessionsComponent {
  private readonly svc = inject(CrewSessionService);

  readonly einsatzId = input.required<string>();
  /** The reader planned it: his own sessions, and a way to start one. */
  readonly own = input(false, { transform: booleanAttribute });

  protected readonly base = hqSession;
  protected readonly startParams = computed(() => ({ [HQ_EINSATZ_PARAM]: this.einsatzId() }));
  private readonly shared = signal<readonly Row[]>([]);
  protected readonly rows = computed<readonly Row[]>(() =>
    this.own() ? this.svc.mine().filter((s) => s.einsatzId === this.einsatzId()).map((s) => ({ id: s.id, name: s.name, members: null, code: null })) : this.shared(),
  );
  protected readonly canStart = computed(() => this.own() && this.svc.mineState() === 'ready');

  constructor() {
    effect(() => {
      const id = this.einsatzId();
      const own = this.own();
      untracked(() => {
        // One read of the reader's sessions serves every operation on the page.
        if (own) {
          if (this.svc.mineState() === 'idle') void this.svc.loadMine();
        } else void this.read(id);
      });
    });
  }

  private async read(id: string): Promise<void> {
    this.shared.set([]);
    try {
      const list = await this.svc.ofEinsatz(id);
      if (id === this.einsatzId()) this.shared.set(list.map((s) => ({ id: s.id, name: s.name, members: s.members, code: s.joined ? null : s.code })));
    } catch (err) {
      logWarn('hq', 'sessions of an operation could not be read', err);
    }
  }
}
