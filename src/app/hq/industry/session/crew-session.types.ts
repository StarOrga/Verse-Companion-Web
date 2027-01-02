import { ROLE_WEIGHTS } from '../../mining/data/work-order-reference';
import { CrewRole, ShareMode } from '../../mining/data/work-order.types';

/**
 * A shared evening of a crew: what the functions `crew_session_*` answer (docs/contracts/industry-session.md part B,
 * contract version 1, shared with the desktop app) and the pure rules on it: code, shares, merging what changed.
 */
export const CREW_SESSION_VERSION = 1;
export const CREW_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CREW_CODE_LENGTH = 8;
export const CREW_SESSION_NAME_MAX = 80;

export type CrewSessionKind = 'mining' | 'salvage';
export type CrewSessionError = 'login-required' | 'not-found' | 'closed' | 'not-a-member' | 'not-allowed' | 'full' | 'too-many-tries' | 'invalid';
export const CREW_SESSION_ERRORS: readonly CrewSessionError[] = ['login-required', 'not-found', 'closed', 'not-a-member', 'not-allowed', 'full', 'too-many-tries', 'invalid'];

export interface CrewSession {
  readonly id: string;
  /** Null once the session is closed. */
  readonly code: string | null;
  readonly name: string;
  readonly kind: CrewSessionKind;
  readonly ownerId: string;
  readonly einsatzId: string | null;
  readonly state: 'open' | 'closed';
  readonly shareMode: ShareMode;
  readonly revision: number;
  readonly createdAt: string;
  readonly changedAt: string;
}
export interface CrewSessionMember {
  readonly userId: string;
  readonly name: string;
  readonly role: CrewRole;
  readonly shares: number;
  readonly joinedAt: string;
  readonly leftAt: string | null;
}

export interface RockData {
  readonly signal: number | null;
  readonly mass: number | null;
  readonly resistance: number | null;
  readonly instability: number | null;
  readonly materialId: string | null;
  readonly rocks: number | null;
  readonly note: string;
}
export interface JobData {
  readonly refineryId: string | null;
  readonly methodId: string | null;
  readonly startedAt: string;
  readonly minutes: number | null;
  readonly fee: number | null;
  readonly lines: readonly { readonly materialId: string; readonly scu: number; readonly quality: number | null }[];
}
export interface WreckData {
  readonly shipClass: string | null;
  readonly label: string;
  readonly rmcScu: number | null;
  readonly cmScu: number | null;
  readonly partsAuec: number | null;
}
export type EntryContent =
  | { readonly type: 'rock'; readonly data: RockData }
  | { readonly type: 'job'; readonly data: JobData }
  | { readonly type: 'wreck'; readonly data: WreckData };
export type CrewSessionEntry = EntryContent & {
  readonly id: string;
  readonly authorId: string;
  readonly doneAt: string | null;
  readonly deletedAt: string | null;
  readonly changedAt: string;
  readonly revision: number;
};

export interface CrewSessionState {
  readonly session: CrewSession;
  readonly members: readonly CrewSessionMember[];
  /** Live entries, oldest first. */
  readonly entries: readonly CrewSessionEntry[];
}

/** The code of a typed text or a pasted link ("…/hq/session#abcd-2345"); null for anything else. */
export function readCrewCode(raw: string | null | undefined): string | null {
  const text = (raw ?? '').trim();
  const code = text.slice(text.lastIndexOf('#') + 1).replace(/[\s-]/g, '').toUpperCase();
  return code.length === CREW_CODE_LENGTH && [...code].every((c) => CREW_CODE_ALPHABET.includes(c)) ? code : null;
}

/** "ABCD-2345": two groups are read out loud without a mistake. */
export const formatCrewCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

/** Each member's part of the result, 0 to 1, by user id. Who left has none; without any unit everybody has 0. */
export function crewShares(members: readonly CrewSessionMember[], mode: ShareMode): ReadonlyMap<string, number> {
  const here = members.filter((m) => m.leftAt === null);
  const units = (m: CrewSessionMember): number => (mode === 'role' ? (ROLE_WEIGHTS[m.role] ?? 0) : mode === 'custom' ? Math.max(0, m.shares) : 1);
  const all = here.reduce((s, m) => s + units(m), 0);
  return new Map(here.map((m) => [m.userId, all > 0 ? units(m) / all : 0]));
}

interface StateAnswer {
  readonly session: CrewSession;
  readonly members: readonly CrewSessionMember[];
  readonly entries: readonly CrewSessionEntry[];
}

/** The state so far plus what changed since. A changed entry keeps its place, a deleted one goes. */
export function mergeCrewState(before: CrewSessionState | null, answer: StateAnswer): CrewSessionState {
  const entries = new Map((before?.session.id === answer.session.id ? before.entries : []).map((e) => [e.id, e]));
  for (const e of answer.entries) {
    if (e.deletedAt) entries.delete(e.id);
    else entries.set(e.id, e);
  }
  return { session: answer.session, members: answer.members, entries: [...entries.values()] };
}
