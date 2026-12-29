import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { accountScope } from '../core/account-scope';
import { AnalyticsService } from '../core/analytics.service';
import { REUSE_MS } from '../core/deadline';
import { toErrorKey } from '../core/describe-error';
import { logWarn } from '../core/log';
import { readMigrated } from '../core/storage-keys';
import { SupabaseClientProvider } from '../core/supabase.client';
import { isMissingColumnError } from './exemplar-ai.service';
import {
  ConfigLoadoutEntry,
  FollowRefresh,
  HangarRoleLoadout,
  HangarRoleLoadoutRow,
  HangarShareLink,
  HangarShip,
  HangarShipConfig,
  HangarShipConfigRow,
  HangarShipRow,
  HangarShipOrigin,
  HangarShipStatus,
  PeekedSharedLoadout,
  RoleLoadoutItem,
  RoleLoadoutRole,
  ShipConfigRole,
  mapHangarRoleLoadout,
  mapHangarShareLink,
  mapHangarShip,
  mapHangarShipConfig,
  mapPeekedSharedLoadout,
} from './hangar.types';

/** i18n key for an adopt RPC that answered without a usable config. */
const ADOPT_FAILED = 'hangar.errors.adoptFailed';

/** Why `adopt_shared_loadout` refuses: raised with these codes in the migration, so the reader can act on it. */
const ADOPT_REFUSED: Readonly<Record<string, string>> = {
  '22023': 'hangar.errors.adoptOwn',
  P0002: 'hangar.shared.unavailable.body',
};

/** Postgres unique_violation — a concurrent device took the same slot. */
const UNIQUE_VIOLATION = '23505';

/** `hangar_ships.qty` allows 1..999 (migration 20261108130000). */
function clampShipQty(qty: number): number {
  return Math.min(999, Math.max(1, Math.round(qty)));
}

/**
 * "Recently chosen" facility (codex landing redesign, HangarPicker fly-out —
 * `implement-brief.md` §17): the top 3 ships/sets the user picked, most recent
 * first. Local-only preference data, same class of storage as `flagshipKey`
 * below (no `ConsentService` gate — this mirrors the existing flagship cache,
 * not the `preferencesAllowed()`-gated baseline in `upcoming-ships.service.ts`).
 */
const RECENT_MAX = 3;
const RECENT_SHIPS_KEY = 'verse-companion.hangar.recentShipClassNames';
const RECENT_SETS_KEY = 'verse-companion.hangar.recentSetIds';

/**
 * CRUD + signal store for the personal hangar (hangar_ships,
 * hangar_ship_configs, hangar_role_loadouts — all RLS self-only).
 * Catalog lookups stay in CodexService; this service never touches codex_*.
 */
