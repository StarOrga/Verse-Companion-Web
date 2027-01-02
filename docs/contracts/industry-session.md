# Mining and salvage: prefilled work orders and shared sessions

Contract version: 1, shared with the desktop app (Verse Companion App, `docs/contracts/industry-session.md` there). The
app wrote the draft, this is the built state on VC Web; a change is made in both repos.

| Part | What for | On VC Web |
|---|---|---|
| A | A refinery job of the app fills the form of a new work order | `src/app/hq/mining/data/work-order-prefill.ts`, read by `mining-order-edit.component.ts` |
| B | A group shares rocks, jobs and wrecks live, joined with a code | `supabase/migrations/20270102090000_crew_sessions.sql`, `src/app/hq/industry/session/`, tests `supabase/tests/database/crew_sessions.test.sql` |

## Rule for both parts

Only what a player typed goes over. Values of the game (the official interface, Game.log, screen recognition) never
do: no place, no ship, no seat, no money, no player name of the game. The app enforces it by building every message
from the entries of the cell only, never from its game state. VC Web stores only the fields named below; anything else in
an entry is dropped.

## Part A: prefilled work order

```
https://<vc-web>/hq/mining/new?kind=ship&refinery=arc-l1&method=dinyx&started=2027-01-01T10:00:00.000Z
  &minutes=84&fee=1200&lines=quantanium:32,gold:4.5&einsatz=<uuid>
```

Every parameter is optional; the app leaves out what the player did not enter.

| Parameter | Value | Field of `WorkOrderDraft` |
|---|---|---|
| `kind` | `ship` or `salvage` | `kind` |
| `refinery` | refinery id of the reference list | `refineryId` |
| `method` | method id of the reference list | `methodId` (for `salvage` this switches the refinery step on) |
| `started` | ISO time, UTC | `refineStartedAt` |
| `minutes` | whole minutes, 1 to 20160 | `refineMinutes`, `refineMinutesTyped = true` |
| `fee` | whole aUEC, 0 to 9e15 | `refineFee`, `refineFeeTyped = true` |
| `lines` | `<materialId>:<amount>`, comma separated, at most 20; the amount is always **SCU**, two decimals | `lines`; gems (`roc`, `fps`) are kept in cSCU on VC Web, so times 100 |
| `einsatz` | uuid of an operation of the same account | `einsatzId` |

Rules for the reader:

1. Read once, fill the form, then drop the parameters from the address (`replaceUrl`), so a reload keeps what the
   player changed.
2. Check every value like a typed one. An unknown id or a number out of range is left out, without an error.
3. Never save by itself: the player looks at the form and saves it.
4. Signed out: keep the address through the sign-in and fill the form afterwards.

Ids: materials, refineries and methods are the same in both repos (`modules/shared/industry/data/*.json` here, the
reference list of the work orders there).

On VC Web a job that was handed in earlier shows its time above the run time, with a button to count from now instead.
The own steps of mining (`/hq/mining/worth`) hand over through the same address.

## Part B: shared session with a join code

One session is one evening of one group: who is in it, which rocks are marked, which jobs and wrecks belong to it.

### What is stored

