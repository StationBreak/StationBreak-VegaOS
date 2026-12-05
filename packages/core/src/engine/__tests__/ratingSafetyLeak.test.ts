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
  buildRatingSafetyLibrary,
} from "../../testing/ratingSafetyLibrary";
import { LIB, Src, rules, snapshot } from "../../testing/snapshots";
import { decisiveLevel } from "../episodeRating";
import { dropsFromGrownUp } from "../grownUpHold";
import { evaluatePool } from "../poolEvaluator";
import { isExplicit } from "../ratingMap";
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
  admits,
  ratingTierOf,
  type RatingTier,
} from "../ratingTier";

// Ported from RatingSafetyLeakTest.kt: the rating-safety leak check of #576 and #992, on the never-in-kids fixtures and
// the synthetic library. A leak toward kids is always a failure.

const library = buildRatingSafetyLibrary();
const all = rules([Src.library(LIB)]);
const LADDER_NAMES = RATING_TIERS.flat();
const ORDER: readonly RatingTier[] = ["kids", "family", "teen", "adult"];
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
        ok: tier === "teen" || tier === "adult",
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

  it("theSeedListLandsAdultAndSleepersIsNeverKids", () => {
    for (const fixture of NEVER_IN_KIDS_SEED) {
      expect({
        title: fixture.title,
        tier: ratingTierOf(fixture.entry, fixture.series),
      }).toEqual({ title: fixture.title, tier: "adult" });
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
      const tier = tierOf(entry);
      expect(tier === "teen" || tier === "adult").toBe(true);
    }
    expect(checked).toBeGreaterThan(1_000);
  });

  it("anUnratedOrUnknownTitleIsAdultAndOnNoKidChannelUnderAnyCeiling", () => {
    const unrated = library.items.filter(
      (it) => decisiveLevel(it, seriesOf(it)) === null,
    );
    expect(unrated.length).toBeGreaterThan(5_000);
    for (const entry of unrated) expect(tierOf(entry)).toBe("adult");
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
    for (const entry of titles) expect(tierOf(entry)).toBe("adult");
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
      const kids = tierOf(entry) === "kids";
      if (
        kids !== kidsPool.has(entry.item.id) ||
        kids === grownUp.has(entry.item.id) ||
        kids !== dropsFromGrownUp(entry, seriesOf(entry))
      ) {
        wrong++;
      }
    }
    expect(wrong).toBe(0);
  });

  // Fail upward: an explicit tag sends anything to adult, a gore tag never moves a title down, and losing the rating makes
  // it adult.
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
        nudity !== "adult" ||
        rank(gore) < rank(tier) ||
        noRating !== "adult" ||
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

  // Fire's `explicitIsAdult`: a title with an Explicit rating of its own or of its known series is adult, never kids, family
  // or teen, even when the series rating alone is lower (an episode is placed on its series' rating).
  it("noTitleWithAnExplicitRatingIsKidsFamilyOrTeen", () => {
    let explicitTitles = 0;
    for (const entry of library.items) {
      const show = seriesOf(entry);
      if (
        isExplicit(entry.officialRating) ||
        (show !== null && isExplicit(show.officialRating))
      ) {
        explicitTitles++;
        expect(tierOf(entry)).toBe("adult");
      }
    }
    expect(explicitTitles).toBeGreaterThan(1_000);
  });

  // The tier counts of this synthetic library, pinned so a change to the rules shows up here. Not a target: a deliberate
  // rule change updates them, with the reason in the commit. The library grew with kid-hold-7 (more tag, genre and studio
  // sets, and a listed series every 50th): under kid-hold-6 it had 3090 kids, 3913 family, 5603 teen and 45122 adult.
  // kid-hold-7 moves 2010 titles: 1987 family to teen (violence tags or Horror), 13 kids to family and 10 kids to teen (the
  // bump list, the latter also Horror). The ratings data of Fire's kid-hold-10 to
  // kid-hold-15 moves the rest: bare ages 6 and 6+ cap at Family, DE-12 is the XML's DVB 12, the BBFC `U` is family and
  // `12A` teen. The Explicit tier (kid-hold-8) is not ported yet; until the Holds port, `ratingTierOf` sends a title with an
  // Explicit own or series rating to adult (Fire's `explicitIsAdult`). That makes these counts Fire's with its Explicit
  // tier folded into adult: Fire has 2100 kids, 2274 family, 9105 teen, 26537 adult and 17712 Explicit, and 26537 + 17712 =
  // 44249. Without that fail-up the series-rating-only reading put 1710 titles (199 kids, 325 family, 1186 teen) one tier
  // too low: 2299, 2599, 10291 and 42539.
  it("theSyntheticLibraryTierCounts", () => {
    const counts: Record<RatingTier, number> = {
      kids: 0,
      family: 0,
      teen: 0,
      adult: 0,
    };
    for (const entry of library.items) counts[tierOf(entry)]++;
    expect(counts).toEqual({
      kids: 2100,
      family: 2274,
      teen: 9105,
      adult: 44249,
    });
  });
});
