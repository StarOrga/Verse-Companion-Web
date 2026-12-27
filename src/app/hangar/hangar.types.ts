// Hangar domain interfaces — the personal layer on top of the read-only
// codex catalog (concept: docs/concepts/2026-06-13-web-hangar-redesign.md).
//
// All references into the catalog are SOFT (class_name slugs / skin_id),
// matching the DB design: catalog rows are build-scoped and replaced
// wholesale per extractor run, while hangar rows live forever.

import type { Tables } from '../core/database.types';

export type HangarShipRow = Tables<'hangar_ships'>;
export type HangarShipConfigRow = Tables<'hangar_ship_configs'>;
export type HangarRoleLoadoutRow = Tables<'hangar_role_loadouts'>;

export type HangarShipStatus = 'owned' | 'wishlist';

export const SHIP_CONFIG_ROLES = [
  'combat',
  'mining',
  'salvage',
  'cargo',
  'exploration',
  'racing',
  'medical',
  'multipurpose',
] as const;
export type ShipConfigRole = (typeof SHIP_CONFIG_ROLES)[number];

export const ROLE_LOADOUT_ROLES = ['fps', 'mining', 'salvage', 'medical', 'engineering'] as const;
export type RoleLoadoutRole = (typeof ROLE_LOADOUT_ROLES)[number];

/** One port→item assignment inside a ship config's loadout JSONB. */
export interface ConfigLoadoutEntry {
  portName: string;
  className: string;
  /** codex kind of the assigned entity (weapon/component/item) — display hint. */
  kind: string;
}

/** One slot→item assignment inside a role loadout's items JSONB. */
export interface RoleLoadoutItem {
  slot: string;
  className: string | null; // null = slot intentionally empty
  kind: string | null;
}

/** The positions each role's set is built from — the Codex set page lists them, the FPS archive fills them. */
export const ROLE_SLOT_SUGGESTIONS: Record<RoleLoadoutRole, string[]> = {
  // Knife and grenades have positions of their own, as in the game: since the
  // honest slot fitting a knife no longer fits the sidearm slot (harden scan 2026-09-25).
  fps: ['primary', 'secondary', 'sidearm', 'melee', 'throwable', 'helmet', 'core', 'arms', 'legs', 'undersuit', 'backpack'],
  mining: ['multitool', 'mining-attachment', 'gadget', 'helmet', 'core', 'backpack'],
  salvage: ['multitool', 'salvage-attachment', 'tractor', 'helmet', 'core', 'backpack'],
  medical: ['medgun', 'multitool', 'medpen', 'helmet', 'core', 'backpack'],
  engineering: ['multitool', 'repair-attachment', 'tractor', 'helmet', 'core', 'backpack'],
};

/** An archive piece as far as slot fitting cares: its class name and weapon sub-type. */
export interface SlotCandidate {
  className: string;
  subType: string | null;
}

/**
 * Whether an on-foot archive piece honestly goes into a non-anatomical slot
 * (audit 2026-09-25). The FPS archive used to offer every weapon for every
 * slot of the set's role, so a pistol could land in "mining attachment".
 *
 * Grounded in what the current build actually carries (FPS weapons):
 *  - guns by sub-type — Medium/Large are long guns, Small are pistols;
 *  - knives (sub-type Knife) and grenades (Grenade) by sub-type, into the
 *    fps set's melee and throwable positions;
 *  - the Pyro RYT multi-tool (`grin_multitool_01…`), whose `_default_mining`,
 *    `_default_salvage_repair`, `_default_tractorbeam` and `_default_healing`
 *    records are the multi-tool with that attachment fitted;
 *  - the Cambio SRT (`grin_salvage_repair_01`), the MaxLift tractor beams
 *    (`grin_tractor_01…`) and the ParaMed medical device (`crlf_medgun_01`).
 * The medgun slot takes the ParaMed only: the healing multi-tool goes into
 * the medical set's own multi-tool slot (the archive folds it into the plain
 * multi-tool card anyway, and readiness counts it as a gadget, not medical).
 * Medpens are consumable ITEMS, not FPS weapons, so nothing in this archive
 * fills a `medpen` slot — see {@link slotHasArchiveSource}.
 */
