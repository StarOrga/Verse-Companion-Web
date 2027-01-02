import { Injectable, effect, inject } from '@angular/core';
import { ConsentService, preferenceStorage } from '../../core/consent.service';
import { type Benefit, pickBenefits } from './landing-benefits';

/** Ids of the benefits already shown in this round. Ids only, and only with the preferences consent. */
const PERKS_SEEN_KEY = 'sc.landing.perksSeen';
/** Somebody signed in on this browser before: the page then opens with the sign-in console. */
const MEMBER_KEY = 'sc.landing.member';

/**
 * What the signed-out start page remembers between two visits. Without the preferences consent nothing
 * is written: the picks then rest on chance, and on this tab's memory while it stays open.
 */
@Injectable({ providedIn: 'root' })
export class LandingVisitService {
  private seen: readonly string[] = readSeen();

  constructor() {
    const consent = inject(ConsentService);
    // A first visitor answers the consent banner after the three are on the page: store them then.
    effect(() => {
      if (consent.preferencesAllowed()) this.storeSeen();
    });
  }

  /** The three benefits of a new visit. */
  next(): readonly Benefit[] {
    const pick = pickBenefits(this.seen);
    this.seen = pick.seen;
    this.storeSeen();
    return pick.shown;
  }

  isMember(): boolean {
    return preferenceStorage()?.getItem(MEMBER_KEY) === '1';
  }

  rememberMember(): void {
    try {
      preferenceStorage()?.setItem(MEMBER_KEY, '1');
    } catch {
      /* private mode / quota: the page opens like for a new visitor */
    }
  }

  private storeSeen(): void {
    if (this.seen.length === 0) return;
    try {
      preferenceStorage()?.setItem(PERKS_SEEN_KEY, JSON.stringify(this.seen));
    } catch {
      /* private mode / quota: the next visit picks by chance */
    }
  }
}

function readSeen(): string[] {
  try {
    const raw: unknown = JSON.parse(preferenceStorage()?.getItem(PERKS_SEEN_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
