import { Injectable, Signal, computed, inject, signal } from '@angular/core';
import { AnalyticsService, BetaArea } from './analytics.service';
import { logWarn } from './log';

export type { BetaArea } from './analytics.service';

/** Every area that has or had a β switch: the top-level nav items, then the app-wide ones. */
export const BETA_AREAS: readonly BetaArea[] = ['verse', 'codex', 'shell', 'feedback'];

/**
 * Areas that left beta (Verse, Codex/HQ and the page frame `shell` on 2026-12-31, feedback #565): on for
 * everyone, no switch, a stored choice no longer counts. Only the PostHog kill switch turns one off, and
 * then the page falls back to its old view.
 *
 * Into beta: add the area to `BetaArea` (events.ts), `BETA_AREAS` and `BETA_DEFAULTS` (false = opt-in), plus
 * `beta.area.<area>` in de/en and `NAV_BETA_AREAS` if it is a nav item. Out of beta: add it here. That is all
 * the switches, guards and pages read.
 */
const LIVE_AREAS: ReadonlySet<BetaArea> = new Set<BetaArea>(['verse', 'codex', 'shell']);

/** The areas still in beta, in menu order: the only ones a β switch is offered for. */
export const BETA_SWITCHES: readonly BetaArea[] = BETA_AREAS.filter((a) => !LIVE_AREAS.has(a));

/** The areas that belong to a nav item (and so to a URL prefix); `shell` and `feedback` are app-wide. */
const NAV_BETA_AREAS: readonly BetaArea[] = ['verse', 'codex'];

/**
 * State without an explicit choice or flag. `feedback` ("Feedback am Ort": the pin dock instead of the FAB
 * panel) is opt-in, per person, and only ever offered to staff (a team tool, shown to admins and collaborators).
 */
const BETA_DEFAULTS: Readonly<Record<BetaArea, boolean>> = { verse: true, codex: true, shell: true, feedback: false };

/** localStorage key of the β choices. */
export const BETA_STORAGE_KEY = 'sc.beta';
/** The former per-Verse-sub-area key; the Verse is live, so it is only removed. */
const LEGACY_VERSE_KEY = 'sc.verse.beta';

/** PostHog flag key for an area, e.g. `beta-codex`. */
export function betaFlagKey(area: BetaArea): string {
  return `beta-${area}`;
}

/**
 * The nav item a URL belongs to, if that item is still in beta. Every page under it differs between on and
 * off, so the switch is offered on all of them and nowhere else. Null while no nav item is in beta.
 */
export function betaAreaOf(url: string): BetaArea | null {
  const path = url.split(/[?#]/, 1)[0];
  for (const area of NAV_BETA_AREAS) {
    if (LIVE_AREAS.has(area)) continue;
    if (path === `/${area}` || path.startsWith(`/${area}/`)) return area;
  }
  return null;
}

type Choices = Partial<Record<BetaArea, boolean>>;

/**
 * One β switch per area in beta: on = the new view of that area, off = what
 * it replaced. A switch only ever changes its own area.
 *
 * Resolution per area: a PostHog flag `beta-<area>` set to `false` is a kill
 * switch (forces off), for a live area too; a live area is otherwise always
 * on. In beta the user's explicit choice wins; with no choice a boolean flag
 * decides; else the area's default. Flags are only ever
 * read after statistics consent (`AnalyticsService.flags`).
 *
 * The choice is persisted in localStorage like the composer's key mapping: a
 * deliberate UI choice, stored without the preferences gate. Storage failures
 * (private mode, quota) degrade to an in-memory choice.
 */
@Injectable({ providedIn: 'root' })
export class BetaService {
  private readonly analytics = inject(AnalyticsService);
  private readonly choices = signal<Choices>(readChoices());

  /** Effective on/off per area. */
  readonly state = computed<Record<BetaArea, boolean>>(() => {
    const chosen = this.choices();
    const flags = this.analytics.flags();
    const out = {} as Record<BetaArea, boolean>;
    for (const area of BETA_AREAS) {
      const flag = flags[betaFlagKey(area)];
      if (flag === false) out[area] = false;
      else if (LIVE_AREAS.has(area)) out[area] = true;
      else if (chosen[area] !== undefined) out[area] = chosen[area] === true;
      else out[area] = typeof flag === 'boolean' ? flag : BETA_DEFAULTS[area];
    }
    return out;
  });

  /** True if the flag forces the area off (the switch should render disabled). */
  readonly locked = computed<Record<BetaArea, boolean>>(() => {
    const flags = this.analytics.flags();
    const out = {} as Record<BetaArea, boolean>;
    for (const area of BETA_AREAS) out[area] = flags[betaFlagKey(area)] === false;
    return out;
  });

  isEnabled(area: BetaArea): Signal<boolean> {
    return computed(() => this.state()[area]);
  }

  /**
   * The area's state is not final yet: the user made no explicit choice and the PostHog flag that may decide
   * it has not arrived, so `isEnabled` still shows the default. A decision that is costly to take back (a
   * redirect) waits for this to be false. A live area is never pending: it does not wait for the kill switch.
   */
  isPending(area: BetaArea): Signal<boolean> {
    return computed(() => !LIVE_AREAS.has(area) && this.choices()[area] === undefined && this.analytics.flagsPending());
  }

  /** Records the user's choice, persists it and emits `beta_toggle`. No-op for a live area. */
  set(area: BetaArea, enabled: boolean): void {
    if (!BETA_SWITCHES.includes(area)) return;
    this.choices.update((c) => ({ ...c, [area]: enabled }));
    writeChoices(this.choices());
    this.analytics.track('settings:beta_toggle', { area, enabled });
  }

  toggle(area: BetaArea): void {
    this.set(area, !this.state()[area]);
  }

  /** Forgets every explicit choice (back to flag/default). */
  reset(): void {
    this.choices.set({});
    try {
      localStorage.removeItem(BETA_STORAGE_KEY);
    } catch (err) {
      logWarn('beta', 'storage remove failed', err);
    }
  }
}

function readChoices(): Choices {
  try {
    localStorage.removeItem(LEGACY_VERSE_KEY);
    const out: Choices = {};
    const raw = localStorage.getItem(BETA_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      for (const area of BETA_SWITCHES) {
        const v = (parsed as Record<string, unknown>)[area];
        if (typeof v === 'boolean') out[area] = v;
      }
    }
    return out;
  } catch (err) {
    logWarn('beta', 'storage read failed', err);
    return {};
  }
}

function writeChoices(c: Choices): void {
  try {
    localStorage.setItem(BETA_STORAGE_KEY, JSON.stringify(c));
  } catch (err) {
    logWarn('beta', 'storage write failed', err);
  }
}
