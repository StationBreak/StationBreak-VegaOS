// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { QualifyingBar } from "../../recipe";
import type { ChannelId } from "../../../../model/channelId";
import {
  titleCapOf,
  titleKeepsEntries,
  titleWeightOf,
  isAirable,
} from "../../../../model/schedule";
import {
  scheduleItemGroupId,
  type CanonicalId,
  type RuleSnapshot,
  type ScheduleItem,
} from "../../../../model/types";
import {
  HALF_HOUR,
  HOUR,
  Library,
  assertTrue,
  channel,
  collection,
  idOf,
  sourceCollection,
  sourceItem,
  sourceSeries,
  sourceYearRange,
  theme,
  withPool,
} from "../../../../testing/curationFixtures";
import { KotlinRandom, shuffled } from "../../../../synthetic/kotlinRandom";
import { CurationTables } from "../../curationTables";
import { StarterCatalog } from "../../starterCatalog";
import { containsMatcher, exactMatcher, type Theme } from "../../theme";
import {
  Curation,
  type ChannelStats,
  type CuratedPool,
  type CurationChannel,
} from "../curation";
import { CurationDefaults } from "../curationDefaults";
import { distinctItems } from "../curationLanes";

const EIGHTIES = sourceYearRange(1980, 1989);

// Ported from CurationTest.kt.
describe("Curation", () => {
  const ids = (items: readonly ScheduleItem[]): Set<CanonicalId> =>
    new Set(items.map((i) => i.id));

  // `CuratedPool.titles()`.
  const titlesOfPool = (pool: CuratedPool): Set<CanonicalId> =>
    new Set(pool.items.map(scheduleItemGroupId));

  const poolOf = (
    pools: ReadonlyMap<ChannelId, CuratedPool>,
    c: CurationChannel,
  ): CuratedPool => pools.get(c.id) as CuratedPool;

  it("versionIsTheTablesVersion", () => {
    expect(Curation.VERSION_NAME).toBe("curation-3");
    expect(Curation.VERSION_NAME).toBe(CurationTables.VERSION_NAME);
  });

  it("aTitleHasOneHome", () => {
    const lib = new Library();
    const s = lib.show(4, { genres: ["Drama", "Mystery"] });
    const a = channel("ch-a", 100, ["Drama"], lib.itemsOf([s]));
    const b = channel("ch-b", 200, ["Drama", "Mystery"], lib.itemsOf([s]));
    const snap = lib.snapshot();
    expect(Curation.homes(snap, [a, b]).homeOf(s)).toEqual(b.id);
    const pools = Curation.pools(snap, [a, b]);
    expect(titlesOfPool(poolOf(pools, b))).toEqual(new Set([s]));
    expect(titleWeightOf(poolOf(pools, b).weights, s)).toBe(2);
    // A has no homes, so a guest would be all of its airtime: none stays.
    expect(poolOf(pools, a).items).toEqual([]);
  });

  it("anAnchorWinsTheHome", () => {
    const lib = new Library();
    const s = lib.show(4, { genres: ["Drama", "Mystery"] });
    const a = channel("ch-a", 100, ["Comedy"], lib.itemsOf([s]), {
      anchors: [sourceSeries(s)],
    });
    const b = channel("ch-b", 200, ["Drama", "Mystery"], lib.itemsOf([s]));
    const snap = lib.snapshot();
    expect(Curation.homes(snap, [a, b]).homeOf(s)).toEqual(a.id);
    expect(
      titleWeightOf(poolOf(Curation.pools(snap, [a, b]), a).weights, s),
    ).toBe(3);
  });

  it("aCollectionItemOrStudioAnchorWinsTheHome", () => {
    const lib = new Library();
    const inCollection = lib.film({ genres: ["Drama"] });
    const byItem = lib.film({ genres: ["Drama"] });
    const byStudio = lib.film({ genres: ["Drama"], studios: ["Studio Q"] });
    const box = idOf(0x0f00);
    lib.collections.push(collection(box, new Set([inCollection])));
    const all = lib.itemsOf([inCollection, byItem, byStudio]);
    const studioTheme: Theme = {
      anchors: [{ kind: "studio", match: exactMatcher("Studio Q") }],
      themeStudios: [],
      format: null,
      animeOnly: false,
    };
    const a = channel("ch-a", 300, ["Comedy"], all, {
      anchors: [sourceCollection(box), sourceItem(byItem)],
      theme: studioTheme,
    });
    const b = channel("ch-b", 200, ["Drama"], all);
    const homes = Curation.homes(lib.snapshot(), [a, b]);
    expect(homes.homeOf(inCollection)).toEqual(a.id);
    expect(homes.homeOf(byItem)).toEqual(a.id);
    expect(homes.homeOf(byStudio)).toEqual(a.id);
    expect(homes.stats(a.id).anchors).toBe(3);
  });

  it("aThemeStudioBeatsAGenreMatch", () => {
    const lib = new Library();
    const f = lib.film({ genres: ["Drama"], studios: ["Studio A"] });
    const studioTheme: Theme = {
      anchors: [],
      themeStudios: [containsMatcher("Studio A")],
      format: null,
      animeOnly: false,
    };
    const a = channel("ch-a", 300, ["Comedy"], lib.itemsOf([f]), {
      theme: studioTheme,
    });
    const b = channel("ch-b", 200, ["Drama"], lib.itemsOf([f]));
    expect(Curation.homes(lib.snapshot(), [a, b]).homeOf(f)).toEqual(a.id);
  });

  it("aFormatPromiseBreaksATie", () => {
    const lib = new Library();
    const f = lib.film({ genres: ["Drama"] });
    const s = lib.show(2, { genres: ["Drama"] });
    const both = lib.itemsOf([f, s]);
    const films = channel("ch-f", 300, ["Drama"], both, {
      theme: theme("films"),
    });
    const shows = channel("ch-s", 301, ["Drama"], both, {
      theme: theme("shortSeries"),
    });
    const plain = channel("ch-p", 200, ["Drama"], both);
    const homes = Curation.homes(lib.snapshot(), [films, shows, plain]);
    expect(homes.homeOf(f)).toEqual(films.id);
    expect(homes.homeOf(s)).toEqual(shows.id);
  });

  it("aGuestOnlyChannelHomesNothingWhenAnotherFits", () => {
    const lib = new Library();
    const s = lib.show(4, { genres: ["Drama"] });
    // The decade channel even holds an anchor, and still takes no home while another channel fits.
    const decade = channel("ch-d", 100, ["Drama"], lib.itemsOf([s]), {
      anchors: [sourceSeries(s)],
      extraSources: [sourceYearRange(1980, 1989)],
    });
    const b = channel("ch-b", 200, ["Comedy"], lib.itemsOf([s]));
    expect(Curation.homes(lib.snapshot(), [decade, b]).homeOf(s)).toEqual(b.id);
  });

  it("aGuestOnlyChannelHomesWhenItIsTheOnlyFit", () => {
    const lib = new Library();
    const s = lib.show(4, { genres: ["Drama"] });
    const other = lib.film({ genres: ["Comedy"] });
    const decade = channel("ch-d", 100, ["Drama"], lib.itemsOf([s]), {
      extraSources: [EIGHTIES],
    });
    const b = channel("ch-b", 200, ["Comedy"], lib.itemsOf([other]));
    expect(Curation.homes(lib.snapshot(), [decade, b]).homeOf(s)).toEqual(
      decade.id,
    );
  });

  it("tiesGoToTheLowerNumber", () => {
    const lib = new Library();
    const s = lib.show(4, { genres: ["Drama"] });
    const high = channel("ch-a", 300, ["Drama"], lib.itemsOf([s]));
    const low = channel("ch-z", 200, ["Drama"], lib.itemsOf([s]));
    expect(Curation.homes(lib.snapshot(), [high, low]).homeOf(s)).toEqual(
      low.id,
    );
  });

  it("kidChannelsShareTheirPool", () => {
    const lib = new Library();
    const shows = Array.from({ length: 4 }, () =>
      lib.show(3, { genres: ["Kids"], rating: "TV-Y" }),
    );
    const all = lib.itemsOf(shows);
    const k1 = channel("kid-a", 10, ["Kids"], all, { kid: true });
    const k2 = channel("kid-b", 20, ["Kids"], all, { kid: true });
    const snap = lib.snapshot();
    const pools = Curation.pools(snap, [k1, k2]);
    expect(ids(poolOf(pools, k1).items)).toEqual(ids(all));
    expect(ids(poolOf(pools, k2).items)).toEqual(ids(all));
    const homes = Curation.homes(snap, [k1, k2]);
    for (const s of shows) expect(homes.homeOf(s)).toEqual(k1.id);
    // k2 homes nothing, yet it counts the shared pool: 12 hours of four titles, under a 3-hour cap.
    expect(homes.stats(k2.id)).toEqual({
      titles: 4,
      totalMs: 12n * HOUR,
      cappedMs: 12n * HOUR,
      anchors: 0,
      qualifies: true,
    });
    for (const s of shows) {
      expect(titleWeightOf(poolOf(pools, k2).weights, s)).toBe(1);
    }
  });

  it("aKidTitleNeverGuestsOnAGrownUpChannel", () => {
    const lib = new Library();
    const kidShow = lib.show(1, { genres: ["Kids"], rating: "TV-Y" });
    const control = lib.show(1, { genres: ["Drama"] });
    // The guest channel's own homes are all of the kid tone, so only the kid rule keeps the kid show off it.
    const kidHomes = Array.from({ length: 3 }, () =>
      lib.show(4, { genres: ["Kids"], rating: "TV-Y" }),
    );
    const adultHomes = Array.from({ length: 3 }, () =>
      lib.show(4, { genres: ["Drama"] }),
    );
    const home = channel(
      "ch-h",
      100,
      ["Drama"],
      lib.itemsOf([kidShow, control]),
      {
        anchors: [sourceSeries(kidShow), sourceSeries(control)],
      },
    );
    const kidMix = channel(
      "ch-k",
      200,
      ["Kids"],
      lib.itemsOf([kidShow, ...kidHomes]),
    );
    const adultMix = channel(
      "ch-g",
      201,
      ["Drama"],
      lib.itemsOf([control, ...adultHomes]),
    );
    const pools = Curation.pools(lib.snapshot(), [home, kidMix, adultMix]);
    expect(titlesOfPool(poolOf(pools, kidMix)).has(kidShow)).toBe(false);
    expect(titlesOfPool(poolOf(pools, adultMix)).has(control)).toBe(true);

    // Homed on a kid channel, it guests nowhere either.
    const kidChannel = channel("kid-a", 10, ["Kids"], lib.itemsOf([kidShow]), {
      kid: true,
    });
    const pools2 = Curation.pools(lib.snapshot(), [kidChannel, kidMix]);
    expect(titlesOfPool(poolOf(pools2, kidMix)).has(kidShow)).toBe(false);
  });

  it("animeLeavesNonAnimeChannelsAndOnlyAnimeStaysOnAnimeChannels", () => {
    const lib = new Library();
    const anime = lib.show(3, { genres: ["Anime", "Drama"] });
    const live = lib.show(3, { genres: ["Drama"] });
    const both = lib.itemsOf([anime, live]);
    const grownUp = channel("ch-g", 200, ["Drama"], both);
    const animeOnly = channel("ch-x", 300, ["Anime"], both, {
      theme: { anchors: [], themeStudios: [], format: null, animeOnly: true },
    });
    const snap = lib.snapshot();
    const homes = Curation.homes(snap, [grownUp, animeOnly]);
    expect(homes.homeOf(anime)).toEqual(animeOnly.id);
    expect(homes.homeOf(live)).toEqual(grownUp.id);
    const pools = Curation.pools(snap, [grownUp, animeOnly]);
    expect(titlesOfPool(poolOf(pools, grownUp))).toEqual(new Set([live]));
    expect(titlesOfPool(poolOf(pools, animeOnly))).toEqual(new Set([anime]));
    // Alone, the grown-up channel still drops anime.
    expect(Curation.homes(snap, [grownUp]).homeOf(anime)).toBeNull();
  });

  // Catalog 8: Little Spirits moved from the Kids band to Family, where a channel that is not anime-only drops anime.
  it("littleSpiritsStillFillsWithTheGrownUpAnimeRuleOn", () => {
    const lib = new Library();
    const anime = lib.show(3, { genres: ["Anime"], rating: "PG" });
    const recipe = StarterCatalog.recipe("little-spirits");
    if (recipe === null || recipe.theme === null) {
      throw new Error("no themed little-spirits");
    }
    const theme = recipe.theme;
    const spirits = channel("ls", 300, ["Anime"], lib.itemsOf([anime]), {
      theme,
    });
    const pools = Curation.pools(lib.snapshot(), [spirits]);
    expect(titlesOfPool(poolOf(pools, spirits))).toEqual(new Set([anime]));
    // Without the flag it would be empty, as any grown-up channel is of anime.
    const without = channel("ls2", 300, ["Anime"], lib.itemsOf([anime]), {
      theme: { ...theme, animeOnly: false },
    });
    expect(Curation.homes(lib.snapshot(), [without]).homeOf(anime)).toBeNull();
  });

  it("anAnimeTitleStaysOnAKidChannel", () => {
    const lib = new Library();
    const anime = lib.show(3, { genres: ["Anime", "Kids"], rating: "TV-Y" });
    const kid = channel("kid-a", 10, ["Kids"], lib.itemsOf([anime]), {
      kid: true,
    });
    const pools = Curation.pools(lib.snapshot(), [kid]);
    expect(titlesOfPool(poolOf(pools, kid))).toEqual(new Set([anime]));
  });

  it("atMostTwoGuestSpots", () => {
    const lib = new Library();
    const t = lib.show(1, { genres: ["Drama"] });
    const home = channel("ch-h", 100, ["Drama"], lib.itemsOf([t]), {
      anchors: [sourceSeries(t)],
    });
    const guests = Array.from({ length: 3 }, (_, i) => {
      const own = lib.show(10, { genres: ["Drama"] });
      return channel(`ch-g${i}`, 203 - i, ["Drama"], lib.itemsOf([t, own]));
    });
    const pools = Curation.pools(lib.snapshot(), [home, ...guests]);
    // Equal fits: the two lowest numbers (202 and 201) take the guest spots.
    expect(titlesOfPool(poolOf(pools, guests[0])).has(t)).toBe(false);
    expect(titlesOfPool(poolOf(pools, guests[1])).has(t)).toBe(true);
    expect(titlesOfPool(poolOf(pools, guests[2])).has(t)).toBe(true);
    expect(titleWeightOf(poolOf(pools, guests[2]).weights, t)).toBe(1);
  });

  it("guestsNeedTheirToneInTheChannelsMix", () => {
    const lib = new Library();
    const t = lib.show(1, { genres: ["Animation"], rating: "TV-MA" });
    const home = channel("ch-h", 100, ["Drama"], lib.itemsOf([t]), {
      anchors: [sourceSeries(t)],
    });
    const liveOnly = lib.show(10, { genres: ["Drama"] });
    const g1 = channel("ch-a", 200, ["Drama"], lib.itemsOf([t, liveOnly]));
    const live = lib.show(3, { genres: ["Drama"] });
    const toon = lib.show(1, { genres: ["Animation"], rating: "TV-MA" });
    // Exactly a quarter of g2's home hours share the guest's tone.
    const g2 = channel("ch-b", 201, ["Drama"], lib.itemsOf([t, live, toon]));
    const pools = Curation.pools(lib.snapshot(), [home, g1, g2]);
    expect(titlesOfPool(poolOf(pools, g1)).has(t)).toBe(false);
    expect(titlesOfPool(poolOf(pools, g2)).has(t)).toBe(true);
  });

  it("guestsStayUnderThirtyPercent", () => {
    const lib = new Library();
    const own = lib.show(7, { genres: ["Drama", "Mystery"] });
    const strong1 = lib.show(3, {
      epMs: HALF_HOUR,
      genres: ["Drama", "Mystery"],
    });
    const strong2 = lib.show(3, {
      epMs: HALF_HOUR,
      genres: ["Drama", "Mystery"],
    });
    const weak = lib.show(3, { epMs: HALF_HOUR, genres: ["Drama"] });
    const homesOf = [strong1, strong2, weak].map((s, i) =>
      channel(`ch-h${i}`, 100 + i, ["Comedy"], lib.itemsOf([s]), {
        anchors: [sourceSeries(s)],
      }),
    );
    const g = channel(
      "ch-g",
      200,
      ["Drama", "Mystery"],
      lib.itemsOf([own, strong1, strong2, weak]),
    );
    const pool = poolOf(Curation.pools(lib.snapshot(), [...homesOf, g]), g);
    expect(titlesOfPool(pool)).toEqual(new Set([own, strong1, strong2]));
    const guestMs = pool.items
      .filter((i) => scheduleItemGroupId(i) !== own)
      .reduce((sum, i) => sum + i.runtimeMs, 0n);
    expect(guestMs * 7n <= 7n * HOUR * 3n).toBe(true);
  });

  it("keepsHoldTheShareCapForEveryOverCapSeries", () => {
    const lib = new Library();
    const s1 = lib.show(12, { genres: ["Drama"] });
    const s2 = lib.show(12, { genres: ["Drama"] });
    const s3 = lib.show(2, { genres: ["Drama"] });
    const film = lib.film({ ms: 10n * HOUR, genres: ["Drama"] });
    const c = channel("ch-a", 200, ["Drama"], lib.itemsOf([s1, s2, s3, film]));
    const pool = poolOf(Curation.pools(lib.snapshot(), [c]), c);
    const cap = 9n * HOUR; // A quarter of 36 hours.
    expect(titleKeepsEntries(pool.keeps)).toEqual([
      [s1, cap],
      [s2, cap],
    ]);
    expect(titleCapOf(pool.keeps, film)).toBeNull();
  });

  it("statsAndKeepsUseTheSameShareCap", () => {
    const lib = new Library();
    const big = lib.show(12, { genres: ["Drama"] });
    const small = Array.from({ length: 5 }, () =>
      lib.show(2, { genres: ["Drama"] }),
    );
    const c = channel("ch-a", 200, ["Drama"], lib.itemsOf([big, ...small]));
    const snap = lib.snapshot();
    const stats = Curation.homes(snap, [c]).stats(c.id);
    const pool = poolOf(Curation.pools(snap, [c]), c);
    expect(stats.totalMs).toBe(22n * HOUR);
    const cap = CurationDefaults.shareCapMs(stats.totalMs);
    expect(titleCapOf(pool.keeps, big)).toBe(cap);
    expect(stats.cappedMs).toBe(cap + 10n * HOUR);

    // With a guest, keeps take the cap of every member's hours, not of the homes alone.
    const lib3 = new Library();
    const big3 = lib3.show(12, { genres: ["Drama"] });
    const small3 = Array.from({ length: 5 }, () =>
      lib3.show(2, { genres: ["Drama"] }),
    );
    const guest = lib3.show(6, { genres: ["Drama"] });
    const anchored = [sourceSeries(guest)];
    const away = channel("ch-e", 100, ["Comedy"], lib3.itemsOf([guest]), {
      anchors: anchored,
    });
    const c3 = channel(
      "ch-c",
      202,
      ["Drama"],
      lib3.itemsOf([big3, guest, ...small3]),
    );
    const pool3 = poolOf(Curation.pools(lib3.snapshot(), [away, c3]), c3);
    expect(titlesOfPool(pool3).has(guest)).toBe(true);
    expect(titleCapOf(pool3.keeps, big3)).toBe(
      CurationDefaults.shareCapMs(28n * HOUR),
    );

    // The one-hour floor applies to both.
    const lib2 = new Library();
    const short = lib2.show(3, { epMs: HALF_HOUR, genres: ["Drama"] });
    const tiny = lib2.film({ ms: HALF_HOUR, genres: ["Drama"] });
    const c2 = channel("ch-b", 201, ["Drama"], lib2.itemsOf([short, tiny]));
    const snap2 = lib2.snapshot();
    expect(
      titleCapOf(poolOf(Curation.pools(snap2, [c2]), c2).keeps, short),
    ).toBe(HOUR);
    expect(Curation.homes(snap2, [c2]).stats(c2.id).cappedMs).toBe(
      HOUR + HALF_HOUR,
    );
  });

  it("unairableItemsAreNeitherCuratedNorClaimed", () => {
    const lib = new Library();
    const s = lib.show(3, { genres: ["Drama"] });
    const tooShort = lib.film({ ms: 30_000n, genres: ["Drama"] });
    const tooLong = lib.film({ ms: 25n * HOUR, genres: ["Drama"] });
    const c = channel(
      "ch-a",
      200,
      ["Drama"],
      lib.itemsOf([s, tooShort, tooLong]),
    );
    const snap = lib.snapshot();
    const pool = poolOf(Curation.pools(snap, [c]), c);
    expect(titlesOfPool(pool)).toEqual(new Set([s]));
    expect(ids(pool.items)).toEqual(ids(pool.claimed));
    const homes = Curation.homes(snap, [c]);
    expect(homes.homeOf(tooShort)).toBeNull();
    expect(homes.homeOf(tooLong)).toBeNull();
    expect(homes.stats(c.id).titles).toBe(1);
  });

  it("trimmedItemsStayClaimed", () => {
    const lib = new Library();
    const big = lib.show(12, { genres: ["Drama"] });
    const small = lib.show(2, { genres: ["Drama"] });
    const c = channel("ch-a", 200, ["Drama"], lib.itemsOf([big, small]));
    const pool = poolOf(Curation.pools(lib.snapshot(), [c]), c);
    expect(titleCapOf(pool.keeps, big)).toBe(
      CurationDefaults.shareCapMs(14n * HOUR),
    );
    expect(ids(pool.claimed)).toEqual(ids(lib.itemsOf([big, small])));
    expect(pool.items).toEqual(pool.claimed);
  });

  it("weightsAreThreeTwoOne", () => {
    const lib = new Library();
    const anchor = lib.show(4, { genres: ["Drama"] });
    const home = lib.show(4, { genres: ["Drama"] });
    const guest = lib.show(1, { genres: ["Drama"] });
    const elsewhere = channel("ch-e", 100, ["Comedy"], lib.itemsOf([guest]), {
      anchors: [sourceSeries(guest)],
    });
    const c = channel(
      "ch-a",
      200,
      ["Drama"],
      lib.itemsOf([anchor, home, guest]),
      { anchors: [sourceSeries(anchor)] },
    );
    const pool = poolOf(Curation.pools(lib.snapshot(), [elsewhere, c]), c);
    expect(titlesOfPool(pool)).toEqual(new Set([anchor, home, guest]));
    expect(titleWeightOf(pool.weights, anchor)).toBe(3);
    expect(titleWeightOf(pool.weights, home)).toBe(2);
    expect(titleWeightOf(pool.weights, guest)).toBe(1);
  });

  function statsFor(
    hours: readonly bigint[],
    kid = false,
    bar?: QualifyingBar,
  ): ChannelStats {
    const lib = new Library();
    const titles = hours.map((h) =>
      lib.show(Number(h / HOUR), { genres: ["Kids"], rating: "TV-Y" }),
    );
    const all = lib.itemsOf(titles);
    const c = channel(kid ? "kid-a" : "ch-a", kid ? 10 : 200, ["Kids"], all, {
      kid,
      bar,
    });
    return Curation.homes(lib.snapshot(), [c]).stats(c.id);
  }

  const repeatOf = (n: number, h: bigint): bigint[] =>
    Array.from({ length: n }, () => h);

  it("qualifyNeedsTwelveUsableHoursAndSixTitles", () => {
    expect(statsFor(repeatOf(6, 2n * HOUR)).qualifies).toBe(true);
    expect(statsFor(repeatOf(5, 3n * HOUR)).qualifies).toBe(false);
    // 25 hours, but the share cap leaves 6.25 + 5 usable hours.
    const capped = statsFor([20n * HOUR, ...repeatOf(5, HOUR)]);
    expect(capped.cappedMs).toBe(
      CurationDefaults.shareCapMs(25n * HOUR) + 5n * HOUR,
    );
    expect(capped.qualifies).toBe(false);
    expect(statsFor(repeatOf(4, 3n * HOUR), true).qualifies).toBe(true);
    expect(statsFor(repeatOf(3, 4n * HOUR), true).qualifies).toBe(false);
    expect(statsFor(repeatOf(4, 2n * HOUR), true).qualifies).toBe(false);
  });

  // A recipe's own bar (the catalog's single lane of a niche theme) is six usable hours and four titles.
  it("aNicheRecipeQualifiesOnSixUsableHoursAndFourTitles", () => {
    const niche = "niche";
    // 4 titles, 8 hours.
    expect(statsFor(repeatOf(4, 2n * HOUR), false, niche).qualifies).toBe(true);
    expect(statsFor(repeatOf(6, 2n * HOUR), false, niche).qualifies).toBe(true);
    // 3 titles.
    expect(statsFor(repeatOf(3, 4n * HOUR), false, niche).qualifies).toBe(
      false,
    );
    // 4 hours.
    expect(statsFor(repeatOf(4, HOUR), false, niche).qualifies).toBe(false);
    // The share cap counts: 7 hours, a quarter (1.75) at most from a title, is 6.25 usable; 6 hours is 5.
    expect(
      statsFor([2n * HOUR, 2n * HOUR, 2n * HOUR, HOUR], false, niche).qualifies,
    ).toBe(true);
    expect(
      statsFor([2n * HOUR, 2n * HOUR, HOUR, HOUR], false, niche).qualifies,
    ).toBe(false);
    // The same shelves do not qualify a standard recipe.
    expect(statsFor(repeatOf(4, 2n * HOUR)).qualifies).toBe(false);
  });

  interface World {
    readonly snapshot: RuleSnapshot;
    readonly channels: readonly CurationChannel[];
    readonly titles: readonly CanonicalId[];
  }

  const genrePool = [
    "Drama",
    "Comedy",
    "Mystery",
    "Animation",
    "Anime",
    "Kids",
    "Family",
    "Crime",
  ];
  const ratingPool: (string | null)[] = [
    null,
    "TV-Y",
    "TV-PG",
    "TV-14",
    "TV-MA",
    "G",
    "R",
  ];

  // A seeded world: a few titles with random genres, ratings and runtimes (some unairable), and channels that each
  // hold a random subset of the items, some kid, some with anchors, studios or a decade. Every draw is made in the
  // reference's order.
  function randomWorld(random: KotlinRandom): World {
    const lib = new Library();
    const titles: CanonicalId[] = [];
    const count = random.nextInt(4, 30);
    for (let n = 0; n < count; n++) {
      const genres = shuffled(genrePool, random).slice(0, random.nextInt(1, 3));
      const rating = ratingPool[random.nextInt(ratingPool.length)];
      const studios = random.nextInt(4) === 0 ? ["Studio A"] : [];
      const ms =
        random.nextInt(10) === 0
          ? 30_000n
          : HALF_HOUR * BigInt(random.nextInt(1, 8));
      if (random.nextBoolean()) {
        titles.push(lib.film({ ms, genres, rating, studios }));
      } else if (random.nextInt(3) === 0) {
        // An unrated series whose episodes carry different ratings.
        const eps = random.nextInt(2, 15);
        const epRatings = Array.from(
          { length: 3 },
          () => ratingPool[random.nextInt(ratingPool.length)],
        );
        titles.push(lib.show(eps, { epMs: ms, genres, studios, epRatings }));
      } else {
        const eps = random.nextInt(1, 15);
        titles.push(lib.show(eps, { epMs: ms, genres, rating, studios }));
      }
    }
    const channels: CurationChannel[] = [];
    const channelCount = random.nextInt(1, 7);
    for (let i = 0; i < channelCount; i++) {
      const kid = random.nextInt(4) === 0;
      const picked = titles.filter(() => random.nextInt(3) !== 0);
      const anchors = picked
        .filter(() => random.nextInt(6) === 0)
        .map(sourceSeries);
      const themeStudios = random.nextBoolean()
        ? [containsMatcher("Studio A")]
        : [];
      const format = [null, "films", "shortSeries"][random.nextInt(3)] as
        "films" | "shortSeries" | null;
      const animeOnly = random.nextInt(5) === 0;
      const decade =
        !kid && random.nextInt(5) === 0 ? [sourceYearRange(1980, 1989)] : [];
      const number = kid ? 10 + i : 200 + random.nextInt(3) * 10 + i;
      const genres = shuffled(genrePool, random).slice(0, random.nextInt(1, 3));
      channels.push(
        channel(
          kid ? `kid-${i}` : `ch-${i}`,
          number,
          genres,
          lib.itemsOf(picked),
          {
            kid,
            anchors,
            theme: { anchors: [], themeStudios, format, animeOnly },
            extraSources: decade,
          },
        ),
      );
    }
    return { snapshot: lib.snapshot(), channels, titles };
  }

  it("curationNeverAddsAnItem", () => {
    for (let n = 0; n < 200; n++) {
      const world = randomWorld(new KotlinRandom(n));
      const pools = Curation.pools(world.snapshot, world.channels);
      expect(new Set(pools.keys())).toEqual(
        new Set(world.channels.map((c) => c.id)),
      );
      for (const c of world.channels) {
        const pool = poolOf(pools, c);
        const airable = new Set(
          c.pool.filter((i) => isAirable(c.settings, i.runtimeMs, i.kind)),
        );
        assertTrue(
          pool.items.every((i) => airable.has(i)),
          `case ${n}, ${c.id.value}`,
        );
        assertTrue(
          pool.claimed.every((i) => airable.has(i)),
          `case ${n}, ${c.id.value}`,
        );
        const itemIds = pool.items.map((i) => i.id as string);
        expect(itemIds).toEqual([...itemIds].sort());
        const members = titlesOfPool(pool);
        for (const [title] of titleKeepsEntries(pool.keeps)) {
          assertTrue(members.has(title), `case ${n}`);
        }
        const weighted = [...pool.weights.byTitle.keys()];
        for (const title of weighted)
          assertTrue(members.has(title), `case ${n}`);
      }
    }
  });

  it("curationIsIndependentOfInputOrder", () => {
    for (let n = 0; n < 20; n++) {
      const world = randomWorld(new KotlinRandom(1000 + n));
      const shuffle = new KotlinRandom(n);
      const snap2: RuleSnapshot = {
        ...world.snapshot,
        items: shuffled(world.snapshot.items, shuffle),
      };
      const channels2 = shuffled(
        world.channels.map((c) => withPool(c, shuffled(c.pool, shuffle))),
        shuffle,
      );
      const a = Curation.pools(world.snapshot, world.channels);
      const b = Curation.pools(snap2, channels2);
      expect([...b.entries()]).toEqual([...a.entries()]);
      const h1 = Curation.homes(world.snapshot, world.channels);
      const h2 = Curation.homes(snap2, channels2);
      for (const title of world.titles) {
        expect(h2.homeOf(title)).toEqual(h1.homeOf(title));
      }
      for (const c of world.channels) {
        expect(h2.stats(c.id)).toEqual(h1.stats(c.id));
      }
    }
  });

  it("aChannelWithNoHomesTakesNoGuestSpot", () => {
    const lib = new Library();
    const t = lib.show(1, { genres: ["Drama", "Mystery"] });
    const home = channel("ch-h", 100, ["Comedy"], lib.itemsOf([t]), {
      anchors: [sourceSeries(t)],
    });
    // The best fit for t, but it homes nothing, so it must not use up one of t's two spots.
    const empty = channel("ch-e", 201, ["Drama", "Mystery"], lib.itemsOf([t]));
    const guests = Array.from({ length: 2 }, (_, i) => {
      const own = lib.show(10, { genres: ["Drama"] });
      return channel(`ch-g${i}`, 202 + i, ["Drama"], lib.itemsOf([t, own]));
    });
    const pools = Curation.pools(lib.snapshot(), [home, empty, ...guests]);
    expect(poolOf(pools, empty).items).toEqual([]);
    for (const g of guests) {
      expect(titlesOfPool(poolOf(pools, g)).has(t)).toBe(true);
    }
  });

  it("aDecadeChannelAirsGuestsAndIsNotEmptiedByTheThirtyPercentCap", () => {
    const lib = new Library();
    const shows = Array.from({ length: 6 }, () =>
      lib.show(2, { genres: ["Drama"] }),
    );
    // An adult-animation title: a twelfth of the decade's candidate hours, under a quarter, so it is no guest.
    const toon = lib.show(1, { genres: ["Animation"], rating: "TV-MA" });
    const all = [...shows, toon];
    const home = channel("ch-h", 100, ["Comedy"], lib.itemsOf(all), {
      anchors: all.map(sourceSeries),
    });
    const decade = channel("ch-d", 300, ["Drama"], lib.itemsOf(all), {
      extraSources: [EIGHTIES],
    });
    const pool = poolOf(Curation.pools(lib.snapshot(), [home, decade]), decade);
    expect(titlesOfPool(pool)).toEqual(new Set(shows));
    for (const s of shows) expect(titleWeightOf(pool.weights, s)).toBe(1);
  });

  it("decadeStatsQualifyFromItsCandidates", () => {
    const lib = new Library();
    const shows = Array.from({ length: 6 }, () =>
      lib.show(2, { genres: ["Drama"] }),
    );
    const home = channel("ch-h", 100, ["Comedy"], lib.itemsOf(shows), {
      anchors: shows.map(sourceSeries),
    });
    const decade = channel("ch-d", 300, ["Drama"], lib.itemsOf(shows), {
      extraSources: [EIGHTIES],
    });
    const stats = Curation.homes(lib.snapshot(), [home, decade]).stats(
      decade.id,
    );
    expect(stats).toEqual({
      titles: 6,
      totalMs: 12n * HOUR,
      cappedMs: 12n * HOUR,
      anchors: 0,
      qualifies: true,
    });
  });

  it("aGrownUpTitleHomedOnAKidChannelStillGuests", () => {
    const lib = new Library();
    const film = lib.film({ ms: HOUR, genres: ["Drama"] });
    const byItem = [sourceItem(film)];
    const kid = channel("kid-a", 10, ["Kids"], lib.itemsOf([film]), {
      kid: true,
      anchors: byItem,
    });
    const own = lib.show(10, { genres: ["Drama"] });
    const grownUp = channel("ch-g", 200, ["Drama"], lib.itemsOf([film, own]));
    const snap = lib.snapshot();
    expect(Curation.homes(snap, [kid, grownUp]).homeOf(film)).toEqual(kid.id);
    const pool = poolOf(Curation.pools(snap, [kid, grownUp]), grownUp);
    expect(titlesOfPool(pool).has(film)).toBe(true);
    expect(titleWeightOf(pool.weights, film)).toBe(1);
  });

  it("equalGuestsDropTheLaterTitleFirst", () => {
    const lib = new Library();
    const own = lib.show(7, { genres: ["Drama"] });
    const g1 = lib.show(2, { genres: ["Drama"] });
    const g2 = lib.show(2, { genres: ["Drama"] });
    const homesOf = [g1, g2].map((s, i) =>
      channel(`ch-h${i}`, 100 + i, ["Comedy"], lib.itemsOf([s]), {
        anchors: [sourceSeries(s)],
      }),
    );
    const g = channel("ch-g", 200, ["Drama"], lib.itemsOf([own, g1, g2]));
    // 4 guest hours on 7 home hours is over 3/7; dropping one equal guest leaves 2, which fits.
    const pool = poolOf(Curation.pools(lib.snapshot(), [...homesOf, g]), g);
    expect(titlesOfPool(pool)).toEqual(new Set([own, g1]));
  });

  it("removingAChannelChangesNoTitlesFormat", () => {
    const lib = new Library();
    const s = lib.show(0);
    const animeEp = lib.addEpisode(s, ["Anime"]);
    const dramaEp = lib.addEpisode(s, ["Drama"]);
    const animeOnly: Theme = {
      anchors: [],
      themeStudios: [],
      format: null,
      animeOnly: true,
    };
    const x = channel("ch-x", 300, ["Anime"], [animeEp], { theme: animeOnly });
    const y = channel("ch-y", 200, ["Drama"], [dramaEp]);
    const snap = lib.snapshot();
    // The series is anime from the snapshot, whichever channels are curated.
    expect(Curation.homes(snap, [x, y]).homeOf(s)).toEqual(x.id);
    expect(Curation.homes(snap, [y]).homeOf(s)).toBeNull();
    expect(poolOf(Curation.pools(snap, [y]), y).items).toEqual([]);
  });

  it("removingAChannelChangesNoTitlesTone", () => {
    const lib = new Library();
    // An unrated animated series: one episode rated TV-MA airs only on x, the other is TV-PG.
    const s = lib.show(0, { genres: ["Animation"] });
    const maEp = lib.addEpisode(s, ["Animation"], "TV-MA");
    const pgEp = lib.addEpisode(s, ["Animation"], "TV-PG");
    const live = lib.show(3, { genres: ["Drama"] });
    const toon = lib.show(1, { genres: ["Animation"], rating: "TV-MA" });
    const home = channel("ch-a", 100, ["Comedy"], [pgEp], {
      anchors: [sourceSeries(s)],
    });
    // g's homes are a quarter adult animation, so s guests there only while its tone is adult animation.
    const g = channel(
      "ch-g",
      200,
      ["Drama"],
      [pgEp, ...lib.itemsOf([live, toon])],
    );
    const x = channel("ch-x", 300, ["Comedy"], [maEp]);
    const snap = lib.snapshot();
    expect(
      titlesOfPool(poolOf(Curation.pools(snap, [home, g, x]), g)).has(s),
    ).toBe(true);
    expect(
      titlesOfPool(poolOf(Curation.pools(snap, [home, g]), g)).has(s),
    ).toBe(true);
  });

  it("titlesAreBuiltFromEachItemOnce", () => {
    const lib = new Library();
    const s = lib.show(3, { genres: ["Drama"] });
    const f = lib.film({ genres: ["Drama"] });
    const items = lib.itemsOf([s, f]);
    const distinct = distinctItems(Array.from({ length: 100 }, () => items));
    expect(distinct).toEqual(items);

    // A hundred channels sharing one pool give the same homes and stats as the first alone would compute.
    const snap = lib.snapshot();
    const many = Array.from({ length: 100 }, (_, i) =>
      channel(`ch-${i}`, 200 + i, ["Drama"], items),
    );
    const homes = Curation.homes(snap, many);
    const one = Curation.homes(snap, [many[0]]);
    expect(homes.homeOf(s)).toEqual(one.homeOf(s));
    expect(homes.homeOf(f)).toEqual(one.homeOf(f));
    expect(homes.stats(many[0].id)).toEqual(one.stats(many[0].id));
  });

  it("curateGivesThePoolsAndTheHomesOfOneRun", () => {
    const lib = new Library();
    const shared = lib.show(4, { genres: ["Drama", "Mystery"] });
    const own = Array.from({ length: 6 }, () =>
      lib.film({ genres: ["Drama"] }),
    );
    const other = Array.from({ length: 6 }, () =>
      lib.film({ genres: ["Mystery"] }),
    );
    const a = channel("ch-a", 100, ["Drama"], lib.itemsOf([shared, ...own]));
    const b = channel(
      "ch-b",
      200,
      ["Drama", "Mystery"],
      lib.itemsOf([shared, ...other]),
    );
    const snap = lib.snapshot();

    const curated = Curation.curate(snap, [b, a]);

    expect(curated.pools).toEqual(Curation.pools(snap, [a, b]));
    const homes = Curation.homes(snap, [a, b]);
    for (const title of [shared, ...own, ...other]) {
      expect(curated.homes.homeOf(title)).toEqual(homes.homeOf(title));
    }
    expect(curated.homes.stats(a.id)).toEqual(homes.stats(a.id));
  });
});
