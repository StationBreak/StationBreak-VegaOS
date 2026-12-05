// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CanonicalId, RuleItem, RuleSeries } from "../../model/types";
import { episode, idOf, movie, series } from "../../testing/snapshots";
import {
  GENRE_ANIMATION,
  GENRE_FAMILY,
  RATINGS as ANIMATED_FAMILY_RATINGS,
  UNRATED_SPELLINGS,
} from "../animatedFamilySignal";
import { isRatingAbsent } from "../episodeRating";
import { GROWN_UP_HOLD_VERSION_NAME, dropsFromGrownUp } from "../grownUpHold";
import {
  CEILING_CHOICES,
  KIDS_GENRES,
  KID_HOLD_VERSION_NAME,
  KID_STUDIOS,
  isAnimatedFamily,
  isMadeForKids,
  isSeriesMadeForKids,
  kidRank,
  kidsChoiceFor,
  passesKidCeiling,
} from "../kidHold";

// Ported from KidHoldTest.kt. Spec 18, "The kid hold": the made-for-kids gate and the kid rating table. Invented
// names only.

const showId = idOf(0x500);

function film(
  rating: string | null = null,
  o: {
    genres?: readonly string[];
    tags?: readonly string[];
    studios?: readonly string[];
  } = {},
): RuleItem {
  return movie(idOf(1), {
    rating,
    genres: o.genres ?? [],
    tags: o.tags ?? [],
    studios: o.studios ?? [],
  });
}

function episodeOf(
  rating: string | null = null,
  o: {
    seriesId?: CanonicalId | null;
    genres?: readonly string[];
    tags?: readonly string[];
    studios?: readonly string[];
  } = {},
): RuleItem {
  const seriesId = o.seriesId === undefined ? showId : o.seriesId;
  return episode(idOf(2), seriesId, {
    rating,
    genres: o.genres ?? [],
    tags: o.tags ?? [],
    studios: o.studios ?? [],
  });
}

function show(
  rating: string | null = null,
  o: {
    genres?: readonly string[];
    tags?: readonly string[];
    studios?: readonly string[];
  } = {},
): RuleSeries {
  return series(showId, {
    rating,
    genres: o.genres ?? [],
    tags: o.tags ?? [],
    studios: o.studios ?? [],
  });
}

// Code points are built from numbers so the source holds no invisible character.
function chars(...codes: number[]): string {
  return codes.map((code) => String.fromCharCode(code)).join("");
}

const animatedFamily = ["Animation", "Family"];

// The studios `kid-hold-1` already had; the animation studios of `kid-hold-2` come after them.
const CHANNEL_AND_LABEL_STUDIOS = 38;

