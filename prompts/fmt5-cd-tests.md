Port the reference's rules format 5 test changes to this TypeScript port (Jest). The source is ported: rules
`SUPPORTED_FORMAT_VERSION` 5, `spreadsDayEnd(rules)`, `newRulesWriteVersion(rules, previousVersion, gatePassed)` and the v5 branch of
`writeVersion` in `packages/core/src/rules/types.ts`; `SPREAD_DAY_END` in `rules/spreadDayEnd.ts`; the scheduler settings' `leftover`
("Gather" | "Spread", set from the rules in `engine/schedulerSettingsFromRules.ts`); the resolver writing starters at
`newRulesWriteVersion` (5); the planner's re-resolve keeping the higher version; the starter catalog at version 4. Do not edit any
file under `src/` that is not a test file or a file under `src/testing/`.

`fmt5-c-tests.diff` and `fmt5-d-tests.diff` (read-only) are the reference's changes to these Kotlin tests. Each has a TypeScript
twin of the same name in lower camel case (`FooTest.kt` -> `foo.test.ts`):
- `packages/core/src/rules/__tests__/formatVersionGate.test.ts`, `studioFold2Format.test.ts`
- `packages/core/src/engine/__tests__/schedulerSettingsFromRules.test.ts`, `studioFold2Matching.test.ts`
- `packages/core/src/engine/lineup/__tests__/boundaryRules.test.ts`, `catalogManifest.test.ts`, `lineupPlannerCuration.test.ts`,
  `lineupPlannerMigration.test.ts`, `lineupPlanner.test.ts`, `recipeResolver.test.ts`, `recipeResolverTheme.test.ts`,
  `starterCatalog.test.ts`
Make the same change in each twin: renamed tests renamed, changed expectations changed, added tests added (same names, same data),
removed tests removed. Keep each file's existing helpers and style.

`CatalogManifestV4.kt` (read-only) is new in the reference: add its TypeScript twin as
`packages/core/src/testing/catalogManifestV4.ts`, in the shape of the existing `catalogManifestV3.ts` (read-only), and use it
where the diff's CatalogManifestTest uses it.

Run nothing; the coordinator runs the tests.
