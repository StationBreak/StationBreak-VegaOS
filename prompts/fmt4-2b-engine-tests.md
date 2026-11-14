Port the reference's engine and planner test changes for rules format 4 (ADR-0026) into the Vega tests. The source
change is ALREADY DONE; do not edit anything outside the five test files below.

What the TypeScript source now has (use these names):
- `packages/core/src/engine/sourceMatcher.ts`: `new SourceMatcher(sources, snapshot, missingSeriesMatchesNames = false,
  studioFold2 = false, emptyStudioKeyMatches = false)` (Kotlin named arguments become these positional ones).
- `packages/core/src/engine/itemFilters.ts`: `new ItemFilters(filters, snapshot, studioFold2 = false)`.
- `packages/core/src/engine/poolEvaluator.ts`: the pool uses fold 2 when `matchesStudiosByFold2(rules)`.
- `packages/core/src/rules/types.ts`: `usesStudios`, `matchesStudiosByFold2`, `writeVersion(rules, previousVersion,
  gatePassed)`, `normalised(rules, gatePassed)`, `upgradedToStudioFold2(rules, gatePassed)`.
- `packages/core/src/rules/studioFold2Gate.ts`: `STUDIO_FOLD_2_GATE.WRITES_FORMAT_4` (true).
- `packages/core/src/engine/lineup/recipeResolver.ts`: `RecipeResolver.resolve(recipe, serverId, utcOffsetMinutes,
  collections, names, gatePassed = STUDIO_FOLD_2_GATE.WRITES_FORMAT_4)`.
- `packages/core/src/engine/lineup/plannerSelection.ts`: `reResolved(p, recipe, source)` (was `switchOnRules`).

IMPORTANT, the gate: the Kotlin test diffs were written in two steps. In the first the gate was off, so some tests say
"though the gate is off ... a fresh resolve writes 3". In the final reference (the second diff, commit 273ef8e9) the
gate is ON. Port the FINAL state of each Kotlin test (apply both diffs in order). Where a final Kotlin test passes
`gatePassed = false` explicitly, pass `false` as the last argument in TypeScript.

## Edit (mirror `.aider-ctx/planner-tests.diff`, read-only, both commits in order)
- `packages/core/src/engine/lineup/__tests__/boundaryRules.test.ts` (BoundaryRulesTest.kt)
- `packages/core/src/engine/lineup/__tests__/lineupPlannerCuration.test.ts` (LineupPlannerCurationTest.kt)
- `packages/core/src/engine/lineup/__tests__/lineupPlanner.test.ts` (LineupPlannerTest.kt)
- `packages/core/src/engine/lineup/__tests__/recipeResolverTheme.test.ts` (RecipeResolverThemeTest.kt)
Add each new Kotlin test with the same name, using each file's existing helpers (look for the TypeScript twins of
`recipeOf`, `first`, `replan`, `withChannel`, `TestCatalog`, `selecting`, `themed`, ...). Change existing assertions
only where the Kotlin diff changes them.

## NEW `packages/core/src/engine/__tests__/studioFold2Matching.test.ts`
Port `.aider-ctx/StudioFold2MatchingTest.kt` (read-only). Build snapshots and rules the way
`packages/core/src/engine/__tests__/poolEvaluator*.test.ts` do (find their helpers in `packages/core/src/testing/`).
First line: `// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore`, second:
`// Ported from StudioFold2MatchingTest.kt.`

Never `toBe(x, message)`. TypeScript strict, no `any`. Synthetic data only. Build any invisible character from its code
number (`String.fromCharCode(0x3164)`), never type it into the source.
