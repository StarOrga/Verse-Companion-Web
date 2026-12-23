// What inside a mount is a loadout decision, and what is part of the hull.
// -----------------------------------------------------------------------------
// A hardpoint's occupant has sub-slots of its own: the gun seat of a gimbal,
// the stations of a missile rack — and, on a manned turret, the gunner's MFDs
// and radar screen (feedback #450, AEGS_Idris_M: every one of its seven manned
// turrets carries `Screen_Right_Top` / `Screen_Left_Top => Vehicle_Screen_MFD`
// and `Screen_Radar => Radar_Display_Screen_Template` next to its two gimbals).
// The loadout list rendered every sub-slot as a swappable row, so a turret
// offered its screens in the swap picker although no ship lets a pilot change
// them. The Nomad never showed it because its mounts hold nothing but guns and
// missiles — the rule was never generic, the data just happened to be clean.
//
// Two different answers, from two different signals:
//
//   * FIXTURE — the thing is cockpit/hull furniture (a screen, a seat, a door,
//     a light). It is no loadout entry at all and leaves the list. Decided from
//     the data first: the occupant's own `attachType` (`Display`, `Seat`, …) and
//     the sub-port's declared types. The occupant's attachType is not always
//     known — `Radar_Display_Screen_Template` is not in the catalog, and a
//     manned turret is an `item` whose payload carries no `itemPorts` (only
//     weapons and components do), so its sub-ports arrive without types or
//     flags. A name deny-list on the sub-port and the class name is the
//     backstop for exactly that case.
//   * LOCKED — a real part on a port the game marks `uneditable` (the Idris
//     PDC turrets' guns). It stays in the list — it is still the gun that
//     fires — but offers no swap.
//
// `$uneditable` (with the dollar) is deliberately NOT read as locked: it sits
// on the gun ports of the Reclaimer's and Asgard's turrets and on most manned
// turret mounts, whose guns a pilot does change in game. Only the bare token
// marks a locked port — the same token the PDC guns and maneuvering thrusters
// carry (LIVE 4.10.3, build f99645d3).
//
// A third answer needs the stock fit as well (feedback #538):
//
//   * UNARMED — a gun port marked uneditable in EITHER spelling that the stock
//     fit leaves empty. The game puts no gun there and marks the seat as fixed:
//     the Idris camera turrets (`turret_left` / `turret_right`, S3) and the A2
//     bomb turret's primary weapon seat. It read as "4× S3 — Weapon Gun, pick",
//     as if our extract had lost a weapon. Checked in the raw game records of
//     5.0.0: ship entry, turret item and port default name no gun. These three
//     turret classes are the only matches over every ship of 4.10.3 and 5.0.0.
//
// The gun itself has sub-ports too (feedback #541): `BAR1`, `MEC`, `POW`, `VEN`
// (barrel, mechanism, power, ventilation) and `magazine_attach`, all typed
// `WeaponAttachment`. They are the gun's own innards, no seats for further guns,
// yet a gun bolted straight to the hull listed them as "4× S1 — Weapon
// Attachment" (Idris-M nose railgun; 24 mounts on 16 ships in 5.0.0, among them
// the Scythe, the Ion and the MPUV-1T's tractor beam). No ship of 4.10.3 or
// 5.0.0 puts anything in them, so they are FIXTURE. A gun seat is typed
// `WeaponGun` / `Turret` and is not touched.

/** Engine attach/port types that are hull furniture or a gun's own innards, never a loadout part. */
const FIXTURE_TYPES: ReadonlySet<string> = new Set([
  'display',
  'screen',
  'seat',
  'seataccess',
  'seatdashboard',
  'dashboard',
  'door',
  'light',
  'lightgroup',
  'paint',
  'flair',
  'decal',
  'room',
  'usable',
  // Cosmetic turret parts: the Railen's ring/bubble (`AttachedPart`), Drake's
  // shrouds and exteriors (`Misc`) — sub-parts of a mount, never a choice.
  'attachedpart',
  'misc',
  // A gun's own innards: barrel, mechanism, power, ventilation, magazine (#541).
  'weaponattachment',
]);

// Backstop for sub-ports whose occupant and declared types say nothing:
// `Screen_Radar`, `Screen_Right_Top`, `hardpoint_seat`, `hud_display`.
const FIXTURE_PORT = /screen|display|(^|_)(mfd|hud|seat|seataccess|dashboard|door|ladder|light|interior|room)(_|$)/i;
// …and on the installed class: `Vehicle_Screen_MFD`, `Radar_Display_Screen_Template`.
const FIXTURE_CLASS = /(^|_)(screen|display|mfd|hud|seat|seataccess|dashboard|door)(_|$)/i;

/** What the caller knows about one sub-slot; everything optional. */
export interface SubSlotFacts {
  /** The sub-port's raw name. */
  portName?: string | null;
  /** The sub-port's declared engine types (`WeaponGun`, `Display`, …). */
  portTypes?: readonly string[] | null;
  /** The sub-port's flags as the extract carries them (`editable`, `uneditable`, `$uneditable`). */
  flags?: readonly string[] | null;
  /** The installed class, when the stock loadout fills it. */
  className?: string | null;
  /** The installed item's own `attachType`, when the catalog knows it. */
  attachType?: string | null;
}

/** True for a sub-slot that holds hull furniture (screen, seat, door …) rather than a part. */
export function isFixtureSubSlot(facts: SubSlotFacts): boolean {
  const attach = (facts.attachType ?? '').trim().toLowerCase();
  if (attach && FIXTURE_TYPES.has(attach)) return true;
  const types = (facts.portTypes ?? []).map((t) => (t ?? '').trim().toLowerCase()).filter(Boolean);
  // Every declared type is furniture: a port that also takes a gun is a gun port.
  if (types.length > 0 && types.every((t) => FIXTURE_TYPES.has(t))) return true;
  // The name backstop only answers where the data stayed silent — a sub-port
  // that declares a real part type, or an occupant with a known non-furniture
  // attach type, is never overruled by a word in its name.
  if (types.length > 0 || attach) return false;
  if (facts.portName && FIXTURE_PORT.test(facts.portName)) return true;
  return !!facts.className && FIXTURE_CLASS.test(facts.className);
}

/** True when the port's flags lock it: the bare `uneditable` token, never `$uneditable` (see header). */
export function isLockedPortFlags(flags: readonly string[] | null | undefined): boolean {
  return (flags ?? []).some((f) => (f ?? '').trim().toLowerCase() === 'uneditable');
}

/**
 * True for a gun-only port marked `uneditable` or `$uneditable`. Only
 * meaningful for a port the stock fit leaves EMPTY: then nothing sits there and
 * the game does not offer the seat (see UNARMED in the header).
 */
export function isUneditableGunPort(
  types: readonly string[] | null | undefined,
  flags: readonly string[] | null | undefined,
): boolean {
  const declared = (types ?? []).map((t) => (t ?? '').trim().toLowerCase()).filter(Boolean);
  if (declared.length === 0 || !declared.every((t) => t === 'weapongun')) return false;
  return (flags ?? []).some((f) => /^\$?uneditable$/i.test((f ?? '').trim()));
}
