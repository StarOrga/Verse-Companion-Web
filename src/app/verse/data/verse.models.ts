import { patchLabel, releaseLabel } from '../../core/patch-label';

/** The server-validated star pool (migration 20261009100000_verse_hub.sql). */
export type VerseStarKey =
  | 'notes'
  | 'archive'
  | 'loadout'
  | 'comet'
  | 'cx-newship'
  | 'cx-keybinds'
  | 'cx-changed'
  | 'cx-blueprint'
  | 'cx-fps'
  | 'cx-loadout'
  | 'cx-guess';

export const VERSE_STAR_KEYS: readonly VerseStarKey[] = [
  'notes',
  'archive',
  'loadout',
  'comet',
  'cx-newship',
  'cx-keybinds',
  'cx-changed',
  'cx-blueprint',
  'cx-fps',
  'cx-loadout',
  'cx-guess',
];

export type VerseItemKind = 'news' | 'patch' | 'gallery' | 'link';
export type VerseDoor = 'news' | 'patches' | 'gallery';

/** One ranked briefing entry. `url` is an in-app path (starts with `/`) or an https link. */
export interface VerseDigestItem {
  readonly key: string;
  readonly kind: VerseItemKind;
  readonly title: string;
  readonly url: string | null;
  readonly summary: string | null;
  readonly image: string | null;
  /** ISO timestamp of the source event (publish / LIVE / detection). */
  readonly at: string | null;
  readonly pinned: boolean;
  readonly score: number;
  readonly rank: number;
}

export interface VerseGateCount {
  readonly recent: number;
  readonly total?: number;
}

/**
 * One build of a test channel (hotfix / ptu / evocati) with the raw numbers the
 * client turns into a verdict (`channelVerdict` in news/patch-stability.ts).
 * Source: Spectrum forum 190048 via the patch-stability-sample edge function.
 */
export interface VerseChannelBuild {
  readonly version: string;
  /** When the version entered the channel (ISO). */
  readonly startedAt: string | null;
  /** First thread of the build — the base for the reply velocity. */
  readonly threadFirstAt: string | null;
  /** PTU/Evocati wave of the newest thread; null when it names none. */
  readonly wave: number | null;
  readonly replies: number;
  readonly votes: number;
  /** Issue-Council ticket share of the top replies (0…1); null when never measured. */
  readonly ticketShare: number | null;
  readonly ticketVoteShare: number | null;
}

/** The running build of a channel and its predecessor in the SAME channel. */
export interface VerseChannelInfo extends VerseChannelBuild {
  /** The previous build; `endedAt` is where its reply velocity window closes. */
  readonly previous: (VerseChannelBuild & { readonly endedAt: string | null }) | null;
}

export interface VersePatchStatus {
  readonly line: string;
  readonly liveAt: string | null;
  /** channel → version, e.g. `{ live: '4.3.1', ptu: '4.4.0' }`. */
  readonly channels: Readonly<Record<string, string>>;
  /** Running hotfix / ptu / evocati build per channel; absent on a digest from before the migration. */
  readonly channelInfo?: Readonly<Record<string, VerseChannelInfo>>;
  readonly status: 'live' | 'ptu';
}

/**
 * When the digest's LIVE line went live (ms), NaN when it cannot say. Its `live_at` is the day of the line's
 * NEWEST release: with 4.10.3 live it names November for a patch that came in August, so beside "4.10" the
 * date is left out then.
 */
export function digestLineLiveAt(p: Pick<VersePatchStatus, 'line' | 'liveAt' | 'channels'>): number {
  const live = releaseLabel(p.channels['live']);
  if (!p.liveAt || (live && live !== p.line && patchLabel(live) === p.line)) return NaN;
  return Date.parse(p.liveAt);
}

export interface VerseDigest {
  readonly generatedAt: string;
  /** Up to 7 items, server rank order. */
  readonly items: readonly VerseDigestItem[];
  /** Adaptive list length, 3..7. */
  readonly suggested: number;
  readonly patch: VersePatchStatus | null;
  readonly counts: Readonly<Record<VerseDoor, VerseGateCount>>;
}

export interface PatchReadiness {
  readonly patchLine: string;
  readonly checklist: Readonly<Record<string, boolean>>;
  readonly updatedAt: string;
}

export interface PatchPrediction {
  readonly patchLine: string;
  /** `YYYY-MM-DD`. */
  readonly predictedLiveDate: string;
  readonly createdAt: string;
}

