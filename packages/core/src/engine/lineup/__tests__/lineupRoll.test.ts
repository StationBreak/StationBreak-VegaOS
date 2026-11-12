// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import {
  checkChannelRules,
  NO_EXTRAS,
  type ChannelRules,
} from "../../../rules/types";
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import {
  QUALIFYING_ITEMS,
  libraryOf,
  planOf,
} from "../../../testing/plannerFixtures";
import {
  createLineup,
  createLineupChannel,
  LineupIds,
  starterSource,
  starterWithPrevious,
  type ChannelSourceStarter,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { householdFor, rolled, withBasisFor } from "../lineupRoll";

// Ported from LineupRollTest.kt: what is past at a moment is taken off the lineup, once and the same way every time
// (`Lineup.rolled`). The lineup is the planner's first plan of five qualifying recipes (`planOf`), as in the Kotlin.
// `householdFor` has no test of its own in Kotlin (LineupEditsTest reads it through an edit); the last test here reads
// it directly.

const keys = ["alpha", "bravo", "charlie", "delta", "echo"];
const base = testCatalog(keys.map((k, i) => recipeOf(k, 110 + i * 10)));
const lineup: Lineup = planOf(
  null,
  libraryOf(
    new Map(base.recipes.map((r) => [r.key, QUALIFYING_ITEMS] as const)),
  ),
  base,
);
const alpha = LineupIds.starter("alpha");

function channelOf(l: Lineup, key: string): LineupChannel {
  const found = l.channels.find((c) => c.id.value === `starter:${key}`);
  if (found === undefined) throw new Error(`no channel ${key}`);
  return found;
}

function startOf(l: Lineup, key: string): ChannelSourceStarter {
  const source = channelOf(l, key).source;
  if (source.kind !== "starter") throw new Error("not a starter");
  return source;
}

function withChannel(
  l: Lineup,
  key: string,
  change: (channel: LineupChannel) => LineupChannel,
): Lineup {
  return createLineup({
    ...l,
    channels: l.channels.map((c) =>
      c.id.value === `starter:${key}` ? change(c) : c,
    ),
  });
}

function withPrevious(boundary: bigint): Lineup {
  return withChannel(lineup, "alpha", (c) => {
    const old = startOf(lineup, "alpha").rules;
    const changed = starterSource({
      ...startOf(lineup, "alpha"),
      rules: {
        ...old,
        sources: [{ kind: "genre", name: "other", extras: NO_EXTRAS }],
      } satisfies ChannelRules,
    });
    return createLineupChannel({
      ...c,
      source: starterWithPrevious(changed, old, boundary),
    });
  });
}

describe("LineupRoll", () => {
  it("aPastLeaveBecomesShelf", () => {
    const leaving = withChannel(lineup, "alpha", (c) =>
      createLineupChannel({
        ...c,
        leavesAtMs: 5_000n,
        shelfReason: "belowCap",
      }),
    );
    const next = rolled(leaving, 5_000n);
    expect(channelOf(next, "alpha").state).toBe("shelf");
    expect(channelOf(next, "alpha").leavesAtMs).toBeNull();
    expect(channelOf(next, "alpha").shelfReason).toBe("belowCap");
    // Not yet due: nothing changes.
    expect(rolled(leaving, 4_999n)).toBe(leaving);
  });

  it("pastPreviousRulesAreDropped", () => {
    const pending = withPrevious(5_000n);
    expect(rolled(pending, 4_999n)).toBe(pending);
    const next = rolled(pending, 5_000n);
    expect(startOf(next, "alpha").previousRules).toBeNull();
    expect(startOf(next, "alpha").rulesFromMs).toBeNull();
    expect(startOf(next, "alpha").rules).toEqual(
      startOf(pending, "alpha").rules,
    );
  });

  it("aPastBasisIsCleared", () => {
    const basis = createLineup({
      ...lineup,
      curationBasis: { fromMs: 5_000n, on: new Set([alpha]), household: true },
    });
    expect(rolled(basis, 4_999n)).toBe(basis);
    expect(rolled(basis, 5_000n).curationBasis).toBeNull();
  });

  it("rollingIsIdempotent", () => {
    const everything = createLineup({
      ...withChannel(withPrevious(5_000n), "bravo", (c) =>
        createLineupChannel({ ...c, leavesAtMs: 4_000n }),
      ),
      curationBasis: {
        fromMs: 5_000n,
        on: new Set([channelId("starter:bravo")]),
        household: false,
      },
    });
    const once = rolled(everything, 6_000n);
    expect(rolled(once, 6_000n)).toEqual(once);
    expect(rolled(once, 6_000n)).toBe(once);
    expect(once).not.toEqual(everything);
  });

  it("theHouseholdFlagInForceIsTheOldOneBeforeTheBasisAndTheLineupsFromIt", () => {
    const after = createLineup({
      ...lineup,
      useMyCollections: false,
      curationBasis: { fromMs: 5_000n, on: new Set(), household: true },
    });
    expect(householdFor(after, 4_999n)).toBe(true);
    expect(householdFor(after, 5_000n)).toBe(false);
    // No basis: the lineup's flag, whatever the day.
    expect(householdFor(lineup, 0n)).toBe(true);
  });

  // New: `withBasisFor` has no test of its own in Kotlin (the edits and the planner read it).
  describe("withBasisFor", () => {
    const keysOn = new Set(keys);
    const curated = (l: Lineup): Lineup =>
      createLineup({
        ...l,
        channels: l.channels.map((c) => {
          const source = c.source;
          if (source.kind !== "starter") return c;
          const rules: ChannelRules = {
            ...source.rules,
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
            source: starterSource({ ...source, rules }),
          });
        }),
      });
    const base = curated(lineup);
    const boundary = 30n * 3_600_000n;

    it("recordsTheOldOnSetWhenTheOnSetChanges", () => {
      const change = withChannel(base, "alpha", (c) =>
        createLineupChannel({ ...c, state: "shelf" }),
      );
      const next = withBasisFor(base, change, 12_000n, boundary, keysOn);
      expect(next.curationBasis).toEqual({
        fromMs: boundary,
        on: new Set(keys.map((k) => LineupIds.starter(k))),
        household: true,
      });
      expect(next.channels).toEqual(change.channels);
    });

    it("recordsTheOldFlagWhenTheFlagChanges", () => {
      const change = createLineup({ ...base, useMyCollections: false });
      const next = withBasisFor(base, change, 12_000n, boundary, keysOn);
      expect(next.curationBasis?.household).toBe(true);
      expect(next.useMyCollections).toBe(false);
    });

    it("keepsTheChangeWhenNeitherDiffersAndWhenABasisIsPending", () => {
      expect(withBasisFor(base, base, 12_000n, boundary, keysOn)).toBe(base);
      const pending = createLineup({
        ...base,
        curationBasis: { fromMs: boundary, on: new Set(), household: true },
      });
      const change = createLineup({ ...pending, useMyCollections: false });
      expect(withBasisFor(pending, change, 12_000n, boundary, keysOn)).toBe(
        change,
      );
    });
  });
});
