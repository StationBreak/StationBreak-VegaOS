// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import type { RuleItem, RuleSeries, RuleSnapshot } from "../../../model/types";
import { RATING_TIERS } from "../../../rules/vocabulary";
import {
  LIB,
  Src,
  episode,
  idOf,
  movie,
  rules,
  series,
  snapshot,
} from "../../../testing/snapshots";
import { ceilingRatingOf } from "../../episodeRating";
import { evaluatePool } from "../../poolEvaluator";
import { ratingLevelOf } from "../../ratingMap";
import { ChannelCeilings } from "../channelCeilings";
import { ChannelFloors } from "../channelFloors";
import { Ceilings } from "../channelDays";
import { basePolicyOf } from "../kidStatus";
import {
  createLineupChannel,
  customSource,
  type LineupChannel,
} from "../lineup";
import { BAND_NUMBERS } from "../recipe";
import { StarterCatalog } from "../starterCatalog";

// Ported from FamilyCapCeilingsTest.kt (#1046): a custom channel's family cap is its number band (Tots 1 to 33, Kids 34 to 66,
// Teens 67 to 99), and the cap holds what it airs: every title a channel airs is within its cap on the rating that decides
// (the series rating when the series is known and rated, otherwise its own); a title whose decisive rating the map cannot read
// never airs under any cap; a thin pool is a thin channel. The cap is a property of the channel (its number and its ceiling),
// so two TVs reading the same lineup schedule the same channel (ADR-0017). Every check runs under both ceiling readers: the
// reference's (`ChannelCeilings.of`) and the day build's (`Ceilings.of`, which is the same or stricter, see
// `channelCeilings.test.ts`).

interface Cap {
  readonly label: string;
  readonly number: number;
  readonly level: number;
  readonly ceilings: readonly string[];
}

const ladderNames = RATING_TIERS.map((t) => t[0] as string);
const rank = (name: string) => ladderNames.indexOf(name);

// Each cap with the ceilings its builder offers, plus every ladder name at or below the cap: a stored ceiling the viewer cannot
// pick now (PG on a Tots channel, an old file) is held to the cap all the same.
const caps: readonly Cap[] = [
  { label: "Tots", number: 12, level: 1, ceilings: ["G", "TV-Y7", "PG"] },
  {
    label: "Kids",
    number: 40,
    level: 2,
    ceilings: ladderNames.slice(0, rank("PG") + 1),
  },
  {
    label: "Teens",
    number: 80,
    level: 4,
    ceilings: ladderNames.slice(0, rank("TV-14") + 1),
  },
];

const rated = [
  "G",
  "TV-G",
  "TV-Y",
  "TV-Y7",
  "TV-Y7-FV",
  "PG",
  "TV-PG",
  "PG-13",
  "TV-14",
  "R",
  "TV-MA",
  "NC-17",
  "X",
  "DE-0",
  "DE-12",
  "DE-16",
  "AU-PG",
  "AU-M",
];
const unreadable = [
  null,
  "",
  " ",
  "NR",
  "Not Rated",
  "Unrated",
  "Approved",
  "Passed",
  "NOT-A-RATING",
];
const kidsGenre = ["Children", "Animation", "Family"];

// Movies at every rating, with and without made-for-kids evidence; every unreadable rating the same way.
const movies: RuleItem[] = [...rated, ...unreadable].flatMap(
  (rating, index) => [
    movie(idOf(0x100 + index * 2), { rating }),
    movie(idOf(0x101 + index * 2), { rating, genres: kidsGenre }),
  ],
);

// Episodes: the series' rating and the episode's own differ both ways, a series missing from the snapshot, an episode of no
// series, all with a kids genre so a Tots channel can take what its rating allows.
const shows: RuleSeries[] = [
  series(idOf(0x500), { rating: "G", genres: kidsGenre }),
  series(idOf(0x501), { rating: "TV-MA", genres: kidsGenre }),
  series(idOf(0x502), { rating: "TV-14", genres: kidsGenre }),
  series(idOf(0x503), { rating: null, genres: kidsGenre }),
  series(idOf(0x504), { rating: "Approved", genres: kidsGenre }),
];
const ep = (n: number, s: number | null, rating: string | null) =>
  episode(idOf(n), s === null ? null : idOf(s), { rating, genres: kidsGenre });
const episodes: RuleItem[] = [
  ep(0x600, 0x500, "TV-Y7"),
  ep(0x601, 0x500, null),
  ep(0x602, 0x500, "TV-MA"),
  ep(0x603, 0x501, "G"),
  ep(0x604, 0x501, null),
  ep(0x605, 0x502, "TV-14"),
  ep(0x606, 0x502, null),
  ep(0x607, 0x503, "TV-Y7"),
  ep(0x608, 0x503, null),
  ep(0x609, 0x504, "TV-Y"),
  ep(0x60a, 0x7ff, "G"),
  ep(0x60b, null, "G"),
  ep(0x60c, null, null),
];
const everything = [...movies, ...episodes].sort((a, b) =>
  String(a.item.id) < String(b.item.id) ? -1 : 1,
);
const library = snapshot({ items: everything, series: shows });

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
const readers: readonly (readonly [string, CeilingOf])[] = [
  ["reference", (c) => ChannelCeilings.of(c, StarterCatalog)],
  ["day build", (c) => new Ceilings(StarterCatalog).of(c)],
];

