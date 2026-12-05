// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from KidHold6VectorCheck.kt: holds the tiers, KidHold and GrownUpHold to every case of `kid-hold-6.json`, `kid-hold-7.json`
// (same shape, only 'tier' rows), the deltas `kid-hold-8.json` to `kid-hold-15.json` (the last adds 'tierLimit' and 'noMetadata')
// and `grown-up-hold-9.json`, so the shared hand-written vectors and this port cannot drift. The 'ratingMap' and
// 'explicitRating' rows are held to the rating map in ratingMapVectors.test.ts. A later version supersedes some rows of an
// earlier file; the files are never edited, so those rows are held to their new answer, as Fire holds them. The frozen files
// before `kid-hold-8` are read as `kid-hold-8` reads them: the Explicit tier was part of their adult tier. Invented names
// only.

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
import { dropsFromGrownUp, hasNoMetadata, tierLimit } from "../grownUpHold";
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
  readonly dropped?: boolean | string;
  readonly policy?: string;
  readonly seriesRating?: string | null;
}

// kid-hold-7.json has the same shape and only 'tier' rows, so every section is optional.
interface KidHold6VectorFile {
  readonly tier?: readonly VectorRow[];
  readonly tierLimit?: readonly VectorRow[];
  readonly noMetadata?: readonly VectorRow[];
  readonly passesKidCeiling?: readonly VectorRow[];
  readonly customCeiling?: readonly VectorRow[];
}

// kid-hold-10: a bare age is Family at least (#1006), and `DE-12` is the XML's DVB 12. By tier row name.
// kid-hold-13: a bare `U` is Family at most, with a system (`GB-U`) it keeps its level; KR 19 and JP 19 and 20 are Adult again.
const TIER_SUPERSEDED: Readonly<Record<string, string>> = {
  "bare 6 with a kids genre": "family",
  "KR-19 movie is explicit": "adult",
  "JP-20 movie is explicit": "adult",
  "GB-U with a kids genre": "kids",
  "U (UK) stays unknown until a licensed table lands": "family",
};
const CEILING_SUPERSEDED_AT_10: Readonly<Record<string, boolean>> = {
  "bare 6 under TV-Y7": false,
};
// The 'customCeiling' rows of `kid-hold-11.json` whose rating `kid-hold-13` reads (12A, FSK 16): they pass now.
const CEILING_SUPERSEDED_AT_13: ReadonlySet<string> = new Set([
  "unknown FSK 16 movie, R ceiling, grown-up",
  "unknown 12A movie, TV-14 ceiling, custom",
  "DE-12/FSK 16 list movie, R ceiling, grown-up (an unknown part is unknown)",
]);
// `grown-up-hold-16`: an Approved episode of a rated series is judged on the series rating, so it passes.
const CEILING_SUPERSEDED_AT_16: ReadonlySet<string> = new Set([
  "Approved episode of a G series, PG-13 ceiling, custom",
]);

const showId = idOf(0x600);

function flag(value: boolean | string | undefined): boolean {
  return typeof value === "boolean" ? value : String(value) === "true";
}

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
  const genres = row.genres ?? [];
  const tags = row.tags ?? [];
  const isEpisode = row.shape === "episode";
  const item = isEpisode
    ? episode(idOf(2), showId, { rating, genres, tags })
    : movie(idOf(2), { rating, genres, tags });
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

// `explicitIsAdult` is for the frozen files before `kid-hold-8`, which have no Explicit tier: it was part of their adult tier.
// `rows` is the file's number of rows in the sections run here (the 'ratingMap' and 'explicitRating' rows count in
// ratingMapVectors.test.ts), so a truncated vector fails.
function check(fileName: string, rows: number, explicitIsAdult = false): void {
  const file = loadVectorFile<KidHold6VectorFile>(fileName);
  const tiers = file.tier ?? [];
  const limits = file.tierLimit ?? [];
  const bare = file.noMetadata ?? [];
  const ceilings = file.passesKidCeiling ?? [];
  const custom = file.customCeiling ?? [];

  describe(`${fileName} vector`, () => {
    // `it.each` refuses an empty table, and the delta files have only some of the sections.
    if (tiers.length > 0) {
      it.each(tiers)("tier: $name", (row) => {
        const [entry, show] = entryOf(row);
        const tier = ratingTierOf(entry, show);
        const read = explicitIsAdult && tier === "explicit" ? "adult" : tier;
        expect(read).toBe(TIER_SUPERSEDED[row.name] ?? row.tier);
        expect(admits(entry, show)).toBe(tier === "kids");
        expect(dropsFromGrownUp(entry, show)).toBe(
          tier === "kids" || tier === "explicit",
        );
      });
    }

    if (limits.length > 0) {
      it.each(limits)("tierLimit: $ceiling", (row) => {
        expect(tierLimit(row.ceiling ?? null)).toBe(row.tier);
      });
    }

    if (bare.length > 0) {
      it.each(bare)("noMetadata: $name", (row) => {
        const [entry, show] = entryOf(row);
        expect(hasNoMetadata(entry, show)).toBe(flag(row.dropped));
      });
    }

    if (ceilings.length > 0) {
      it.each(ceilings)("passesKidCeiling: $name", (row) => {
        const film = movie(idOf(1), {
          rating: row.rating ?? null,
          genres: ["Kids"],
        });
        expect(passesKidCeiling(film, null, row.ceiling ?? null)).toBe(
          CEILING_SUPERSEDED_AT_10[row.name] ?? flag(row.passes),
        );
      });
    }

    if (custom.length > 0) {
      it.each(custom)("customCeiling: $name", (row) => {
        const expected =
          CEILING_SUPERSEDED_AT_13.has(row.name) ||
          CEILING_SUPERSEDED_AT_16.has(row.name) ||
          flag(row.passes);
        expect(customCeilingPasses(row)).toBe(expected);
      });
    }

    it("theVectorHasRows", () => {
      expect(
        tiers.length +
          limits.length +
          bare.length +
          ceilings.length +
          custom.length,
      ).toBe(rows);
    });
  });
}

check("kid-hold-6.json", 75, true);
// kid-hold-7.json is a delta of 'tier' rows on kid-hold-6.json (ADR-0029); kid-hold-7 passes both.
check("kid-hold-7.json", 36, true);
check("kid-hold-8.json", 64);
check("kid-hold-9.json", 19);
check("kid-hold-10.json", 22);
check("kid-hold-11.json", 43);
check("kid-hold-13.json", 82);
check("kid-hold-14.json", 19);
check("kid-hold-15.json", 5);
check("grown-up-hold-9.json", 23);
