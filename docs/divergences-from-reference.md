# Where the port differs from the reference on purpose

The port follows the reference app commit pinned in `REFERENCE_COMMIT`. This list is what it does **differently** on purpose,
so a bump of that pin does not flag the same differences again and a reviewer can see which are narrowing (safer) and which
are open. Add an entry in the PR that creates a divergence; remove it when the reference catches up. Differences that are
only a TypeScript shape (an array for a range, a checked `copy`) are not listed.

| # | What the port does | Reference at the pin | Direction | Where | Status |
|---|---|---|---|---|---|
| 1 | A custom channel numbered 34 to 99 is held to a PG ceiling although it is not a kid channel (`isPgCapped`) | not capped: a custom channel there is a plain custom one | narrowing | `channelDays.ts` ("kid channel versus kid ceiling") | kept; its three open findings are in `design/custom-channels-and-persistence-blockers.md` |
| 2 | A stored viewer choice for a starter the planner now picks by itself is dropped, and the mark is `none` | the reference keeps the viewer's mark | not narrowing: a difference in what is remembered | `app/src/channels/viewerChoicesTripwire.test.ts` | open, tracked in #232 (held) |
| 3 | A dead programme (a failed play with no retry left, a describe that timed out, a stream that could not be described) shows the "TECHNICAL DIFFICULTIES" card at once and holds it until the end of its block. No headline or "playing something else shortly" detail is shown, because nothing is going to play instead | the "Technical difficulties" slate for 3 s (`slateHold`), then, when more than 30 min of the block is left (`standInThreshold`), stand-ins joined at the clock position, replaced by the next pick for up to 2 failures (`standInAttempts`), then the ident card until the block ends; when 30 min or less is left the sitting moves on early to the next show (`DeadItems.kt:20-110`, `LiveTimings.kt:60-62`) | not narrowing: it does less than the reference (a gap, not a safety choice) | `app/src/live/LiveScreen.tsx` (`TROUBLE`, and its comment) | open: a deliberate choice recorded 2026-11-30 (it was only in that code comment before); the stand-in and move-on work was not built; whether to build it is Phil's decision |

## Not divergences, but looked at

- **The ceiling limit of a recipe.** `createRecipe` and `createLeftoversRecipe` hold a Kids or Family recipe's ceiling to PG
  and a Teen recipe's to TV-14. The #223 follow-up listed this as a narrowing divergence; at the pinned commit the reference
  does the same (`Recipe.kt`: the `init` check of a recipe and the check of the leftovers recipe both call `band.ceilingLimit()` with `withinLimit`), so it is not one. The
  port's `withinLimit` is exported so the PG cap in `channelDays.ts` uses the same test.
- **Vacated numbers.** Nothing stops a new recipe from taking one of the numbers a catalog vacated (catalog 8 vacated 17).
  The reference does not stop it either, so the port does not. A guard (a check in `createRecipe`, or in the manifest test)
  would be a deliberate divergence and is an **owner decision**, recorded here, not built.
- **CatalogRenumbering** (`catalogRenumbering.ts`) is a faithful port; its quirks (a stuck old kid custom, a shelved starter
  with no default, input order) are the reference's and are pinned as "same as the reference" in its tests.
