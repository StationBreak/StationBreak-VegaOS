Port the reference's kid-hold-5 test changes to this TypeScript port (Jest). The source change is already made: read
`packages/core/src/engine/episodeRating.ts` (`isRatingAbsent`, `decisiveRating`), `kidHold.ts` (`KID_HOLD_VERSION_NAME` is
"kid-hold-5") and `grownUpHold.ts` ("grown-up-hold-4"). Do not edit anything under `src/` except the test files listed.

## 1. Apply the reference's test diff
`kh5-tests.diff` (read-only) is the reference's change to KidHoldTest.kt, PoolEvaluatorTest.kt, PoolEvaluatorGrownUpHoldTest.kt,
LineupPlannerMigrationTest.kt and KidHold4Test.kt. Each Kotlin test has a twin of the same name in:
- `packages/core/src/engine/__tests__/kidHold.test.ts`
- `packages/core/src/engine/__tests__/poolEvaluator.test.ts`
- `packages/core/src/engine/__tests__/poolEvaluatorGrownUpHold.test.ts`
- `packages/core/src/engine/lineup/__tests__/lineupPlannerMigration.test.ts`
- `packages/core/src/engine/__tests__/kidHold4Vectors.test.ts` (KidHold4Test's change)
Make the same change in each twin: renamed tests renamed, changed expectations changed, added tests added (same names, same data),
version names "kid-hold-5" / "grown-up-hold-4". Keep each file's existing helpers and style.

## 2. `animatedFamilySignal.test.ts`
Its "Kotlin whitespace (#39)" cases say a rating of only a no-break space passes as no rating. Under kid-hold-5 a rating is absent
only when it is null or made only of U+0020 spaces (`isRatingAbsent`); a no-break space, a tab or an ideographic space makes it
present, off the rating ladder, so the signal fails. Change those expectations accordingly, add one case that a rating of only
U+0020 spaces still passes as absent, and rename the describe block to say kid-hold-5 reads absent as spaces only.

## 3. NEW `packages/core/src/engine/__tests__/kidHold5Vectors.test.ts`
Port `KidHold5VectorCheck.kt` and `KidHold5VectorTest.kt` (read-only): read `kid-hold-5.json` with `loadVectorFile` from
`../../testing/vectors` (see how `kidHold4Vectors.test.ts` loads `kid-hold-4.json` and builds items and series from a case), and
check every case the way the Kotlin check does.

Run nothing; the coordinator runs the tests. Synthetic data only.
