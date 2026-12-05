// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from KidHold6VectorCheck.kt and KidHold6VectorTest.kt: every case of
// `docs/rules-format/vectors/kid-hold-6.json` is held to the rating map, the four tiers, KidHold and GrownUpHold, so the
// shared hand-written vector and this port cannot drift. Invented names only.

import type { RuleItem, RuleSeries } from "../../model/types";
import {
  LIB,
  Src,
  episode,
  idOf,
  movie,
  rules,
  series,
  snapshot,
} from "../../testing/snapshots";
import { loadVectorFile } from "../../testing/vectors";
import { dropsFromGrownUp } from "../grownUpHold";
import { passesKidCeiling } from "../kidHold";
import { evaluatePool } from "../poolEvaluator";
import {
  POOL_CUSTOM,
  POOL_GROWN_UP,
  POOL_OPEN,
  type PoolPolicy,
} from "../poolPolicy";
import { admits, ratingTierOf } from "../ratingTier";

interface SeriesRow {
  readonly rating?: string | null;
  readonly genres?: readonly string[];
  readonly tags?: readonly string[];
  readonly studios?: readonly string[];
  readonly providerIds?: Readonly<Record<string, string>>;
}

interface VectorRow {
  readonly name: string;
  readonly rating?: string | null;
  readonly level?: number | null;
  readonly tier?: string;
  readonly shape?: string;
  readonly genres?: readonly string[];
  readonly tags?: readonly string[];
  readonly studios?: readonly string[];
  readonly series?: SeriesRow;
  readonly ceiling?: string | null;
  readonly passes?: boolean | string;
  readonly policy?: string;
  readonly seriesRating?: string | null;
}

// kid-hold-7.json has the same shape and only 'tier' rows, so every section is optional.
interface KidHold6VectorFile {
  readonly ratingMap?: readonly VectorRow[];
  readonly tier?: readonly VectorRow[];
  readonly passesKidCeiling?: readonly VectorRow[];
  readonly customCeiling?: readonly VectorRow[];
}

// The rows of the earlier files that a later ratings version supersedes (the delta files name them; Fire's
// KidHold6VectorCheck holds them to the new answer). The files themselves are never edited.
// kid-hold-10: a bare age is Family at least (#1006), and `DE-12` is the XML's DVB 12.
const TIER_SUPERSEDED: Readonly<Record<string, string>> = {
  "bare 6 with a kids genre": "family",
  // kid-hold-13: a bare `U` is Family at most, but with a system (`GB-U`) it keeps its level.
  "GB-U with a kids genre": "kids",
  "U (UK) stays unknown until a licensed table lands": "family",
  // kid-hold-13: KR 19 and JP 19 and 20 are Adult again (level 6, never Explicit).
  "KR-19 movie is explicit": "adult",
  "JP-20 movie is explicit": "adult",
};
const CEILING_SUPERSEDED: Readonly<Record<string, boolean>> = {
  "bare 6 under TV-Y7": false,
};

// kid-hold-14 rows that need the animated-family signal to tidy a dash variant in the rating (`TV\u2013Y`), which is the
// Holds port's (`animatedFamilySignal.ts`). Here they read family, one tier up from kids, so nothing leaks.
const DEFERRED_TO_HOLDS: ReadonlySet<string> = new Set([
  "TV\u2013G with Animation and Family is kids",
  "TV\u2013Y7 with Animation and Family is kids",
  "TV\u2013Y with Animation and Family is kids",
]);

const showId = idOf(0x600);
const MIN_ROWS = 100;

function flag(value: boolean | string | undefined): boolean {
  return typeof value === "boolean" ? value : String(value) === "true";
}

// The row's item and, for an episode of a known series, its series.
function entryOf(row: VectorRow): [RuleItem, RuleSeries | null] {
  const o = {
    rating: row.rating ?? null,
    genres: row.genres ?? [],
    tags: row.tags ?? [],
    studios: row.studios ?? [],
  };
  switch (row.shape) {
    case "movie":
      return [movie(idOf(1), o), null];
    case "episodeNoSeriesId":
      return [episode(idOf(2), null, o), null];
    case "episodeSeriesUnknown":
      return [episode(idOf(2), showId, o), null];
    case "episode": {
      const s = row.series ?? {};
      return [
        episode(idOf(2), showId, o),
        series(showId, {
          rating: s.rating ?? null,
          genres: s.genres ?? [],
          tags: s.tags ?? [],
          studios: s.studios ?? [],
          providerIds: s.providerIds ?? {},
        }),
      ];
    }
    default:
      throw new Error(`unknown shape ${String(row.shape)}`);
  }
}