| Record | Fields |
|---|---|
| Session | `id` uuid, `code`, `name` (1 to 80 characters), `kind` `mining` or `salvage`, `ownerId`, `einsatzId` or null, `state` `open` or `closed`, `shareMode` `equal`, `role` or `custom` (`ShareMode` of the work orders, `equal` at first), `revision` (counts every change), `createdAt`, `changedAt` |
| Member | `userId`, `name` (the account's display name, else the handle), `role` (`CrewRole` of the work orders, `miner` or `salvager` at first), `shares` (units for `custom`, 0 to 9999.99, 1 at first), `joinedAt`, `leftAt` or null |
| Entry | `id` uuid made by the client, `type` `rock`, `job` or `wreck`, `authorId`, `data` (below), `doneAt` or null, `deletedAt` or null, `changedAt`, `revision` |

`data` per type. The names are those of the app's records in `modules/shared/industry/index.d.ts`; at most 2 KB.

```ts
rock:  { signal: number | null; mass: number | null; resistance: number | null; instability: number | null;
         materialId: string | null; rocks: number | null; note: string }        // note: typed, up to 200 characters
job:   { refineryId: string | null; methodId: string | null; startedAt: string; minutes: number | null;
         fee: number | null; lines: { materialId: string; scu: number; quality: number | null }[] }
wreck: { shipClass: string | null; label: string; rmcScu: number | null; cmScu: number | null; partsAuec: number | null }
```

### Calls

Signed-in accounts only, through RPCs only: no table is readable or writable directly. Every answer is
`{ ok: true, … }` or `{ ok: false, error }` with one of the words below, always with HTTP status 200. The names of the
parameters are part of the contract.

| RPC | In | Out |
|---|---|---|
| `crew_session_mine` | – | `version` (now `1`) and `sessions`: the open ones of the account, the newest change first |
| `crew_session_create` | `p_name`, `p_kind`, `p_einsatz` or null | `session` with its `code` |
| `crew_session_join` | `p_code`, `p_role` or null | `session`; for a member already in it the same answer again |
| `crew_session_state` | `p_id`, `p_since` (a revision, 0 = everything) | `session`, `members`, and the `entries` changed after `p_since`, deleted ones with `deletedAt` |
| `crew_session_put` | `p_id`, `p_entry` `{ id, type, data, deleted? }` | `revision` |
| `crew_session_done` | `p_id`, `p_entry_id`, `p_done` | `revision` |
| `crew_session_role` | `p_id`, `p_role` (the own one) | `revision` |
| `crew_session_shares` | `p_id`, `p_mode`, `p_shares` `{ <userId>: units }` or null (owner) | `revision` |
| `crew_session_leave` | `p_id` | – |
| `crew_session_close` | `p_id` (owner) | – |
| `crew_session_new_code` | `p_id` (owner) | `code`; the old one stops working at once |
| `crew_session_remove` | `p_id`, `p_user` (owner) | `revision` |
| `crew_sessions_of_einsatz` | `p_einsatz` | `sessions`: the open ones of an operation, each with `members` (a number) and `joined`; for its owner and whoever the operation is shared with, else `not-found` |

`crew_sessions_of_einsatz` is an addition of VC Web: with it an operation shows its session, and its people join without
typing the code. The app does not need it.

`crew_session_mine` and `crew_session_state` change nothing and are `stable`: the app calls them by GET. Every `session`
in an answer to a member carries the `code`, so anybody in it can bring the next one; of a closed session it is null. A
deleted entry travels with `data: {}`, and only to a reader whose `p_since` is above 0.

Errors: `login-required`, `not-found`, `closed`, `not-a-member`, `not-allowed`, `full`, `too-many-tries`, `invalid`.

### How the app knows that it exists

It asks `crew_session_mine` when the Crew cell opens, at most once in six hours while there is none (a click on reload
asks at once). HTTP 404 (the
function does not exist) or another `version` than `1`: no session is offered, and the app shows neither a button nor a
word about it. So VC Web can apply the migration at any time; the app needs no switch and no release. A change that an
older app would misread gets a new `version`.

### Rules

1. **Code:** 8 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, random, read without regard to case, spaces or dashes.
   It is valid while the session is open. A wrong, old and closed code give the same answer `not-found`.
2. **Guessing:** at most 10 wrong codes per account and hour, then `too-many-tries`.
3. **Link:** `https://<vc-web>/hq/session#<code>`. The code stands behind the `#`, so it reaches no server log.
   VC Web fills the field with it, takes it out of the address and waits for the click. The usage statistics cut every
   address at `?` and `#` (`scrubPageUrls`).
4. **End:** the owner closes it, or it closes itself 24 hours after the last change. 30 days later it is deleted with
   its members and entries. A deleted account takes its entries along.
5. **Size:** 50 members, 500 entries, 10 open sessions per account; beyond that `full`.
6. **Who may what:** every member adds entries and marks any as done (`crew_session_done`, the only way to change
   `doneAt`); only the author and the owner change or delete one. Name, shares, code and members are the owner's.
7. **Two changes at once:** the later one wins, per entry. `put` with the same id twice is one entry. Ids count
   within their session: the app sends the id of the player's own job or wreck, so sharing it again updates the entry,
   and the same job may stand in two sessions. A `put` keeps `authorId` and `doneAt` of an entry that exists.
8. **Leaving:** a member who left has `leftAt`, keeps his entries in the session and may come back with the code. A
   removed one may not, also not with a new code: for him the code is `not-found`. The owner cannot leave, only close
   (`not-allowed`).
9. **Blocked accounts** see neither session nor member of each other, like in the groups.
10. **Updates:** the app asks `crew_session_state` with its last revision every 5 seconds while the session is on screen
    and not at all otherwise. A broadcast channel may carry the new revision, never the content. After `closed` the state
    stays readable for the members until it is deleted, so everybody can look at the evening again.

### Shares

Everybody sees his part before anything is sold, as a percentage and never as money: units divided by the units of all
members who have not left. Units are 1 for everybody (`equal`), the fixed weight of the role (`role`: pilot 1.25; miner,
salvager and turret 1; scout and hauler 0.75; refiner 0.5, as in `ROLE_WEIGHTS` of the work orders) or `shares`
(`custom`). Both sides calculate it themselves (`modules/shared/crew-session.js` here); the session stores only mode and
units. The split in aUEC stays with the work orders, a session stores no money beyond the fee of a job.

### From a session to the payout

After closing, the owner makes one work order per `job` entry with one click (`session-orders.ts`): `kind`, refinery,
method, times, fee and lines as in part A, `crew` from the members with their role and share, `shareMode` and
`einsatzId` from the session. A member is linked to his account only when he is a friend, because an order can be shared
with friends alone; everybody else is in the crew by name. In the app every job of an own session has the way to the
prefilled order of part A; the crew is filled by VC Web alone, because no account id goes into an address.

### Where a session shows on VC Web

`/hq/session` (join, start, the own open ones), `/hq/session/<id>` (one evening), the refinery board
(`/hq/mining/refinery`, its jobs), the operation on Planen and the shared operation on `/social`.
