Port the reference's best-fit selection (rules format 5, the spread day end) to this TypeScript port. Two NEW files only.

## 1. NEW `packages/core/src/scheduler/breaks.ts`
Port `Breaks.kt` (read-only) one to one: `MAX_FIT_CANDIDATES` (exported), `bestFit(candidates, budgetMs, weightMs)` and
`bestGroupedFit(...)` (exported, same parameters and meaning as the Kotlin), and the private helpers (`groupedPool`,
`budgetSeconds`, `seconds`, `lastSet`). Keep every KDoc as a `/** */` comment with the same wording.
- Types: `ScheduleItem` and `CanonicalId` come from `../model/types` (look at `packages/core/src/scheduler/dayTail.ts` and
  `runs.ts` for how the scheduler files import and use them). A Kotlin `Long` of milliseconds is a JavaScript `number` here, as in
  the other scheduler files (check `dayTail.ts`); an `Int` is a `number`. `IntArray`/`BooleanArray` are `Int32Array` / plain
  boolean arrays. `List<Int>` returns are `number[]`.
- `require(...)` / `IllegalArgumentException` becomes `throw new RangeError(<the same message>)`.
- Integer arithmetic must match Kotlin exactly: use `Math.floor` / `Math.ceil` where Kotlin integer division or the explicit
  rounding is used, and keep values inside safe integers as the Kotlin keeps them inside Int.
- A Kotlin `Map`/`groupBy` keeps insertion order; use a `Map` in TypeScript so the order is the same.

## 2. NEW `packages/core/src/scheduler/__tests__/bestFit.test.ts`
Port `BestFitTest.kt` (read-only) one to one: every `@Test` becomes a `test(...)` with the Kotlin function name as its title,
same data, same expectations. Build items with the helpers in `packages/core/src/testing/schedulerSupport.ts` (look at
`dayTail.test.ts` for `movie(...)`, `idOf(...)`); if the Kotlin builds an item those helpers cannot, write a small local helper.
`assertFailsWith<IllegalArgumentException>` becomes `expect(() => ...).toThrow(RangeError)`. Start the file with
`// Ported from BestFitTest.kt.`

Do not edit any other file. Synthetic data only.