// The row's item alone in a snapshot, through the evaluator under the row's policy and ceiling.
function customCeilingPasses(row: VectorRow): boolean {
  const rating = row.rating ?? null;
  const isEpisode = row.shape === "episode";
  const item = isEpisode
    ? episode(idOf(2), showId, { rating })
    : movie(idOf(2), { rating });
  const shows = isEpisode
    ? [series(showId, { rating: row.seriesRating ?? null })]
    : [];
  const policies: Record<string, PoolPolicy> = {
    custom: POOL_CUSTOM,
    grownUp: POOL_GROWN_UP,
    open: POOL_OPEN,
  };
  const policy = policies[String(row.policy)];
  if (policy === undefined) throw new Error(`unknown policy ${row.policy}`);
  const channel = rules([Src.library(LIB)], { maxRating: row.ceiling ?? null });
  const library = snapshot({ items: [item], series: shows });
  return evaluatePool(channel, library, policy).items.length > 0;
}

// `delta` is true for `kid-hold-8.json` and later: only their tier and passesKidCeiling rows run here, and an Explicit tier
// reads as adult, as Fire's `explicitIsAdult` reads the frozen files (`ratingTierOf` sends such a title to adult until the
// Holds port adds the tier). Their customCeiling, tierLimit and noMetadata rows are the Holds port's (CeilingCheck,
// GrownUpHold).
function check(fileName: string, minRows: number, delta = false): void {
  const file = loadVectorFile<KidHold6VectorFile>(fileName);
  const ratingMap = file.ratingMap ?? [];
  const tiers = (file.tier ?? []).filter((r) => !DEFERRED_TO_HOLDS.has(r.name));
  const ceilings = file.passesKidCeiling ?? [];
  const custom = delta ? [] : (file.customCeiling ?? []);

  describe(`${fileName} vector`, () => {
    // The ratingMap rows are held to the rating map in ratingMapVectors.test.ts, with the later versions that supersede some.
    // `it.each` refuses an empty table, and some delta files have no tier rows.
    if (tiers.length > 0)
      it.each(tiers)("tier: $name", (row) => {
        const [entry, show] = entryOf(row);
        const tier = ratingTierOf(entry, show);
        const expected = TIER_SUPERSEDED[row.name] ?? row.tier;
        expect(tier).toBe(
          delta && expected === "explicit" ? "adult" : expected,
        );
        expect(admits(entry, show)).toBe(tier === "kids");
        // An Explicit row is dropped from grown-up channels by Fire's tier; that is the Holds port's.
        if (!delta || expected !== "explicit") {
          expect(dropsFromGrownUp(entry, show)).toBe(tier === "kids");
        }
      });

    if (ceilings.length > 0) {
      it.each(ceilings)("passesKidCeiling: $name", (row) => {
        const film = movie(idOf(1), {
          rating: row.rating ?? null,
          genres: ["Kids"],
        });
        expect(passesKidCeiling(film, null, row.ceiling ?? null)).toBe(
          CEILING_SUPERSEDED[row.name] ?? flag(row.passes),
        );
      });
    }

    if (custom.length > 0) {
      it.each(custom)("customCeiling: $name", (row) => {
        expect(customCeilingPasses(row)).toBe(flag(row.passes));
      });
    }

    it("theVectorHasRows", () => {
      const rows =
        ratingMap.length + tiers.length + ceilings.length + custom.length;
      // The ratingMap rows count here as rows the vector has, though ratingMapVectors.test.ts checks them.
      expect(rows).toBeGreaterThanOrEqual(minRows);
    });
  });
}

check("kid-hold-6.json", MIN_ROWS);
// kid-hold-7.json is a delta of 'tier' rows on kid-hold-6.json (ADR-0029); kid-hold-7 passes both.
check("kid-hold-7.json", 30);
// The deltas of the ratings versions: their tier and passesKidCeiling rows are the ones the rating map moves.
check("kid-hold-8.json", 20, true);
check("kid-hold-9.json", 10, true);
check("kid-hold-10.json", 30, true);
check("kid-hold-11.json", 10, true);
check("kid-hold-12.json", 10, true);
check("kid-hold-13.json", 60, true);
check("kid-hold-14.json", 10, true);
check("kid-hold-15.json", 5, true);