export function slotAccepts(slot: string, piece: SlotCandidate): boolean {
  const cls = piece.className.toLowerCase();
  const sub = (piece.subType ?? '').toLowerCase();
  const multitool = cls.startsWith('grin_multitool');
  const medgun = cls.includes('medgun');
  switch (slot) {
    case 'primary':
      return sub === 'medium' || sub === 'large';
    case 'secondary':
      return (sub === 'medium' || sub === 'large' || sub === 'small') && !medgun;
    case 'sidearm':
      return sub === 'small' && !medgun;
    case 'melee':
      return sub === 'knife';
    case 'throwable':
      return sub === 'grenade';
    case 'multitool':
    case 'mining-attachment':
      return multitool;
    case 'salvage-attachment':
    case 'repair-attachment':
      return multitool || cls.includes('salvage_repair');
    case 'tractor':
      return cls.includes('tractor');
    case 'medgun':
      return medgun;
    case 'gadget':
      return sub === 'gadget';
    default:
      return false;
  }
}

/** Slots no FPS archive piece can fill (medpens are consumable items) — shown as such, never linked. */
const SLOTS_WITHOUT_ARCHIVE_SOURCE: ReadonlySet<string> = new Set(['medpen']);

export function slotHasArchiveSource(slot: string): boolean {
  return !SLOTS_WITHOUT_ARCHIVE_SOURCE.has(slot);
}

/**
 * The weapon-type facet that narrows `/codex/fps` to what a slot can take, so
 * "equip into the multi-tool slot" does not open 400 rifles with no button.
 * Slots taking several sub-types (long guns) stay unfiltered.
 */
export const SLOT_WEAPON_FACET: Readonly<Record<string, string>> = {
  sidearm: 'Small',
  melee: 'Knife',
  throwable: 'Grenade',
  medgun: 'Small',
  multitool: 'Gadget',
  'mining-attachment': 'Gadget',
  'salvage-attachment': 'Gadget',
  'repair-attachment': 'Gadget',
  tractor: 'Gadget',
  gadget: 'Gadget',
};

export interface HangarShip {
  id: string;
  shipClassName: string;
  customName: string | null;
  status: HangarShipStatus;
  pinnedRank: number | null;
  selectedSkinId: string | null;
  notes: string | null;
  /** Copies owned or wished (second copy allowed), 1..999. Column `qty`, migration 20261108130000. */
  qty?: number;
  /** Where the ship came from; null = not stated. Column `origin`. */
  origin?: HangarShipOrigin | null;
  createdAt: string;
  updatedAt: string;
}

export type HangarShipOrigin = 'pledge' | 'ingame' | 'loan';

export interface HangarShipConfig {
  id: string;
  hangarShipId: string;
  name: string;
  role: ShipConfigRole;
  loadout: ConfigLoadoutEntry[];
  isActive: boolean;
  /** A wished loadout for the hull (Wunschliste, migration 20261110120000), not an own exemplar. False while the column is missing. */
  isWish?: boolean;
  createdAt: string;
  updatedAt: string;
  // ── sharing (migration 20260920160000, concept it.2/it.3/it.6) ────────────
  /** The OWNER's config this row follows/forked from. Null = never shared. */
  sourceConfigId: string | null;
  /** True while this row still live-follows sourceConfigId's owner. */
  followsOwner: boolean;
  /** auth.users.id of the sharer — frontend resolves the display name. */
  ownerUserId: string | null;
  /** When the follow link broke (recipient's first edit). Null while following. */
  forkedAt: string | null;
  // ── wave 1.5 (redteam blocker 4 / should-fix G) — populated only by
  // adoptSharedLoadout()/refreshFollowedLoadout(), never by a plain row read
  // (mapHangarShipConfig defaults all four to null; `profiles` has no
  // general read path so these come back through the SECURITY DEFINER RPCs
  // instead). ──────────────────────────────────────────────────────────────
  /** Resolved display name of `ownerUserId`, from the adopt/refresh RPC. */
  ownerName: string | null;
  /** The OWNER config's `updated_at` at adopt/refresh time — loadoutVariantHint uses this, never the follower row's own updatedAt (every pull bumps that). */
  ownerUpdatedAt: string | null;
  /** The patch channel this row was shared/adopted at (fixed at adopt time). */
  sharedChannel: string | null;
  /** The patch version this row was shared/adopted at (fixed at adopt time). */
  sharedPatchVersion: string | null;
}

