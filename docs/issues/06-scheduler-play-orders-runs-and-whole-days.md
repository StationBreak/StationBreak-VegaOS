# #6 Scheduler: play orders, runs and whole days

Mirror of GitHub issue #6 (the GitHub issue is the tracker; this copy is for tools without GitHub access).

**Goal:** the deterministic scheduler: from settings + pool + time, every block of a day, and `whatsOn(t)`.

Spec: `docs/rules-format.md` → Ordering (all modes incl. `rotation`, capped shuffle, `inOrder`, `curated`),
Timing, Building the schedule (all of it), Filler. Kotlin: `core/scheduler/src/commonMain` (Orderings, PlayOrders,
Runs, CuratedWalk, EpochPool, TrimWindow, DayTail, Day).

Vectors, in this order:
1. `key-order.json`, `key-order-v2.json`, `key-order-v3.json`
2. `lineup.json`, `lineup-v2.json`, `lineup-v3.json` (whole days)

Also worked examples 1 and 2 and "Verify your client" items 14, 15, 17, 21, 22 as named tests.
Large files: load them lazily; if a headless run is slow, a CI job may shard by case, but no case is skipped.

**Done when:** all six files pass in CI. Record the time to build one whole day of a 10,000-item synthetic pool
on a real device in this issue.
