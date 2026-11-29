import { InjectionToken, Signal, Type } from '@angular/core';
import type { DockPin, OverviewFilter, OverviewScope } from './dock-pins';

/**
 * The admin half of "Feedback am Ort" (bundle R) plugs into the dock through
 * this one token. Contract: docs/concepts/20261128-1255-feedback-panel-neu/briefs/slot-admin.md.
 *
 * Nothing here is admin code: the dock only knows the shapes. Bundle R provides
 * the token in `app.config.ts` with `provideFeedbackAdminSlot(...)`; without a
 * provider the dock simply has no admin parts. The dock uses the slot for
 * `roles.isAdmin()` only, so a collaborator never loads any of it.
 */

/** Inputs the dock hands to the lazily loaded admin sheet section. */
export interface FeedbackAdminTurnInputs {
  /** "Diese Seite" or "Überall" — the sheet's own scope switch. */
  scope: OverviewScope;
  /** Router URL of the page under the sheet (path + query). */
  route: string;
  /** The sheet's state filter; the section shows itself only for 'all' and 'waiting'. */
  filter: OverviewFilter;
}

/** Live data the admin side contributes to the dock while it is mounted. */
export interface FeedbackDockPinSource {
  /** Admin pins (Freigabe = 'approval', Abnahme = 'review', Rückfrage-Entwurf = 'waiting'), kind 'admin'. */
  readonly pins: Signal<readonly DockPin[]>;
  /** "Du bist dran N" in the dock (hot colour, no visible "Nur Admin" text). */
  readonly turnCount: Signal<number>;
}

export interface FeedbackAdminSlot {
  /**
   * The "Wartet auf dich" admin group at the top of the "Alle Themen" sheet
   * (Freigabe / Rückfrage / Abnahme rows). Selector by convention
   * `sc-feedback-admin-turn`; receives {@link FeedbackAdminTurnInputs} as signal
   * inputs. Loaded on the first open of the sheet, admins only.
   */
  loadTurnSection?: () => Promise<Type<unknown>>;
  /**
   * Admin pins + turn counter. Called once in the dock's injection context
   * (admins only), so it may `inject()` its own services.
   */
  pinSource?: () => FeedbackDockPinSource;
  /**
   * Opening an admin pin on the page (Freigabe / Abnahme / Rückfrage): the
   * admin side decides what to show. Gets the pin and the element it hangs on
   * (null when the pin sits at the page top).
   */
  openPin?: (pin: DockPin, anchor: Element | null) => void;
}

export const FEEDBACK_ADMIN_SLOT = new InjectionToken<FeedbackAdminSlot>('FEEDBACK_ADMIN_SLOT');

/** `providers: [provideFeedbackAdminSlot({ ... })]` in app.config.ts (bundle R). */
export function provideFeedbackAdminSlot(slot: FeedbackAdminSlot) {
  return { provide: FEEDBACK_ADMIN_SLOT, useValue: slot };
}
