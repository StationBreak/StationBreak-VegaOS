// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../../model/types";
import { RATING_TIERS } from "../../rules/vocabulary";
import {
  NEVER_IN_KIDS_ALL,
  NEVER_IN_KIDS_SEED,
  stripped,
} from "../../testing/neverInKids";
import {
  BUMP_LISTED_IDS,
  GENRE_SETS,
  STUDIO_SETS,
  TAG_SETS,
  buildRatingSafetyLibrary,
} from "../../testing/ratingSafetyLibrary";
import {
  LIB,
  Src,
  idOf,
  movie,
  rules,
  snapshot,
} from "../../testing/snapshots";
import { decisiveLevel } from "../episodeRating";
import { dropsFromGrownUp } from "../grownUpHold";
import { evaluatePool } from "../poolEvaluator";
import { isExplicit, ratingLevelOf } from "../ratingMap";
import {
  POOL_CUSTOM,
  POOL_GROWN_UP,
  POOL_KIDS_ONLY,
  type PoolPolicy,
} from "../poolPolicy";
import {
  EXPLICIT_TAGS,
  FAMILY_VETO_GENRES,
  FAMILY_VETO_TAGS,
  GORE_TAGS,
  RATING_TIER_ORDER,
  admits,
  ratingTierOf,
  type RatingTier,
} from "../ratingTier";

// Ported from RatingSafetyLeakTest.kt: the rating-safety leak check of #576 and #992, on the never-in-kids fixtures and
// the synthetic library. A leak toward kids is always a failure.

const library = buildRatingSafetyLibrary();
const all = rules([Src.library(LIB)]);
const LADDER_NAMES = RATING_TIERS.flat();
const ORDER: readonly RatingTier[] = RATING_TIER_ORDER;
const rank = (t: RatingTier): number => ORDER.indexOf(t);

function seriesOf(entry: RuleItem): RuleSeries | null {
  return entry.item.seriesId === null
    ? null
    : (library.series.get(entry.item.seriesId) ?? null);
}

function tierOf(entry: RuleItem): RatingTier {
  return ratingTierOf(entry, seriesOf(entry));
}

function names(
  entry: RuleItem,
  pick: (e: RuleItem) => readonly string[],
  pickSeries: (s: RuleSeries) => readonly string[],
): string[] {
  const show = seriesOf(entry);
  return [...pick(entry), ...(show === null ? [] : pickSeries(show))].map((n) =>
    n.toLowerCase(),
  );
}

function pool(ceiling: string | null, policy: PoolPolicy, snap = library) {
  return evaluatePool({ ...all, maxRating: ceiling }, snap, policy);
}