export interface PredictionMedian {
  readonly patchLine: string;
  /** `YYYY-MM-DD`. */
  readonly median: string;
  readonly votes: number;
}

/** Normalised [x, y] in 0..1, exactly 7 per constellation. */
export type VersePoint = readonly [number, number];

export interface VerseConstellation {
  readonly patchLine: string;
  /**
   * The hull's class name — `null` from the public table: the answer of the
   * "Sternbild erkennen" challenge is never readable before the user guessed.
   */
  readonly className: string | null;
  readonly kind: 'ship' | 'ground';
  readonly points: readonly VersePoint[];
}

/** none = no tip · tipped = waiting for LIVE · hit = within +-1 day (sun lit) · miss = LIVE, outside. */
export type VerseCometStateKey = 'none' | 'tipped' | 'hit' | 'miss';

/** Why the LIVE date can no longer be tipped. */
export type VerseCometLockReason = 'live' | 'announced';

export interface VerseComet {
  readonly state: VerseCometStateKey;
  /** `YYYY-MM-DD` of the caller's tip. */
  readonly tippedDate: string | null;
  /** True once the patch is LIVE or an official LIVE date was announced. */
  readonly locked: boolean;
  readonly lockedReason: VerseCometLockReason | null;
  /** `YYYY-MM-DD` of the announced LIVE date, when one is recorded. */
  readonly announcedDate: string | null;
}

/** unavailable = no constellation for the patch · open = one try left · correct / wrong = done. */
export type VerseGuessStateKey = 'unavailable' | 'open' | 'correct' | 'wrong';

export interface VerseGuess {
  readonly state: VerseGuessStateKey;
  readonly guessedClass: string | null;
  /** Null while the guess is open — the answer never reaches the client before. */
  readonly answerClass: string | null;
  readonly answerName: string | null;
}

export interface VerseGuessOption {
  readonly className: string;
  /** English display name (codex `name_localized`). */
  readonly name: string;
}

/** Result of `verse_guess_options`: the 7 shuffled options plus the guess state. */
export interface VerseGuessOptions extends VerseGuess {
  readonly patchLine: string;
  /** Empty when the state is `unavailable`. */
  readonly options: readonly VerseGuessOption[];
}

export interface VerseGuessResult {
  readonly patchLine: string;
  readonly correct: boolean;
  readonly answerClass: string;
  readonly answerName: string;
  /** True when the right guess lit the 'cx-guess' star. */
  readonly starEarned: boolean;
}

/** Reward / milestone names a star can cross (see {@link StarEarnedEvent.unlocked}). */
export type StarUnlockKey =
  | 'logEntry'
  | 'community'
  | 'wallpaper'
  | 'kartograph'
  | 'road'
  | 'nebula'
  | 'live'
  | 'reserve'
  | 'meteor'
  | 'supernova'
  | 'sunCollection';

/** Emitted by `VerseApiService.starEarned$` whenever a NEW star was earned. */
export interface StarEarnedEvent {
  readonly key: VerseStarKey;
  readonly patchLine: string;
  /** Lit stars of that patch after this one. */
  readonly lit: number;
  /** Stars per constellation (7). */
  readonly total: number;
  /** Rewards / milestones crossed by this star (empty for most). */
  readonly unlocked: readonly StarUnlockKey[];
}

export interface VerseExplorerPatch {
  readonly patchLine: string;
  readonly liveAt: string | null;
  readonly stars: readonly VerseStarKey[];
  /** ISO timestamp per earned star. */
  readonly starDates: Readonly<Partial<Record<VerseStarKey, string>>>;
  readonly starCount: number;
  readonly sun: boolean;
  /** The <= 7 keys offered for this patch. */
  readonly offered: readonly VerseStarKey[];
  /** `className` / `name` are null until the guess was made (or the patch is complete). */
  readonly constellation: (Omit<VerseConstellation, 'patchLine'> & { readonly name: string | null }) | null;
  readonly comet: VerseComet;
  readonly guess: VerseGuess;
  readonly unlocks: { readonly logEntry: boolean; readonly community: boolean; readonly wallpaper: boolean };
}

export type VerseVersionSource = 'ptu' | 'eptu' | 'evocati' | 'derived';
export const VERSE_VERSION_SOURCES: readonly VerseVersionSource[] = ['ptu', 'eptu', 'evocati', 'derived'];

