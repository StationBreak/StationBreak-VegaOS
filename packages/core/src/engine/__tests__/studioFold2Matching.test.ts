// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from StudioFold2MatchingTest.kt.
import { POOL_OPEN } from "../poolPolicy";
import {
  NO_EXTRAS,
  type ChannelRules,
  type Filters,
  type Source,
} from "../../rules/types";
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
import { evaluatePool } from "../poolEvaluator";
import { SourceMatcher } from "../sourceMatcher";

// The Kotlin `Filters(genres = ..., null, null, null, null, null, studios = ...)`: the first six are yearFrom, yearTo,
// minRuntimeMinutes, maxRuntimeMinutes and kind, so only `genres` and `studios` are set.
function filtersOf(
  genres: readonly string[] | null,
  studios: readonly string[] | null,
): Filters {
  return {
    genres,
    yearFrom: null,
    yearTo: null,
    minRuntimeMinutes: null,
    maxRuntimeMinutes: null,
    kind: null,
    extras: NO_EXTRAS,
    yearsExtras: NO_EXTRAS,
    runtimeExtras: NO_EXTRAS,
    tags: null,
    studios,
    notGenres: null,
    episodeMinRuntimeMinutes: null,
    episodeMaxRuntimeMinutes: null,
    movieMinRuntimeMinutes: null,
    movieMaxRuntimeMinutes: null,
    episodeRuntimeExtras: NO_EXTRAS,
    movieRuntimeExtras: NO_EXTRAS,
  };
}

/** A `studio` source: every item one of whose studios, or (an episode) its series' studios, matches `name`. */
function studioSource(name: string): Source {
  return { kind: "studio", name, extras: NO_EXTRAS };
}

// The invisible characters, built from their code numbers (the Kotlin escapes \u00A0, \u3000, \u3164, \u000B, \u200D,
// \uDB40\uDC02, \u115F and \u2800).
const NON_BREAKING_SPACE = String.fromCharCode(0x00a0);
const IDEOGRAPHIC_SPACE = String.fromCharCode(0x3000);
const HANGUL_FILLER = String.fromCharCode(0x3164);
const VERTICAL_TAB = String.fromCharCode(0x000b);
const ZERO_WIDTH_JOINER = String.fromCharCode(0x200d);
const TAG_CHARACTER = String.fromCharCode(0xdb40, 0xdc02);
const CHOSEONG_FILLER = String.fromCharCode(0x115f);
const BRAILLE_BLANK = String.fromCharCode(0x2800);

// Look-alikes of "Walt Disney" that fold 1 does not join and fold 2 does.
const lookAlikes: readonly string[] = [
  `Walt${NON_BREAKING_SPACE}Disney`,
  "Walt  Disney",
  `Walt${IDEOGRAPHIC_SPACE}Disney`,
  `Walt${HANGUL_FILLER}Disney`,
  `Walt${VERTICAL_TAB}Disney`,
  "WaltDisney",
  `Walt Dis${ZERO_WIDTH_JOINER}ney`,
  `Walt Dis${TAG_CHARACTER}ney`,
];

const items = lookAlikes.map((name, i) =>
  movie(idOf(i + 1), { studios: [name] }),
);
const plain = movie(idOf(0x50), { studios: ["Walt Disney"] });
const other = movie(idOf(0x51), { studios: ["Pixar"] });
const all = [...items, plain, other];
const snap = snapshot({ items: all });

// The pool's items as their indices in `all`, so a test can name the ones it expects.
function pool(channelRules: ChannelRules): Set<number> {
  return new Set(
    evaluatePool(channelRules, snap, POOL_OPEN).items.map((item) =>
      all.findIndex((it) => it.item.id === item.id),
    ),
  );
}

const lookAlikeIndices = new Set(lookAlikes.map((_, i) => i));
const plainIndex = lookAlikes.length;
const otherIndex = lookAlikes.length + 1;

