# Where the port differs from the reference on purpose

The port follows the reference app commit pinned in `REFERENCE_COMMIT`. This list is what it does **differently** on purpose,
so a bump of that pin does not flag the same differences again and a reviewer can see which are narrowing (safer) and which
are open. Add an entry in the PR that creates a divergence; remove it when the reference catches up. Differences that are
only a TypeScript shape (an array for a range, a checked `copy`) are not listed.

| # | What the port does | Reference at the pin | Direction | Where | Status |
|---|---|---|---|---|---|
| 1 | A custom channel numbered 34 to 99 is held to a PG ceiling although it is not a kid channel, but only while the lineup's `catalogVersion` is below `YOUNG_BANDS_VERSION` (until it takes catalog 8) | not capped: a custom channel there is a plain custom one | narrowing | `channelDays.ts` (`Ceilings`, "kid channel versus kid ceiling") | kept; the findings about it are settled in `design/custom-channels-and-persistence-blockers.md` |
| 2 | A stored viewer choice for a starter the planner now picks by itself is dropped, and the mark is `none` | the reference keeps the viewer's mark | not narrowing: a difference in what is remembered | `app/src/channels/viewerChoicesTripwire.test.ts` | open, tracked in #232 (held) |
| 3 | A dead programme is dealt with as the reference does (slate 3 s, then a move on or stand-ins, the ident after 2 failures), except: a failed stand-in is not retried once at its place; a stand-in is not reported to the server; a stand-in whose describe answers "none" is not counted as a failure | `DeadItems.kt:20-110`, `LiveTimings.kt:60-62` | not narrowing: it does less than the reference | `app/src/live/LiveScreen.tsx` (`deadRef`, `fillStep`) | open: not built; Phil's decision |
| 4 | The Select banner has Live, Last and the Audio, Subtitles and Version chips with their picker: no Info button (owner call). With neither a button nor a chip to show (no tracks known), Select is the plain banner, where Fire's row always has Info. The remote's Captions and Audio keys are not mapped: the Vega key list (`TVTypes.d.ts`) has no names for them. What a choice keeps for later programmes is Fire's `remember` rule | `BannerActions.kt` `ActionsRow`, `LiveKeys.kt`, `Switching.kt` `remember` | not narrowing: it does less than the reference | `app/src/live/actionsRow.ts`, `TrackPickerSheet.tsx`, `LiveScreen.tsx`, `serverPlayback.ts` | open: Info is an owner call; the two keys need their names from a stick (`tv:raw`) |
| 5 | The no-libraries card (`selectionGone`, chosen libraries gone) says "PRESS OK TO CHOOSE LIBRARIES", and both OK and Back open the library picker | `StanSpecs.kt` `noLibrariesSpec`: "BACK, THEN MENU › SETTINGS › LIBRARIES"; Back opens the guide, Menu the sheet, Settings, Libraries | not narrowing: a shorter path to the same screen | `app/src/live/stationCards.ts` (`NO_LIBRARIES_SPEC`), `app/src/App.tsx` | kept: Vega has no guide behind this screen (the lineup is empty) |
| 6 | Live TV cannot hold the screen awake. The OS holds off the screensaver only while a media session is playing, so the cold-start tune window, stand-by cards and static count as idle | `LiveDestination.kt` `KeepScreenOn(owner, keepsScreenOn(transport))`: `view.keepScreenOn` from live mount (cards and static included), off only while paused or stopped | not narrowing: it does less than the reference | none: Vega has no public wake-lock API and no manifest capability ([forum](https://community.amazondeveloper.com/t/vega-os-no-api-or-device-setting-to-keep-the-display-awake-for-non-media-signage-kiosk-apps-screensaver-engages-despite-foreground-app/28610), [forum](https://community.amazondeveloper.com/t/how-to-delay-disable-screensaver/24512)) | platform limit (#518). The stick check on #518 (3 cold starts, fast and slow tune) did not reproduce the screensaver |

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