/** What a refresh of a followed config found; `own` = the copy stopped following (edited in another tab). */
export type FollowRefresh =
  | { kind: 'updated' | 'own'; config: HangarShipConfig }
  | { kind: 'stopped' | 'gone' };

/**
 * A share token that turns into a following {@link HangarShipConfig} copy via
 * {@link HangarService.adoptSharedLoadout}. The `loadout`/`configName`/`role`
 * fields are the SNAPSHOT at share time (the recipient's starting values) —
 * the live follow afterwards reads through `sourceConfigId`, not this row.
 */
export interface HangarShareLink {
  id: string;
  token: string;
  shipClassName: string;
  channel: string;
  patchVersion: string;
  loadout: ConfigLoadoutEntry[];
  configName: string;
  role: ShipConfigRole | null;
  sourceConfigId: string | null;
  expiresAt: string | null;
  /** wave 1.5 (user decision 1): revoke = stop new adoptions only, never a DELETE. */
  revokedAt: string | null;
  createdAt: string;
}

/**
 * Read-only preview of a shared loadout via its token, for an anonymous (not
 * signed-in) recipient — {@link HangarService.peekSharedLoadout}, wave 1.5
 * user decision 3. Adopting into the hangar still requires sign-in.
 */
export interface PeekedSharedLoadout {
  shipClassName: string;
  loadout: ConfigLoadoutEntry[];
  name: string;
  role: ShipConfigRole | null;
  channel: string;
  patchVersion: string;
  ownerName: string | null;
}

/**
 * The display hint for a loadout-variant row (concept it.2/it.6 hv-s4):
 * either a relative/absolute save time, or "managed by <owner>" while a
 * following copy is still live. Carries only the raw fact — the frontend
 * resolves `ownerUserId` to a display name via the existing profile lookup
 * and formats `updatedAt` itself (today/yesterday/date, per hv-s4).
 */
export interface LoadoutVariantHint {
  kind: 'savedAt' | 'managedByOwner';
  updatedAt: string;
  ownerUserId: string | null;
}

export function loadoutVariantHint(config: HangarShipConfig): LoadoutVariantHint {
  if (config.followsOwner && config.ownerUserId) {
    // wave 1.5 (redteam note): every pull bumps the follower row's OWN
    // updatedAt, so that column can never drive "verwaltet von <owner>"'s
    // timestamp — use the owner config's updatedAt from the adopt/refresh
    // RPC. Falls back to the follower row's own updatedAt only when the RPC
    // has not populated it yet (e.g. between adopt and the first refresh).
    return {
      kind: 'managedByOwner',
      updatedAt: config.ownerUpdatedAt ?? config.updatedAt,
      ownerUserId: config.ownerUserId,
    };
  }
  return { kind: 'savedAt', updatedAt: config.updatedAt, ownerUserId: null };
}

export interface HangarRoleLoadout {
  id: string;
  name: string;
  role: RoleLoadoutRole;
  items: RoleLoadoutItem[];
  createdAt: string;
  updatedAt: string;
}

// ── row → domain mappers ──────────────────────────────────────────────────────

