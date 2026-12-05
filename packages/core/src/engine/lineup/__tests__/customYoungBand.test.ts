// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import type { RuleItem } from "../../../model/types";
import {
  LIB,
  Src,
  idOf,
  movie,
  rules,
  snapshot,
} from "../../../testing/snapshots";
import { evaluatePool } from "../../poolEvaluator";
import { POOL_CUSTOM, POOL_KIDS_ONLY } from "../../poolPolicy";
import { ChannelCeilings } from "../channelCeilings";
import { Ceilings } from "../channelDays";
import { basePolicyOf } from "../kidStatus";
import {
  createLineupChannel,
  customSource,
  type LineupChannel,
} from "../lineup";
import { StarterCatalog } from "../starterCatalog";

// Ported from CustomYoungBandTest.kt (#1108, grown-up-hold-9): a custom channel under a PG or TV-14 ceiling follows that
// band's tier limit; with no ceiling, or a higher one, it is unchanged. The rules follow the ceiling, never the number it
// happens to hold. These run on `ChannelCeilings.of`, the reference's reader (see the divergence note in
// `channelCeilings.test.ts`); the last block pins what the day build's `Ceilings` does to the same channels.

const plain = movie(idOf(1), { rating: "PG" });
const pgHorror = movie(idOf(2), { rating: "PG", genres: ["Horror"] });
const pgGore = movie(idOf(3), { rating: "PG", tags: ["gore"] });
const approved = movie(idOf(4), { rating: "Approved" });
const unrated = movie(idOf(5), { rating: null });
const teenHorror = movie(idOf(6), { rating: "TV-14", genres: ["Horror"] });
const teenAdultTag = movie(idOf(7), { rating: "PG-13", tags: ["nudity"] });
const teenExplicitTag = movie(idOf(8), { rating: "TV-14", tags: ["softcore"] });
const kidsFilm = movie(idOf(9), {
  rating: "G",
  genres: ["Animation", "Family"],
});
const rated = movie(idOf(10), { rating: "R" });
const everything = [
  plain,
  pgHorror,
  pgGore,
  approved,
  unrated,
  teenHorror,
  teenAdultTag,
  teenExplicitTag,
];
const all = [...everything, kidsFilm, rated];

function custom(number: number, ceiling: string | null): LineupChannel {
  return createLineupChannel({
    id: channelId(`custom:${number}`),
    defaultNumber: null,
    numberOverride: number,
    nameOverride: null,
    state: "on",
    source: customSource(rules([Src.library(LIB)], { maxRating: ceiling })),
    onSinceMs: 5n,
  });
}

type CeilingOf = (channel: LineupChannel) => string | null;
const reference: CeilingOf = (c) => ChannelCeilings.of(c, StarterCatalog);
const scheduled: CeilingOf = (c) => new Ceilings(StarterCatalog).of(c);

// The pool a custom channel airs: its own ceiling and the policy the day build gives it, as 1-based positions in `items`.
function airs(
  channel: LineupChannel,
  ceilingOf: CeilingOf = reference,
  items: readonly RuleItem[] = all,
): Set<number> {
  if (channel.source.kind !== "custom") throw new Error("not custom");
  const ruled = { ...channel.source.rules, maxRating: ceilingOf(channel) };
  const pool = evaluatePool(ruled, snapshot({ items }), basePolicyOf(channel));
  return new Set(
    pool.items.map((p) => items.findIndex((i) => i.item.id === p.id) + 1),
  );
}

describe("a custom channel under a young ceiling (#1108)", () => {
  it("aCustomPgChannelAirsNeitherHorrorGoreNorUnratedTitles", () => {
    expect(airs(custom(40, "PG"))).toEqual(new Set([1, 9]));
  });

  it("aCustomTv14ChannelKeepsTeenTitlesAndDropsAdultAndExplicitOnes", () => {
    expect(airs(custom(70, "TV-14"))).toEqual(new Set([1, 2, 3, 6, 9]));
  });

  it("anUnratedOrApprovedTitleIsOutUnderAnyCeilingAndAnAdultCustomIsUnchanged", () => {
    for (const ceiling of ["PG", "TV-14", "R"]) {
      const aired = airs(custom(700, ceiling));
      expect({
        ceiling,
        approved: aired.has(4),
        unrated: aired.has(5),
      }).toEqual({
        ceiling,
        approved: false,
        unrated: false,
      });
    }
    expect(airs(custom(700, "R"))).toEqual(new Set([1, 2, 3, 6, 7, 8, 9, 10]));
    expect(airs(custom(700, null))).toEqual(
      new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
    );
  });

  // A custom TV-14 channel at 40 is below its floor (67) until the migration moves it; it airs the same either way.
  it("theRulesFollowTheCeilingNotTheNumber", () => {
    for (const ceiling of ["PG", "TV-14"]) {
      const expected = airs(custom(700, ceiling));
      for (const number of [34, 40, 66, 67, 99, 150]) {
        expect({ ceiling, number, got: airs(custom(number, ceiling)) }).toEqual(
          {
            ceiling,
            number,
            got: expected,
          },
        );
      }
    }
  });

  // A retired recipe's channel is kept as Custom with its `starter:` ID: a built-in for the band cap, so a channel in a
  // young band is capped by ChannelCeilings and, with the cap as its ceiling, now gets the tier limit as well.
  it("aRetiredBuiltInKeptAsCustomInAYoungBandIsCappedAndTierLimited", () => {
    const retired = createLineupChannel({
      id: channelId("starter:retired-recipe"),
      defaultNumber: 40,
      numberOverride: null,
      nameOverride: null,
      state: "on",
      source: customSource(rules([Src.library(LIB)], { maxRating: null })),
      onSinceMs: 5n,
    });
    expect(ChannelCeilings.of(retired, StarterCatalog)).toBe("PG");
    expect(airs(retired)).toEqual(airs(custom(40, "PG")));
    expect(airs(retired)).toEqual(new Set([1, 9]));
  });

  it("aKidChannelByNumberStaysKidsOnly", () => {
    expect(basePolicyOf(custom(20, "PG"))).toEqual(POOL_KIDS_ONLY);
    expect(basePolicyOf(custom(40, "PG"))).toEqual(POOL_CUSTOM);
  });

  // The divergence: the day build holds the viewer's own channel at 34 to 99 to PG, so a TV-14 channel at 80 airs what a PG one
  // does (a subset of the reference's), and nowhere does it air a title the reference's pool does not.
  it("the scheduled pool of a custom channel is a subset of the reference's, and equal outside 34 to 99", () => {
    for (const ceiling of [null, "G", "PG", "PG-13", "TV-14", "R"]) {
      for (const number of [1, 20, 33, 34, 40, 66, 67, 80, 99, 100, 150, 700]) {
        const ref = airs(custom(number, ceiling), reference);
        const now = airs(custom(number, ceiling), scheduled);
        const label = { ceiling, number };
        expect({ ...label, subset: [...now].every((n) => ref.has(n)) }).toEqual(
          {
            ...label,
            subset: true,
          },
        );
        if (number < 34 || number > 99) {
          expect({ ...label, now }).toEqual({ ...label, now: ref });
        }
      }
    }
    expect(airs(custom(80, "TV-14"), scheduled)).toEqual(new Set([1, 9]));
  });
});
