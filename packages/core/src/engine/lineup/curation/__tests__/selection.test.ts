// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../../../model/channelId";
import type { CanonicalId, RuleSnapshot } from "../../../../model/types";
import {
  HOUR,
  Library,
  assertTrue,
  channel,
  sourceSeries,
  sourceYearRange,
} from "../../../../testing/curationFixtures";
import { KotlinRandom, shuffled } from "../../../../synthetic/kotlinRandom";
import {
  CHANNEL_ORDER,
  Curation,
  Homes,
  type ChannelStats,
  type CurationChannel,
  type Homing,
} from "../curation";
import { CurationDefaults } from "../curationDefaults";
import { Selection } from "../selection";

const SCRIPTED_CANDIDATES = 6;

// Ported from SelectionTest.kt.
describe("Selection", () => {
  const qualifying = (lib: Library, genre: string, titles = 6) =>
    lib.itemsOf(
      Array.from({ length: titles }, () => lib.show(3, { genres: [genre] })),
    );

  const stats = (
    titles: number,
    hours: bigint,
    anchors = 0,
    qualifies = true,
  ): ChannelStats => ({
    titles,
    totalMs: hours * HOUR,
    cappedMs: hours * HOUR,
    anchors,
    qualifies,
  });

  // A scripted homing: a channel's stats come from `statsFor` by call number and the channels asked about.
  class Script implements Homing {
    readonly calls: ChannelId[][] = [];

    private known: readonly CurationChannel[] = [];

    private readonly statsFor: (
      call: number,
      channels: readonly CurationChannel[],
    ) => Map<string, ChannelStats>;

    constructor(
      statsFor: (
        call: number,
        channels: readonly CurationChannel[],
      ) => Map<string, ChannelStats>,
    ) {
      this.statsFor = statsFor;
    }

    factory = (
      _snapshot: RuleSnapshot,
      channels: readonly CurationChannel[],
    ): Homing => {
      this.known = channels;
      return this;
    };

    homes(channels: ReadonlySet<ChannelId> | null): Homes {
      const wanted =
        channels === null ? null : new Set([...channels].map((id) => id.value));
      const chosen = this.known.filter(
        (c) => wanted === null || wanted.has(c.id.value),
      );
      const ids = chosen.map((c) => c.id);
      const statsOf = this.statsFor(this.calls.length, chosen);
      this.calls.push(ids);
      return new Homes(
        new Map(),
        [],
        statsOf,
        new Map(ids.map((id) => [id.value, SCRIPTED_CANDIDATES])),
      );
    }
  }

  // `channels.associate { ch -> ch.id to stats }`, keyed by the ID's text.
  const associate = (
    channels: readonly CurationChannel[],
    f: (c: CurationChannel) => ChannelStats,
  ): Map<string, ChannelStats> =>
    new Map(channels.map((c) => [c.id.value, f(c)]));

  const emptySnapshot = new Library().snapshot();

  function bareChannel(
    id: string,
    number: number,
    pool = true,
  ): CurationChannel {
    const lib = new Library();
    return channel(
      id,
      number,
      ["Drama"],
      pool ? lib.itemsOf([lib.show(1)]) : [],
    );
  }

  const none = new Set<ChannelId>();

  it("channelScoreCapsHoursAnchorsAndTitles", () => {
    expect(Selection.channelScore(stats(7, 12n, 2))).toBe(
      1_200n + 1_500n * 2n + 100n * 7n,
    );
    expect(Selection.channelScore(stats(99, 500n, 9))).toBe(
      8_000n + 6_000n + 3_000n,
    );
  });

  it("aNarrowAnchoredChannelBeatsABroadOne", () => {
    const lib = new Library();
    const broadPool = lib.itemsOf(
      Array.from({ length: 10 }, () => lib.show(3, { genres: ["Comedy"] })),
    );
    const narrowShows = Array.from({ length: 6 }, () =>
      lib.show(3, { genres: ["Drama"] }),
    );
    const broad = channel("broad", 100, ["Comedy"], broadPool);
    const narrow = channel("narrow", 200, ["Drama"], lib.itemsOf(narrowShows), {
      anchors: narrowShows.slice(0, 4).map(sourceSeries),
    });
    const picked = Selection.select(
      lib.snapshot(),
      [broad, narrow],
      none,
      none,
      1,
    );
    expect(picked.on).toEqual(new Set([narrow.id]));
    expect(picked.shelf).toEqual(new Map([[broad.id, "belowCap"]]));
  });

  // A real library (not a script): a niche lane of four 2-hour films is chosen; a standard one of the same shelf is
  // shelved too thin. (Dropping a channel only adds homes to the rest, so a niche lane that qualifies in round one
  // cannot fail in a later one; the property test covers that for every lane.)
  it("aNicheLaneOfFourFilmsIsChosenAndAStandardOneIsShelved", () => {
    const lib = new Library();
    const films = Array.from({ length: 4 }, () =>
      lib.film({ genres: ["Western"] }),
    );
    const items = lib.itemsOf(films);
    const niche = channel("niche", 200, ["Western"], items, { bar: "niche" });
    const plain = channel("plain", 201, ["Western"], items);
    const onlyNiche = Selection.select(lib.snapshot(), [niche], none, none, 5);
    expect(onlyNiche.on).toEqual(new Set([niche.id]));
    const onlyPlain = Selection.select(lib.snapshot(), [plain], none, none, 5);
    expect(onlyPlain.on).toEqual(new Set());
    expect(onlyPlain.shelf.get(plain.id)).toBe("tooThin");
  });

  it("theTopFortyEightAreChosenTiesByNumber", () => {
    const lib = new Library();
    const channels = Array.from({ length: 50 }, (_, i) =>
      channel(`ch-${i}`, 100 + i, [`G${i}`], qualifying(lib, `G${i}`)),
    );
    const picked = Selection.select(
      lib.snapshot(),
      [...channels].reverse(),
      none,
      none,
      48,
    );
    expect(picked.on).toEqual(new Set(channels.slice(0, 48).map((c) => c.id)));
    expect(new Set(picked.shelf.keys())).toEqual(
      new Set([channels[48].id, channels[49].id]),
    );
    expect([...picked.shelf.values()].every((r) => r === "belowCap")).toBe(
      true,
    );
  });

  it("aChannelThatLosesItsTitlesAfterRehomingIsDropped", () => {
    const a = bareChannel("a", 100);
    const b = bareChannel("b", 101);
    const c = bareChannel("c", 102);
    // A scripted case: a real library cannot produce a drop (see the property test below). Over everything all
    // three qualify. Re-homed over the chosen two, b no longer does; it is dropped and the
    // next round re-homes over a and c, which take the room.
    const script = new Script((call, channels) =>
      associate(channels, (ch) =>
        stats(
          6,
          200n - BigInt(ch.number),
          0,
          !(call === 1 && ch.id.value === b.id.value),
        ),
      ),
    );
    const picked = Selection.select(
      emptySnapshot,
      [a, b, c],
      none,
      none,
      2,
      new Set(),
      script.factory,
    );
    expect(picked.on).toEqual(new Set([a.id, c.id]));
    expect(picked.shelf.get(b.id)).toBe("tooThin");
  });

  it("eachRoundRehomesOverAllButTheDropped", () => {
    const a = bareChannel("a", 100);
    const b = bareChannel("b", 101);
    const c = bareChannel("c", 102);
    const script = new Script((call, channels) =>
      associate(channels, (ch) =>
        stats(6, 20n, 0, !(call === 1 && ch.id.value === b.id.value)),
      ),
    );
    Selection.select(
      emptySnapshot,
      [c, b, a],
      none,
      none,
      2,
      none,
      script.factory,
    );
    // Round one: all three, then the chosen a and b. Round two: all but b, and the chosen a and c are everything
    // left, so the same homes serve (no second call).
    const want = [
      new Set([a.id, b.id, c.id]),
      new Set([a.id, b.id]),
      new Set([a.id, c.id]),
    ];
    expect(script.calls.map((ids) => new Set(ids))).toEqual(want);
  });

  it("aPinnedChannelIsNeverDropped", () => {
    const a = bareChannel("a", 100);
    const b = bareChannel("b", 101);
    const c = bareChannel("c", 102);
    // The pinned b qualifies in the first homing and fails in the second, beside the chosen a and c (scripted).
    const script = new Script((call, channels) =>
      associate(channels, (ch) =>
        stats(6, 20n, 0, !(call === 1 && ch.id.value === b.id.value)),
      ),
    );
    const picked = Selection.select(
      emptySnapshot,
      [a, b, c],
      new Set([b.id]),
      none,
      1,
      new Set(),
      script.factory,
    );
    expect(picked.on).toEqual(new Set([a.id, b.id]));
    expect(script.calls.length).toBe(2);
    expect(picked.shelf.get(c.id)).toBe("belowCap");
  });

  // The pin moves between rounds (scripted, as a real library cannot drop a channel): round one, the pin p sits outside
  // the top two and costs no place; the best free channel a then fails the re-homing and is dropped; round two re-homes
  // without a, p now scores into the top, takes a place, and the next free channel c is not picked.
  it("aPinnedChannelLiftedIntoTheTopBetweenRoundsTakesThePlaceOfTheNextFreeChannel", () => {
    const a = bareChannel("a", 100);
    const b = bareChannel("b", 101);
    const c = bareChannel("c", 102);
    const p = bareChannel("p", 103);
    const script = new Script((call, channels) =>
      associate(channels, (ch) => {
        let hours: bigint;
        if (ch.id.value === a.id.value) hours = 70n;
        else if (ch.id.value === b.id.value) hours = 60n;
        else if (ch.id.value === c.id.value) hours = 50n;
        else hours = call < 2 ? 30n : 65n;
        return stats(6, hours, 0, !(call === 1 && ch.id.value === a.id.value));
      }),
    );
    const picked = Selection.select(
      emptySnapshot,
      [a, b, c, p],
      new Set([p.id]),
      none,
      2,
      new Set(),
      script.factory,
    );
    expect(picked.on).toEqual(new Set([b.id, p.id]));
    expect(picked.shelf.get(a.id)).toBe("tooThin");
    expect(picked.shelf.get(c.id)).toBe("belowCap");
    // two rounds: all and chosen, then all but a and chosen
    expect(script.calls.length).toBe(4);
  });

  it("itStopsAfterSixRounds", () => {
    const channels = Array.from({ length: 8 }, (_, i) =>
      bareChannel(`ch-${i}`, 100 + i),
    );
    // The best channel always fails the re-homing over the chosen set, so one is dropped every round, for ever.
    const script = new Script((call, chans) =>
      associate(chans, (ch) =>
        stats(6, 50n - BigInt(ch.number - 100), 0, call % 2 === 0),
      ),
    );
    const picked = Selection.select(
      emptySnapshot,
      channels,
      none,
      none,
      1,
      new Set(),
      script.factory,
    );
    // Two homings a round, six rounds; the set of the last round stands.
    expect(script.calls.length).toBe(2 * CurationDefaults.ROUNDS);
    expect(picked.on).toEqual(
      new Set([channels[CurationDefaults.ROUNDS - 1].id]),
    );
  });

  it("shelfReasonsAreEmptyThinBelowCapAndOptIn", () => {
    const lib = new Library();
    const good = channel("good", 100, ["Drama"], qualifying(lib, "Drama"));
    const over = channel("over", 101, ["Comedy"], qualifying(lib, "Comedy"));
    const thin = channel(
      "thin",
      102,
      ["Mystery"],
      qualifying(lib, "Mystery", 2),
    );
    const empty = channel("empty", 103, ["Western"], []);
    const opt = channel("opt", 104, ["Horror"], qualifying(lib, "Horror"));
    const picked = Selection.select(
      lib.snapshot(),
      [opt, empty, thin, over, good],
      none,
      new Set([opt.id]),
      1,
    );
    expect(picked.on).toEqual(new Set([good.id]));
    expect(picked.shelf).toEqual(
      new Map([
        [over.id, "belowCap"],
        [thin.id, "tooThin"],
        [empty.id, "empty"],
        [opt.id, "optIn"],
      ]),
    );
  });

  it("anOptInChannelIsOnOnlyWhenPinnedAndTakesNoTitlesOtherwise", () => {
    const lib = new Library();
    const shows = Array.from({ length: 6 }, () =>
      lib.show(3, { genres: ["Drama"] }),
    );
    const pool = lib.itemsOf(shows);
    const plain = channel("plain", 100, ["Drama"], pool);
    const opt = channel("opt", 101, ["Drama"], pool, {
      anchors: shows.map(sourceSeries),
    });
    const snap = lib.snapshot();
    const unpinned = Selection.select(
      snap,
      [plain, opt],
      none,
      new Set([opt.id]),
      5,
    );
    expect(unpinned.on).toEqual(new Set([plain.id]));
    expect(unpinned.shelf.get(opt.id)).toBe("optIn");
    const pinned = Selection.select(
      snap,
      [plain, opt],
      new Set([opt.id]),
      new Set([opt.id]),
      5,
    );
    expect(pinned.on.has(opt.id)).toBe(true);
    expect(pinned.shelf.has(opt.id)).toBe(false);
  });

  it("aLibraryWithOnlyGenresStillFillsTheLineup", () => {
    const lib = new Library();
    const genres = [
      "Drama",
      "Comedy",
      "Mystery",
      "Western",
      "Horror",
      "Documentary",
      "Music",
      "Crime",
    ];
    const channels = genres.map((g, i) =>
      channel(`g-${i}`, 100 + i, [g], qualifying(lib, g, 7)),
    );
    const picked = Selection.select(lib.snapshot(), channels, none, none, 48);
    expect(picked.on).toEqual(new Set(channels.map((c) => c.id)));
    expect(picked.shelf.size).toBe(0);
  });

  // Five channels in genres of their own that fill, the earlier the stronger: 10, 9, 8, 7 and 6 titles.
  const ranked = (lib: Library): CurationChannel[] =>
    Array.from({ length: 5 }, (_, i) =>
      channel(`c${i}`, 100 + i, [`G${i}`], qualifying(lib, `G${i}`, 10 - i)),
    );

  // The seat rule (#785): pinned channels are ranked with the free ones. One in the top room uses a place; one outside it,
  // or one that does not qualify, is on and costs none.
  it("aPinnedChannelInsideTheTopUsesAPlace", () => {
    const lib = new Library();
    const c = ranked(lib);
    const picked = Selection.select(
      lib.snapshot(),
      c,
      new Set([c[1].id]),
      none,
      3,
    );
    expect(picked.on).toEqual(new Set([c[0].id, c[1].id, c[2].id]));
    expect(new Set(picked.shelf.keys())).toEqual(new Set([c[3].id, c[4].id]));
  });

  it("aPinnedChannelOutsideTheTopCostsNoPlace", () => {
    const lib = new Library();
    const c = ranked(lib);
    const picked = Selection.select(
      lib.snapshot(),
      c,
      new Set([c[4].id]),
      none,
      3,
    );
    // the three best free ones and the pin
    expect(picked.on).toEqual(new Set([c[0].id, c[1].id, c[2].id, c[4].id]));
    expect(new Set(picked.shelf.keys())).toEqual(new Set([c[3].id]));
  });

  it("aPinnedChannelThatDoesNotQualifyCostsNoPlace", () => {
    const lib = new Library();
    const c = ranked(lib);
    const thin = channel("thin", 110, ["Thin"], qualifying(lib, "Thin", 2));
    const picked = Selection.select(
      lib.snapshot(),
      [...c, thin],
      new Set([thin.id]),
      none,
      3,
    );
    expect(picked.on).toEqual(new Set([c[0].id, c[1].id, c[2].id, thin.id]));
  });

  it("aPinnedOptInChannelTakesPartInTheHomingButNeverInTheRanking", () => {
    const lib = new Library();
    const c = ranked(lib);
    // It heads every order (20 titles), so were it ranked it would take one of the three places.
    const opt = channel("opt", 110, ["Opt"], qualifying(lib, "Opt", 20));
    const picked = Selection.select(
      lib.snapshot(),
      [...c, opt],
      new Set([opt.id]),
      new Set([opt.id]),
      3,
    );
    // the pin sits on top, the places stay free
    expect(picked.on).toEqual(new Set([c[0].id, c[1].id, c[2].id, opt.id]));

    // It takes part in the homing: it holds every title of a free channel's genre and leaves it too thin.
    const shows = Array.from({ length: 6 }, () =>
      lib.show(3, { genres: ["Drama"] }),
    );
    const plain = channel("plain", 120, ["Drama"], lib.itemsOf(shows));
    const holder = channel("holder", 115, ["Drama"], lib.itemsOf(shows), {
      anchors: shows.map(sourceSeries),
    });
    const thinned = Selection.select(
      lib.snapshot(),
      [plain, holder],
      new Set([holder.id]),
      new Set([holder.id]),
      3,
    );
    expect(thinned.on).toEqual(new Set([holder.id]));
    expect(thinned.shelf.get(plain.id)).toBe("tooThin");
  });

  // The viewer's added channel is pinned and unranked: on at any score, never in the ranking, so it takes no place and
  // leaves the room to the free channels.
  it("anUnrankedPinTakesNoPlaceWhereverItsScoreFalls", () => {
    const lib = new Library();
    const c = ranked(lib);
    const strong = channel(
      "strong",
      110,
      ["Strong"],
      qualifying(lib, "Strong", 20),
    );
    const weak = channel("weak", 111, ["Weak"], qualifying(lib, "Weak", 7));
    for (const added of [strong, weak]) {
      const pin = new Set([added.id]);
      const picked = Selection.select(
        lib.snapshot(),
        [...c, added],
        pin,
        none,
        3,
        pin,
      );
      // the three places stay free
      expect(picked.on).toEqual(new Set([c[0].id, c[1].id, c[2].id, added.id]));
    }
    // A pin that is not unranked and in the top takes a place.
    const rankedPin = Selection.select(
      lib.snapshot(),
      [...c, strong],
      new Set([strong.id]),
      none,
      3,
    );
    expect(rankedPin.on).toEqual(new Set([strong.id, c[0].id, c[1].id]));
  });

  // The unranked set is the opt-in set of a pinned channel by another name: the same selection.
  it("unrankedGivesTheSelectionOfAPinnedOptInChannel", () => {
    const lib = new Library();
    const c = ranked(lib);
    const opt = channel("opt", 110, ["Opt"], qualifying(lib, "Opt", 20));
    const viaOptIn = Selection.select(
      lib.snapshot(),
      [...c, opt],
      new Set([opt.id]),
      new Set([opt.id]),
      3,
    );
    const viaUnranked = Selection.select(
      lib.snapshot(),
      [...c, opt],
      new Set([opt.id]),
      none,
      3,
      new Set([opt.id]),
    );
    expect(viaUnranked.on).toEqual(viaOptIn.on);
    expect(viaUnranked.shelf).toEqual(viaOptIn.shelf);
  });

  // A homing that counts how often it is asked, to see how many rounds a selection took.
  class CountingHoming implements Homing {
    calls = 0;

    private readonly inner: Homing;

    constructor(inner: Homing) {
      this.inner = inner;
    }

    homes(channels: ReadonlySet<ChannelId> | null): Homes {
      this.calls++;
      return this.inner.homes(channels);
    }
  }

  // The ranking oracle (a one-round check: it reuses channelScore and CHANNEL_ORDER, so it pins the ranking rule, not the
  // settling of the rounds, which the scripted test above covers): with the homing never dropping a channel (the property
  // below), the result is the pinned channels plus the free ones in the top room of one order of every qualifying
  // channel, pinned and free alike, the pinned opt-in ones left out of it. Seeded, over generated libraries and pin sets.
  it("theResultMatchesOneOrderOfPinnedAndFreeChannelsAndIsDeterministic", () => {
    let inTopCases = 0;
    let outsideCases = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const random = new KotlinRandom(seed);
      const lib = new Library();
      const genres = ["Drama", "Comedy", "Mystery", "Crime"];
      const shows = Array.from({ length: 40 }, () =>
        lib.show(1 + random.nextInt(3), {
          genres: [genres[random.nextInt(4)] as string],
        }),
      );
      const channels = Array.from({ length: 9 }, (_, i) => {
        const chosen = shows
          .filter(() => random.nextInt(3) !== 0)
          .slice(0, 2 + random.nextInt(30));
        return channel(
          `ch-${i}`,
          100 + i,
          [genres[i % genres.length] as string],
          lib.itemsOf([...new Set(chosen)]),
        );
      });
      const snap = lib.snapshot();
      const pinned = new Set(
        channels.filter(() => random.nextInt(3) === 0).map((c) => c.id),
      );
      const optIn = new Set(
        channels
          .filter((c) => pinned.has(c.id) && random.nextBoolean())
          .map((c) => c.id),
      );
      const room = random.nextInt(1, 4);

      const countings: CountingHoming[] = [];
      const got = Selection.select(
        snap,
        channels,
        pinned,
        optIn,
        room,
        new Set(),
        (s, c) => {
          const counting = new CountingHoming(Curation.homing(s, c));
          countings.push(counting);
          return counting;
        },
      );
      // One round: the homing over everything and, unless everything was chosen, over the chosen set.
      assertTrue(
        (countings[0] as CountingHoming).calls <= 2,
        `seed ${seed}: more than one round`,
      );

      const homes = Curation.homes(snap, channels);
      const order = channels
        .filter((c) => !optIn.has(c.id) && homes.stats(c.id).qualifies)
        .sort((a, b) => {
          const scoreA = Selection.channelScore(homes.stats(a.id));
          const scoreB = Selection.channelScore(homes.stats(b.id));
          if (scoreB !== scoreA) return scoreB < scoreA ? -1 : 1;
          return CHANNEL_ORDER(a, b);
        });
      const top = new Set(order.slice(0, room).map((c) => c.id.value));
      const pinnedValues = new Set([...pinned].map((id) => id.value));
      const expected = new Set([
        ...pinnedValues,
        ...[...top].filter((v) => !pinnedValues.has(v)),
      ]);
      expect({ seed, on: new Set([...got.on].map((id) => id.value)) }).toEqual({
        seed,
        on: expected,
      });
      const inTopPins = [...top].filter((v) => pinnedValues.has(v)).length;
      if (inTopPins > 0) inTopCases++;
      if (order.slice(room).some((c) => pinnedValues.has(c.id.value))) {
        outsideCases++;
      }
      const freePicks = [...got.on].filter((id) => !pinned.has(id)).length;
      assertTrue(
        freePicks + inTopPins <= room,
        `seed ${seed}: free picks and in-top pins in the room`,
      );
      for (let shuffle = 1; shuffle <= 3; shuffle++) {
        const again = Selection.select(
          snap,
          shuffled(channels, new KotlinRandom(seed * 31 + shuffle)),
          pinned,
          optIn,
          room,
        );
        expect(again.on).toEqual(got.on); // seed: deterministic
        expect(again.shelf).toEqual(got.shelf);
      }
    }
    // The generator must reach both sides of the top, or the oracle proves little.
    assertTrue(
      inTopCases > 10,
      `seeds with a pinned channel in the top: ${inTopCases}`,
    );
    assertTrue(
      outsideCases > 10,
      `seeds with a pinned channel outside the top: ${outsideCases}`,
    );
  });

  it("aGuestOnlyChannelCanBeSelected", () => {
    const lib = new Library();
    const shows = Array.from({ length: 6 }, () =>
      lib.show(3, { genres: ["Drama"] }),
    );
    const pool = lib.itemsOf(shows);
    const decade = channel("decade", 300, [], pool, {
      extraSources: [sourceYearRange(1980, 1989)],
    });
    const picked = Selection.select(lib.snapshot(), [decade], none, none, 5);
    expect(picked.on).toEqual(new Set([decade.id]));
  });

  it("selectionIsDeterministic", () => {
    const lib = new Library();
    const channels = Array.from({ length: 12 }, (_, i) =>
      // Shared shows make homing matter; equal sizes make ties.
      channel(
        `ch-${i}`,
        100 + i,
        [`G${i % 3}`],
        qualifying(lib, `G${i % 3}`, 6 + (i % 2)),
      ),
    );
    const snap = lib.snapshot();
    const pinned = new Set([channels[5].id]);
    const optIn = new Set([channels[2].id]);
    const want = Selection.select(snap, channels, pinned, optIn, 4);
    for (let seed = 1; seed <= 5; seed++) {
      const got = Selection.select(
        snap,
        shuffled(channels, new KotlinRandom(seed)),
        pinned,
        optIn,
        4,
      );
      expect(got.on).toEqual(want.on);
      expect(got.shelf).toEqual(want.shelf);
    }
  });

  it("aChannelWithNothingAirableShelvesAsEmpty", () => {
    const lib = new Library();
    const tiny = channel(
      "tiny",
      100,
      ["Drama"],
      lib.itemsOf(
        Array.from({ length: 8 }, () =>
          lib.show(2, { epMs: 30_000n, genres: ["Drama"] }),
        ),
      ),
    );
    const picked = Selection.select(lib.snapshot(), [tiny], none, none, 5);
    expect(picked.shelf).toEqual(new Map([[tiny.id, "empty"]]));
  });

  it("aChannelWhoseTitlesAreAllAnimeTurnedAwayShelvesAsEmpty", () => {
    const lib = new Library();
    const pool = lib.itemsOf(
      Array.from({ length: 8 }, () => lib.show(3, { genres: ["Anime"] })),
    );
    const anime = channel("plain", 100, ["Anime"], pool);
    const picked = Selection.select(lib.snapshot(), [anime], none, none, 5);
    expect(picked.shelf).toEqual(new Map([[anime.id, "empty"]]));
  });

  it("aDecadeChannelStillQualifiesWhenARegularChannelTakesEveryHome", () => {
    const lib = new Library();
    const shows = Array.from({ length: 7 }, () =>
      lib.show(3, { genres: ["Drama"] }),
    );
    const pool = lib.itemsOf(shows);
    const regular = channel("regular", 100, ["Drama"], pool);
    const decade = channel("decade", 300, [], pool, {
      extraSources: [sourceYearRange(1980, 1989)],
    });
    const snap = lib.snapshot();
    const homes = Curation.homes(snap, [regular, decade]);
    expect(
      shows.every((s) => homes.homeOf(s)?.value === regular.id.value),
    ).toBe(true);
    expect(homes.stats(decade.id).qualifies).toBe(true);
    const picked = Selection.select(snap, [regular, decade], none, none, 5);
    expect(picked.on).toEqual(new Set([regular.id, decade.id]));
  });

  it("severalKidChannelsShareTheKidPoolAndEachQualifies", () => {
    const lib = new Library();
    const pool = lib.itemsOf(
      Array.from({ length: 5 }, () =>
        lib.show(3, { genres: ["Family"], rating: "G" }),
      ),
    );
    const kids = Array.from({ length: 3 }, (_, i) =>
      channel(`kid-${i}`, 10 + i, ["Family"], pool, { kid: true }),
    );
    const snap = lib.snapshot();
    const homes = Curation.homes(snap, kids);
    expect(kids.every((k) => homes.stats(k.id).qualifies)).toBe(true);
    expect(Selection.select(snap, kids, none, none, 5).on).toEqual(
      new Set(kids.map((k) => k.id)),
    );
  });

  it("theResultsAreInChannelNumberOrder", () => {
    const lib = new Library();
    const channels = Array.from({ length: 5 }, (_, i) =>
      channel(
        `ch-${i}`,
        100 + i,
        [`G${i}`],
        qualifying(lib, `G${i}`, i === 4 ? 2 : 6),
      ),
    );
    const picked = Selection.select(
      lib.snapshot(),
      [...channels].reverse(),
      none,
      new Set([channels[0].id]),
      2,
    );
    expect([...picked.on]).toEqual([channels[1].id, channels[2].id]);
    expect([...picked.shelf.keys()]).toEqual([
      channels[0].id,
      channels[3].id,
      channels[4].id,
    ]);
  });

  // The homing property (see Selection): over any subset holding a channel, its titles and capped hours never fall,
  // and everything select chooses still qualifies over the chosen set. Seeded, over generated libraries.
  it("removingChannelsNeverShrinksAChannelAndSelectionNeverDrops", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const random = new KotlinRandom(seed);
      const lib = new Library();
      const genres = ["Drama", "Comedy", "Mystery", "Crime"];
      const showGenres = new Map<CanonicalId, readonly string[]>();
      const shows: CanonicalId[] = [];
      for (let n = 0; n < 40; n++) {
        const own = shuffled(genres, random).slice(0, 1 + random.nextInt(2));
        const eps = 1 + random.nextInt(4);
        const epMs = HOUR / BigInt(1 + random.nextInt(2));
        const id = lib.show(eps, { epMs, genres: own });
        showGenres.set(id, own);
        shows.push(id);
      }
      const kidShows = Array.from({ length: 8 }, () =>
        lib.show(3, { genres: ["Family"], rating: "G" }),
      );
      const byGenre = new Map(
        genres.map((g) => [
          g,
          shows.filter((s) =>
            (showGenres.get(s) as readonly string[]).includes(g),
          ),
        ]),
      );
      const channels: CurationChannel[] = [];
      for (let i = 0; i < 7; i++) {
        const g = genres[i % genres.length];
        const picked = [
          ...(byGenre.get(g) as CanonicalId[]),
          ...shows.filter(() => random.nextInt(3) === 0),
        ];
        const anchored = random.nextBoolean() && picked.length > 0;
        const anchors = anchored ? [sourceSeries(picked[0])] : [];
        const decade = i === 6;
        channels.push(
          channel(
            `ch-${i}`,
            100 + i,
            decade ? [] : [g],
            lib.itemsOf([...new Set(picked)]),
            {
              anchors,
              extraSources: decade ? [sourceYearRange(1980, 1989)] : [],
            },
          ),
        );
      }
      channels.push(
        channel("kid-a", 10, ["Family"], lib.itemsOf(kidShows), { kid: true }),
      );
      channels.push(
        channel("kid-b", 11, ["Family"], lib.itemsOf(kidShows.slice(0, 6)), {
          kid: true,
        }),
      );
      const snap = lib.snapshot();
      const whole = Curation.homes(snap, channels);
      const homing = Curation.homing(snap, channels);
      for (let r = 0; r < 6; r++) {
        const subset = channels.filter(() => random.nextBoolean());
        const ids = new Set(subset.map((c) => c.id));
        const over = homing.homes(ids);
        const fresh = Curation.homes(snap, subset);
        for (const c of subset) {
          expect(over.stats(c.id)).toEqual(fresh.stats(c.id)); // seed: reused lanes equal a fresh run
          assertTrue(
            over.stats(c.id).titles >= whole.stats(c.id).titles,
            `seed ${seed} titles`,
          );
          assertTrue(
            over.stats(c.id).cappedMs >= whole.stats(c.id).cappedMs,
            `seed ${seed} hours`,
          );
        }
      }
      const room = random.nextInt(1, 6);
      const chosen = Selection.select(snap, channels, none, none, room).on;
      const over = Curation.homes(
        snap,
        channels.filter((c) => chosen.has(c.id)),
      );
      assertTrue(
        [...chosen].every((id) => over.stats(id).qualifies),
        `seed ${seed}: a chosen channel still qualifies`,
      );
    }
  });
});
