Port the reference's spread day end scheduler tests (rules format 5) to this TypeScript port (Jest). The source is ported:
`packages/core/src/scheduler/spread.ts`, `spreadBreaks.ts`, `pastAiring.ts`, `breaks.ts`, the `LeftoverPolicy` ("Gather" | "Spread")
and `leftover` setting and the `BREAK` / `BreakContent` ("Break") content in `packages/core/src/model/schedule.ts`, and the changes in
`timeline.ts`, `day.ts`, `dayTail.ts` (`layoutTail` takes `pastAirings` last). Do not edit any source file outside the three below.

## 1. NEW `packages/core/src/testing/spreadSupport.ts`
Port `SpreadTestSupport.kt` (read-only): its helpers, exported, built on the existing `packages/core/src/testing/schedulerSupport.ts`
(`testSettings`, `movie`, `episode`, `idOf`, `noFilms`, `noWeights`, `MS_MINUTE`, `MS_HOUR`: read it first and reuse, do not duplicate).
Apply `fmt5-testsupport.diff` (read-only: the reference's change to TestSettings.kt and DayTestSupport.kt) to
`schedulerSupport.ts` only where the TS twin needs it (for example a `leftover` option on `testSettings`).

## 2. NEW `packages/core/src/scheduler/__tests__/spreadDayOrdered.test.ts`
Port `SpreadDayOrderedTest.kt` (read-only) one to one: 9 `@Test`s become 9 `test(...)` with the Kotlin function names as titles,
same data, same expectations. Start with `// Ported from SpreadDayOrderedTest.kt.`

## 3. NEW `packages/core/src/scheduler/__tests__/spreadDay.test.ts`
Port `SpreadDayTest.kt` (read-only) the same way: 15 tests. Start with `// Ported from SpreadDayTest.kt.`

Translation: milliseconds and day numbers are `bigint` where the existing scheduler tests use `bigint` (look at
`packages/core/src/scheduler/__tests__/dayTail.test.ts`: `n = 20_000n`, `epochStart`, `layoutTail(...)` arguments) and `number`
where they use `number`; follow the existing tests, not the Kotlin types. `assertEquals(a, b)` is `expect(b).toEqual(a)`;
`assertTrue(x)` is `expect(x).toBe(true)`. A block's content kinds are "Program", "Slate" and "Break".
