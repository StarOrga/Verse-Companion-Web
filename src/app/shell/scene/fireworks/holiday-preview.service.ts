import { Injectable, computed, inject, signal } from '@angular/core';
import { RoleService } from '../../../auth/role.service';
import { HolidayId } from './holidays';

/**
 * Lets the team look at a holiday's show on any day (the picker sits in the β panel, beta-panel.component).
 * It lasts until the page is reloaded and is never stored, so nobody is left with Christmas in March.
 */
@Injectable({ providedIn: 'root' })
export class HolidayPreviewService {
  private readonly roles = inject(RoleService);
  private readonly picked = signal<HolidayId | null>(null);
  /** Admins and collaborators only; "view as viewer" sees what a viewer sees. */
  readonly allowed = this.roles.isCollaborator;
  readonly holiday = computed(() => (this.allowed() ? this.picked() : null));

  pick(holiday: HolidayId | null): void {
    this.picked.set(holiday);
  }
}