@Injectable({ providedIn: 'root' })
export class HangarService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);
  private readonly analytics = inject(AnalyticsService);
  /** The next account in this tab must not meet the hangar of the last one: every reader takes "not empty" for "loaded". */
  private readonly account = accountScope(() => {
    this.loadedAt = 0;
    this.loaded.set(false);
    this.ships.set([]);
    this.roleLoadouts.set([]);
    this.error.set(null);
    this.flagshipClassName.set(this.readFlagship());
    if (this.loadAllInFlight?.stillMine() === false) {
      this.loadAllInFlight = null;
      this.loading.set(false);
    }
  });

  readonly ships = signal<HangarShip[]>([]);
  readonly roleLoadouts = signal<HangarRoleLoadout[]>([]);
  readonly loading = signal(false);
  /** Ships and sets were read once for this account. Until then an empty list means "not known", not "no ships". */
  readonly loaded = signal(false);
  /** i18n key, never raw text. */
  readonly error = signal<string | null>(null);


  // Flagship = the user's single pinned "standard ship" (a ship class name),
  // driving the Codex Bridge hero. Source of truth is
  // profiles.flagship_ship_class (migration 20260705140500 — cross-device);
  // localStorage stays as the offline cache and as the one-time migration
  // source for pins made before the column existed.
  readonly flagshipClassName = signal<string | null>(null);

  // "Recently chosen" — ordered ids, most recent first, persisted below.
  private readonly recentShipClassNames = signal<string[]>(
    this.readRecentIds(RECENT_SHIPS_KEY),
  );
  private readonly recentSetIds = signal<string[]>(this.readRecentIds(RECENT_SETS_KEY));

  constructor() {
    this.flagshipClassName.set(this.readFlagship());
  }

  /**
   * Top 3 recently picked ships, most recent first. Falls back to the first 3
   * hangar ships (in `ships()` order) when nothing was picked yet, so the
   * HangarPicker fly-out is never empty for a first-time visitor with ships
   * already in the hangar.
   */
  readonly recentShips = computed<HangarShip[]>(() => {
    const byClass = new Map(this.ships().map((s) => [s.shipClassName, s]));
    const picked = this.recentShipClassNames()
      .map((className) => byClass.get(className))
      .filter((s): s is HangarShip => !!s)
      .slice(0, RECENT_MAX);
    return picked.length > 0 ? picked : this.ships().slice(0, RECENT_MAX);
  });

  /** Same as {@link recentShips}, for role loadouts ("sets"). */
  readonly recentSets = computed<HangarRoleLoadout[]>(() => {
    const byId = new Map(this.roleLoadouts().map((l) => [l.id, l]));
    const picked = this.recentSetIds()
      .map((id) => byId.get(id))
      .filter((l): l is HangarRoleLoadout => !!l)
      .slice(0, RECENT_MAX);
    return picked.length > 0 ? picked : this.roleLoadouts().slice(0, RECENT_MAX);
  });

  /** Record a ship pick, moving it to the front of the recent list (dedup). */
  markShipPicked(shipClassName: string): void {
    if (!shipClassName) return;
    const next = [shipClassName, ...this.recentShipClassNames().filter((c) => c !== shipClassName)].slice(
      0,
      RECENT_MAX,
    );
    this.recentShipClassNames.set(next);
    this.writeRecentIds(RECENT_SHIPS_KEY, next);
  }

  /** Record a set (role loadout) pick, moving it to the front of the recent list (dedup). */
  markSetPicked(setId: string): void {
    if (!setId) return;
    const next = [setId, ...this.recentSetIds().filter((id) => id !== setId)].slice(0, RECENT_MAX);
    this.recentSetIds.set(next);
    this.writeRecentIds(RECENT_SETS_KEY, next);
  }

  private readRecentIds(key: string): string[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = readMigrated(key);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
    } catch {
      return [];
    }
  }

  private writeRecentIds(key: string, ids: string[]): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(key, JSON.stringify(ids));
    } catch {
      // quota / private mode — the in-memory signal still drives this session.
    }
  }

  readonly pinnedShips = computed(() =>
    this.ships()
      .filter((s) => s.pinnedRank !== null)
      .sort((a, b) => (a.pinnedRank ?? 9) - (b.pinnedRank ?? 9)),
  );
  readonly ownedCount = computed(() => this.ships().filter((s) => s.status === 'owned').length);

  private get userId(): string | null {
    return this.auth.user()?.id ?? null;
  }

  /** When the last complete read arrived, 0 = none for this account. */
  private loadedAt = 0;
  private loadAllInFlight: { run: Promise<void>; stillMine: () => boolean } | null = null;

  /** Loads ships + role loadouts in one go. Errors land in `error`. Concurrent
   * callers (a page's own load + a dependent lookup) share one round trip, unless it was started for another account.
   * `reuse`: for a page or service that opens and needs the hangar, takes what arrived within {@link REUSE_MS}. */
  loadAll({ reuse = false } = {}): Promise<void> {
    if (this.loadAllInFlight?.stillMine()) return this.loadAllInFlight.run;
    const stillMine = this.account.capture();
    if (reuse && !this.error() && this.loadedAt && Date.now() - this.loadedAt < REUSE_MS) return Promise.resolve();
    const run = this.loadAllOnce(stillMine).finally(() => {
      if (this.loadAllInFlight?.run === run) this.loadAllInFlight = null;
    });
    this.loadAllInFlight = { run, stillMine };
    return run;
  }

  private async loadAllOnce(stillMine: () => boolean): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [shipsRes, loadoutsRes] = await Promise.all([
        this.sb.client
          .from('hangar_ships')
          .select('*')
          .order('pinned_rank', { ascending: true, nullsFirst: false })
          .order('created_at', { ascending: false }),
        this.sb.client
          .from('hangar_role_loadouts')
          .select('*')
          .order('updated_at', { ascending: false }),
      ]);
      if (!stillMine()) return;
      if (shipsRes.error) throw shipsRes.error;
      if (loadoutsRes.error) throw loadoutsRes.error;
      this.ships.set(((shipsRes.data ?? []) as HangarShipRow[]).map(mapHangarShip));
      this.roleLoadouts.set(
        ((loadoutsRes.data ?? []) as HangarRoleLoadoutRow[]).map(mapHangarRoleLoadout),
      );
      this.loaded.set(true);
      // Sync the flagship now the user id is guaranteed available (the
      // constructor may have run before auth resolved). DB-first, see below.
      await this.syncFlagship();
      if (stillMine()) this.loadedAt = Date.now();
    } catch (err) {
      this.loadedAt = 0;
      if (stillMine()) this.error.set(toErrorKey('hangar', 'loadAll', err));
    } finally {
      if (stillMine()) this.loading.set(false);
    }
  }

  // ── ships ──────────────────────────────────────────────────────────────────

  /**
   * Adds a ship; `extra` lands in the same insert, so a new row never exists without its copies.
   * A ship that is already there comes back as it is (`extra` is not applied): check its `status`.
   */
  async addShip(
    shipClassName: string,
    status: HangarShipStatus = 'owned',
    extra: { qty?: number } = {},
  ): Promise<HangarShip | null> {
    const userId = this.userId;
    if (!userId) return null;
    const stillMine = this.account.capture();
    const row = {
      user_id: userId,
      ship_class_name: shipClassName,
      status,
      ...(extra.qty !== undefined && extra.qty > 1 ? { qty: clampShipQty(extra.qty) } : {}),
    };
    const { data, error } = await this.sb.client
      .from('hangar_ships')
      .insert(row)
      .select('*')
      .single();
    if (!stillMine()) return null;
    if (error) {
      // 23505 = duplicate (user_id, ship_class_name) — the ship is already in
      // the hangar; surface it as a no-op rather than an error. Not in the
      // cache = another device added it, or the answer to an earlier insert got lost.
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
        return this.shipByClassName(shipClassName) ?? (await this.readShipByClassName(shipClassName));
      }
      this.error.set(toErrorKey('hangar', 'addShip', error, { shipClassName }));
      return null;
    }
    const ship = mapHangarShip(data as HangarShipRow);
    this.ships.set([ship, ...this.ships()]);
    this.analytics.track('hangar:ship_add', {
      ship_class: shipClassName,
      status,
      ship_count: this.ships().length,
    });
    return ship;
  }

  /** Reads one ship row the cache does not know and puts it there. Null (with `error` set) when that fails. */
  private async readShipByClassName(shipClassName: string): Promise<HangarShip | null> {
    const stillMine = this.account.capture();
    const { data, error } = await this.sb.client
      .from('hangar_ships')
      .select('*')
      .eq('ship_class_name', shipClassName)
      .maybeSingle();
    if (!stillMine()) return null;
    if (error || !data) {
      this.error.set(toErrorKey('hangar', 'addShip', error, { shipClassName }));
      return null;
    }
    const ship = mapHangarShip(data as HangarShipRow);
    this.ships.set([ship, ...this.ships().filter((s) => s.id !== ship.id)]);
    return ship;
  }

  shipByClassName(shipClassName: string): HangarShip | null {
    return this.ships().find((s) => s.shipClassName === shipClassName) ?? null;
  }

  shipById(id: string): HangarShip | null {
    return this.ships().find((s) => s.id === id) ?? null;
  }

  async getShip(id: string): Promise<HangarShip | null> {
    const cached = this.shipById(id);
    if (cached) return cached;
    const { data, error } = await this.sb.client
      .from('hangar_ships')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    // A failed read throws: "the ship does not exist" and "the read failed"
    // are different states on the detail page (retry vs. not found).
    if (error) throw error;
    if (!data) return null;
    return mapHangarShip(data as HangarShipRow);
  }

  async updateShip(
    id: string,
    patch: Partial<{
      customName: string | null;
      status: HangarShipStatus;
      selectedSkinId: string | null;
      notes: string | null;
      qty: number;
      origin: HangarShipOrigin | null;
    }>,
  ): Promise<boolean> {
    const update: Record<string, unknown> = {};
    if ('customName' in patch) update['custom_name'] = patch.customName;
    if ('status' in patch) update['status'] = patch.status;
    if ('selectedSkinId' in patch) update['selected_skin_id'] = patch.selectedSkinId;
    if ('notes' in patch) update['notes'] = patch.notes;
    if ('qty' in patch && patch.qty !== undefined) update['qty'] = clampShipQty(patch.qty);
    if ('origin' in patch) update['origin'] = patch.origin;
    const { data, error } = await this.sb.client
      .from('hangar_ships')
      .update(update)
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      this.error.set(toErrorKey('hangar', 'updateShip', error, { id }));
      return false;
    }
    this.replaceShip(mapHangarShip(data as HangarShipRow));
    return true;
  }

  /**
   * Pin a ship to a top-3 slot (rank 1..3) or unpin (rank null).
   * The previous occupant of the slot is unpinned first — two sequential
   * updates instead of a transaction. The DB enforces one ship per slot
   * (`hangar_ships_pin_unique`); when the cached occupant is stale (another
   * device pinned meanwhile) the final update fails with 23505, and the pins
   * are re-read and the pin retried exactly once (AUD-111).
   */
  async pinShip(id: string, rank: 1 | 2 | 3 | null): Promise<boolean> {
    let attempt = await this.pinShipOnce(id, rank);
    if (attempt.conflict !== null) {
      if (!(await this.refreshPinnedRanks())) await this.loadAll();
      attempt = await this.pinShipOnce(id, rank);
    }
    if (attempt.conflict !== null) this.error.set(toErrorKey('hangar', 'pinShip', attempt.conflict, { id, rank }));
    return attempt.ok;
  }

  /**
   * One pin attempt. `conflict` carries the error of a unique-slot
   * violation (23505) and leaves `error` untouched so the caller can retry;
   * every other failure sets `error` itself.
   */
  private async pinShipOnce(
    id: string,
    rank: 1 | 2 | 3 | null,
  ): Promise<{ ok: boolean; conflict: unknown }> {
    if (rank !== null) {
      const occupant = this.ships().find((s) => s.pinnedRank === rank && s.id !== id);
      if (occupant) {
        const { error: clearErr } = await this.sb.client
          .from('hangar_ships')
          .update({ pinned_rank: null })
          .eq('id', occupant.id);
        if (clearErr) {
          this.error.set(toErrorKey('hangar', 'pinShip', clearErr, { id, rank }));
          return { ok: false, conflict: null };
        }
        this.replaceShip({ ...occupant, pinnedRank: null });
      }
    }
    const { data, error } = await this.sb.client
      .from('hangar_ships')
      .update({ pinned_rank: rank })
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      if (error.code === UNIQUE_VIOLATION) return { ok: false, conflict: error };
      this.error.set(toErrorKey('hangar', 'pinShip', error, { id, rank }));
      return { ok: false, conflict: null };
    }
    this.replaceShip(mapHangarShip(data as HangarShipRow));
    return { ok: true, conflict: null };
  }

  /**
   * Re-read every pinned rank and reconcile the cache in both directions: a
   * returned ship takes the read rank, a cached pin missing from the answer
   * is cleared. No `loading` flip, so the page does not flicker. Returns
   * false when the read fails (the caller then falls back to `loadAll`).
   */
  private async refreshPinnedRanks(): Promise<boolean> {
    const { data, error } = await this.sb.client
      .from('hangar_ships')
      .select('id, pinned_rank')
      .not('pinned_rank', 'is', null);
    if (error) return false;
    const ranks = new Map(
      ((data ?? []) as { id: string; pinned_rank: number | null }[]).map((r) => [r.id, r.pinned_rank]),
    );
    for (const ship of this.ships()) {
      const read = ranks.get(ship.id) ?? null;
      if (read !== ship.pinnedRank) this.replaceShip({ ...ship, pinnedRank: read });
    }
    return true;
  }

  async removeShip(id: string): Promise<boolean> {
    const removed = this.shipById(id);
    const stillMine = this.account.capture();
    const { error } = await this.sb.client.from('hangar_ships').delete().eq('id', id);
    if (!stillMine()) return !error;
    if (error) {
      this.error.set(toErrorKey('hangar', 'removeShip', error, { id }));
      return false;
    }
    this.ships.set(this.ships().filter((s) => s.id !== id));
    // Clear the flagship if the removed ship was it — never point at a gone ship.
    if (removed && this.flagshipClassName() === removed.shipClassName) {
      this.setFlagship(null);
    }
    if (removed) {
      this.analytics.track('hangar:ship_remove', {
        ship_class: removed.shipClassName,
        status: removed.status,
        ship_count: this.ships().length,
      });
    }
    return true;
  }

  // ── flagship (pinned standard ship) ──────────────────────────────────────────

  /** Is this ship class the user's current flagship? */
  isFlagship(shipClassName: string): boolean {
    return this.flagshipClassName() === shipClassName;
  }

  /**
   * Designate exactly ONE ship class as the flagship (or clear with null).
   * Pinning a new flagship un-pins the previous — the signal holds a single
   * value, so writing it is inherently exclusive. Written through to
   * profiles.flagship_ship_class (cross-device) and mirrored to localStorage
   * (offline cache); the signal drives the UI synchronously either way.
   */
  setFlagship(shipClassName: string | null): void {
    this.flagshipClassName.set(shipClassName);
    this.writeFlagship(shipClassName);
    void this.persistFlagshipRemote(shipClassName);
    if (shipClassName) {
      this.analytics.track('hangar:flagship_select', { ship_class: shipClassName });
    }
  }

  /** Toggle: pin if not the flagship, clear if it already is (single flagship). */
  toggleFlagship(shipClassName: string): void {
    this.setFlagship(this.isFlagship(shipClassName) ? null : shipClassName);
  }

  /**
   * Hydrate the flagship: the profile column is the source of truth. A
   * device-local pin from before the column existed is promoted to the DB
   * exactly once (per-device marker) — afterwards a remote NULL means
   * "cleared" and wins over any stale local cache.
   */
  private async syncFlagship(): Promise<void> {
    const userId = this.userId;
    if (!userId) {
      this.flagshipClassName.set(this.readFlagship());
      return;
    }
    try {
      // profiles.flagship_ship_class postdates the generated database.types —
      // untyped access, same pattern as the blueprint queries in CodexService.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = this.sb.client as any;
      const { data, error } = await sb
        .from('profiles')
        .select('flagship_ship_class')
        .eq('id', userId)
        .maybeSingle();
      if (this.userId !== userId) return;
      if (error) throw error;
      const remote = (data?.['flagship_ship_class'] as string | null) ?? null;
      const local = this.readFlagship();
      if (!remote && local && !this.flagshipMigrated()) {
        // One-time promotion of the pre-column local pin.
        this.flagshipClassName.set(local);
        void this.persistFlagshipRemote(local);
      } else {
        this.flagshipClassName.set(remote);
        this.writeFlagship(remote);
      }
      this.markFlagshipMigrated();
    } catch (error) {
      logWarn('hangar', 'flagship read failed', error);
      // Offline / stubbed client — the local cache still drives this session.
      this.flagshipClassName.set(this.readFlagship());
    }
  }

  /** Write-through to profiles.flagship_ship_class. Failures degrade to local-only. */
  private async persistFlagshipRemote(shipClassName: string | null): Promise<void> {
    const userId = this.userId;
    if (!userId) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = this.sb.client as any;
      const { error } = await sb
        .from('profiles')
        .update({ flagship_ship_class: shipClassName })
        .eq('id', userId);
      if (error) this.error.set(toErrorKey('hangar', 'persistFlagshipRemote', error, { shipClassName }));
    } catch (error) {
      logWarn('hangar', 'flagship pin write failed', { shipClassName, error });
      // Offline / stubbed client — localStorage keeps the pin; the next
      // syncFlagship() with a live client reconciles.
    }
  }

  private flagshipKey(): string | null {
    const uid = this.userId;
    return uid ? `sc.hangar.flagship.${uid}` : null;
  }

  private migratedKey(): string | null {
    const uid = this.userId;
    return uid ? `sc.hangar.flagship.migrated.${uid}` : null;
  }

  private flagshipMigrated(): boolean {
    const key = this.migratedKey();
    if (!key || typeof localStorage === 'undefined') return false;
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  }

  private markFlagshipMigrated(): void {
    const key = this.migratedKey();
    if (!key || typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(key, '1');
    } catch {
      // best-effort marker — a re-promotion attempt is harmless (idempotent write)
    }
  }

  private readFlagship(): string | null {
    const key = this.flagshipKey();
    if (!key || typeof localStorage === 'undefined') return null;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private writeFlagship(shipClassName: string | null): void {
    const key = this.flagshipKey();
    if (!key || typeof localStorage === 'undefined') return;
    try {
      if (shipClassName) localStorage.setItem(key, shipClassName);
      else localStorage.removeItem(key);
    } catch {
      // localStorage may be unavailable (private mode, quota) — degrade to
      // in-memory only; the signal still drives the current session.
    }
  }

  private replaceShip(ship: HangarShip): void {
    this.ships.set(this.ships().map((s) => (s.id === ship.id ? ship : s)));
  }

  // ── ship configs ───────────────────────────────────────────────────────────

  async listConfigs(hangarShipId: string): Promise<HangarShipConfig[]> {
    const { data, error } = await this.sb.client
      .from('hangar_ship_configs')
      .select('*')
      .eq('hangar_ship_id', hangarShipId)
      .order('updated_at', { ascending: false });
    if (error) {
      this.error.set(toErrorKey('hangar', 'listConfigs', error, { hangarShipId }));
      return [];
    }
    return ((data ?? []) as HangarShipConfigRow[]).map(mapHangarShipConfig);
  }

  /**
   * Every config of every hangar ship in one round trip — the HQ ownership
   * index ("which piece is fitted where") needs them all at once. Throws on a
   * failed read so the caller can tell "no configs" from "read failed".
   */
  async listAllConfigs(): Promise<HangarShipConfig[]> {
    if (!this.userId) return [];
    const { data, error } = await this.sb.client
      .from('hangar_ship_configs')
      .select('*')
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return ((data ?? []) as HangarShipConfigRow[]).map(mapHangarShipConfig);
  }

  async createConfig(
    hangarShipId: string,
    name: string,
    role: ShipConfigRole,
    loadout: ConfigLoadoutEntry[] = [],
  ): Promise<HangarShipConfig | null> {
    const userId = this.userId;
    if (!userId) return null;
    const { data, error } = await this.sb.client
      .from('hangar_ship_configs')
      .insert({
        user_id: userId,
        hangar_ship_id: hangarShipId,
        name,
        role,
        loadout: loadout as unknown as never[],
      })
      .select('*')
      .single();
    if (error) {
      this.error.set(toErrorKey('hangar', 'createConfig', error, { hangarShipId }));
      return null;
    }
    return mapHangarShipConfig(data as HangarShipConfigRow);
  }

  /**
   * A wished loadout for a hull (concept holotisch-feinschliff D1): a config row with `is_wish = true`, never active.
   * `columnMissing` = the database has no `is_wish` yet (migration 20261110120000 not pushed): nothing was written,
   * the caller keeps the hull-only wish it already has. Checked once per session, then no more attempts.
   */
  async createWishConfig(
    hangarShipId: string,
    name: string,
    loadout: ConfigLoadoutEntry[],
  ): Promise<{ config: HangarShipConfig | null; columnMissing: boolean }> {
    const userId = this.userId;
    if (!userId) return { config: null, columnMissing: false };
    if (this.wishColumnMissing) return { config: null, columnMissing: true };
    const { data, error } = await this.sb.client
      .from('hangar_ship_configs')
      // The generated DB types do not know is_wish yet (alpha norm: regenerated later), hence the cast.
      .insert({ user_id: userId, hangar_ship_id: hangarShipId, name, role: 'multipurpose', loadout, is_wish: true } as never)
      .select('*')
      .single();
    if (error) {
      if (isMissingColumnError(error)) {
        this.wishColumnMissing = true;
        return { config: null, columnMissing: true };
      }
      this.error.set(toErrorKey('hangar', 'createWishConfig', error, { hangarShipId }));
      return { config: null, columnMissing: false };
    }
    return { config: mapHangarShipConfig(data as HangarShipConfigRow), columnMissing: false };
  }
  private wishColumnMissing = false;

  async updateConfig(
    id: string,
    patch: Partial<{ name: string; role: ShipConfigRole; loadout: ConfigLoadoutEntry[] }>,
  ): Promise<HangarShipConfig | null> {
    const update: Record<string, unknown> = {};
    if (patch.name !== undefined) update['name'] = patch.name;
    if (patch.role !== undefined) update['role'] = patch.role;
    if (patch.loadout !== undefined) update['loadout'] = patch.loadout;
    const { data, error } = await this.sb.client
      .from('hangar_ship_configs')
      .update(update)
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      this.error.set(toErrorKey('hangar', 'updateConfig', error, { id }));
      return null;
    }
    const config = mapHangarShipConfig(data as HangarShipConfigRow);
    this.analytics.track('hangar:ship_config_update', { role: config.role });
    return config;
  }

  /**
   * Activate one config of a ship (deactivates the previous active one first —
   * required by the one-active partial unique index). If another device
   * activated a config between the two updates, the second one fails with
   * 23505 (`hangar_ship_configs_one_active`); clear + set are then retried
   * exactly once — the server-side clear removes the foreign activation, so
   * the last action wins, as on a single device (AUD-111).
   */
  async activateConfig(id: string, hangarShipId: string): Promise<boolean> {
    let attempt = await this.activateConfigOnce(id, hangarShipId);
    if (attempt.conflict !== null) attempt = await this.activateConfigOnce(id, hangarShipId);
    if (attempt.conflict !== null) {
      this.error.set(toErrorKey('hangar', 'activateConfig', attempt.conflict, { id, hangarShipId }));
    }
    return attempt.ok;
  }

  private async activateConfigOnce(
    id: string,
    hangarShipId: string,
  ): Promise<{ ok: boolean; conflict: unknown }> {
    const { error: clearErr } = await this.sb.client
      .from('hangar_ship_configs')
      .update({ is_active: false })
      .eq('hangar_ship_id', hangarShipId)
      .eq('is_active', true);
    if (clearErr) {
      this.error.set(toErrorKey('hangar', 'activateConfig', clearErr, { id, hangarShipId }));
      return { ok: false, conflict: null };
    }
    const { error } = await this.sb.client
      .from('hangar_ship_configs')
      .update({ is_active: true })
      .eq('id', id);
    if (error) {
      if (error.code === UNIQUE_VIOLATION) return { ok: false, conflict: error };
      this.error.set(toErrorKey('hangar', 'activateConfig', error, { id, hangarShipId }));
      return { ok: false, conflict: null };
    }
    return { ok: true, conflict: null };
  }

  async deleteConfig(id: string): Promise<boolean> {
    const { error } = await this.sb.client.from('hangar_ship_configs').delete().eq('id', id);
    if (error) {
      this.error.set(toErrorKey('hangar', 'deleteConfig', error, { id }));
      return false;
    }
    return true;
  }

  // ── role loadouts ──────────────────────────────────────────────────────────

  async createRoleLoadout(
    name: string,
    role: RoleLoadoutRole,
    items: RoleLoadoutItem[] = [],
  ): Promise<HangarRoleLoadout | null> {
    const userId = this.userId;
    if (!userId) return null;
    const stillMine = this.account.capture();
    const { data, error } = await this.sb.client
      .from('hangar_role_loadouts')
      .insert({ user_id: userId, name, role, items: items as unknown as never[] })
      .select('*')
      .single();
    if (!stillMine()) return null;
    if (error) {
      this.error.set(toErrorKey('hangar', 'createRoleLoadout', error, { role }));
      return null;
    }
    const loadout = mapHangarRoleLoadout(data as HangarRoleLoadoutRow);
    this.roleLoadouts.set([loadout, ...this.roleLoadouts()]);
    this.analytics.track('hangar:loadout_create', { role });
    return loadout;
  }

  async getRoleLoadout(id: string): Promise<HangarRoleLoadout | null> {
    const cached = this.roleLoadouts().find((l) => l.id === id);
    if (cached) return cached;
    const { data, error } = await this.sb.client
      .from('hangar_role_loadouts')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return mapHangarRoleLoadout(data as HangarRoleLoadoutRow);
  }

  /**
   * Rename a set. Its pieces change one slot at a time through
   * `setRoleLoadoutSlot` — a whole-`items` write from a caller's own copy is
   * exactly the lost update that method exists to prevent, so this one no
   * longer takes `items`.
   */
  async updateRoleLoadout(id: string, patch: { name: string }): Promise<HangarRoleLoadout | null> {
    const { data, error } = await this.sb.client
      .from('hangar_role_loadouts')
      .update({ name: patch.name })
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      this.error.set(toErrorKey('hangar', 'updateRoleLoadout', error, { id }));
      return null;
    }
    const loadout = mapHangarRoleLoadout(data as HangarRoleLoadoutRow);
    this.roleLoadouts.set(this.roleLoadouts().map((l) => (l.id === loadout.id ? loadout : l)));
    return loadout;
  }

  /**
   * Put one piece into one slot of a set — `piece: null` empties it — without
   * clobbering the rest (audit 2026-09-25, lost update between two tabs).
   *
   * A whole-`items` write from the caller's own, possibly old, copy loses
   * pieces: equip the helmet in one tab, the torso in a second tab opened
   * earlier, and the second write deletes the helmet. Here the merge happens
   * against the SERVER row, and the write only lands if that row is still the
   * one that was read (`updated_at`, bumped by the
   * `hangar_role_loadouts_updated_at` trigger); a write in between means one
   * re-read and one retry.
   *
   * `expect` is the piece the caller showed in the slot when the reader asked
   * to clear it: the slot is only emptied while the server copy still holds
   * that piece, so a stale "remove C54" cannot delete the P4-AR another tab
   * put there since. The set then comes back unchanged and the caller shows
   * what is really in the slot. `null` means the caller showed the slot EMPTY:
   * a piece another tab put there since stays as well. Without `expect` the
   * write is unconditional.
   *
   * A refused write returns null, logs the refusal and leaves the shared
   * `error` alone: both
   * callers report it inline at the control that was used, while `error`
   * drives the hangar banner and the set page's load-failure card.
   */
  async setRoleLoadoutSlot(
    id: string,
    slot: string,
    piece: { className: string; kind: string } | null,
    expect?: string | null,
  ): Promise<HangarRoleLoadout | null> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const read = await this.sb.client
        .from('hangar_role_loadouts')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (read.error) {
        logWarn('hangar', 'slot write refused', { id, slot, error: read.error });
        return null;
      }
      if (!read.data) return null;
      const row = read.data as HangarRoleLoadoutRow;
      const current = mapHangarRoleLoadout(row);
      if (expect !== undefined && (current.items.find((i) => i.slot === slot)?.className || null) !== expect) {
        this.refreshCachedLoadout(current);
        return current;
      }
      const items = current.items.filter((i) => i.slot !== slot);
      if (piece) items.push({ slot, className: piece.className, kind: piece.kind });
      const write = await this.sb.client
        .from('hangar_role_loadouts')
        .update({ items: items as unknown as never[] })
        .eq('id', id)
        .eq('updated_at', row.updated_at)
        .select('*');
      if (write.error) {
        logWarn('hangar', 'slot write refused', { id, slot, error: write.error });
        return null;
      }
      const saved = (write.data ?? [])[0] as HangarRoleLoadoutRow | undefined;
      if (!saved) continue; // written elsewhere in between — merge again on the new row
      const loadout = mapHangarRoleLoadout(saved);
      this.refreshCachedLoadout(loadout);
      return loadout;
    }
    return null;
  }

  /**
   * Swap a set the cache already holds for a fresher copy — never insert one.
   * A single set in an unfilled cache (a tab opened straight on /codex/fps)
   * would look like the user's ONLY set, and the set page would skip its reload.
   */
  private refreshCachedLoadout(loadout: HangarRoleLoadout): void {
    if (this.roleLoadouts().some((l) => l.id === loadout.id)) {
      this.roleLoadouts.set(this.roleLoadouts().map((l) => (l.id === loadout.id ? loadout : l)));
    }
  }

  async deleteRoleLoadout(id: string): Promise<boolean> {
    const { error } = await this.sb.client.from('hangar_role_loadouts').delete().eq('id', id);
    if (error) {
      this.error.set(toErrorKey('hangar', 'deleteRoleLoadout', error, { id }));
      return false;
    }
    this.roleLoadouts.set(this.roleLoadouts().filter((l) => l.id !== id));
    return true;
  }

  // ── loadout sharing (migration 20260920160000, concept it.2/it.3/it.6) ────
  // "Follow" copy model: a recipient's config starts out live-following the
  // owner's; the first edit forks it, irreversibly (s3-follow/s3-fork rules).

  /**
   * Share a config's CURRENT loadout as a token. `channel`/`patchVersion`
   * come from the caller (CodexService.build()) — this service never reads
   * codex_* directly (contract note in hangar.types.ts).
   */
  async createShareLink(
    config: HangarShipConfig,
    shipClassName: string,
    channel: string,
    patchVersion: string,
    expiresAt: string | null = null,
  ): Promise<HangarShareLink | null> {
    const userId = this.userId;
    if (!userId) return null;
    const { data, error } = await this.sb.client
      .from('hangar_share_links')
      .insert({
        created_by: userId,
        ship_class_name: shipClassName,
        channel,
        patch_version: patchVersion,
        loadout: config.loadout as unknown as never[],
        config_name: config.name,
        role: config.role,
        source_config_id: config.id,
        expires_at: expiresAt,
      })
      .select('*')
      .single();
    if (error) {
      this.error.set(toErrorKey('hangar', 'createShareLink', error, { configId: config.id }));
      return null;
    }
    this.analytics.track('hangar:loadout_share', { channel: 'link' });
    return mapHangarShareLink(data as Record<string, unknown>);
  }

  /**
   * Revoke a share link the caller owns (self-only RLS enforces ownership).
   * wave 1.5 (user decision 1): revoke = stop new adoptions only, never a
   * DELETE — existing followers keep following via `source_config_id` until
   * the owner deletes the source config. `hangar_share_links_revoke_guard`
   * (migration) only accepts a null->timestamp write to this one column.
   */
  async revokeShareLink(id: string): Promise<boolean> {
    const { error } = await this.sb.client
      .from('hangar_share_links')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', id);
    if (error) {
      this.error.set(toErrorKey('hangar', 'revokeShareLink', error, { id }));
      return false;
    }
    return true;
  }

  /**
   * The caller's ACTIVE share links of one config (not revoked, not expired),
   * newest first — `list_share_links` (migration 20261008214500, #645). The
   * RPC pins ownership to `auth.uid()`, so a foreign config id answers [].
   * Throws on a failed read: the caller renders an error state with retry,
   * never "no links" (an empty list would invite a duplicate link).
   */
  async listShareLinks(configId: string): Promise<HangarShareLink[]> {
    const { data, error } = await this.sb.client.rpc('list_share_links', { p_config_id: configId });
    if (error) throw error;
    return ((data ?? []) as Record<string, unknown>[]).map(mapHangarShareLink);
  }

  /**
   * Turn a share token into a following config in the CALLER's hangar (adds
   * the ship to their hangar if it is not already there, or returns the
   * existing follow on a re-adopt). Runs through the `adopt_shared_loadout`
   * SECURITY DEFINER RPC — the recipient never reads `hangar_share_links` or
   * the owner's `hangar_ship_configs` row directly. The RPC also resolves
   * the owner's display name (`profiles` is self-read only) and the share's
   * channel/patch context, merged onto the returned config (wave 1.5
   * blocker 4 / should-fix E).
   */
  async adoptSharedLoadout(token: string): Promise<HangarShipConfig | null> {
    const { data, error } = await this.sb.client.rpc('adopt_shared_loadout', { p_token: token });
    if (error || !data) {
      const refused = ADOPT_REFUSED[(error as { code?: string } | null)?.code ?? ''];
      this.error.set(refused ?? (error ? toErrorKey('hangar', 'adoptSharedLoadout', error) : ADOPT_FAILED));
      return null;
    }
    const result = data as {
      configId: string | null;
      ownerName: string | null;
      ownerUserId: string | null;
      ownerUpdatedAt: string | null;
      channel: string | null;
      patchVersion: string | null;
    };
    if (!result.configId) {
      this.error.set(ADOPT_FAILED);
      return null;
    }
    const { data: row, error: readErr } = await this.sb.client
      .from('hangar_ship_configs')
      .select('*')
      .eq('id', result.configId)
      .maybeSingle();
    if (readErr || !row) {
      this.error.set(
        readErr ? toErrorKey('hangar', 'adoptSharedLoadout', readErr, { configId: result.configId }) : ADOPT_FAILED,
      );
      return null;
    }
    const config = mapHangarShipConfig(row as HangarShipConfigRow & Record<string, unknown>);
    return {
      ...config,
      ownerName: result.ownerName,
      ownerUpdatedAt: result.ownerUpdatedAt,
      sharedChannel: result.channel ?? config.sharedChannel,
      sharedPatchVersion: result.patchVersion ?? config.sharedPatchVersion,
    };
  }

  /**
   * Pull the owner's CURRENT loadout into a still-following config, via the
   * `hangar_follow_snapshot` RPC. The RPC performs the follower's own
   * sync-write itself (through the trusted internal-write path, so the
   * migration's share-guard trigger does not mistake this pull for the
   * recipient's own edit and auto-fork it — see the migration comment).
   * The RPC answers null for every reason updates have stopped (owner's config
   * deleted, owner suspended, either side blocked) and deliberately does not
   * say which; the re-read below only tells a copy that forked in another tab
   * ('own') from those ('stopped'). Throws when the pull itself failed.
   */
  async refreshFollowedLoadout(configId: string): Promise<FollowRefresh> {
    const { data, error } = await this.sb.client.rpc('hangar_follow_snapshot', {
      p_config_id: configId,
    });
    if (error?.code === 'P0002') return { kind: 'gone' };
    if (error) throw error;
    const snapshot = data as {
      ownerName: string | null;
      ownerUserId: string | null;
      ownerUpdatedAt: string | null;
      channel: string | null;
      patchVersion: string | null;
    } | null;
    const { data: row, error: readErr } = await this.sb.client
      .from('hangar_ship_configs')
      .select('*')
      .eq('id', configId)
      .maybeSingle();
    if (readErr) throw readErr;
    if (!row) return { kind: 'gone' };
    const config = mapHangarShipConfig(row as HangarShipConfigRow & Record<string, unknown>);
    if (!config.followsOwner) return { kind: 'own', config };
    if (!snapshot) return { kind: 'stopped' };
    return {
      kind: 'updated',
      config: {
        ...config,
        ownerName: snapshot.ownerName,
        ownerUpdatedAt: snapshot.ownerUpdatedAt,
        sharedChannel: snapshot.channel ?? config.sharedChannel,
        sharedPatchVersion: snapshot.patchVersion ?? config.sharedPatchVersion,
      },
    };
  }

  /**
   * Read-only preview of a shared loadout via its token, for a recipient who
   * is not signed in — wave 1.5 user decision 3. Adopting into the hangar
   * (persisting a following config) still requires {@link adoptSharedLoadout}
   * and therefore a session.
   *
   * `null` = no such link (unknown, revoked and expired answer alike); a
   * failed READ throws, so the caller can offer a retry instead of telling
   * the reader the link is gone.
   */
  async peekSharedLoadout(token: string): Promise<PeekedSharedLoadout | null> {
    const { data, error } = await this.sb.client
      .rpc('peek_shared_loadout', { p_token: token })
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return mapPeekedSharedLoadout(data as Record<string, unknown>);
  }

  /**
   * The recipient's first own edit to a followed config: flips
   * `follows_owner` off (irreversibly — s3-fork) and stamps `forked_at`.
   * `patch` carries the actual edit (name/role/loadout) in the SAME write so
   * the fork and the edit that triggered it land in one row version.
   */
  async forkFollowedLoadout(
    id: string,
    patch: Partial<{ name: string; role: ShipConfigRole; loadout: ConfigLoadoutEntry[] }>,
  ): Promise<HangarShipConfig | null> {
    const update: Record<string, unknown> = { follows_owner: false, forked_at: new Date().toISOString() };
    if (patch.name !== undefined) update['name'] = patch.name;
    if (patch.role !== undefined) update['role'] = patch.role;
    if (patch.loadout !== undefined) update['loadout'] = patch.loadout;
    const { data, error } = await this.sb.client
      .from('hangar_ship_configs')
      .update(update)
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      this.error.set(toErrorKey('hangar', 'forkFollowedLoadout', error, { id }));
      return null;
    }
    return mapHangarShipConfig(data as HangarShipConfigRow & Record<string, unknown>);
  }
}
