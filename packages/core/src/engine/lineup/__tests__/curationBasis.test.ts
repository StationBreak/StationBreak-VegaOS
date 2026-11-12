// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../../model/channelId";
import { NO_EXTRAS, type ChannelRules } from "../../../rules/types";
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import {
  QUALIFYING_ITEMS,
  channelOf,
  libraryOf,
  nextDayStart,
  planOf,
  starterOf,
  withChannel,
} from "../../../testing/plannerFixtures";
import {
  createLineup,
  createLineupChannel,
  LineupIds,
  starterSource,
  type CurationBasis,
  type Lineup,
} from "../lineup";
import { lineupDayEndingAt } from "../lineupDay";
import {
  LineupEdits,
  setNumberEdit,
  switchOffEdit,
  switchOnEdit,
  type LineupEdit,
} from "../lineupEdits";
import { curatedOn } from "../lineupDay";
import { checkChannelRules } from "../../../rules/types";

// Ported from CurationBasisTest.kt: a viewer's edit moves the curation basis, so re-homing starts at the next day
// (spec 23).

const keys = ["alpha", "bravo", "charlie", "delta", "echo"];
const base = testCatalog(keys.map((k, i) => recipeOf(k, 110 + i * 10)));
const noon = 12n * 3_600_000n;
const boundary = nextDayStart(noon);
const allOn = new Set(keys.map((k) => LineupIds.starter(k)));

function without(ids: ReadonlySet<ChannelId>, id: ChannelId): Set<ChannelId> {
  return new Set([...ids].filter((x) => x.value !== id.value));
}

// Every starter is programmed, so each one counts in the curated on-set.
function curated(): Lineup {
  const first = planOf(
    null,
    libraryOf(new Map(base.recipes.map((r) => [r.key, QUALIFYING_ITEMS]))),
    base,
  );
  return keys.reduce(
    (lineup, key) =>
      withChannel(lineup, key, (c) => {
        const starter = starterOf(c);
        const rules: ChannelRules = {
          ...starter.rules,
          formatVersion: 3,
          ordering: {
            mode: "curated",
            caps: null,
            repeatGapMinutes: null,
            pairUpToMinutes: null,
            extras: NO_EXTRAS,
          },
        };
        checkChannelRules(rules);
        return createLineupChannel({
          ...c,
          source: starterSource({ ...starter, rules }),
        });
      }),
    first,
  );
}

function apply(
  lineup: Lineup,
  edit: LineupEdit,
  nowMs: bigint = noon,
  boundaryMs: bigint = boundary,
): Lineup {
  const outcome = LineupEdits.apply(lineup, edit, nowMs, boundaryMs, base);
  if (outcome.kind !== "applied") {
    throw new Error("Expected Applied but was Refused");
  }
  return outcome.lineup;
}

function off(key: string): LineupEdit {
  return switchOffEdit(LineupIds.starter(key));
}

function basisOf(fromMs: bigint, on: ReadonlySet<ChannelId>): CurationBasis {
  return { fromMs, on, household: true };
}

describe("CurationBasis", () => {
  it("aSwitchSetsTheBasisToTheOldOnSet", () => {
    const lineup = curated();
    expect(lineup.curationBasis).toBeNull();
    const basis = apply(lineup, off("alpha")).curationBasis;
    expect(basis).toEqual(basisOf(boundary, allOn));
    const on = apply(
      apply(lineup, off("alpha")),
      switchOnEdit(LineupIds.starter("alpha")),
      noon + 1_000n,
    );
    expect(on.curationBasis).toEqual(basis);
  });

  it("aSecondChangeBeforeTheBoundaryKeepsTheFirstBasis", () => {
    const once = apply(curated(), off("alpha"));
    const twice = apply(once, off("bravo"), noon + 60_000n);
    expect(twice.curationBasis).toEqual(basisOf(boundary, allOn));
    expect(channelOf(twice, "bravo").state).toBe("userHidden");
  });

  it("aChangeAfterTheBoundaryStartsANewBasis", () => {
    const once = apply(curated(), off("alpha"));
    const later = boundary + 3_600_000n;
    const next = nextDayStart(later);
    const twice = apply(once, off("bravo"), later, next);
    expect(twice.curationBasis).toEqual(
      basisOf(next, without(allOn, LineupIds.starter("alpha"))),
    );
  });

  it("aNumberChangeSetsNoBasis", () => {
    const renumbered = apply(
      curated(),
      setNumberEdit(LineupIds.starter("alpha"), 311),
    );
    const alpha = channelOf(renumbered, "alpha");
    expect(alpha.numberOverride ?? alpha.defaultNumber).toBe(311);
    expect(renumbered.curationBasis).toBeNull();
  });

  it("renumberingALeavingChannelKeepsThePendingBasisAndTodayUnchanged", () => {
    const pending = basisOf(boundary, allOn);
    const leaving = createLineup({
      ...withChannel(curated(), "alpha", (c) =>
        createLineupChannel({
          ...c,
          leavesAtMs: boundary,
          shelfReason: "belowCap",
        }),
      ),
      curationBasis: pending,
    });
    const renumbered = apply(
      leaving,
      setNumberEdit(LineupIds.starter("alpha"), 311),
    );
    const alpha = channelOf(renumbered, "alpha");
    // The choice keeps it on tomorrow, so the on-set differs; the pending basis keeps today's old one.
    expect(alpha.leavesAtMs).toBeNull();
    expect(alpha.shelfReason).toBeNull();
    expect(alpha.chosenByViewer).toBe(true);
    expect(renumbered.curationBasis).toEqual(pending);
    expect(alpha.state).toBe("on");
  });

  // Today's on-set is the shared one (`curatedOn`): a channel leaving at the boundary is on the air today, so it is in
  // it. Kept on by the renumber, it is in tomorrow's too: the on-sets agree and no basis is needed (the old rule left it
  // out of today's and recorded a basis without it, which would have changed today's curation).
  it("renumberingALeavingChannelWithoutABasisKeepsTodaysOnSet", () => {
    const leaving = withChannel(curated(), "alpha", (c) =>
      createLineupChannel({
        ...c,
        leavesAtMs: boundary,
        shelfReason: "belowCap",
      }),
    );
    const recipeKeys = new Set(base.recipes.map((r) => r.key));
    const today = curatedOn(leaving, lineupDayEndingAt(boundary), recipeKeys);
    expect(
      [...today].some((id) => id.value === LineupIds.starter("alpha").value),
    ).toBe(true);
    const renumbered = apply(
      leaving,
      setNumberEdit(LineupIds.starter("alpha"), 311),
    );
    expect(renumbered.curationBasis).toBeNull();
    expect(
      curatedOn(renumbered, lineupDayEndingAt(boundary), recipeKeys),
    ).toEqual(today);
  });
});
