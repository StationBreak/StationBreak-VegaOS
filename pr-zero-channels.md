Refs #382, #91

## What

The Vega planner needed five qualifying recipes before the first choice finalised. Fewer than five left the lineup unfinalised, which has no channels at all ("No channels on the air yet"). This ports Fire's #1246 / #1250 (`91e2bae56`, "a small library still gets channels at first setup"): the first choice finalises however few recipes fill, and a snapshot with no items (a library not synced yet) still chooses nothing.

- `FINALISE_THRESHOLD` and the `qualifying` count of the first choice are gone (`lineupDefaults.ts`, `plannerSelection.ts`, `lineupPlanner.ts`), with the comments that named them.
- Tests ported from Fire's commit with its inputs and expected values: `fewQualifiersStillFinalise`, `noQualifierStillFinalisesWithTheLeftoversOn`, `aKidsRecipeThatFillsOnlyWithGrownUpItemsIsNotSwitchedOn`, `optInNeverTurnsOnByItself`, the kid-rated recipe case; the threshold assertion in `lineupLeaves.test.ts` is removed. One extra test pins the empty-snapshot gate. Fire's Kotlin-only tests (`FirstLineupTest`, the audit tests, `SmallLibraryFirstChoiceTest`) have no counterpart here.
- The two frozen hashes in `lineupPlannerSteps.test.ts` for the small-library cases were re-frozen (their plans now finalise), and the two cases renamed.
- The headless seed (`throwawaySeed.ts`) now builds the SAME film patterns as `seed-media.sh` (rating and genres by `i % 10`). Its old PG-13/R, Comedy/Drama films had hidden the bug: they filled exactly five recipes. The drift test now also compares the film patterns against the script.
- The seed test now documents the pre-fix reason: the real clustered seed has three qualifying recipes (under the old five) and now finalises with channels on air. Script and README comments updated.

## Why

On the stick, `SB_LONG=1 SB_CLUSTER=1 ./seed-media.sh` built zero channels while the headless test said at least three. A headless reproduction through the real Jellyfin decoder with the script's film patterns gave `qualifying = 3`, under the threshold of 5. Fire removed the threshold on 2026-11-30; the port's `REFERENCE_COMMIT` (`94c4c4130`, 2026-11-21) predates it.

The stick should now build channels from `SB_LONG=1 SB_CLUSTER=1` (headless: 3 themed channels plus the Odds & Ends, 5 shown). Not yet checked on the stick.

## Calls made

- This is a planner behaviour change, and it matches Fire. A small library now finalises on first setup, with what qualifies plus the Odds & Ends channels, instead of an empty guide.
- Ported only what Fire's #1250 changed for this rule, including its empty-snapshot gate. The rest of the Fire catch-up is left to the separate PRs under #382.
- `REFERENCE_COMMIT` is NOT bumped.
- No test vector was loosened: the ported tests carry Fire's inputs and expected values.
- The root agreement suite (`agreement.test.ts`, 3 tests) fails on the Fire working tree both before and after this change (fixture catalog version 33 against the port's 13). It is the catch-up, not this fix. The other 68 reference-reading suites fail without a `../stationbreaktv` checkout next to the worktree; with one they pass.
- Seed and docs: the default and `SB_LONG=1` seeds now build only Odds & Ends (4) and 2 themed starters, not nothing, and the comments say so.
