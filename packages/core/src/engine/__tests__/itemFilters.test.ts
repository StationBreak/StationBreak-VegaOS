// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { POOL_OPEN } from "../poolPolicy";
import type { RuleItem, RuleSeries } from "../../model/types";
import type { ChannelRules, FilterKind, Filters } from "../../rules/types";
import {
  LIB,
  Src,
  episode,
  filtersOf,
  idOf,
  movie,
  rules,
  series,
  snapshot,
} from "../../testing/snapshots";
import { evaluatePool } from "../poolEvaluator";

// Ported from ItemFiltersTest.kt. docs/rules-format.md, "Filters": genres, years and kind narrow the pool; the ceiling
// still applies.

const show = idOf(0x10);

function filters(o: {
  genres?: readonly string[];
  years?: readonly [number, number];
  kind?: FilterKind;
  tags?: readonly string[];
  studios?: readonly string[];
  notGenres?: readonly string[];
}): Filters {
  return filtersOf({
    genres: o.genres ?? null,
    yearFrom: o.years === undefined ? null : o.years[0],
    yearTo: o.years === undefined ? null : o.years[1],
    kind: o.kind ?? null,
    tags: o.tags ?? null,
    studios: o.studios ?? null,
    notGenres: o.notGenres ?? null,
  });
}

function libraryRules(
  f: Filters | null,
  maxRating: string | null = null,
): ChannelRules {
  return rules([Src.library(LIB)], { maxRating, formatVersion: 3, filters: f });
}

function idsOf(
  rulesOf: ChannelRules,
  items: readonly RuleItem[],
  shows: readonly RuleSeries[] = [],
) {
  return evaluatePool(
    rulesOf,
    snapshot({ items, series: shows }),
    POOL_OPEN,
  ).items.map((it) => it.id);
}

