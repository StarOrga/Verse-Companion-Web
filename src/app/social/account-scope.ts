import { effect, inject, untracked } from '@angular/core';
import { AuthService } from '../auth/auth.service';

export interface AccountScope {
  /** The account a request starts for. Clears the store first when it still holds another account's data. */
  now(): string | null;
  /** False once another account took over: the answer belongs to nobody here any more. */
  still(account: string | null): boolean;
}

/**
 * Ties a root store to the signed-in account: `reset` runs when the user id
 * changes, in the same tab too (sign out and in, another tab switching the
 * session). A refreshed token keeps the id and resets nothing.
 *
 * The check runs on every request as well as in an effect, so a component that
 * loads before the effect was flushed never has its fresh data wiped.
 * Call it in an injection context (a field initialiser).
 */
export function accountScope(reset: () => void): AccountScope {
  const auth = inject(AuthService);
  const current = () => untracked(() => auth.user()?.id ?? null);
  let owner = current();
  const now = () => {
    const id = current();
    if (id !== owner) {
      owner = id;
      reset();
    }
    return id;
  };
  effect(() => {
    auth.user();
    untracked(now);
  });
  return { now, still: (account) => current() === account };
}