/** The next concrete x.y.z patch (4.4.2) the comet can be tipped on; absent until the version-tip migration is live. */
export interface VerseVersionComet {
  /** `major.minor.patch`, patch >= 1. */
  readonly patchVersion: string;
  /** The line of that version (`major.minor`). */
  readonly patchLine: string;
  /** The newest LIVE x.y.z, when known. */
  readonly liveVersion: string | null;
  readonly comet: VerseComet;
  /** Sun splinters the caller holds (an x.y.z hit earns one). */
  readonly splinters: number;
  /** Where the target version was recognised; null when unknown. */
  readonly source: VerseVersionSource | null;
}

/** The patch in the PTU ring (not LIVE yet): where the comet can be tipped. */
export interface VerseUpcomingPatch {
  readonly patchLine: string;
  readonly comet: VerseComet;
}

export interface VerseExplorerState {
  /** Newest first. */
  readonly patches: readonly VerseExplorerPatch[];
  /** Null when no patch is in testing. */
  readonly upcoming: VerseUpcomingPatch | null;
  readonly totalStars: number;
  /** Patch lines with a sun (comet hit within +-1 day). */
  readonly suns: readonly string[];
  /** Sun splinters (3 = one small sun); 0 on a server without the migration. Never counts as a star. */
  readonly sunSplinters: number;
  readonly streak: {
    readonly current: number;
    readonly best: number;
    readonly reserveAvailable: boolean;
    readonly reservesUsed: number;
  };
  /** `stars`: lit stars across all patch lines (server field, absent on an older server). */
  readonly kartograph: { readonly unlocked: boolean; readonly rank: number; readonly stars?: number };
  /** Streak rewards unlock on the best streak: road 2, nebula 3, live 4, reserve 5, meteor 6, supernova 7. */
  readonly rewards: {
    readonly road: boolean;
    readonly nebula: boolean;
    readonly live: boolean;
    readonly reserve: boolean;
    readonly meteor: boolean;
    readonly supernova: boolean;
    readonly sunCollection: boolean;
  };
}

/** Anon-safe aggregate of a patch line (verse_community_stars): counts only. */
export interface VerseCommunityStars {
  readonly patchLine: string;
  readonly explorers: number;
  readonly stars: Readonly<Partial<Record<VerseStarKey, number>>>;
}

/** A player's idea for a new rank reward (verse_rank_ideas), votes desc. */
export interface VerseRankIdea {
  readonly id: string;
  readonly body: string;
  readonly votes: number;
  /** The caller has voted for it. */
  readonly voted: boolean;
  /** The caller wrote it. */
  readonly mine: boolean;
  readonly createdAt: string;
  /** Archived by an admin (only admins receive these). */
  readonly archived: boolean;
}

/** Result of a vote toggle. */
export interface VerseRankIdeaVote {
  readonly voted: boolean;
  readonly votes: number;
}

/** Outcome of a user action; `errorKey` is an `errors.*` i18n key. */
export type VerseResult<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly errorKey: string };

export type VerseLoadState = 'idle' | 'loading' | 'ready' | 'error';

// ---------------------------------------------------------------- mappers

type Row = Record<string, unknown>;

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const sn = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
const b = (v: unknown): boolean => v === true;
const obj = (v: unknown): Row => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const starKeys = (v: unknown): VerseStarKey[] =>
  arr(v).filter((k): k is VerseStarKey => VERSE_STAR_KEYS.includes(k as VerseStarKey));

function mapPoints(v: unknown): VersePoint[] {
  return arr(v).map((p) => {
    const a = arr(p);
    return [n(a[0]), n(a[1])] as const;
  });
}

export function mapDigest(raw: unknown): VerseDigest | null {
  const r = obj(raw);
  if (!Array.isArray(r['items'])) return null;
  const counts = obj(r['counts']);
  const gate = (k: VerseDoor): VerseGateCount => {
    const g = obj(counts[k]);
    return g['total'] === undefined ? { recent: n(g['recent']) } : { recent: n(g['recent']), total: n(g['total']) };
  };
  const p = r['patch'] ? obj(r['patch']) : null;
  return {
    generatedAt: s(r['generated_at']),
    items: arr(r['items']).map((x) => {
      const i = obj(x);
      return {
        key: s(i['key']),
        kind: s(i['kind']) as VerseItemKind,
        // Video titles arrive with the channel's "| Star Citizen" tag — noise on a Star Citizen page.
        title: s(i['title']).replace(/\s*[|–-]\s*Star Citizen\s*$/i, ''),
        url: sn(i['url']),
        summary: sn(i['summary']),
        image: sn(i['image']),
        at: sn(i['at']),
        pinned: b(i['pinned']),
        score: n(i['score']),
        rank: n(i['rank']),
      };
    }),
    suggested: Math.min(7, Math.max(3, n(r['suggested']) || 3)),
    patch: p
      ? {
          line: s(p['line']),
          liveAt: sn(p['live_at']),
          channels: Object.fromEntries(Object.entries(obj(p['channels'])).map(([k, v]) => [k, s(v)])),
          channelInfo: mapChannelInfo(p['channel_info']),
          status: p['status'] === 'ptu' ? 'ptu' : 'live',
        }
      : null,
    counts: { news: gate('news'), patches: gate('patches'), gallery: gate('gallery') },
  };
}