describe("StudioFold2Matching", () => {
  it("aFormat3StudioSourceMatchesUnderFold1", () => {
    const at3 = rules([studioSource("Walt Disney")], { formatVersion: 3 });
    expect(pool(at3)).toEqual(new Set([plainIndex]));
  });

  it("aFormat4StudioSourceMatchesTheLookAlikes", () => {
    const at4 = rules([studioSource("Walt Disney")], { formatVersion: 4 });
    expect(pool(at4)).toEqual(new Set([...lookAlikeIndices, plainIndex]));
  });

  it("aFormat4StudioExclusionRemovesTheLookAlikesAndAFormat3OneDoesNot", () => {
    const library: readonly Source[] = [Src.library(LIB)];
    const exclusion: readonly Source[] = [studioSource("Walt Disney")];
    expect(
      pool(rules(library, { exclusions: exclusion, formatVersion: 4 })),
    ).toEqual(new Set([otherIndex]));
    expect(
      pool(rules(library, { exclusions: exclusion, formatVersion: 3 })),
    ).toEqual(new Set([...lookAlikeIndices, otherIndex]));
  });

  // Version 5 (the spread day end) keeps studio fold 2: the matcher picks fold 2 for "4 or more".
  it("aV4StudioFileStillUsesFold2AtV5", () => {
    const library: readonly Source[] = [Src.library(LIB)];
    const studio: readonly Source[] = [studioSource("Walt Disney")];
    const filters = filtersOf(null, ["walt disney"]);
    expect(pool(rules(studio, { formatVersion: 5 }))).toEqual(
      new Set([...lookAlikeIndices, plainIndex]),
    );
    expect(
      pool(rules(library, { exclusions: studio, formatVersion: 5 })),
    ).toEqual(new Set([otherIndex]));
    expect(pool(rules(library, { formatVersion: 5, filters }))).toEqual(
      new Set([...lookAlikeIndices, plainIndex]),
    );
  });

  it("aFormat4StudiosFilterMatchesTheLookAlikes", () => {
    const filters = filtersOf(null, ["walt disney"]);
    const library: readonly Source[] = [Src.library(LIB)];
    expect(pool(rules(library, { formatVersion: 4, filters }))).toEqual(
      new Set([...lookAlikeIndices, plainIndex]),
    );
    expect(pool(rules(library, { formatVersion: 3, filters }))).toEqual(
      new Set([plainIndex]),
    );
  });

  // ADR-0026, The pass: under format 4 an exclusion whose key is empty excludes every item with a studio whose key is
  // empty (its own or its series'); a source or a `studios` filter whose key is empty matches nothing.
  it("theEmptyKeyRule", () => {
    const blank = movie(idOf(1), { studios: [BRAILLE_BLANK + HANGUL_FILLER] });
    const blankAndNamed = movie(idOf(2), {
      studios: ["Pixar", HANGUL_FILLER],
    });
    const named = movie(idOf(3), { studios: ["Pixar"] });
    const none = movie(idOf(4));
    const show = idOf(0x30);
    const blankShow = series(show, { studios: [CHOSEONG_FILLER] });
    const episodeOfBlank = episode(idOf(5), show);
    const episodeMissing = episode(idOf(6), idOf(0x99));
    const list = [
      blank,
      blankAndNamed,
      named,
      none,
      episodeOfBlank,
      episodeMissing,
    ];
    const s = snapshot({ items: list, series: [blankShow] });

    function ids(channelRules: ChannelRules): Set<string> {
      return new Set(
        evaluatePool(channelRules, s, POOL_OPEN).items.map((item) => item.id),
      );
    }

    const library: readonly Source[] = [Src.library(LIB)];
    const emptyName: readonly Source[] = [studioSource(HANGUL_FILLER)];
    expect(
      ids(rules(library, { exclusions: emptyName, formatVersion: 4 })),
    ).toEqual(new Set([named.item.id, none.item.id, episodeMissing.item.id]));
    // Under fold 1, U+3164 is kept: it matches only a studio named U+3164 exactly.
    const allButBlankAndNamed = new Set(list.map((it) => it.item.id));
    allButBlankAndNamed.delete(blankAndNamed.item.id);
    expect(
      ids(rules(library, { exclusions: emptyName, formatVersion: 3 })),
    ).toEqual(allButBlankAndNamed);
    expect(ids(rules(emptyName, { formatVersion: 4 }))).toEqual(new Set());
    const filters = filtersOf(null, [HANGUL_FILLER]);
    expect(ids(rules(library, { formatVersion: 4, filters }))).toEqual(
      new Set(),
    );
  });

  // TypeScript-side (security review of #95): an exclusion with a named key removes an episode through its series'
  // look-alike studio under format 4, and not under format 3. Catches a fold-1 series accessor on the fold-2 path.
  it("aFormat4ExclusionRemovesAnEpisodeThroughItsSeriesLookAlike", () => {
    const show = idOf(0x40);
    const lookAlikeShow = series(show, {
      studios: ["Walt" + IDEOGRAPHIC_SPACE + "Disney"],
    });
    const episodeOfShow = episode(idOf(7), show);
    const other = movie(idOf(8), { studios: ["Other Co"] });
    const s = snapshot({
      items: [episodeOfShow, other],
      series: [lookAlikeShow],
    });
    const ids = (channelRules: ChannelRules): Set<string> =>
      new Set(
        evaluatePool(channelRules, s, POOL_OPEN).items.map((item) => item.id),
      );
    const library: readonly Source[] = [Src.library(LIB)];
    const exclusion: readonly Source[] = [studioSource("Walt Disney")];
    expect(
      ids(rules(library, { exclusions: exclusion, formatVersion: 4 })),
    ).toEqual(new Set([other.item.id]));
    expect(
      ids(rules(library, { exclusions: exclusion, formatVersion: 3 })),
    ).toEqual(new Set([episodeOfShow.item.id, other.item.id]));
  });

  // TypeScript-side (security review of #95): the empty-key rule also counts on the tally path, once per item.
  it("theEmptyKeyRuleCountsOnTheTallyPath", () => {
    const blank = movie(idOf(9), { studios: [HANGUL_FILLER] });
    const named = movie(idOf(10), { studios: ["Pixar"] });
    const s = snapshot({ items: [blank, named] });
    const matcher = new SourceMatcher(
      [studioSource(HANGUL_FILLER), studioSource("Pixar")],
      s,
      true,
      true,
      true,
    );
    const hits = new Int32Array(2);
    expect(matcher.tally(blank, null, hits)).toBe(true);
    expect(matcher.tally(named, null, hits)).toBe(true);
    expect(Array.from(hits)).toEqual([1, 1]);
  });

  it("aStudioIsTalliedOncePerItemUnderFold2", () => {
    const matcher = new SourceMatcher(
      [
        studioSource("Walt Disney"),
        studioSource(`walt${IDEOGRAPHIC_SPACE}disney`),
        studioSource("Pixar"),
      ],
      snapshot({ items: [] }),
      false,
      true,
    );
    const hits = new Int32Array(3);
    expect(
      matcher.tally(
        movie(idOf(1), { studios: ["Walt Disney", "WALT DISNEY"] }),
        null,
        hits,
      ),
    ).toBe(true);
    expect(Array.from(hits)).toEqual([1, 1, 0]);
  });
});