// The pool a channel airs: the ceiling and the policy the day build gives it.
function airs(
  channel: LineupChannel,
  ceilingOf: CeilingOf,
  snap: RuleSnapshot = library,
): RuleItem[] {
  if (channel.source.kind !== "custom") throw new Error("not custom");
  const ruled = { ...channel.source.rules, maxRating: ceilingOf(channel) };
  const ids = new Set(
    evaluatePool(ruled, snap, basePolicyOf(channel)).items.map((i) => i.id),
  );
  return snap.items.filter((i) => ids.has(i.item.id));
}

const seriesOf = (entry: RuleItem): RuleSeries | null =>
  entry.item.seriesId === null
    ? null
    : (library.series.get(entry.item.seriesId) ?? null);

describe.each(readers)(
  "family caps (#1046), %s ceilings",
  (_name, ceilingOf) => {
    it("noChannelAirsATitleAboveItsCapAtAnyOfItsCeilings", () => {
      for (const cap of caps) {
        for (const ceiling of cap.ceilings) {
          const aired = airs(custom(cap.number, ceiling), ceilingOf);
          for (const entry of aired) {
            // The rating that decides (grown-up-hold-16) must be one the map reads, at or under the cap.
            const decisive = ceilingRatingOf(entry, seriesOf(entry));
            const level =
              decisive === null || decisive.trim() === ""
                ? null
                : ratingLevelOf(decisive);
            const label = `${cap.label} at ${ceiling} aired ${String(entry.item.id)} (${entry.officialRating}, ${seriesOf(entry)?.officialRating})`;
            expect({ label, ok: level !== null && level <= cap.level }).toEqual(
              { label, ok: true },
            );
          }
        }
      }
    });

    it("noTitleWithoutAReadableRatingAirsUnderAnyCap", () => {
      for (const cap of caps) {
        for (const ceiling of cap.ceilings) {
          for (const entry of airs(custom(cap.number, ceiling), ceilingOf)) {
            const decisive = ceilingRatingOf(entry, seriesOf(entry));
            const label = `${cap.label} at ${ceiling} aired ${entry.officialRating} / ${seriesOf(entry)?.officialRating}`;
            const ok =
              decisive !== null &&
              decisive.trim() !== "" &&
              ratingLevelOf(decisive) !== null;
            expect({ label, ok }).toEqual({ label, ok: true });
          }
        }
      }
      expect(unreadable.some((r) => r === null || r.trim() === "")).toBe(true);
    });

    it("everyCapAirsSomethingSoTheChecksAboveAreNotVacuous", () => {
      for (const cap of caps) {
        const aired = airs(
          custom(cap.number, cap.ceilings[cap.ceilings.length - 1] as string),
          ceilingOf,
        );
        expect({ cap: cap.label, any: aired.length > 0 }).toEqual({
          cap: cap.label,
          any: true,
        });
      }
      // A higher cap airs at least what a lower one does.
      const kids = new Set(
        airs(custom(40, "PG"), ceilingOf).map((i) => i.item.id),
      );
      const teens = new Set(
        airs(custom(80, "TV-14"), ceilingOf).map((i) => i.item.id),
      );
      if (_name === "reference") {
        expect([...kids].every((id) => teens.has(id))).toBe(true);
      }
    });

    it("aThinPoolStaysThinAndNeverTakesAnAboveCapTitle", () => {
      const ratings = ["R", "TV-MA", "NC-17", null, "Approved"];
      const above = Array.from({ length: 20 }, (_, i) =>
        movie(idOf(0x900 + i), {
          rating: ratings[i % ratings.length] as string | null,
        }),
      );
      const thin = snapshot({ items: above });
      for (const cap of caps) {
        for (const ceiling of cap.ceilings) {
          const aired = airs(custom(cap.number, ceiling), ceilingOf, thin);
          expect({ cap: cap.label, ceiling, aired }).toEqual({
            cap: cap.label,
            ceiling,
            aired: [],
          });
        }
      }
    });

    // ADR-0017: the cap lives on the channel, not on the TV, so the same lineup gives the same pool wherever it is read.
    it("theSameChannelAirsTheSameTitlesEveryTimeItIsRead", () => {
      for (const cap of caps) {
        const ceiling = cap.ceilings[cap.ceilings.length - 1] as string;
        const a = airs(custom(cap.number, ceiling), ceilingOf).map(
          (i) => i.item.id,
        );
        const b = airs(custom(cap.number, ceiling), ceilingOf).map(
          (i) => i.item.id,
        );
        expect({ cap: cap.label, a }).toEqual({ cap: cap.label, a: b });
      }
    });
  },
);

// The cap is the number band, so a ceiling above a band's cap puts the channel in a higher band: the band a viewer's own channel
// is numbered in never holds a ceiling above its cap, and that is what keeps Family Mode (which reads the number alone) and the
// content cap in step.
describe("the floor of a ceiling", () => {
  it("aCeilingAboveABandsCapNeedsAHigherBand", () => {
    const pairs = [
      ["PG", "family"],
      ["PG-13", "teen"],
      ["TV-14", "teen"],
      ["R", "general"],
    ] as const;
    for (const [ceiling, band] of pairs) {
      const floor = ChannelFloors.of(custom(700, ceiling), StarterCatalog);
      expect({ ceiling, ok: floor >= BAND_NUMBERS[band].first }).toEqual({
        ceiling,
        ok: true,
      });
    }
    expect(ChannelFloors.of(custom(700, "TV-14"), StarterCatalog)).not.toBe(
      ChannelFloors.of(custom(700, "PG"), StarterCatalog),
    );
    expect(
      ChannelFloors.of(custom(700, null), StarterCatalog),
    ).toBeGreaterThanOrEqual(BAND_NUMBERS.general.first);
  });
});