const nn = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

function mapChannelBuild(r: Row): VerseChannelBuild {
  return {
    version: s(r['version']),
    startedAt: sn(r['started_at']),
    threadFirstAt: sn(r['thread_first_at']),
    wave: nn(r['wave']),
    replies: n(r['replies']),
    votes: n(r['votes']),
    ticketShare: nn(r['ticket_share']),
    ticketVoteShare: nn(r['ticket_vote_share']),
  };
}

/** `patch.channel_info` → camelCase; entries without a version are dropped. */
export function mapChannelInfo(raw: unknown): Readonly<Record<string, VerseChannelInfo>> {
  const out: Record<string, VerseChannelInfo> = {};
  for (const [channel, v] of Object.entries(obj(raw))) {
    const cur = mapChannelBuild(obj(v));
    if (!cur.version) continue;
    const prevRaw = obj(obj(v)['previous']);
    const prev = mapChannelBuild(prevRaw);
    out[channel] = { ...cur, previous: prev.version ? { ...prev, endedAt: sn(prevRaw['ended_at']) } : null };
  }
  return out;
}

const COMET_STATES: readonly VerseCometStateKey[] = ['none', 'tipped', 'hit', 'miss'];
const GUESS_STATES: readonly VerseGuessStateKey[] = ['unavailable', 'open', 'correct', 'wrong'];

export function mapComet(raw: unknown): VerseComet {
  const r = obj(raw);
  const state = COMET_STATES.find((x) => x === r['state']) ?? 'none';
  const reason = r['locked_reason'];
  return {
    state,
    tippedDate: sn(r['tipped_date']),
    locked: b(r['locked']),
    lockedReason: reason === 'live' || reason === 'announced' ? reason : null,
    announcedDate: sn(r['announced_date']),
  };
}

const PATCH_VERSION_RE = /^\d{1,2}\.\d{1,2}\.\d{1,2}$/;

/** `verse_comet_version_state()` payload; null when there is no target (or the RPC is not deployed yet). */
export function mapVersionComet(raw: unknown): VerseVersionComet | null {
  const r = obj(raw);
  const version = sn(r["patch_version"]);
  if (!version || !PATCH_VERSION_RE.test(version) || !r["comet"]) return null;
  const parts = version.split(".");
  return {
    patchVersion: version,
    patchLine: sn(r["patch_line"]) ?? parts[0] + "." + parts[1],
    liveVersion: sn(r["live_version"]),
    comet: mapComet(r["comet"]),
    splinters: Math.max(0, Math.floor(n(r["splinters"]))),
    source: VERSE_VERSION_SOURCES.find((x) => x === r["source"]) ?? null,
  };
}

export function mapGuess(raw: unknown): VerseGuess {
  const r = obj(raw);
  return {
    state: GUESS_STATES.find((x) => x === r['state']) ?? 'unavailable',
    guessedClass: sn(r['guessed_class']),
    answerClass: sn(r['answer_class']),
    answerName: sn(r['answer_name']),
  };
}

export function mapGuessOptions(raw: unknown): VerseGuessOptions | null {
  if (raw === null || raw === undefined) return null;
  const r = obj(raw);
  return {
    ...mapGuess(r),
    patchLine: s(r['patch_line']),
    options: arr(r['options']).map((o) => ({ className: s(obj(o)['class_name']), name: s(obj(o)['name']) })),
  };
}

export function mapGuessResult(raw: unknown): VerseGuessResult | null {
  if (raw === null || raw === undefined) return null;
  const r = obj(raw);
  return {
    patchLine: s(r['patch_line']),
    correct: b(r['correct']),
    answerClass: s(r['answer_class']),
    answerName: s(r['answer_name']),
    starEarned: b(r['star_earned']),
  };
}

