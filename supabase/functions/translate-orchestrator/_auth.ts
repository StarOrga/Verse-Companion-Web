// Who is calling translate-orchestrator by key alone (a user JWT is resolved separately in index.ts).
//   service -> the service-role key: every op
//   public  -> the project's anon / publishable key: `tick` and `sync_sources` only
//   null    -> anything else (a user session token, or nothing)
import { safeEqual } from '../_shared/safe-equal.ts';

export type KeyKind = 'service' | 'public' | null;

export function classifyToken(token: string, op: string, serviceKey: string, anonKey: string): KeyKind {
  if (!token) return null;
  if (serviceKey && safeEqual(token, serviceKey)) return 'service';
  if (op !== 'tick' && op !== 'sync_sources') return null;
  if ((anonKey && safeEqual(token, anonKey)) || token.startsWith('sb_publishable_')) return 'public';
  return null;
}

// A tick by a public-key caller is claimed (claim_run) before it runs, so the public key cannot flood the work.
//   full tick: the cron sends one every 10 minutes, nobody needs more than one per 30 s
//   fast tick: the cron lane sends one every 10 s while work is pending; 8 s lets each of those through and
//              caps any other caller of the public key at the same rate
export const TICK_PUBLIC_MIN_MS = 30_000;
export const TICK_FAST_PUBLIC_MIN_MS = 8_000;

export function publicTickClaim(fast: boolean): { name: string; minMs: number } {
  return fast
    ? { name: 'translate-orchestrator:tick-fast', minMs: TICK_FAST_PUBLIC_MIN_MS }
    : { name: 'translate-orchestrator:tick', minMs: TICK_PUBLIC_MIN_MS };
}
