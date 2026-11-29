import { Injectable, Injector, computed, inject } from '@angular/core';
import { AuthService } from '../../auth/auth.service';
import { RoleService } from '../../auth/role.service';
import { BetaService } from '../../core/beta.service';

export interface DockGateInput {
  signedIn: boolean;
  rolesLoaded: boolean;
  /** `beta.state().feedback` — the person's own "Feedback am Ort" switch (B1). */
  betaFeedback: boolean;
  /** `roles.isCollaborator()` — admin or collaborator. */
  isCollaborator: boolean;
}

/**
 * B2: the new dock replaces today's launcher only for a signed-in admin or
 * collaborator who switched "Feedback am Ort" on. Everybody else — plain viewers
 * even if a PostHog flag turned the area on for them — keeps the old panel.
 * Waiting for the role avoids a flash of the wrong launcher on boot.
 */
export function feedbackDockActive(i: DockGateInput): boolean {
  return i.signedIn && i.rolesLoaded && i.betaFeedback && i.isCollaborator;
}

@Injectable({ providedIn: 'root' })
export class FeedbackDockGate {
  private readonly beta = inject(BetaService);
  private readonly injector = inject(Injector);

  /**
   * True = render `sc-feedback-dock`, hide `sc-feedback-fab` / `sc-user-feedback-fab`.
   * The beta switch is read first: with it off (the default) the old launchers
   * do not depend on anything new, auth and role are only asked once it is on.
   */
  readonly active = computed(() => {
    if (!this.beta.state().feedback) return false;
    const auth = this.injector.get(AuthService);
    const roles = this.injector.get(RoleService);
    return feedbackDockActive({
      signedIn: !!auth.user(),
      rolesLoaded: roles.loaded(),
      betaFeedback: true,
      isCollaborator: roles.isCollaborator(),
    });
  });
}