describe("KidHold", () => {
  // --- kidRank ---

  it("kidRankPutsEachServerSpellingOnItsKidTier", () => {
    for (const r of ["TV-Y", "TV-G", "G"]) expect(kidRank(r)).toBe(0);
    for (const r of ["TV-Y7", "TV-Y7-FV"]) expect(kidRank(r)).toBe(1);
    for (const r of ["PG", " pg ", "TV-PG", "tv-pg", "TV-PG-V"]) {
      expect(kidRank(r)).toBe(2);
    }
    expect(kidRank("PG-13")).toBe(3);
    expect(kidRank("TV-14-DLSV")).toBe(4);
    expect(kidRank("R")).toBe(5);
    for (const r of ["TV-MA", "NC-17"]) expect(kidRank(r)).toBe(6);
    expect(kidRank("TV-X")).toBe(7);
  });

  it("kidRankReadsAnythingElseAsUnrated", () => {
    for (const r of ["Approved", "NR", "Unrated", ""]) {
      expect(kidRank(r)).toBeNull();
    }
    expect(kidRank(null)).toBeNull();
  });

  // kid-hold-13 (#987): the BBFC 12A is read, at level 13.
  it("kidRankReadsTheBbfcTwelveA", () => {
    expect(kidRank("12A")).toBe(3);
  });

  // --- passesKidCeiling ---

  it("aMovieMustHaveAKidTierAtOrBelowTheCeiling", () => {
    expect(passesKidCeiling(film("PG"), null, "PG")).toBe(false);
    expect(passesKidCeiling(film("G"), null, "PG")).toBe(true);
    expect(passesKidCeiling(film("TV-Y7"), null, "PG")).toBe(true);
    expect(passesKidCeiling(film("TV-PG"), null, "PG")).toBe(false);
    expect(passesKidCeiling(film("Approved"), null, "PG")).toBe(false);
    expect(passesKidCeiling(film(null), null, "PG")).toBe(false);
    expect(passesKidCeiling(film(""), null, "PG")).toBe(false);
  });

  it("anEpisodeWithNoOwnRatingTakesItsKnownSeries", () => {
    expect(passesKidCeiling(episodeOf(""), show("TV-Y7"), "PG")).toBe(true);
    expect(passesKidCeiling(episodeOf(null), show("TV-Y7"), "PG")).toBe(true);
    expect(passesKidCeiling(episodeOf(""), show("TV-PG"), "PG")).toBe(false);
  });

  it("aKnownSeriesWithARatingMustPassWhateverTheEpisodeSays", () => {
    expect(passesKidCeiling(episodeOf("TV-Y"), show("TV-PG"), "PG")).toBe(
      false,
    );
    expect(passesKidCeiling(episodeOf("TV-Y"), show("NR"), "PG")).toBe(false);
    expect(passesKidCeiling(episodeOf("TV-Y"), show(""), "PG")).toBe(true);
    expect(passesKidCeiling(episodeOf("TV-Y"), show(null), "PG")).toBe(true);
    expect(passesKidCeiling(episodeOf(""), show(null), "PG")).toBe(false);
  });

  it("anEpisodeWhoseSeriesIsMissingFromTheSnapshotIsHeldOut", () => {
    expect(passesKidCeiling(episodeOf("G"), null, "PG")).toBe(false);
  });

  it("anEpisodeWithNoSeriesIdIsCheckedOnItsOwnRating", () => {
    expect(
      passesKidCeiling(episodeOf("G", { seriesId: null }), null, "PG"),
    ).toBe(true);
    expect(
      passesKidCeiling(episodeOf("TV-PG", { seriesId: null }), null, "PG"),
    ).toBe(false);
    expect(
      passesKidCeiling(episodeOf(null, { seriesId: null }), null, "PG"),
    ).toBe(false);
  });

  it("theCeilingIsCappedAtTvY7", () => {
    for (const cap of ["PG", "TV-PG", "PG-13", null]) {
      expect(passesKidCeiling(film("TV-Y7"), null, cap)).toBe(true);
      expect(passesKidCeiling(film("PG"), null, cap)).toBe(false);
      expect(passesKidCeiling(film("TV-PG"), null, cap)).toBe(false);
    }
    expect(passesKidCeiling(film("G"), null, "G")).toBe(true);
    expect(passesKidCeiling(film("TV-Y7"), null, "G")).toBe(false);
    expect(passesKidCeiling(film("G"), null, "Approved")).toBe(true);
    expect(passesKidCeiling(film("TV-Y7"), null, "Approved")).toBe(false);
  });

  // --- isMadeForKids ---

  it("aKidsGenreOnTheItemMakesItMadeForKids", () => {
    for (const g of [
      "children",
      "Kids",
      "Preschool",
      "Children’s",
      "Pre-school",
    ]) {
      expect(isMadeForKids(film(null, { genres: ["Comedy", g] }), null)).toBe(
        true,
      );
    }
  });

  it("familyIsNotAKidsGenreAndAKidsTagCountsOnlyNextToAKidRating", () => {
    expect(isMadeForKids(film(null, { genres: ["Family"] }), null)).toBe(false);
    expect(isMadeForKids(film(null, { tags: ["kids"] }), null)).toBe(false);
    expect(isMadeForKids(film("R", { tags: ["kids"] }), null)).toBe(false);
    expect(isMadeForKids(film("PG", { tags: ["children"] }), null)).toBe(false);
    expect(isMadeForKids(film("G", { tags: ["Kids"] }), null)).toBe(true);
    expect(isMadeForKids(film("TV-Y7", { tags: ["children"] }), null)).toBe(
      true,
    );
    expect(isMadeForKids(film(), null)).toBe(false);
  });

  it("aKidStudioInAnySpellingCaseMakesItMadeForKids", () => {
    expect(
      isMadeForKids(film(null, { studios: ["Other Co", "NICK JR."] }), null),
    ).toBe(true);
    expect(isMadeForKids(film(null, { studios: ["cbeebies"] }), null)).toBe(
      true,
    );
    expect(
      isMadeForKids(film(null, { studios: ["Invented Pictures"] }), null),
    ).toBe(false);
  });

  it("anEpisodeTakesAKnownSeriesGenreOrStudio", () => {
    expect(isMadeForKids(episodeOf(), show(null, { genres: ["Kids"] }))).toBe(
      true,
    );
    expect(
      isMadeForKids(episodeOf(), show(null, { studios: ["Noggin"] })),
    ).toBe(true);
    expect(isMadeForKids(episodeOf(), show(null, { genres: ["Drama"] }))).toBe(
      false,
    );
  });

  it("anEpisodeWhoseSeriesIsMissingMatchesOnItsOwnNamesOnly", () => {
    expect(isMadeForKids(episodeOf(), null)).toBe(false);
    expect(isMadeForKids(episodeOf(null, { studios: ["Noggin"] }), null)).toBe(
      true,
    );
    expect(isMadeForKids(episodeOf(null, { genres: ["Kids"] }), null)).toBe(
      true,
    );
  });

  // --- kid hold 2: children's ratings and animation studios ---

  it("aChildrensRatingWithOnlyAThemeGenreIsNotMadeForKids", () => {
    expect(isMadeForKids(film("TV-Y", { genres: ["Adventure"] }), null)).toBe(
      false,
    );
    expect(isMadeForKids(film("TV-Y7", { genres: ["Adventure"] }), null)).toBe(
      false,
    );
    expect(isMadeForKids(film("tv-y7-fv"), null)).toBe(false);
  });

  it("aGeneralAudienceRatingAloneIsNotMadeForKids", () => {
    expect(isMadeForKids(film("TV-G"), null)).toBe(false);
    expect(isMadeForKids(film("G"), null)).toBe(false);
    expect(isMadeForKids(film("PG"), null)).toBe(false);
  });

  it("anEpisodeTakesAKidsTagFromItsKnownSeriesNextToAKidRating", () => {
    expect(
      isMadeForKids(episodeOf(""), show("TV-Y7", { tags: ["kids"] })),
    ).toBe(true);
    expect(
      isMadeForKids(episodeOf(""), show("TV-PG", { tags: ["kids"] })),
    ).toBe(false);
    expect(isMadeForKids(episodeOf(""), show("TV-Y7"))).toBe(false);
  });

  it("aMissingSeriesContributesNoRating", () => {
    expect(isMadeForKids(episodeOf(""), null)).toBe(false);
    expect(isMadeForKids(episodeOf("TV-Y"), null)).toBe(false);
  });

  it("anAnimationStudioMakesItMadeForKidsExceptTheOneLeftOff", () => {
    expect(isMadeForKids(film(null, { studios: ["Pixar"] }), null)).toBe(true);
    expect(
      isMadeForKids(film(null, { studios: ["dreamworks animation"] }), null),
    ).toBe(true);
    expect(
      isMadeForKids(film(null, { studios: ["Studio Ghibli"] }), null),
    ).toBe(false);
    expect(isMadeForKids(film(null, { studios: ["Nelvana"] }), null)).toBe(
      false,
    );
    expect(
      isMadeForKids(film(null, { studios: ["DreamWorks Pictures"] }), null),
    ).toBe(false);
  });

  // Names cached before the sync cleaned them may still hold stray characters; the hold reads the cleaned text.
  it("aStudioWithEmbeddedControlOrFormatCharactersStillMatchesItsListedStudio", () => {
    const override = chars(0x202e);
    const zeroWidth = chars(0x200b);
    expect(
      isMadeForKids(
        film(null, { studios: [`Pix${override}ar Animation Studios`] }),
        null,
      ),
    ).toBe(true);
    expect(
      isMadeForKids(film(null, { studios: [`Nick${zeroWidth}elodeon`] }), null),
    ).toBe(true);
    expect(
      isMadeForKids(
        film(null, { studios: [chars(9) + "Pixar" + chars(0x2029)] }),
        null,
      ),
    ).toBe(true);
    expect(
      isMadeForKids(
        episodeOf(),
        show(null, { studios: [`No${override}ggin`] }),
      ),
    ).toBe(true);
  });

  // kid-hold-4 (ADR-0026): the studio fold 2 key has no spaces, so spacing between words no longer matters. Under
  // kid-hold-3 the fused "NetworkStudios" did not match.
  it("spacingBetweenWordsDoesNotMatter", () => {
    expect(
      isMadeForKids(
        film(null, { studios: ["Cartoon" + chars(9) + "Network Studios"] }),
        null,
      ),
    ).toBe(true);
    expect(
      isMadeForKids(
        film(null, { studios: ["Cartoon" + chars(0x200b) + "NetworkStudios"] }),
        null,
      ),
    ).toBe(true);
    expect(
      isMadeForKids(
        film(null, { studios: ["Cartoon" + chars(0xa0, 0x3000) + "Network"] }),
        null,
      ),
    ).toBe(true);
  });

  it("aStudioNameOfOnlyFormatCharactersMatchesNothing", () => {
    expect(
      isMadeForKids(
        film(null, { studios: [chars(0x202e, 0x200b, 0x2066, 0xfeff)] }),
        null,
      ),
    ).toBe(false);
    expect(
      isMadeForKids(
        film(null, { studios: [chars(0x200b), chars(9, 10)] }),
        null,
      ),
    ).toBe(false);
  });

  // --- The animated-family signal (added in kid-hold-3, unchanged by kid-hold-5 except that a known series' rating
  // decides): animated + Family + a rating that is G, TV-G or unrated ---

  it("anAnimatedFamilyGFilmIsMadeForKids", () => {
    expect(isMadeForKids(film("G", { genres: animatedFamily }), null)).toBe(
      true,
    );
    expect(
      isMadeForKids(
        film("TV-G", { genres: ["animation", "FAMILY", "Comedy"] }),
        null,
      ),
    ).toBe(true);
    expect(isMadeForKids(film(" g ", { genres: animatedFamily }), null)).toBe(
      true,
    );
    expect(isAnimatedFamily(film("G", { genres: animatedFamily }), null)).toBe(
      true,
    );
  });

  it("anAnimatedFamilyTvGEpisodeTakesItsSeriesGenres", () => {
    const ep = episodeOf("TV-G");
    expect(isMadeForKids(ep, show(null, { genres: animatedFamily }))).toBe(
      true,
    );
    // One genre on the episode, the other on the series.
    const half = episodeOf("TV-G", { genres: ["Animation"] });
    expect(isMadeForKids(half, show(null, { genres: ["Family"] }))).toBe(true);
    // A missing series contributes nothing.
    expect(isMadeForKids(ep, null)).toBe(false);
    // The effective rating is the series' when the episode has none.
    expect(
      isMadeForKids(episodeOf(null), show("TV-G", { genres: animatedFamily })),
    ).toBe(true);
  });

  it("anAnimatedFamilyEpisodeInAGrownUpRatedSeriesIsNot", () => {
    expect(
      isMadeForKids(
        episodeOf("TV-G"),
        show("TV-14", { genres: animatedFamily }),
      ),
    ).toBe(false);
    expect(
      isMadeForKids(episodeOf(null), show("TV-PG", { genres: animatedFamily })),
    ).toBe(false);
  });

  it("anAnimatedFamilyEpisodeInAKidRatedSeriesIsMadeForKidsWhateverItsOwnRating", () => {
    // The series rating decides (kid-hold-5): a TV-G series makes its TV-14 episode animated family.
    expect(
      isMadeForKids(
        episodeOf("TV-14"),
        show("TV-G", { genres: animatedFamily }),
      ),
    ).toBe(true);
  });

  it("anUnratedAnimatedFamilyFilmIsMadeForKidsButFailsEveryCeiling", () => {
    for (const r of [
      null,
      "",
      "  ",
      "NR",
      "not rated",
      "Approved",
      "Unrated",
      " UNRATED ",
    ]) {
      const f = film(r, { genres: animatedFamily });
      expect(isMadeForKids(f, null)).toBe(true);
      for (const c of [...CEILING_CHOICES, null]) {
        expect(passesKidCeiling(f, null, c)).toBe(false);
      }
    }
  });

  it("anAnimatedFamilyPg13FilmIsNot", () => {
    for (const r of [
      "PG",
      "PG-13",
      "TV-PG",
      "TV-14",
      "R",
      "TV-MA",
      "NC-17",
      "12A",
      "X",
    ]) {
      expect(isMadeForKids(film(r, { genres: animatedFamily }), null)).toBe(
        false,
      );
    }
  });

  it("aLiveActionFamilyGFilmIsNot", () => {
    expect(
      isMadeForKids(film("G", { genres: ["Family", "Comedy"] }), null),
    ).toBe(false);
    expect(
      isMadeForKids(
        film("G", { genres: ["Family"], tags: ["animation"] }),
        null,
      ),
    ).toBe(false);
  });

  it("animatedWithoutFamilyIsNot", () => {
    expect(
      isMadeForKids(film("G", { genres: ["Animation", "Comedy"] }), null),
    ).toBe(false);
    expect(isMadeForKids(film(null, { genres: ["Animation"] }), null)).toBe(
      false,
    );
    expect(isAnimatedFamily(film("G", { genres: ["Animation"] }), null)).toBe(
      false,
    );
  });

  it("seriesLevelMatchesTheSameLists", () => {
    expect(isSeriesMadeForKids(show(null, { genres: ["Kids"] }))).toBe(true);
    expect(isSeriesMadeForKids(show(null, { studios: ["Noggin"] }))).toBe(true);
    expect(isSeriesMadeForKids(show("TV-Y7"))).toBe(false);
    expect(isSeriesMadeForKids(show("TV-Y7", { tags: ["Kids"] }))).toBe(true);
    expect(isSeriesMadeForKids(show("PG", { tags: ["Kids"] }))).toBe(false);
    expect(isSeriesMadeForKids(show("TV-G", { genres: animatedFamily }))).toBe(
      true,
    );
    expect(isSeriesMadeForKids(show(null, { genres: animatedFamily }))).toBe(
      true,
    );
    expect(isSeriesMadeForKids(show("TV-G"))).toBe(false);
    expect(isSeriesMadeForKids(show("TV-14", { genres: animatedFamily }))).toBe(
      false,
    );
    expect(isSeriesMadeForKids(show(null, { genres: ["Family"] }))).toBe(false);
    expect(isSeriesMadeForKids(show(null, { genres: ["Drama"] }))).toBe(false);
  });

  it("theVersionIsKidHoldFifteen", () => {
    expect(KID_HOLD_VERSION_NAME).toBe("kid-hold-15");
  });

  // --- the frozen manifest ---

  // A change to either list is a new version name: the hold's behaviour is versioned by it.
  it("theManifestIsFrozenUnderItsVersionName", () => {
    expect(KID_HOLD_VERSION_NAME).toBe("kid-hold-15");
    expect(KIDS_GENRES).toEqual([
      "Children",
      "Children's",
      "Children’s",
      "Childrens",
      "Kids",
      "Kid",
      "Preschool",
      "Pre-school",
    ]);
  });

  it("theStudioListIsFrozenUnderItsVersionName", () => {
    expect(KID_STUDIOS.slice(0, CHANNEL_AND_LABEL_STUDIOS)).toEqual([
      "Nickelodeon",
      "Nickelodeon Animation Studio",
      "Nickelodeon Productions",
      "Nickelodeon Movies",
      "Nick Jr.",
      "Nick Jr",
      "Nick Jr. Productions",
      "Nicktoons",
      "Noggin",
      "Disney Junior",
      "Disney Jr.",
      "Playhouse Disney",
      "Disney Channel",
      "Disney XD",
      "Toon Disney",
      "Cartoon Network",
      "Cartoon Network Studios",
      "Cartoonito",
      "Boomerang",
      "PBS Kids",
      "PBS KIDS",
      "Sesame Workshop",
      "Children's Television Workshop",
      "CBeebies",
      "CBBC",
      "BBC Children's",
      "Treehouse TV",
      "TVOKids",
      "ABC Kids",
      "Universal Kids",
      "Sprout",
      "BabyTV",
      "Baby TV",
      "Discovery Kids",
      "Qubo",
      "Kids' WB",
      "4Kids Entertainment",
      "HiT Entertainment",
    ]);
  });

  it("theAnimationStudiosFollowTheChannelAndLabelStudios", () => {
    expect(KID_STUDIOS.slice(CHANNEL_AND_LABEL_STUDIOS)).toEqual([
      "Walt Disney Animation Studios",
      "Walt Disney Feature Animation",
      "Disney Television Animation",
      "Pixar",
      "Pixar Animation Studios",
      "DreamWorks Animation",
      "Illumination",
      "Illumination Entertainment",
      "Blue Sky Studios",
      "Sony Pictures Animation",
      "Aardman",
      "Aardman Animations",
      "Laika",
      "Hanna-Barbera",
      "Hanna-Barbera Productions",
      "Jim Henson Company",
      "The Jim Henson Company",
      "Rankin/Bass",
      "Rankin/Bass Productions",
      "WildBrain",
      "DHX Media",
    ]);
  });

  // --- kid-hold-6: a children's rating alone is no longer evidence (ADR-0028) ---

  it("aChildrensRatingAloneIsNotMadeForKids", () => {
    const ratings = [
      "TV-Y",
      "TV-Y7",
      "TV-Y7-FV",
      "TV-G",
      "G",
      "PG",
      "TV-PG",
      "R",
      "NR",
      "Approved",
      "",
      null,
    ];
    for (const rating of ratings) {
      expect({ rating, kids: isMadeForKids(film(rating), null) }).toEqual({
        rating,
        kids: false,
      });
    }
    expect(isMadeForKids(episodeOf("TV-PG"), show("TV-Y7"))).toBe(false);
  });

  // The signal's lists are frozen under both hold versions: a change is a new version name of each.
  it("theAnimatedFamilyListsAreFrozenUnderBothHoldVersions", () => {
    expect(KID_HOLD_VERSION_NAME).toBe("kid-hold-15");
    expect(GROWN_UP_HOLD_VERSION_NAME).toBe("grown-up-hold-16");
    expect(GENRE_ANIMATION).toBe("animation");
    expect(GENRE_FAMILY).toBe("family");
    expect(ANIMATED_FAMILY_RATINGS).toEqual(
      new Set(["G", "TV-G", "TV-Y", "TV-Y7", "TV-Y7-FV", "Approved"]),
    );
    expect(UNRATED_SPELLINGS).toEqual(new Set(["NR", "NOT RATED", "UNRATED"]));
  });

  // The grown-up hold follows kid-hold's predicate, so the two version names move together: a pinned pair.
  it("theHoldVersionNamesMoveTogether", () => {
    expect(
      new Map([[KID_HOLD_VERSION_NAME, GROWN_UP_HOLD_VERSION_NAME]]),
    ).toEqual(new Map([["kid-hold-15", "grown-up-hold-16"]]));
  });

  // The gate's behaviour is pinned under both version names: a change to any vector is a new version of each hold.
  it("theGrownUpGateIsPinnedUnderBothHoldVersions", () => {
    expect(KID_HOLD_VERSION_NAME).toBe("kid-hold-15");
    expect(GROWN_UP_HOLD_VERSION_NAME).toBe("grown-up-hold-16");
    const animated = ["Animation", "Family"];
    const drops = new Map<string, [RuleItem, boolean]>([
      ["G animated family", [film("G", { genres: animated }), true]],
      ["TV-Y alone", [film("TV-Y"), false]],
      ["TV-Y kids genre", [film("TV-Y", { genres: ["Kids"] }), true]],
      ["G kid studio", [film("G", { studios: ["Pixar"] }), true]],
      [
        "G kid studio, nudity tag",
        [film("G", { tags: ["nudity"], studios: ["Pixar"] }), false],
      ],
      ["PG kids genre", [film("PG", { genres: ["Kids"] }), false]],
      ["PG kid studio", [film("PG", { studios: ["Pixar"] }), false]],
      ["unrated animated family", [film(null, { genres: animated }), false]],
      ["NR animated family", [film("NR", { genres: animated }), false]],
      ["TV-PG kid studio", [film("TV-PG", { studios: ["Pixar"] }), false]],
      ["R kids genre", [film("R", { genres: ["Kids"] }), false]],
      ["live-action family PG", [film("PG", { genres: ["Family"] }), false]],
      ["R drama", [film("R"), false]],
    ]);
    for (const [name, [entry, expected]] of drops) {
      expect([name, dropsFromGrownUp(entry, null)]).toEqual([name, expected]);
    }
    // An episode: the series is read; a missing series fails the kid ceiling, so it is kept.
    const kidsShow = show("TV-Y7", { genres: ["Kids"] });
    expect(dropsFromGrownUp(episodeOf("TV-Y7"), kidsShow)).toBe(true);
    expect(
      dropsFromGrownUp(episodeOf("TV-Y7", { genres: ["Kids"] }), null),
    ).toBe(false);
    // kid-hold-5: the series rating decides, so an off-rated episode of a TV-Y7 series drops too.
    expect(dropsFromGrownUp(episodeOf("TV-PG"), kidsShow)).toBe(true);
  });

  it("theUnratedSpellingsTrimAllWhitespace", () => {
    const genres = ["Animation", "Family"];
    for (const rating of ["\tUNRATED", " not rated\n", "\u000Bnr "]) {
      expect(isAnimatedFamily(film(rating, { genres }), null)).toBe(true);
    }
  });

  // --- kidsChoiceFor ---

  it("aKidsChoiceNeverLetsThroughWhatTheStoredCeilingHeldBack", () => {
    const stored = [
      "TV-Y",
      "TV-G",
      "G",
      "TV-Y7",
      "TV-Y7-FV",
      "PG",
      "TV-PG",
      "PG-13",
      "TV-14",
      "R",
      "TV-MA",
      "NC-17",
      "TV-X",
      "Approved",
      "NR",
      "Bogus",
      "",
      null,
    ];
    const probes = [
      "TV-Y",
      "G",
      "TV-Y7",
      "PG",
      "TV-PG",
      "PG-13",
      "R",
      "Approved",
      "NR",
    ];
    for (const s of stored) {
      const choice = kidsChoiceFor(s);
      expect(CEILING_CHOICES).toContain(choice);
      for (const p of probes) {
        if (passesKidCeiling(film(p), null, choice)) {
          expect([p, s, passesKidCeiling(film(p), null, s)]).toEqual([
            p,
            s,
            true,
          ]);
        }
      }
    }
    expect(kidsChoiceFor("TV-G")).toBe("G");
    expect(kidsChoiceFor("TV-Y7-FV")).toBe("TV-Y7");
    expect(kidsChoiceFor("TV-PG")).toBe("PG");
    expect(kidsChoiceFor("R")).toBe("PG");
    expect(kidsChoiceFor(null)).toBe("PG");
    expect(kidsChoiceFor("Bogus")).toBe("G");
  });

  // --- ceilingChoices ---

  it("everyCeilingChoiceLetsThroughExactlyTheRatingsUpToIt", () => {
    const ratings = [
      "TV-Y",
      "TV-G",
      "G",
      "TV-Y7",
      "TV-Y7-FV",
      "PG",
      "TV-PG",
      "PG-13",
      "R",
      "TV-MA",
    ];
    expect(CEILING_CHOICES.map((choice) => kidRank(choice))).toEqual([0, 1, 2]);
    for (const choice of CEILING_CHOICES) {
      // kid-hold-6: nothing above level 7 airs on a kid channel, so PG airs what TV-Y7 airs.
      const tier = Math.min(kidRank(choice) as number, 1);
      for (const r of ratings) {
        const expected = (kidRank(r) as number) <= tier;
        expect([r, choice, passesKidCeiling(film(r), null, choice)]).toEqual([
          r,
          choice,
          expected,
        ]);
      }
    }
  });

  it("aKnownRatedSeriesDecidesForItsEpisodes", () => {
    expect(passesKidCeiling(episodeOf("TV-PG"), show("TV-Y"), "PG")).toBe(true);
    expect(passesKidCeiling(episodeOf("NR"), show("TV-Y"), "PG")).toBe(true);
    expect(passesKidCeiling(episodeOf("TV-14"), show("TV-Y7"), "TV-Y7")).toBe(
      true,
    );
    expect(passesKidCeiling(episodeOf("TV-Y"), show("TV-PG"), "PG")).toBe(
      false,
    );
    expect(passesKidCeiling(episodeOf("TV-Y"), show("NR"), "PG")).toBe(false);
    expect(passesKidCeiling(episodeOf("TV-Y"), show("Not Rated"), "PG")).toBe(
      false,
    );
    expect(passesKidCeiling(episodeOf("G"), show("TV-Y7"), "G")).toBe(false);
  });

  it("aKnownSeriesWithNoRatingFallsBackToTheEpisode", () => {
    expect(passesKidCeiling(episodeOf("TV-PG"), show(""), "PG")).toBe(false);
    expect(passesKidCeiling(episodeOf("TV-PG"), show(null), "PG")).toBe(false);
    expect(passesKidCeiling(episodeOf("TV-PG"), show("  "), "PG")).toBe(false);
    expect(passesKidCeiling(episodeOf("TV-Y"), show(null), "PG")).toBe(true);
  });

  it("theGrownUpHoldDropsOffRatedEpisodesOfAKidsSeries", () => {
    const kids = show("TV-Y", { genres: ["Children"] });
    expect(dropsFromGrownUp(episodeOf("TV-PG"), kids)).toBe(true);
    expect(dropsFromGrownUp(episodeOf("Unrated"), kids)).toBe(true);
    expect(
      dropsFromGrownUp(
        episodeOf("TV-PG"),
        show(null, { genres: ["Children"] }),
      ),
    ).toBe(false);
  });

  it("theAnimatedFamilySignalTakesTheSeriesRatingWhenPresent", () => {
    expect(
      isAnimatedFamily(
        episodeOf("PG", { genres: animatedFamily }),
        show("TV-Y"),
      ),
    ).toBe(true);
    expect(
      isAnimatedFamily(
        episodeOf("TV-Y", { genres: animatedFamily }),
        show("PG"),
      ),
    ).toBe(false);
    expect(
      isAnimatedFamily(episodeOf("PG", { genres: animatedFamily }), show(" ")),
    ).toBe(false);
  });

  it("aSeriesRatingIsAbsentOnlyWhenNullOrEmptyAfterTrimmingSpaces", () => {
    for (const absent of [null, "", " ", "   "]) {
      expect(isRatingAbsent(absent)).toBe(true);
    }
    for (const present of ["\t", "\u00A0", "\u3000", " \t ", "TV-Y"]) {
      expect(isRatingAbsent(present)).toBe(false);
    }
  });

  it("aSeriesRatingOfOtherWhitespaceIsPresentSoItFailsTheKidCeiling", () => {
    for (const odd of ["\t", "\u00A0", "\u3000"]) {
      expect(passesKidCeiling(episodeOf("TV-Y"), show(odd), "PG")).toBe(false);
      expect(passesKidCeiling(episodeOf("TV-Y"), show("  "), "PG")).toBe(true);
    }
  });
});
