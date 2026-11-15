Port the reference's spread day end (rules format 5) scheduler source to this TypeScript port. Step A (best fit) is done:
`packages/core/src/scheduler/breaks.ts` exports `MAX_FIT_CANDIDATES`, `bestFit(candidates, budgetMs, weightMs)` and
`bestGroupedFit(...)`, ported one to one from Breaks.kt.

Sources (read-only): `Spread.kt`, `SpreadBreaks.kt`, `PastAiring.kt`, and `fmt5-day.diff` (the reference's change to Day.kt,
DayTail.kt, Timeline.kt, ScheduleBlock.kt and SchedulerSettings.kt; ignore its long commit message at the top). Each Kotlin file
has a TypeScript twin of the same name in lower camel case. Port one to one, keeping every KDoc as a `/** */` comment.

## NEW files
- `packages/core/src/scheduler/pastAiring.ts` from PastAiring.kt.
- `packages/core/src/scheduler/spread.ts` from Spread.kt.
- `packages/core/src/scheduler/spreadBreaks.ts` from SpreadBreaks.kt.

## Edited files: apply the same change the diff makes to the Kotlin twin
- `packages/core/src/model/schedule.ts`: the new break content kind next to `ProgramContent` / `SlateContent` (ScheduleBlock.kt's
  change; follow how `SlateContent` and its `kind` field are written), and SchedulerSettings' new leftover policy field with its
  default (SchedulerSettings.kt's change; follow how the other optional settings and their defaults are written).
- `packages/core/src/scheduler/timeline.ts`, `day.ts`, `dayTail.ts`: Timeline.kt's, Day.kt's and DayTail.kt's changes
  (`layoutTail` takes the required past airings).

## Rules for the translation
- Milliseconds are `number` here, as in the existing scheduler files; Kotlin `Long` arithmetic stays within safe integers. Kotlin
  integer division is `Math.floor` (non-negative operands) or `Math.trunc` (check the sign, as the existing files do).
- A Kotlin `sealed interface` / `when` over kinds is a discriminated union on `kind` and a `switch` with an exhaustive default
  that throws, as the existing `ScheduleContent` code does.
- `require(...)` becomes the existing `ModelError` / `RangeError` the twin file already uses for its requires (look at day.ts).
- Kotlin `List`/`Map` order is kept (`Map`, arrays). Do not sort where the Kotlin does not.
- Every caller of a changed function inside the files listed must still compile; if a caller outside them breaks (for example
  `layoutTail` callers), update the call the way the Kotlin diff updates its callers.

Do not write tests (the next step ports them). Synthetic data only.
