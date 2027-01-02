# Crew cell of the desktop app: what it reads here

The app (Verse Companion App, `docs/contracts/crew-view.md` there) shows friends, teams, operations, work orders and the
shared session of the signed-in player. Every request carries his access token, so row policies and functions decide
what comes back. **Changing the answer of one of these means telling the app:**

| Block | Source |
|---|---|
| People | `list_my_friend_edges()`, `list_online_friends()` |
| Teams | `list_my_groups()`, `list_group_members(p_group)` |
| Operations | `hq_einsaetze`, `hq_einsatz_steps` (own rows), `get_einsatz_crew(p_einsatz)`, `list_einsatz_group_shares(p_einsatz)`, `list_einsaetze_shared_with_me()` |
| Orders | `hq_work_orders`, `hq_work_order_crew` (own rows), `list_shared_work_orders()` |
| Session | the functions of [industry-session.md](industry-session.md), part B |
| Changes | `respond_einsatz(p_einsatz, p_answer, p_slot)`, `set_work_order_payout_received(p_order, p_received)` |

The reading functions are `stable`, because the app calls them by GET.

## The app's wishes

1. **Done:** `list_einsaetze_shared_with_me()` has `group_names text[]`, the reader's own groups the operation reaches him
   through; empty for one shared as a friend (`20270102090200_shared_einsatz_group_names.sql`).
2. **Done:** `/social?einsatz=<id>` opens the page at that shared operation and marks it.
3. **Open:** names of the slot roles by id next to the free text. A slot is free text today; roles by id need a list both
   sides agree on first.