function mapStarDates(v: unknown): Partial<Record<VerseStarKey, string>> {
  const o = obj(v);
  const out: Partial<Record<VerseStarKey, string>> = {};
  for (const k of VERSE_STAR_KEYS) if (typeof o[k] === 'string') out[k] = o[k] as string;
  return out;
}

export function mapExplorer(raw: unknown): VerseExplorerState | null {
  if (raw === null || raw === undefined) return null;
  const r = obj(raw);
  const st = obj(r['streak']);
  const k = obj(r['kartograph']);
  const rw = obj(r['rewards']);
  return {
    upcoming: r['upcoming']
      ? { patchLine: s(obj(r['upcoming'])['patch_line']), comet: mapComet(obj(r['upcoming'])['comet']) }
      : null,
    patches: arr(r['patches']).map((x) => {
      const p = obj(x);
      const c = p['constellation'] ? obj(p['constellation']) : null;
      const u = obj(p['unlocks']);
      return {
        patchLine: s(p['patch_line']),
        liveAt: sn(p['live_at']),
        stars: starKeys(p['stars']),
        starDates: mapStarDates(p['star_dates']),
        starCount: n(p['star_count']),
        sun: b(p['sun']),
        offered: starKeys(p['offered']),
        constellation: c
          ? {
              className: sn(c['class_name']),
              name: sn(c['name']),
              kind: c['kind'] === 'ground' ? 'ground' : 'ship',
              points: mapPoints(c['points']),
            }
          : null,
        comet: mapComet(p['comet']),
        guess: mapGuess(p['guess']),
        unlocks: { logEntry: b(u['log_entry']), community: b(u['community']), wallpaper: b(u['wallpaper']) },
      };
    }),
    totalStars: n(r['total_stars']),
    suns: arr(r['suns']).map(s),
    sunSplinters: Math.max(0, Math.floor(n(r['sun_splinters']))),
    streak: {
      current: n(st['current']),
      best: n(st['best']),
      reserveAvailable: b(st['reserve_available']),
      reservesUsed: n(st['reserves_used']),
    },
    kartograph: { unlocked: b(k['unlocked']), rank: n(k['rank']), ...(typeof k['stars'] === 'number' ? { stars: n(k['stars']) } : {}) },
    rewards: {
      road: b(rw['road']),
      nebula: b(rw['nebula']),
      live: b(rw['live']),
      reserve: b(rw['reserve']),
      meteor: b(rw['meteor']),
      supernova: b(rw['supernova']),
      sunCollection: b(rw['sun_collection']),
    },
  };
}

export function mapCommunityStars(raw: unknown): VerseCommunityStars | null {
  if (raw === null || raw === undefined) return null;
  const r = obj(raw);
  const st = obj(r['stars']);
  const stars: Partial<Record<VerseStarKey, number>> = {};
  for (const k of VERSE_STAR_KEYS) if (st[k] !== undefined) stars[k] = n(st[k]);
  return { patchLine: s(r['patch_line']), explorers: n(r['explorers']), stars };
}

export function mapRankIdea(raw: unknown): VerseRankIdea {
  const r = obj(raw);
  return {
    id: s(r['id']),
    body: s(r['body']),
    votes: Math.max(0, n(r['votes'])),
    voted: b(r['voted']),
    mine: b(r['mine']),
    createdAt: s(r['created_at']),
    archived: b(r['archived']),
  };
}

/** `verse_rank_ideas()` payload: ideas with an id and a text, votes desc; anything else is dropped. */
export function mapRankIdeas(raw: unknown): VerseRankIdea[] {
  return arr(raw)
    .map(mapRankIdea)
    .filter((i) => i.id !== '' && i.body !== '')
    .sort((a, c) => c.votes - a.votes);
}

export function mapConstellation(raw: unknown): VerseConstellation | null {
  if (!raw) return null;
  const r = obj(raw);
  return {
    patchLine: s(r['patch_line']),
    className: sn(r['class_name']),
    kind: r['kind'] === 'ground' ? 'ground' : 'ship',
    points: mapPoints(r['points']),
  };
}

/**
 * The briefing's top list: admin pins first, then unseen before seen, each in
 * server rank order, cut to the adaptive length.
 */
export function rankTopItems(digest: VerseDigest | null, seen: ReadonlySet<string>): VerseDigestItem[] {
  if (!digest) return [];
  const bucket = (i: VerseDigestItem): number => (i.pinned ? 0 : seen.has(i.key) ? 2 : 1);
  return [...digest.items].sort((a, c) => bucket(a) - bucket(c) || a.rank - c.rank).slice(0, digest.suggested);
}
