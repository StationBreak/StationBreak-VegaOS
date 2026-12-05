// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { scheduleItemGroupId } from "../../../../model/types";
import { Library, channel } from "../../../../testing/curationFixtures";
import { containsMatcher, type Theme } from "../../theme";
import { Curation } from "../curation";

// The anime rule's After Hours exemption (#1078, Fire's `admits`) and the keep-out titles of catalog 19 (#1030, `Theme.keepOutTitles`).
// Fire tests the exemption through the starter catalog and the keep-out through an audit test, neither of which is ported yet, so
// both are tested here directly on the curation.

const lateOnTitles = (
  lib: Library,
  ch: ReturnType<typeof channel>,
): Set<string> =>
  new Set(
    Curation.lateOn(lib.snapshot(), ch, null).items.map(scheduleItemGroupId),
  );

describe("the anime rule and After Hours", () => {
  it("a grown-up channel drops anime, After Hours alone keeps it", () => {
    const lib = new Library();
    const anime = lib.film({ genres: ["Anime", "Drama"] });
    const live = lib.film({ genres: ["Drama"] });
    const pool = lib.itemsOf([anime, live]);
    const grownUp = channel("grown-up", 504, ["Drama"], pool);
    const afterHours = channel("after-hours", 505, ["Drama"], pool);
    expect(lateOnTitles(lib, grownUp)).toEqual(new Set([live]));
    expect(lateOnTitles(lib, afterHours)).toEqual(new Set([anime, live]));
    // The curated path agrees.
    const snap = lib.snapshot();
    const got = (c: typeof grownUp) =>
      new Set(
        (Curation.pools(snap, [c]).get(c.id)?.items ?? []).map(
          scheduleItemGroupId,
        ),
      );
    expect(got(grownUp).has(anime)).toBe(false);
    expect(got(afterHours).has(anime)).toBe(true);
  });

  it("an anime-only After Hours still keeps what is not anime", () => {
    const lib = new Library();
    const live = lib.film({ genres: ["Drama"] });
    const only: Theme = {
      anchors: [],
      themeStudios: [],
      format: null,
      animeOnly: true,
    };
    const ch = channel("after-hours", 505, ["Drama"], lib.itemsOf([live]), {
      theme: only,
    });
    expect(lateOnTitles(lib, ch)).toEqual(new Set([live]));
  });
});

describe("keep-out titles", () => {
  const keepOut: Theme = {
    anchors: [],
    themeStudios: [],
    format: null,
    animeOnly: false,
    keepOutTitles: [containsMatcher("Deep Space")],
  };

  function library() {
    const lib = new Library();
    const out = lib.show(3, { genres: ["Comedy"], name: "Deep Space Drift" });
    const outFilm = lib.film({
      genres: ["Comedy"],
      name: "Deep Space Nine to Five",
    });
    const kept = lib.show(3, { genres: ["Comedy"], name: "Shallow Pond" });
    const unnamed = lib.film({ genres: ["Comedy"] });
    return { lib, out, outFilm, kept, unnamed };
  }

  it("a series or film whose name a matcher matches is never a candidate there", () => {
    const { lib, out, outFilm, kept, unnamed } = library();
    const pool = lib.itemsOf([out, outFilm, kept, unnamed]);
    const ch = channel("riffs", 150, ["Comedy"], pool, { theme: keepOut });
    expect(lateOnTitles(lib, ch)).toEqual(new Set([kept, unnamed]));
    const curated = Curation.pools(lib.snapshot(), [ch]).get(ch.id);
    const got = new Set((curated?.items ?? []).map(scheduleItemGroupId));
    expect(got.has(out)).toBe(false);
    expect(got.has(outFilm)).toBe(false);
    expect(got.has(kept)).toBe(true);
  });

  it("it applies to that channel only, and an empty list keeps everything", () => {
    const { lib, out } = library();
    const pool = lib.itemsOf([out]);
    const plain = channel("plain", 150, ["Comedy"], pool);
    const other: Theme = { ...keepOut, keepOutTitles: [] };
    const empty = channel("empty", 151, ["Comedy"], pool, { theme: other });
    expect(lateOnTitles(lib, plain)).toEqual(new Set([out]));
    expect(lateOnTitles(lib, empty)).toEqual(new Set([out]));
  });

  it("an episode's own name is not the title's: only the series name is read", () => {
    const lib = new Library();
    const s = lib.show(2, { genres: ["Comedy"], name: "Shallow Pond" });
    const ch = channel("riffs", 150, ["Comedy"], lib.itemsOf([s]), {
      theme: keepOut,
    });
    expect(lateOnTitles(lib, ch)).toEqual(new Set([s]));
  });
});

describe("a kid lane (not anime-only)", () => {
  // `kid: true` makes the recipe a Kids-band one (`channel` builds it so). A kid lane keeps what it always kept, anime included;
  // only keep-out and the adult signal take anything away, and After Hours' exemption is by key, so it cannot reach a kid lane.
  it("keeps anime and every rating, losing only a keep-out title", () => {
    const lib = new Library();
    const anime = lib.film({ genres: ["Anime", "Family"], rating: "G" });
    const plain = lib.film({ genres: ["Family"], rating: "G" });
    const unrated = lib.film({ genres: ["Family"] });
    const banned = lib.film({
      genres: ["Family"],
      rating: "G",
      name: "Deep Space Kids",
    });
    const pool = lib.itemsOf([anime, plain, unrated, banned]);
    const kid = channel("kids-tv", 10, ["Family"], pool, { kid: true });
    expect(lateOnTitles(lib, kid)).toEqual(
      new Set([anime, plain, unrated, banned]),
    );
    const withKeepOut: Theme = {
      anchors: [],
      themeStudios: [],
      format: null,
      animeOnly: false,
      keepOutTitles: [containsMatcher("Deep Space")],
    };
    const ko = channel("kids-tv", 10, ["Family"], pool, {
      kid: true,
      theme: withKeepOut,
    });
    expect(lateOnTitles(lib, ko)).toEqual(new Set([anime, plain, unrated]));
    const signal: Theme = {
      anchors: [],
      themeStudios: [],
      format: null,
      animeOnly: false,
      adultSignalOnGenreEntry: true,
    };
    const sig = channel("kids-tv", 10, ["Family"], pool, {
      kid: true,
      theme: signal,
    });
    expect(lateOnTitles(lib, sig)).toEqual(new Set());
  });

  it("an anime-only kid lane still keeps only anime (After Hours is exempt by recipe key, never by kid-ness)", () => {
    const lib = new Library();
    const banned = lib.film({ genres: ["Family"], name: "Deep Space Kids" });
    const only: Theme = {
      anchors: [],
      themeStudios: [],
      format: null,
      animeOnly: true,
    };
    // A kid lane that is anime-only still keeps only anime.
    const live = lib.film({ genres: ["Family"] });
    const animeOnly = channel(
      "kids-tv",
      10,
      ["Family"],
      lib.itemsOf([live, banned]),
      { kid: true, theme: only },
    );
    expect(lateOnTitles(lib, animeOnly)).toEqual(new Set());
  });
});
