# #5 The pool: which items a channel's rules select

Mirror of GitHub issue #5 (the GitHub issue is the tracker; this copy is for tools without GitHub access).

**Goal:** given rules and a library snapshot, produce the channel's pool exactly.

Spec: `docs/rules-format.md` → Items and the pool, Sources, Exclusions, Filters, Building the schedule → The pool of
an epoch (grace hours, min runtime). Kotlin: `core/engine/src/commonMain/.../{PoolEvaluator,SourceMatcher,ItemFilters,ExtrasFilter,CeilingCheck,NameMatch}.kt`.

Vectors: `pool.json`, `pool-v2.json`, `pool-v3.json`. Note fail-closed cases (an episode whose series is
missing from the snapshot is removed under a genre exclusion).

**Done when:** all three pool files pass, plus "Verify your client" items 13 and 16.