describe("ItemFilters", () => {
  it("genresPassAnyOfTheChosen", () => {
    const comedy = movie(idOf(1), { genres: ["Comedy"] });
    const drama = movie(idOf(2), { genres: ["Drama"] });
    const action = movie(idOf(3), { genres: ["Action"] });

    const ids = idsOf(libraryRules(filters({ genres: ["comedy", "DRAMA"] })), [
      comedy,
      drama,
      action,
    ]);

    expect(ids).toEqual([idOf(1), idOf(2)]);
  });

  it("anEpisodeTakesItsSeriesGenres", () => {
    const comedyShow = series(show, { genres: ["Comedy"] });
    const inherits = episode(idOf(1), show);
    const noSeries = episode(idOf(2), null);

    const r = libraryRules(filters({ genres: ["Comedy"] }));
    const ids = idsOf(r, [inherits, noSeries], [comedyShow]);

    expect(ids).toEqual([idOf(1)]);
  });

  it("anItemWithNoYearFailsAYearFilter", () => {
    const dated = movie(idOf(1), { year: 1990 });
    const undated = movie(idOf(2));

    expect(
      idsOf(libraryRules(filters({ years: [1980, 1999] })), [dated, undated]),
    ).toEqual([idOf(1)]);
  });

  it("yearBoundsAreInclusive", () => {
    const items = [1979, 1980, 1999, 2000].map((year, i) =>
      movie(idOf(i + 1), { year }),
    );

    const ids = idsOf(libraryRules(filters({ years: [1980, 1999] })), items);

    expect(ids).toEqual([idOf(2), idOf(3)]);
  });

  it("kindMovieKeepsOnlyFilms", () => {
    const film = movie(idOf(1));
    const ep = episode(idOf(2), null);

    expect(idsOf(libraryRules(filters({ kind: "movie" })), [film, ep])).toEqual(
      [idOf(1)],
    );
    expect(
      idsOf(libraryRules(filters({ kind: "episode" })), [film, ep]),
    ).toEqual([idOf(2)]);
  });

  it("filtersAreAndedWithEachOtherAndTheCeiling", () => {
    const passes = movie(idOf(1), {
      genres: ["Comedy"],
      year: 1990,
      rating: "PG",
    });
    const wrongYear = movie(idOf(2), {
      genres: ["Comedy"],
      year: 2010,
      rating: "PG",
    });
    const wrongGenre = movie(idOf(3), {
      genres: ["Drama"],
      year: 1990,
      rating: "PG",
    });
    const tooStrong = movie(idOf(4), {
      genres: ["Comedy"],
      year: 1990,
      rating: "R",
    });
    const r = libraryRules(
      filters({ genres: ["Comedy"], years: [1980, 1999], kind: "movie" }),
      "PG",
    );

    const pool = evaluatePool(
      r,
      snapshot({ items: [passes, wrongYear, wrongGenre, tooStrong] }),
      POOL_OPEN,
    );

    expect(pool.items.map((it) => it.id)).toEqual([idOf(1)]);
    expect(pool.counts.filteredOut).toBe(2);
    expect(pool.counts.blockedByCeiling).toBe(1);
  });

  it("filteredOutIsCounted", () => {
    const items = [
      movie(idOf(1), { year: 1990 }),
      movie(idOf(2), { year: 2010 }),
      movie(idOf(3)),
    ];

    const pool = evaluatePool(
      libraryRules(filters({ years: [1980, 1999] })),
      snapshot({ items }),
      POOL_OPEN,
    );

    expect(pool.counts.filteredOut).toBe(2);
    const counts = pool.counts;
    expect(items.length).toBe(
      pool.items.length +
        counts.excluded +
        counts.heldOut +
        counts.madeForKidsOut +
        counts.filteredOut +
        counts.blockedByCeiling,
    );
  });

  it("anEmptyFiltersObjectChangesNothing", () => {
    const items = [movie(idOf(1)), episode(idOf(2), null, { year: 1950 })];
    const plain = evaluatePool(
      libraryRules(null),
      snapshot({ items }),
      POOL_OPEN,
    );
    const noParts = libraryRules(filtersOf());
    const empty = evaluatePool(noParts, snapshot({ items }), POOL_OPEN);

    expect(empty).toEqual(plain);
    expect(empty.counts.filteredOut).toBe(0);
  });

  it("tagsFilterIsAnyOf", () => {
    const a = movie(idOf(1), { tags: ["Tag A"] });
    const b = movie(idOf(2), { tags: ["tag b"] });
    const c = movie(idOf(3), { tags: ["Tag C"] });
    const inherits = episode(idOf(4), show);
    const tagged = series(show, { tags: ["TAG A"] });

    const r = libraryRules(filters({ tags: ["tag a", "Tag B"] }));
    const ids = idsOf(r, [a, b, c, inherits], [tagged]);

    expect(ids).toEqual([idOf(1), idOf(2), idOf(4)]);
  });

  it("studiosFilterIsAnyOf", () => {
    const a = movie(idOf(1), { studios: ["Studio A"] });
    const b = movie(idOf(2), { studios: ["STUDIO B "] });
    const c = movie(idOf(3), { studios: ["Studio C"] });
    const inherits = episode(idOf(4), show);
    const noSeries = episode(idOf(5), idOf(0x99));
    const studio = series(show, { studios: ["Studio A"] });

    const r = libraryRules(filters({ studios: ["studio a", "Studio B"] }));
    const ids = idsOf(r, [a, b, c, inherits, noSeries], [studio]);

    // The episode whose series is missing is checked on its own studios; the filter does not fail closed there.
    expect(ids).toEqual([idOf(1), idOf(2), idOf(4)]);
  });

  it("notGenresDropsAnyListedGenreOnItemOrSeries", () => {
    const comedy = movie(idOf(1), { genres: ["Comedy"] });
    const drama = movie(idOf(2), { genres: ["Drama"] });
    const none = movie(idOf(3));
    const horrorShow = episode(idOf(4), show);
    const own = episode(idOf(5), idOf(0x11), { genres: ["HORROR"] });
    const fine = episode(idOf(6), idOf(0x11));
    const loose = episode(idOf(7), null);
    const shows = [
      series(show, { genres: ["Horror"] }),
      series(idOf(0x11), { genres: ["Drama"] }),
    ];

    const ids = idsOf(
      libraryRules(filters({ notGenres: ["horror", "Comedy"] })),
      [comedy, drama, none, horrorShow, own, fine, loose],
      shows,
    );

    expect(ids).toEqual([idOf(2), idOf(3), idOf(6), idOf(7)]);
  });

  it("notGenresFailsClosedOnAMissingSeries", () => {
    const orphan = episode(idOf(1), idOf(0x99));
    const loose = episode(idOf(2), null);
    const film = movie(idOf(3));

    const ids = idsOf(libraryRules(filters({ notGenres: ["Horror"] })), [
      orphan,
      loose,
      film,
    ]);

    expect(ids).toEqual([idOf(2), idOf(3)]);
  });

  it("allFiltersAreAndedWithTheCeiling", () => {
    const all = filters({
      genres: ["Comedy"],
      tags: ["Tag A"],
      studios: ["Studio A"],
      notGenres: ["Horror"],
    });
    const g = ["Comedy"];
    const tag = ["Tag A"];
    const studio = ["Studio A"];
    const pass = movie(idOf(1), {
      rating: "G",
      genres: g,
      tags: tag,
      studios: studio,
    });
    const noTag = movie(idOf(2), { rating: "G", genres: g, studios: studio });
    const noStudio = movie(idOf(3), { rating: "G", genres: g, tags: tag });
    const horror = movie(idOf(4), {
      rating: "G",
      genres: [...g, "Horror"],
      tags: tag,
      studios: studio,
    });
    const tooOld = movie(idOf(5), {
      rating: "R",
      genres: g,
      tags: tag,
      studios: studio,
    });

    const ids = idsOf(libraryRules(all, "PG"), [
      pass,
      noTag,
      noStudio,
      horror,
      tooOld,
    ]);

    expect(ids).toEqual([idOf(1)]);
  });
});
