# Slot: admin rows and heartbeat dot (bundle R -> bundle A)

Written by bundle R (admin side + routine). Bundle A owns the "Alle Themen" sheet and the dock; if its expectation differs, change this file in the merge, not the components.

## 1. `sc-feedback-admin-turn` (the "Wartet auf dich" rows for an admin)

- Selector `sc-feedback-admin-turn`, **no inputs, no outputs**. Standalone, OnPush. It reads the admin board itself through `AdminTurnService` (`src/app/admin/feedback/am-ort/admin-turn.service.ts`): the same `admin_feedback_board_delta` RPC as the Feedback-Board page, polled every 60 s while the component is mounted (the component holds the service in its constructor and lets go on destroy).
- Import: `import { FeedbackAdminTurnComponent } from '../../admin/feedback/am-ort/feedback-admin-turn.component';`
- Mount it **only** when the viewer is an admin (`roles.isAdmin()`), inside the sheet's group "Wartet auf dich", above the plain-user rows of the sheet. A collaborator never sees it (RLS would answer with nothing anyway; do not render an empty shell).
- Renders three row kinds, hot colour `--sc-accent-hot` on Freigabe only: Freigabe (routine assessment, Freigeben / Ablehnen with the board's decline reasons), Rueckfrage-Entwurf (answer buttons, "An Nutzer senden" -> RPC `publish_feedback_author_question`), Abnahme (Vorher/Nachher, "Passt" / "Nachbessern", "Naechste Abnahme" through all pending reviews, "2 von 5"; only the review the walk stands on is expanded).
- It renders its own empty state ("Nichts wartet gerade auf dich.") and an error row with retry. If the sheet already draws an empty state for the whole group, hide the group when `AdminTurnService.count() === 0 && loaded()` and do not mount the component.
- Counter for the dock ("Du bist dran 7"): `inject(AdminTurnService).count()` (signal). Call `hold()` once from the dock if the counter must stay live while the sheet is closed, and release the returned function on destroy:

  ```ts
  private readonly turn = inject(AdminTurnService);
  constructor() { this.turn.hold(inject(DestroyRef)); }
  readonly waiting = this.turn.count;
  ```

- Pins: the same service exposes `items()` (`TurnItem` = `{kind: 'release' | 'question' | 'review', row, draft?}`); a pin for an admin topic can read `row.spot` / `row.route`, kind `release` -> `--sc-accent-hot`, `question` -> `--sc-warning`, `review` -> accent.
- "Zur Stelle" inside the rows is a real anchor (`routerLink` + `queryParams` from `row.route`, `splitRoute()` refuses anything that leaves the app).
- i18n: all keys under `adminFeedback.amOrt.*` (de/en).
- Analytics: `feedback:review_accept` / `feedback:review_reopen` are tracked by the service on a successful write. Not tracked here: `feedback:question_answer` (author side).

## 2. `sc-feedback-heartbeat-dot`

- Selector `sc-feedback-heartbeat-dot`, no inputs. 8 px dot, `role="img"` with an aria-label ("Routine: Dev-PC erreichbar"), tooltip through `scTooltip` with state, last stamp and the last run's note; pulses only while a run works. Colours: online `--sc-success`, running `--sc-accent`, paused `--sc-warning`, offline `--sc-danger`, unknown neutral.
- Import: `import { FeedbackHeartbeatDotComponent } from '../../admin/feedback/am-ort/heartbeat-dot.component';`
- It polls `RoutineHeartbeatService` (60 s) while mounted. The `routine_heartbeat` row is admin-readable only: mount it for admins only (a non-admin would read "unknown" forever).
- Dock: next to the "Feedback" title as in rounds/04.html (`mock-r4-beat`); in the sheet foot together with the link "Feedback-Board ↗".

## 3. The Feedback-Board page

`/admin/feedback` (guard `roleGuard('admin')`, unchanged) is the old board: dashboard, lifecycle, heartbeat tint on the title, stream. It works with the beta switch on and off. The sheet foot links to it as `<a scAction tier="secondary" routerLink="/admin/feedback">` with the label `adminFeedback.title` (value "Feedback-Board"); the admin colour rule applies (`tone="hot"`, words only as `.sc-sr-only`).

## 4. How bundle A consumes it (web dock, `src/app/feedback/am-ort/`)

- `feedback-overview.component.ts`: `<sc-feedback-admin-turn />` under its own "Wartet auf dich" band at the top of "Alle Themen", only for `roles.isAdmin()` outside a role preview and only while the state filter is "Alle" or "Wartet auf dich". The sheet foot (admins) holds `<sc-feedback-heartbeat-dot />` and `<a scAction tier="secondary" tone="hot" routerLink="/admin/feedback">` "Feedback-Board ↗". Admin topics are not repeated in the sheet's own groups.
- `feedback-dock.component.ts`: `<sc-feedback-heartbeat-dot />` next to the dock title, "Du bist dran N" from `AdminTurnService.count()` (hot colour, words only `.sc-sr-only`), and `AdminTurnService.hold()` while an admin dock is mounted.
- `admin-slot.ts` → `adminTurnPins(items())`: one page pin per `TurnItem` (`release` → `approval`, hot; `question` → `waiting`, warning; `review` → `review`, accent), placed by `row.route` / `row.spot` like every pin. A click on an admin pin opens the sheet on "Wartet auf dich", where these rows are worked.
