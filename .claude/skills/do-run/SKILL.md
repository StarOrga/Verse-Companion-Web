---
name: do-run
description: Project extension for the devops do-run skill (backlog, milestone, autonomous and burn runs). Not invoked on its own.
---

## Every mode that picks its own work (backlog, milestone, autonomous, burn)

### Selection filter
- Always exclude issues labelled `on-request` from the queue: never triage, refine, plan or build them, and do not
  offer them in a question. They wait for the public release and start only when Jerry asks for that issue by name
  (example: StarOrga/Verse-Companion-Web#1552, opening the website without an account).
- This holds for "work off the milestone", for a run while Jerry is away and for any other prompt that does not name
  the issue. A label alone is no order: "do everything that is open" does not name it.
- The result of a run names how many `on-request` issues it left out, in one line.
