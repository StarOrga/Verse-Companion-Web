/**
 * Wikelo trade contracts that hand out a ship, as a small static table (feedback #452). The Codex extracts no
 * contract data from the game files yet, so these rows are copied by hand from the Star Citizen Wiki
 * (starcitizen.tools, one page per contract) and carry their source and the game build the wiki read them from.
 * Requirements change with patches: the UI always shows `gameVersion` and `sourceUrl` next to the list.
 *
 * Collected 2026-11-29 from the pages linked in `sourceUrl` (wiki metadata build 4.10.3-LIVE.13165946).
 * Item and contract names stay in the game's English, like every other game string in the Codex.
 * Add a ship only from a source that lists every item with its quantity.
 */

/** One item the contract asks for. */
export interface WikeloContractNeed {
  /** In-game item name, as the contract lists it. */
  readonly name: string;
  readonly qty: number;
}

export interface WikeloContract {
  /** In-game contract title at the Wikelo Emporium. */
  readonly contract: string;
  /** In-game name of the ship the contract awards. */
  readonly reward: string;
  /** Codex record of the reward, when known. */
  readonly rewardSlug: string | null;
  /**
   * Class-name families the contract belongs to (case-insensitive prefix of `classNameSlug`, matched on a whole
   * `_` segment): every edition of the hull shows where its Wikelo variant comes from.
   */
  readonly hulls: readonly string[];
  /** Minimum Wikelo rank, or null when the source names none. */
  readonly rank: string | null;
  /** Contract that has to be done first, or null. */
  readonly prerequisite: string | null;
  readonly needs: readonly WikeloContractNeed[];
  /** Game build the source read the contract from. */
  readonly gameVersion: string;
  /** The day the list was read from its source (ISO). */
  readonly checkedAt: string;
  readonly sourceUrl: string;
}

export const WIKELO_CONTRACTS: readonly WikeloContract[] = [
  {
    contract: 'Special Idris For Killing',
    reward: 'Aegis Idris-P Wikelo War Special',
    rewardSlug: 'AEGS_Idris_P_War',
    hulls: ['AEGS_Idris'],
    rank: 'Very Best Customer',
    prerequisite: 'Wikelo Arrive to System',
    needs: [
      { name: 'Wikelo Favor', qty: 50 },
      { name: 'Polaris Bit', qty: 50 },
      { name: 'DCHS-05 Orbital Positioning Comp-Board', qty: 50 },
      { name: 'Carinite', qty: 50 },
      { name: 'Irradiated Valakkar Fang (Apex)', qty: 50 },
      { name: 'MG Scrip', qty: 50 },
      { name: 'Ace Interceptor Helmet', qty: 30 },
      { name: 'Irradiated Valakkar Pearl (Grade AAA)', qty: 30 },
      { name: 'UEE 6th Platoon Medal (Pristine)', qty: 30 },
      { name: 'Carinite (Pure)', qty: 30 },
      { name: 'ASD Secure Drive', qty: 5 },
      { name: 'RCMBNT-PWL-1', qty: 5 },
      { name: 'RCMBNT-PWL-2', qty: 5 },
      { name: 'RCMBNT-PWL-3', qty: 5 },
      { name: 'RCMBNT-RGL-1', qty: 5 },
      { name: 'RCMBNT-RGL-2', qty: 5 },
      { name: 'RCMBNT-RGL-3', qty: 5 },
      { name: 'RCMBNT-XTL-1', qty: 5 },
      { name: 'RCMBNT-XTL-2', qty: 5 },
      { name: 'RCMBNT-XTL-3', qty: 5 },
    ],
    gameVersion: '4.10.3',
    checkedAt: '2026-11-29',
    sourceUrl: 'https://starcitizen.tools/Special_Idris_For_Killing',
  },
  {
    contract: 'F8 War Mod',
    reward: 'Anvil F8C Lightning Wikelo War Special',
    rewardSlug: null,
    hulls: ['ANVL_Lightning_F8C'],
    rank: null,
    prerequisite: 'Wikelo Arrive to System',
    needs: [
      { name: 'Wikelo Favor', qty: 40 },
      { name: 'Carinite (Pure)', qty: 4 },
      { name: 'Irradiated Valakkar Pearl (Grade AAA)', qty: 4 },
      { name: 'Tevarin War Service Marker (Pristine)', qty: 4 },
    ],
    gameVersion: '4.10.3',
    checkedAt: '2026-11-29',
    sourceUrl: 'https://starcitizen.tools/F8_War_Mod',
  },
];

/** The Wikelo contract whose reward belongs to this ship's hull family, or null. */
export function wikeloContractFor(classNameSlug: string | null | undefined): WikeloContract | null {
  const slug = (classNameSlug ?? '').toLowerCase();
  if (!slug) return null;
  return (
    WIKELO_CONTRACTS.find((c) =>
      c.hulls.some((h) => {
        const p = h.toLowerCase();
        return slug === p || slug.startsWith(`${p}_`);
      }),
    ) ?? null
  );
}

/** The record itself is a Wikelo trade reward (the marker the edition folding knows); RSI never sells these. */
export function isWikeloReward(name: string | null | undefined, classNameSlug: string | null | undefined): boolean {
  return /wikelo/i.test(`${name ?? ''} ${classNameSlug ?? ''}`);
}
