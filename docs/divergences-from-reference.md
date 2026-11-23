# Where the port differs from the reference on purpose

The port follows the reference app commit pinned in `REFERENCE_COMMIT`. This list is what it does **differently** on purpose,
so a bump of that pin does not flag the same differences again and a reviewer can see which are narrowing (safer) and which
are open. Add an entry in the PR that creates a divergence; remove it when the reference catches up. Differences that are
only a TypeScript shape (an array for a range, a checked `copy`) are not listed.

| # | What the port does | Reference at the pin | Direction | Where | Status |
|---|---|---|---|---|---|
| 1 | A custom channel numbered 34 to 99 is held to a PG ceiling although it is not a kid channel (`isPgCapped`) | not capped: a custom channel there is a plain custom one | narrowing | `channelDays.ts` ("kid channel versus kid ceiling") | kept; its three open findings are in `design/custom-channels-and-persistence-blockers.md` |
| 2 | A stored viewer choice for a starter the planner now picks by itself is dropped, and the mark is `none` | the reference keeps the viewer's mark | not narrowing: a difference in what is remembered | `app/src/channels/viewerChoicesTripwire.test.ts` | open, tracked in #232 (held) |

## Not divergences, but looked at

- **The ceiling limit of a recipe.** `createRecipe` and `createLeftoversRecipe` hold a Kids or Family recipe's ceiling to PG
  and a Teen recipe's to TV-14. The #223 follow-up listed this as a narrowing divergence; at the pinned commit the reference
  does the same (`Recipe.kt`, `band.ceilingLimit()` with `withinLimit`, lines 105 and 157 to 159), so it is not one. The
  port's `withinLimit` is exported so the PG cap in `channelDays.ts` uses the same test.
- **Vacated numbers.** Nothing stops a new recipe from taking one of the numbers a catalog vacated (catalog 8 vacated 17).
  The reference does not stop it either, so the port does not. A guard (a check in `createRecipe`, or in the manifest test)
  would be a deliberate divergence and is an **owner decision**, recorded here, not built.
- **CatalogRenumbering** (`catalogRenumbering.ts`) is a faithful port; its quirks (a stuck old kid custom, a shelved starter
  with no default, input order) are the reference's and are pinned as "same as the reference" in its tests.
- **The kids tag in the guide** (`app/src/guide/channelBox.ts` decides it by `band === "kids"`, so Lights Out, Tall Tales Club
  and Tiny Chefs lose it): a UI item, left for the UI session; it should read `kidSafe` or `isKidChannel`.

## Checking at a pin bump

For each row: read the reference at the new commit; if it now does the same, delete the row and the port's extra check (with
its test); if it changed in another way, decide again. Row 1 makes the port stricter than the reference, so it never flags a
reference change as a port bug.
