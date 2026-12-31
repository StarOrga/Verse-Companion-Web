import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BETA_AREAS, BetaArea, BetaService } from '../core/beta.service';

/** What a reader sees without any choice: the live areas on, everything still in beta off. */
const SHIPPED: Readonly<Record<BetaArea, boolean>> = { verse: true, codex: true, shell: true, feedback: false };

/**
 * Pins the areas for a spec, the rest as shipped. `useBeta({ shell: false })` is the old view a live area
 * falls back to when its PostHog kill switch is thrown; a stored choice cannot bring it back any more.
 * Call it before the first injection; `resetTestingModule()` drops it.
 */
export function useBeta(pinned: Partial<Record<BetaArea, boolean>>): void {
  const all = { ...SHIPPED, ...pinned };
  const locked = Object.fromEntries(BETA_AREAS.map((a) => [a, false])) as Record<BetaArea, boolean>;
  TestBed.overrideProvider(BetaService, {
    useValue: {
      state: signal(all),
      locked: signal(locked),
      isEnabled: (area: BetaArea) => signal(all[area]),
      isPending: () => signal(false),
      set: () => undefined,
      toggle: () => undefined,
      reset: () => undefined,
    } as unknown as BetaService,
  });
}
