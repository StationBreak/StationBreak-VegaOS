# #7 Engine: starter catalog, planner, curation, holds and leftovers

Mirror of GitHub issue #7 (the GitHub issue is the tracker; this copy is for tools without GitHub access).

**Goal:** the household's channel lineup (which channels exist, their numbers, rules and seeds) and each channel's
day pool, identical to the reference for the same library.

There are no doc vectors for this layer yet. Port the reference tests instead, with identical inputs and expected
values:

- Kotlin: `core/engine/src/commonMain/.../lineup/` (StarterCatalog, CatalogV3Recipes, Recipe, RecipeResolver,
  LineupPlanner, PlannerSelection, Lineup, LineupDay, LineupDefaults, Leftovers, KidStatus, Theme, TmdbGenres,
  CurationTables, `curation/`), `KidHold.kt`, `GrownUpHold.kt`, `AnimatedFamilySignal.kt`, `GroupCollections.kt`,
  `SchedulerSettingsFromRules.kt`.
- Tests: the matching files under `core/engine/src/commonTest`, and `core/testing`'s `SyntheticLibrary`.
- ADRs: 0019 (kid hold), 0020 (grown-up hold), 0023 (lineup curation, `curation-1`).

Version names (`kid-hold-3`, `grown-up-hold-2`, `curation-1`, catalog 3, …) must match the reference so a mismatch is visible.

**Done when:** the ported engine tests pass and, for `SyntheticLibrary`, the planned lineup (channel IDs, numbers,
recipe keys, seeds) and one day of every channel match the reference's output exactly. Generating that reference
output is a request to the reference repo, see the agreement-check issue.
