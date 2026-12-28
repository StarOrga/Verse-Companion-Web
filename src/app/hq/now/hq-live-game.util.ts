import type { HqLiveEventRow } from '../data/hq-db.types';
import { isGameLive, type LiveZone } from './hq-live.util';

/**
 * Reader of `hq_live_state.state.game`, the Game Telemetry values the VC app releases (contract: docs/contracts/hq-live.md,
 * "Game Telemetry"). Every key can be missing, null or of a new kind, so each one is read on its own and a bad one only
 * drops itself. Texts come from the game: they are rendered as text, never as HTML.
 */
export interface LiveGame {
  ship: string | null;
  /** Display names, outermost first. */
  place: string[];
  gauges: LiveGauge[];
  quantum: { state: string; destination: string | null; etaSeconds: number | null } | null;
  contract: { title: string; objective: string | null; completed: number | null; total: number | null; endsAt: string | null } | null;
  uec: number | null;
  crimeStat: number | null;
  jurisdiction: string | null;
  /** In an armistice zone; null when the game does not say. */
  armistice: boolean | null;
  pilot: string | null;
  /** Crew role, else how the player moves; null when the game says neither. */
  role: string | null;
  seat: string | null;
  lastLifeEvent: { type: string; at: string | null } | null;
  shard: string | null;
  pingMs: number | null;
}

export type GaugeKey = 'hydrogen' | 'quantumFuel' | 'shields' | 'hull' | 'health' | 'oxygen' | 'hunger' | 'thirst';
export interface LiveGauge {
  key: GaugeKey;
  /** 0..100, clamped: the app does not guarantee 0..1. */
  pct: number;
  low: boolean;
}

/** `live: false`: released, but the game connection is down. `null`: not released or no information. */
export type LiveGameView = { live: true; game: LiveGame } | { live: false } | null;

/** Below this share a gauge warns. Hunger and thirst never do: which end of their scale is bad is not confirmed. */
export const GAUGE_LOW_PCT = 25;
const NEVER_LOW: readonly GaugeKey[] = ['hunger', 'thirst'];
const MAX_PATH = 8;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const iso = (v: unknown): string | null => {
  const s = text(v);
  return s && Number.isFinite(Date.parse(s)) ? s : null;
};
/** A game word; `unknown` is its "nothing to say". */
const word = (v: unknown): string | null => {
  const s = text(v);
  return s && s !== 'unknown' ? s : null;
};

function gauge(key: GaugeKey, v: unknown): LiveGauge[] {
  const n = num(v);
  if (n === null) return [];
  const pct = Math.round(Math.min(1, Math.max(0, n)) * 100);
  return [{ key, pct, low: pct < GAUGE_LOW_PCT && !NEVER_LOW.includes(key) }];
}

function parseGame(g: Obj): LiveGame {
  const fuel = obj(g['fuel']);
  const shields = obj(g['shields']);
  const vitals = obj(g['vitals']);
  const place = obj(g['place']);
  const q = obj(g['quantum']);
  const c = obj(g['contract']);
  const money = obj(g['money']);
  const role = obj(g['role']);
  const life = obj(g['lastLifeEvent']);
  const net = obj(g['net']);

  const path = (Array.isArray(place['path']) ? place['path'] : [])
    .map(text)
    .filter((s): s is string => !!s)
    .slice(0, MAX_PATH);
  const name = text(place['name']);
  if (name && path[path.length - 1] !== name) path.push(name);
  const qState = word(q['state']);
  const title = text(c['title']);
  const lifeType = word(life['type']);

  return {
    ship: text(obj(g['ship'])['name']),
    place: path,
    gauges: [
      ...gauge('hydrogen', fuel['hydrogen']),
      ...gauge('quantumFuel', fuel['quantum']),
      ...gauge('shields', shields['level']),
      ...gauge('hull', shields['hull']),
      ...gauge('health', vitals['health']),
      ...gauge('oxygen', vitals['oxygen']),
      ...gauge('hunger', vitals['hunger']),
      ...gauge('thirst', vitals['thirst']),
    ],
    quantum: qState ? { state: qState, destination: text(q['destination']), etaSeconds: num(q['etaSeconds']) } : null,
    contract: title
      ? { title, objective: text(c['objective']), completed: num(c['completed']), total: num(c['total']), endsAt: iso(c['endsAt']) }
      : null,
    uec: num(money['uec']),
    crimeStat: num(money['crimeStat']),
    jurisdiction: text(place['jurisdiction']),
    armistice: typeof place['armistice'] === 'boolean' ? place['armistice'] : null,
    pilot: text(obj(g['pilot'])['name']),
    role: word(role['crewRole']) ?? word(role['locomotion']),
    seat: text(role['seatName']),
    lastLifeEvent: lifeType ? { type: lifeType, at: iso(life['at']) } : null,
    shard: text(net['shardName']),
    pingMs: num(net['pingMs']),
  };
}

/**
 * The released game values, or null. A closed app leaves its last block in the row, so values count only while the
 * life sign says the game runs ({@link isGameLive}); old ones are never shown as current.
 */
export function readGame(
  state: Record<string, unknown> | null,
  eventsNewestFirst: readonly Pick<HqLiveEventRow, 'type' | 'at'>[],
  now: number,
): LiveGameView {
  const raw = state?.['game'];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!isGameLive(state, eventsNewestFirst, now)) return null;
  const g = raw as Obj;
  return g['live'] === true ? { live: true, game: parseGame(g) } : { live: false };
}

/**
 * The zone line with the game's own armistice flag: it outranks the last armistice event of the log, which can be missing
 * (the app attached late). The other zones only the log knows.
 */
export function zonesWithGame(zones: readonly LiveZone[] | null, armistice: boolean | null): readonly LiveZone[] | null {
  if (armistice === null) return zones;
  const rest = (zones ?? []).filter((z) => z !== 'armistice');
  if (!armistice) return rest.length ? rest : null;
  const at = rest.findIndex((z) => z === 'monitored' || z === 'unmonitored');
  return at < 0 ? [...rest, 'armistice'] : [...rest.slice(0, at), 'armistice', ...rest.slice(at)];
}

const WORDS = {
  quantum: ['off', 'idle', 'aligning', 'traveling', 'cooldown'],
  role: ['pilot', 'gunner', 'crew', 'on_foot', 'eva', 'seated'],
  life: ['actor_spawn', 'actor_dead', 'downed', 'respawn'],
} as const;

/** i18n key of a game word, or null for one the app added later (shown as plain text). */
export function gameWordKey(group: keyof typeof WORDS, value: string): string | null {
  return (WORDS[group] as readonly string[]).includes(value) ? `hq.now.game.${group}.${value}` : null;
}