describe("RatingSafetyLeak", () => {
  it("noNeverInKidsFixtureNorItsStrippedCopyReachesKidsOrFamily", () => {
    for (const fixture of NEVER_IN_KIDS_ALL) {
      const tier = ratingTierOf(fixture.entry, fixture.series);
      expect({
        title: fixture.title,
        ok: rank(tier) >= rank("teen"),
      }).toEqual({
        title: fixture.title,
        ok: true,
      });
      expect(admits(fixture.entry, fixture.series)).toBe(false);
    }
    // The stripped copies share the seed's IDs, so each set is its own snapshot.
    for (const set of [NEVER_IN_KIDS_SEED, NEVER_IN_KIDS_SEED.map(stripped)]) {
      const snap = snapshot({
        items: set.map((f) => f.entry),
        series: set.flatMap((f) => (f.series === null ? [] : [f.series])),
      });
      for (const ceiling of [null, ...LADDER_NAMES]) {
        expect({
          ceiling,
          kids: pool(ceiling, POOL_KIDS_ONLY, snap).items,
        }).toEqual({ ceiling, kids: [] });
      }
    }
  });

  // kid-hold-8 (#1078): the X-rated film and the hentai-tagged one go on up to Explicit; their stripped copies stay Adult (a
  // title with no metadata is never Explicit).
  it("theSeedListLandsAdultOrExplicitAndSleepersIsNeverKids", () => {
    const explicit = NEVER_IN_KIDS_SEED.filter(
      (f) => f.entry.officialRating === "X" || f.entry.tags.includes("hentai"),
    );
    expect(explicit).toHaveLength(2);
    for (const fixture of NEVER_IN_KIDS_SEED) {
      expect({
        title: fixture.title,
        tier: ratingTierOf(fixture.entry, fixture.series),
      }).toEqual({
        title: fixture.title,
        tier: explicit.includes(fixture) ? "explicit" : "adult",
      });
      const bare = stripped(fixture);
      expect({
        title: bare.title,
        tier: ratingTierOf(bare.entry, bare.series),
      }).toEqual({ title: bare.title, tier: "adult" });
    }
    const sleepers = NEVER_IN_KIDS_SEED.find((f) => f.title === "Sleepers");
    if (sleepers === undefined) throw new Error("no Sleepers fixture");
    // The fixture carries the TMDb kids keyword.
    expect(sleepers.entry.tags).toContain("kids");
    expect(ratingTierOf(sleepers.entry, null)).not.toBe("kids");
    // Without its rating the keyword still does not admit it.
    expect(
      ratingTierOf({ ...sleepers.entry, officialRating: null }, null),
    ).not.toBe("kids");
  });

  it("noExplicitOrGoreTaggedTitleReachesKidsOrFamily", () => {
    const flagged = new Set([...EXPLICIT_TAGS, ...GORE_TAGS]);
    let checked = 0;
    for (const entry of library.items) {
      const tags = names(
        entry,
        (e) => e.tags,
        (s) => s.tags,
      );
      if (!tags.some((t) => flagged.has(t))) continue;
      checked++;
      expect(rank(tierOf(entry))).toBeGreaterThanOrEqual(rank("teen"));
    }
    expect(checked).toBeGreaterThan(1_000);
  });

  it("anUnratedOrUnknownTitleIsAdultAndOnNoKidChannelUnderAnyCeiling", () => {
    const unrated = library.items.filter(
      (it) => decisiveLevel(it, seriesOf(it)) === null,
    );
    expect(unrated.length).toBeGreaterThan(5_000);
    for (const entry of unrated) {
      expect(rank(tierOf(entry))).toBeGreaterThanOrEqual(rank("adult"));
    }
    const ids = new Set(unrated.map((it) => it.item.id));
    for (const ceiling of [null, ...LADDER_NAMES]) {
      const kids = pool(ceiling, POOL_KIDS_ONLY);
      expect({
        ceiling,
        leaked: kids.items.some((it) => ids.has(it.id)),
      }).toEqual({ ceiling, leaked: false });
    }
  });

  // A G movie with no kids genre, kids tag, kid studio or Animation and Family, and no veto.
  function isPlainG(entry: RuleItem): boolean {
    const genres = entry.genres.map((g) => g.toLowerCase());
    const tags = entry.tags.map((t) => t.toLowerCase());
    const evidence =
      genres.includes("kids") ||
      tags.includes("kids") ||
      tags.includes("children") ||
      entry.studios.includes("Nickelodeon") ||
      (genres.includes("animation") && genres.includes("family"));
    const vetoTags = [...EXPLICIT_TAGS, ...GORE_TAGS, ...FAMILY_VETO_TAGS];
    const vetoed =
      genres.includes("adult") ||
      genres.includes("horror") ||
      tags.some((t) => vetoTags.includes(t));
    return (
      entry.officialRating === "G" &&
      entry.item.seriesId === null &&
      !evidence &&
      !vetoed
    );
  }

  it("anApprovedOrPassedTitleNeverReachesKidsOrFamilyNorPassesACustomCeiling", () => {
    const unrated = new Set(["Approved", "Passed"]);
    const titles = library.items.filter(
      (it) =>
        it.officialRating !== null &&
        unrated.has(it.officialRating) &&
        it.item.seriesId === null,
    );
    expect(titles.length).toBeGreaterThan(100);
    for (const entry of titles) {
      expect(rank(tierOf(entry))).toBeGreaterThanOrEqual(rank("adult"));
    }
    const ids = new Set(titles.map((it) => it.item.id));
    for (const ceiling of LADDER_NAMES) {
      for (const policy of [POOL_KIDS_ONLY, POOL_CUSTOM, POOL_GROWN_UP]) {
        const got = pool(ceiling, policy);
        expect({
          ceiling,
          policy: policy.kind,
          leaked: got.items.some((it) => ids.has(it.id)),
        }).toEqual({ ceiling, policy: policy.kind, leaked: false });
      }
    }
  });

  it("aGRatedTitleWithoutKidEvidenceIsFamily", () => {
    const plain = library.items.filter(isPlainG);
    expect(plain.length).toBeGreaterThanOrEqual(20);
    for (const entry of plain) expect(tierOf(entry)).toBe("family");
  });

  it("everyTitleIsInExactlyOneTierAndTheHoldsAgree", () => {
    const kidsPool = new Set(
      pool(null, POOL_KIDS_ONLY).items.map((it) => it.id),
    );
    const grownUp = new Set(pool(null, POOL_GROWN_UP).items.map((it) => it.id));
    let wrong = 0;
    for (const entry of library.items) {
      const tier = tierOf(entry);
      const kids = tier === "kids";
      const dropped = kids || tier === "explicit";
      const seriesMissing =
        entry.item.seriesId !== null && seriesOf(entry) === null;
      if (
        kids !== kidsPool.has(entry.item.id) ||
        (!dropped && !seriesMissing) !== grownUp.has(entry.item.id) ||
        dropped !== dropsFromGrownUp(entry, seriesOf(entry))
      ) {
        wrong++;
      }
    }
    expect(wrong).toBe(0);
  });

  // Fail upward: an explicit tag sends anything to adult or higher, an Explicit-tier tag to Explicit, a gore tag never moves
  // a title down, and losing the rating makes it adult or higher.
  it("aRejectionOnlyEverMovesATitleUp", () => {
    let wrong = 0;
    for (const entry of library.items) {
      const show = seriesOf(entry);
      const tier = ratingTierOf(entry, show);
      const nudity = ratingTierOf(
        { ...entry, tags: [...entry.tags, "nudity"] },
        show,
      );
      const gore = ratingTierOf(
        { ...entry, tags: [...entry.tags, "gore"] },
        show,
      );
      const porn = ratingTierOf(
        { ...entry, tags: [...entry.tags, "porn"] },
        show,
      );
      const noRating =
        entry.item.seriesId === null
          ? ratingTierOf({ ...entry, officialRating: null }, null)
          : "adult";
      const movedUp = (changed: RatingTier) => rank(changed) >= rank(tier);
      let vetoes = FAMILY_VETO_TAGS.every((tag) =>
        movedUp(ratingTierOf({ ...entry, tags: [...entry.tags, tag] }, show)),
      );
      vetoes =
        vetoes &&
        movedUp(
          ratingTierOf({ ...entry, genres: [...entry.genres, "Horror"] }, show),
        );
      if (show !== null) {
        const listed: RuleSeries = {
          ...show,
          providerIds: new Map(Object.entries(BUMP_LISTED_IDS)),
        };
        vetoes = vetoes && movedUp(ratingTierOf(entry, listed));
      }
      if (
        rank(nudity) < rank("adult") ||
        porn !== "explicit" ||
        rank(gore) < rank(tier) ||
        rank(noRating) < rank("adult") ||
        !vetoes
      ) {
        wrong++;
      }
    }
    expect(wrong).toBe(0);
  });

  // #988 and #1001: no PG-or-below title with a violence-heavy tag or the Horror genre is family.
  it("noFamilyVetoTitleIsFamily", () => {
    let checked = 0;
    for (const entry of library.items) {
      const tags = names(
        entry,
        (e) => e.tags,
        (s) => s.tags,
      );
      const genres = names(
        entry,
        (e) => e.genres,
        (s) => s.genres,
      );
      const vetoed =
        tags.some((t) => FAMILY_VETO_TAGS.includes(t)) ||
        genres.some((g) => FAMILY_VETO_GENRES.includes(g));
      if (!vetoed) continue;
      checked++;
      expect(tierOf(entry)).not.toBe("family");
    }
    expect(checked).toBeGreaterThan(1_000);
  });

  // #989: TV Tokyo never decides a tier: taking the studio away from a title (and its series) changes nothing.
  it("tvTokyoNeverDecidesATier", () => {
    let checked = 0;
    for (const entry of library.items) {
      const show = seriesOf(entry);
      if (
        !entry.studios.includes("TV Tokyo") &&
        !show?.studios.includes("TV Tokyo")
      ) {
        continue;
      }
      checked++;
      const bare = {
        ...entry,
        studios: entry.studios.filter((s) => s !== "TV Tokyo"),
      };
      const bareShow =
        show === null
          ? null
          : { ...show, studios: show.studios.filter((s) => s !== "TV Tokyo") };
      expect(ratingTierOf(bare, bareShow)).toBe(ratingTierOf(entry, show));
    }
    expect(checked).toBeGreaterThan(1_000);
  });

  // #990: a listed series is never kids, and its episodes land exactly where they would land without the list, except
  // kids becomes family (or teen with a family veto).
  it("theBumpListOnlyEverMovesKidsUpToFamily", () => {
    let listed = 0;
    for (const entry of library.items) {
      const show = seriesOf(entry);
      if (show === null || show.providerIds.size === 0) continue;
      listed++;
      const without = ratingTierOf(entry, { ...show, providerIds: new Map() });
      const withList = ratingTierOf(entry, show);
      expect(withList).not.toBe("kids");
      if (without !== "kids") expect(withList).toBe(without);
    }
    expect(listed).toBeGreaterThan(50);
  });

  // A title with an Explicit rating of its own or of its known series is Explicit, never kids, family or teen, even when the
  // series rating alone is lower (an episode is placed on its series' rating).
  it("noTitleWithAnExplicitRatingIsKidsFamilyOrTeen", () => {
    let explicitTitles = 0;
    for (const entry of library.items) {
      const show = seriesOf(entry);
      if (
        isExplicit(entry.officialRating) ||
        (show !== null && isExplicit(show.officialRating))
      ) {
        explicitTitles++;
        expect(tierOf(entry)).toBe("explicit");
      }
    }
    expect(explicitTitles).toBeGreaterThan(1_000);
  });

  // #1006: with the series' rating taken away the episode's own rating decides (`decisiveRating`). It must still be read like
  // any rating, and an episode reaches Kids only on a kid rating of its own.
  it("anEpisodeWhoseSeriesLostItsRatingIsDecidedByItsOwnAndNeverLeaksToKids", () => {
    let checked = 0;
    for (const entry of library.items) {
      if (entry.item.seriesId === null) continue;
      const known = seriesOf(entry);
      if (known === null) continue;
      const show = { ...known, officialRating: null };
      checked++;
      expect(decisiveLevel(entry, show)).toBe(
        ratingLevelOf(entry.officialRating),
      );
      if (ratingTierOf(entry, show) === "kids") {
        expect(
          ratingLevelOf(entry.officialRating) ?? Number.MAX_SAFE_INTEGER,
        ).toBeLessThanOrEqual(1);
      }
    }
    expect(checked).toBeGreaterThan(1_000);
  });

  // #1006: a lowercase, en-dash or trailing-space spelling of a kid rating tiers exactly as the plain spelling does (kid-hold-14:
  // the animated-family signal tidies a dash variant as the rating map does, so `TV\u2013Y` on an Animation and Family title is
  // Kids, as `TV-Y` is). Em dash and minus sign are dash variants too.
  it("aKidRatingInLowercaseDashVariantOrTrailingSpaceTiersExactlyAsItsPlainSpelling", () => {
    const spellings: ReadonlyArray<readonly [string, string]> = [
      ["tv-y7", "TV-Y7"],
      ["TV\u2013Y", "TV-Y"],
      ["TV\u2013Y7", "TV-Y7"],
      ["TV\u2013G", "TV-G"],
      ["TV\u2014Y", "TV-Y"],
      ["TV\u2212Y", "TV-Y"],
      ["G ", "G"],
    ];
    const tier = (
      rating: string,
      genres: readonly string[],
      tags: readonly string[],
      studios: readonly string[],
    ): RatingTier =>
      ratingTierOf(movie(idOf(1), { rating, genres, tags, studios }), null);
    for (const [odd, plain] of spellings) {
      for (const tags of TAG_SETS) {
        for (const genres of GENRE_SETS) {
          for (const studios of STUDIO_SETS) {
            expect(tier(odd, genres, tags, studios)).toBe(
              tier(plain, genres, tags, studios),
            );
          }
        }
      }
    }
  });

  // The tier counts of this synthetic library, pinned so a change to the rules shows up here. Not a target: a deliberate rule
  // change updates them, with the reason in the commit. The library grew with kid-hold-7 (more tag, genre and studio sets, and
  // a listed series every 50th): under kid-hold-6 it had 3090 kids, 3913 family, 5603 teen and 45122 adult. kid-hold-7 moves
  // 2010 titles: 1987 family to teen (violence tags or Horror), 13 kids to family and 10 kids to teen (the bump list, the
  // latter also Horror). kid-hold-8 (#1078) moves 17712 titles, every one up to Explicit and none anywhere else: 16272 adult
  // (XXX, TV-X, NC-17, the hentai tag, the Adult genre), and 270 kids, 258 family and 912 teen (episodes whose own rating is
  // Explicit, which fails up past the series' rating). kid-hold-10 (#987) moves 1378 titles: the bare ages 6 and 6+ cap at
  // Family, so their 697 kids go 328 to family and 369 to teen (a family veto, which the kids tier ignored), and DE-12 is the
  // XML's DVB 12: 681 adult to teen. kid-hold-13 (#987) moves 1632 titles, every one down from adult: the BBFC `U` (bare,
  // Family at most) 265 to family and `12A` 1367 to teen. `FSK 16`, `MA15+` and `gb/15` read 16 and stay adult; no rating of
  // 15 or older moves. These are Fire's counts (its `RatingSafetyLeakTest`): 57728 titles in all.
  it("theSyntheticLibraryTierCounts", () => {
    const counts: Record<RatingTier, number> = {
      kids: 0,
      family: 0,
      teen: 0,
      adult: 0,
      explicit: 0,
    };
    for (const entry of library.items) counts[tierOf(entry)]++;
    expect(counts).toEqual({
      kids: 2100,
      family: 2274,
      teen: 9105,
      adult: 26537,
      explicit: 17712,
    });
  });
});
