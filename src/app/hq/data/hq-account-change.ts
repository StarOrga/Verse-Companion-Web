import { computed, effect, inject, untracked } from '@angular/core';
import { AuthService } from '../../auth/auth.service';

/**
 * Calls `reset` when the signed-in account goes away or becomes another one. Root services outlive a sign-out: without
 * it the next reader in the same tab sees the data of the one before until their own load has answered. Call it in an
 * injection context; the first sign-in after a start is no change.
 */
export function onAccountChange(reset: () => void): void {
  const auth = inject(AuthService);
  let before: string | null = null;
  effect(() => {
    const id = auth.user()?.id ?? null;
    const changed = before !== null && before !== id;
    before = id;
    if (changed) untracked(reset);
  });
}

/** Runs `load` for the signed-in account, and again when another one signs in under the open page. */
export function loadPerAccount(load: () => void): void {
  const auth = inject(AuthService);
  const uid = computed(() => auth.user()?.id ?? null);
  effect(() => {
    if (uid()) untracked(load);
  });
}
