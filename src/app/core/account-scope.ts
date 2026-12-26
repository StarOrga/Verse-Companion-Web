import { effect, inject, untracked } from '@angular/core';
import { AuthService } from '../auth/auth.service';

/** What a root service needs to keep the data of one account away from the next one in the same tab. */
export interface AccountScope {
  /**
   * Call before a request; the returned check says after the answer whether it still belongs to the signed-in
   * account. A request sent before the session was known (null) counts as belonging to whoever it turned out to be.
   */
  capture(): () => boolean;
}

/**
 * Runs `clear` once the signed-in account is left: a sign-out, or a switch to another account without one (a phone
 * hand-off, another tab). Not on the first sign-in, and not on a token refresh (same account, new session object).
 *
 * Root services outlive a sign-out, so everything they hold per account has to go here. Call in an injection
 * context. The effect runs before the views are refreshed, so a page never renders the other account's data.
 */
export function accountScope(clear: () => void): AccountScope {
  const auth = inject(AuthService);
  const current = (): string | null => untracked(() => auth.user()?.id ?? null);
  let last = current();
  effect(() => {
    const id = auth.user()?.id ?? null;
    if (id === last) return;
    const left = last !== null;
    last = id;
    if (left) untracked(clear);
  });
  return {
    capture: () => {
      const sentFor = current();
      return () => sentFor === null || sentFor === current();
    },
  };
}
