Port the reference's test changes for ADR-0026 part 1 (kid-hold-4 / grown-up-hold-3) into the Vega tests. The source
change is already done (do not edit anything under `src/` except the test files listed):

- `packages/core/src/model/studioFold2.ts`: `studioKey2`, `studioKeys2`.
- `packages/core/src/model/types.ts`: `ruleItemFoldedStudios2(item)`, `ruleSeriesFoldedStudios2(series)` (Kotlin
  `foldedStudios2`), `ruleItemHasEmptyStudioKey2(item)`, `ruleSeriesHasEmptyStudioKey2(series)` (Kotlin
  `hasEmptyStudioKey2`); `primeRuleItemFolds` / `primeRuleSeriesFolds` now also prime fold 2 via `folds.ofStudios2`.
- `packages/core/src/engine/kidHold.ts`: `KID_HOLD_VERSION_NAME = "kid-hold-4"`, kid studios matched by fold 2 key.
- `packages/core/src/engine/grownUpHold.ts`: `GROWN_UP_HOLD_VERSION_NAME = "grown-up-hold-3"`.

## Edit these existing tests, mirroring `.aider-ctx/tests.diff` (read-only, the Kotlin test diff):

- `packages/core/src/engine/__tests__/kidHold.test.ts` (twin of KidHoldTest.kt)
- `packages/core/src/engine/lineup/__tests__/lineupPlannerMigration.test.ts` (twin of LineupPlannerMigrationTest.kt)
- `packages/core/src/engine/__tests__/poolEvaluatorGrownUpHold.test.ts` (twin of PoolEvaluatorGrownUpHoldTest.kt)
- `packages/core/src/model/__tests__/ruleSnapshot.test.ts` (twin of RuleSnapshotTypeTest.kt)

Make each Vega test change exactly what the Kotlin diff changes (renamed tests, new expected version names, new
cases), in the existing style of each file. Do not delete or weaken other assertions.

## NEW `packages/core/src/engine/__tests__/kidHold4Vectors.test.ts`

Port `.aider-ctx/KidHold4Test.kt` (read-only). Its vectors come from the JSON file, loaded with the existing helper
(`import { loadVectorFile } from "../../testing/vectors"; loadVectorFile<File>("kid-hold-4.json")`), not from a Kotlin
string. Shape: `{ kidStudios: string[]; cases: { name: string; kind: string; officialRating: string; studios: string[];
series: { officialRating: string; studios: string[] } | null; kidHold3: boolean; kidHold4: boolean; grownUpHold3Drops: boolean }[] }`. Read the Kotlin test
for how a case becomes a RuleItem / RuleSeries and which functions it calls; look at how `kidHold.test.ts` builds
items for the TypeScript equivalents. Use `test.each` with the case name so a failure names the case. Never
`toBe(x, message)`. First line: `// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore`,
second: `// Ported from KidHold4Test.kt.`

Synthetic data only. TypeScript strict, no `any`.