export function mapHangarShip(r: HangarShipRow): HangarShip {
  return {
    id: r.id,
    shipClassName: r.ship_class_name,
    customName: r.custom_name,
    status: (r.status as HangarShipStatus) ?? 'owned',
    pinnedRank: r.pinned_rank,
    selectedSkinId: r.selected_skin_id,
    notes: r.notes,
    qty: shipQty((r as unknown as Record<string, unknown>)['qty']),
    origin: shipOrigin((r as unknown as Record<string, unknown>)['origin']),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function shipQty(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(999, Math.max(1, Math.round(n))) : 1;
}

function shipOrigin(v: unknown): HangarShipOrigin | null {
  return v === 'pledge' || v === 'ingame' || v === 'loan' ? v : null;
}

// `HangarShipConfigRow` comes from the generated DB types, which are not
// regenerated by this migration (alpha-phase norm); the sharing columns are read via an index signature instead of a
// typed field, same pattern.
export function mapHangarShipConfig(r: HangarShipConfigRow & Record<string, unknown>): HangarShipConfig {
  return {
    id: r.id,
    hangarShipId: r.hangar_ship_id,
    name: r.name,
    role: (r.role as ShipConfigRole) ?? 'multipurpose',
    loadout: Array.isArray(r.loadout) ? (r.loadout as unknown as ConfigLoadoutEntry[]) : [],
    isActive: r.is_active,
    isWish: r['is_wish'] === true,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    sourceConfigId: (r['source_config_id'] as string | null) ?? null,
    followsOwner: (r['follows_owner'] as boolean) ?? false,
    ownerUserId: (r['owner_user_id'] as string | null) ?? null,
    forkedAt: (r['forked_at'] as string | null) ?? null,
    // A plain table row never carries these — only the adopt/refresh RPC
    // responses do. Callers that have a fresher value merge it on top.
    ownerName: null,
    ownerUpdatedAt: null,
    sharedChannel: (r['shared_channel'] as string | null) ?? null,
    sharedPatchVersion: (r['shared_patch_version'] as string | null) ?? null,
  };
}

export function mapHangarShareLink(r: Record<string, unknown>): HangarShareLink {
  return {
    id: (r['id'] as string) ?? '',
    token: (r['token'] as string) ?? '',
    shipClassName: (r['ship_class_name'] as string) ?? '',
    channel: (r['channel'] as string) ?? '',
    patchVersion: (r['patch_version'] as string) ?? '',
    loadout: Array.isArray(r['loadout']) ? (r['loadout'] as unknown as ConfigLoadoutEntry[]) : [],
    configName: (r['config_name'] as string | null) ?? '',
    role: (r['role'] as ShipConfigRole | null) ?? null,
    sourceConfigId: (r['source_config_id'] as string | null) ?? null,
    expiresAt: (r['expires_at'] as string | null) ?? null,
    revokedAt: (r['revoked_at'] as string | null) ?? null,
    createdAt: (r['created_at'] as string) ?? '',
  };
}

export function mapPeekedSharedLoadout(r: Record<string, unknown>): PeekedSharedLoadout {
  return {
    shipClassName: (r['ship_class_name'] as string) ?? '',
    loadout: Array.isArray(r['loadout']) ? (r['loadout'] as unknown as ConfigLoadoutEntry[]) : [],
    name: (r['name'] as string) ?? '',
    role: (r['role'] as ShipConfigRole | null) ?? null,
    channel: (r['channel'] as string) ?? '',
    patchVersion: (r['patch_version'] as string) ?? '',
    ownerName: (r['owner_name'] as string | null) ?? null,
  };
}

export function mapHangarRoleLoadout(r: HangarRoleLoadoutRow): HangarRoleLoadout {
  return {
    id: r.id,
    name: r.name,
    role: (r.role as RoleLoadoutRole) ?? 'fps',
    items: Array.isArray(r.items) ? (r.items as unknown as RoleLoadoutItem[]) : [],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
