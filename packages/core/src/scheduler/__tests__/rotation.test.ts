// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  SLATE,
  programContent,
  type Caps,
  type ScheduleBlock,
} from "../../model/schedule";
import {
  FilmCollections,
  canonicalId,
  type CanonicalId,
  type ScheduleItem,
} from "../../model/types";
import {
  MS_DAY,
  MS_HOUR,
  MS_MINUTE,
  idOf,
  noFilms,
  noWeights,
  rotationTurnsOfADay,
  testSettings,
} from "../../testing/schedulerSupport";
import { forAllCases, type SeededGen } from "../../testing/seededGen";
import {
  groupCap,
  groupId,
  groupKind,
  groupRulesOf,
  type GroupRules,
} from "../groupRules";
import {
  groupKey,
  inGroupKey,
  randomInOrderTurns,
  releaseKey,
  rotationTurns,
  shuffle,
} from "../orderings";
import { cycle as runsCycle } from "../runs";
import { cycle as timelineCycle, layout } from "../timeline";

// Ported from RotationTest.kt.

/** A seeded pool: some series, some single films, and some films in collections. */
interface Pool {
  readonly items: ScheduleItem[];
  readonly collections: Map<CanonicalId, CanonicalId>;
  readonly films: FilmCollections;
}

function film(id: CanonicalId, year: number | null = null): ScheduleItem {
  return {
    id,
    kind: "Movie",
    runtimeMs: 30n * MS_MINUTE,
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate: null,
    productionYear: year,
    seriesId: null,
    seasonNumber: null,
    episodeNumber: null,
  };
}

function episode(
  id: CanonicalId,
  series: CanonicalId,
  number: number,
): ScheduleItem {
  return {
    id,
    kind: "Episode",
    runtimeMs: 30n * MS_MINUTE,
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate: null,
    productionYear: null,
    seriesId: series,
    seasonNumber: 1,
    episodeNumber: number,
  };
}

function id(gen: SeededGen): CanonicalId {
  return canonicalId(gen.hexId());
}

function pool(gen: SeededGen, withCollections: boolean): Pool {
  const items: ScheduleItem[] = [];
  const seriesCount = gen.nextIntIn(0, 6);
  for (let s = 0; s < seriesCount; s++) {
    const series = id(gen);
    const episodes = gen.nextIntIn(1, 8);
    for (let number = 0; number < episodes; number++) {
      items.push(episode(id(gen), series, number + 1));
    }
  }
  const filmCount = gen.nextIntIn(0, 6);
  for (let f = 0; f < filmCount; f++) items.push(film(id(gen)));
  const map = new Map<CanonicalId, CanonicalId>();
  if (withCollections) {
    const collectionCount = gen.nextIntIn(0, 3);
    for (let c = 0; c < collectionCount; c++) {
      const collection = id(gen);
      const members = gen.nextIntIn(1, 5);
      for (let m = 0; m < members; m++) {
        const memberId = id(gen);
        const member = film(
          memberId,
          gen.chance(70) ? 1950 + gen.nextInt(60) : null,
        );
        items.push(member);
        map.set(member.id, collection);
      }
    }
  }
  return { items, collections: map, films: FilmCollections.of(map) };
}

function shuffledBy(items: readonly ScheduleItem[], salt: bigint) {
  return shuffle(items, salt);
}

function groupOf(rules: GroupRules, turn: readonly ScheduleItem[]) {
  return groupId(rules, turn[0]);
}

function byId(a: ScheduleItem, b: ScheduleItem): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

describe("Rotation", () => {
  it("rotationEqualsRandomInOrderWhenCapsEqualBlockLength", () => {
    forAllCases("rotation equals randomInOrder", 0x7001n, 50, (gen) => {
      const items = pool(gen, false).items;
      const seed = gen.nextULong();
      const block = gen.nextIntIn(1, 6);
      expect(
        rotationTurnsOfADay(
          items,
          seed,
          { series: block, film: block },
          groupRulesOf(noFilms(), noWeights()),
        ),
      ).toEqual(randomInOrderTurns(items, seed, block));
    });
  });

  it("eachTurnIsOneGroupAtMostItsCapInTheGroupsOwnOrder", () => {
    forAllCases("turns are one group within the cap", 0x7002n, 300, (gen) => {
      const built = pool(gen, true);
      const rules = groupRulesOf(built.films, noWeights());
      const caps: Caps = {
        series: gen.nextIntIn(1, 5),
        film: gen.nextIntIn(1, 3),
      };
      const turns = rotationTurnsOfADay(
        built.items,
        gen.nextULong(),
        caps,
        rules,
      );

      expect(turns.flat().sort(byId)).toEqual([...built.items].sort(byId));
      const played = new Map<CanonicalId, ScheduleItem[]>();
      for (const turn of turns) {
        expect(turn.length).toBeGreaterThan(0);
        const group = groupOf(rules, turn);
        expect(turn.every((it) => groupId(rules, it) === group)).toBe(true);
        expect(turn.length <= groupCap(rules, turn[0], caps)).toBe(true);
        const held = played.get(group);
        if (held === undefined) played.set(group, [...turn]);
        else held.push(...turn);
      }
      for (const [group, order] of played) {
        const members = built.items.filter(
          (it) => groupId(rules, it) === group,
        );
        let expected: ScheduleItem[];
        switch (groupKind(rules, members[0])) {
          case "Series":
            expected = [...members].sort(inGroupKey);
            break;
          case "Collection":
            expected = [...members].sort(releaseKey);
            break;
          case "Single":
            expected = members;
            break;
        }
        expect(order).toEqual(expected);
      }
    });
  });

  it("aFilmCollectionIsOneGroupInReleaseOrder", () => {
    const collection = idOf("c");
    const undated = film(idOf("1"));
    const y1990 = film(idOf("2"), 1990);
    const y1985 = film(idOf("3"), 1985);
    const films = FilmCollections.of(
      new Map([undated, y1990, y1985].map((it) => [it.id, collection])),
    );

    const rules = groupRulesOf(films, noWeights());
    const turns = rotationTurnsOfADay(
      [undated, y1990, y1985],
      5n,
      { series: 3, film: 3 },
      rules,
    );

    expect(turns).toEqual([[y1985, y1990, undated]]);
  });

  it("aFilmInTwoNamedCollectionsPlaysUnderTheSmallerIdMap", () => {
    const smaller = idOf("a");
    const larger = idOf("b");
    const first = film(idOf("1"));
    const second = film(idOf("2"));
    // The caller resolved the film in both collections to the smaller ID; the rules use the map as given.
    const rules = groupRulesOf(
      FilmCollections.of(
        new Map([
          [first.id, smaller],
          [second.id, larger],
        ]),
      ),
      noWeights(),
    );

    expect(groupId(rules, first)).toBe(smaller);
    expect(groupId(rules, second)).toBe(larger);
    expect(groupKind(rules, first)).toBe("Collection");
    expect(groupKind(rules, film(idOf("3")))).toBe("Single");
  });

  it("capsFollowTheKindOfGroup", () => {
    const series = idOf("5");
    const member = film(idOf("1"));
    const rules = groupRulesOf(
      FilmCollections.of(new Map([[member.id, idOf("c")]])),
      noWeights(),
    );
    const caps: Caps = { series: 4, film: 2 };

    expect(groupCap(rules, episode(idOf("2"), series, 1), caps)).toBe(4);
    expect(groupCap(rules, member, caps)).toBe(2);
    expect(groupCap(rules, film(idOf("3")), caps)).toBe(1);
  });

  it("onlyAFilmIsInACollection", () => {
    const episodeWithoutSeries = {
      ...episode(idOf("1"), idOf("5"), 1),
      seriesId: null,
    };
    const rules = groupRulesOf(
      FilmCollections.of(new Map([[episodeWithoutSeries.id, idOf("c")]])),
      noWeights(),
    );

    expect(groupId(rules, episodeWithoutSeries)).toBe(episodeWithoutSeries.id);
    expect(groupKind(rules, episodeWithoutSeries)).toBe("Single");
  });

  it("aGroupJoiningNeverReordersTheOthers", () => {
    forAllCases("a joiner leaves the others alone", 0x7003n, 100, (gen) => {
      const built = pool(gen, true);
      const rules = groupRulesOf(built.films, noWeights());
      const seed = gen.nextULong();
      const caps: Caps = {
        series: gen.nextIntIn(1, 5),
        film: gen.nextIntIn(1, 3),
      };
      const series = id(gen);
      const collection = id(gen);
      const memberCount = gen.nextIntIn(1, 4);
      const members: ScheduleItem[] = [];
      for (let m = 0; m < memberCount; m++) {
        members.push(film(id(gen), 1950 + gen.nextInt(60)));
      }
      const single = film(id(gen));
      const episodeCount = gen.nextIntIn(1, 6);
      const episodes: ScheduleItem[] = [];
      for (let e = 1; e <= episodeCount; e++) {
        episodes.push(episode(id(gen), series, e));
      }
      const joiners = [episodes, members, [single]];
      const joinedMap = new Map(built.collections);
      for (const member of members) joinedMap.set(member.id, collection);
      const joinedRules = groupRulesOf(
        FilmCollections.of(joinedMap),
        noWeights(),
      );
      const before = rotationTurnsOfADay(built.items, seed, caps, rules);

      for (const joiner of joiners) {
        const joined = rotationTurnsOfADay(
          [...built.items, ...joiner],
          seed,
          caps,
          joinedRules,
        );
        const ids = new Set(joiner.map((it) => it.id));
        expect(
          joined.filter((turn) => turn.every((it) => !ids.has(it.id))),
        ).toEqual(before);
      }
    });
  });

  it("aRotationTurnLongerThanTheEpochIsCutBeforeTheItemThatWouldOverflowIt", () => {
    // Four 10-hour films of one collection, film cap 3, a 24-hour epoch: two films fit (20 h), the third would
    // make 30 h. The next turn of the group continues from the third film.
    const collection = idOf("c");
    const films = [1, 2, 3, 4].map((it) => ({
      ...film(idOf(String(it)), 1990 + it),
      runtimeMs: 10n * MS_HOUR,
    }));
    const rules = groupRulesOf(
      FilmCollections.of(new Map(films.map((it) => [it.id, collection]))),
      noWeights(),
    );

    const turns = rotationTurns(
      films,
      5n,
      { series: 3, film: 3 },
      rules,
      MS_DAY,
    );

    expect(turns).toEqual([films.slice(0, 2), films.slice(2, 4)]);
    // An item longer than the epoch still gets a turn of its own: the left-out rule handles it.
    const huge = { ...films[0], runtimeMs: 30n * MS_HOUR };
    expect(
      rotationTurns([huge], 5n, { series: 3, film: 3 }, rules, MS_DAY),
    ).toEqual([[huge]]);
  });

  it("randomInOrderTurnsAreNotCutByTheEpoch", () => {
    const series = idOf("5");
    const episodes = [1, 2, 3].map((it) => ({
      ...episode(canonicalId(String(it).repeat(32)), series, it),
      runtimeMs: 10n * MS_HOUR,
    }));

    expect(randomInOrderTurns(episodes, 1n, 3)).toEqual([episodes]);
  });

  it("aSingleGroupPlaysStraightThrough", () => {
    const series = idOf("5");
    const episodes = Array.from({ length: 20 }, (_, i) =>
      episode(
        canonicalId((i + 1).toString(16).padStart(32, "0")),
        series,
        i + 1,
      ),
    );

    const turns = rotationTurnsOfADay(
      [...episodes].reverse(),
      3n,
      { series: 3, film: 1 },
      groupRulesOf(noFilms(), noWeights()),
    );

    expect(turns.flat()).toEqual(episodes);
    expect(turns.map((it) => it.length)).toEqual([3, 3, 3, 3, 3, 3, 2]);
  });

  it("adjacentTurnsOfOneGroupOccurOnlyWhenEveryOtherGroupIsUsedUp", () => {
    forAllCases("adjacent turns of a group", 0x7004n, 300, (gen) => {
      const built = pool(gen, true);
      const rules = groupRulesOf(built.films, noWeights());
      const caps: Caps = {
        series: gen.nextIntIn(1, 5),
        film: gen.nextIntIn(1, 3),
      };
      const turns = rotationTurnsOfADay(
        built.items,
        gen.nextULong(),
        caps,
        rules,
      );

      for (let index = 0; index < turns.length - 1; index++) {
        const group = groupOf(rules, turns[index]);
        if (groupOf(rules, turns[index + 1]) !== group) continue;
        const used = new Set(
          turns
            .slice(0, index + 1)
            .flat()
            .map((it) => it.id),
        );
        const others = built.items.filter((it) => groupId(rules, it) !== group);
        expect([
          `turn ${index} repeats its group while another still has items`,
          others.every((it) => used.has(it.id)),
        ]).toEqual([
          `turn ${index} repeats its group while another still has items`,
          true,
        ]);
      }
    });
  });

  it("blockLengthIsIgnoredByRotation", () => {
    forAllCases("rotation ignores blockLength", 0x7005n, 50, (gen) => {
      const built = pool(gen, true);
      const rules = groupRulesOf(built.films, noWeights());
      const seed = gen.nextULong();
      const caps: Caps = {
        series: gen.nextIntIn(1, 5),
        film: gen.nextIntIn(1, 3),
      };

      const runs = (block: number) =>
        runsCycle(
          testSettings({
            orderingMode: "rotation",
            seed,
            blockLength: block,
            caps,
          }),
          built.items,
          7n,
          rules,
        ).map((run) => run.items.map((it) => it.id));

      expect(runs(1)).toEqual(runs(9));
      const turns = rotationTurnsOfADay(built.items, seed, caps, rules);
      expect(runs(1)).toEqual(turns.map((turn) => turn.map((it) => it.id)));
    });
  });

  it("rotationIsAPureFunctionOfThePoolNotItsOrder", () => {
    forAllCases("rotation ignores pool order", 0x7006n, 100, (gen) => {
      const built = pool(gen, true);
      const rules = groupRulesOf(built.films, noWeights());
      const seed = gen.nextULong();
      const caps: Caps = {
        series: gen.nextIntIn(1, 5),
        film: gen.nextIntIn(1, 3),
      };
      const expected = rotationTurnsOfADay(built.items, seed, caps, rules);

      expect(
        rotationTurnsOfADay([...built.items].reverse(), seed, caps, rules),
      ).toEqual(expected);
      expect(
        rotationTurnsOfADay(
          shuffledBy(built.items, gen.nextULong()),
          seed,
          caps,
          rules,
        ),
      ).toEqual(expected);
    });
  });

  it("theRotationWrapMayRepeatAGroupAtTheSeam", () => {
    // Ruling 2: Rotation has no seam rule. The group first in key order has more items than the other, so the last
    // turn of the cycle and the first turn of the next are the same group. That is the expected order, not a bug.
    const a = idOf("a");
    const b = idOf("b");
    const [early, late] = groupKey(9n, a) <= groupKey(9n, b) ? [a, b] : [b, a];
    const items = [
      ...[1, 2, 3].map((it) =>
        episode(canonicalId(String(it).repeat(32)), early, it),
      ),
      episode(idOf("9"), late, 1),
    ];

    const turns = rotationTurnsOfADay(
      items,
      9n,
      { series: 1, film: 1 },
      groupRulesOf(noFilms(), noWeights()),
    );

    expect(turns.map((it) => it[0].seriesId)).toEqual([
      early,
      late,
      early,
      early,
    ]);
    expect(turns[turns.length - 1][0].seriesId).toBe(early);
    expect(turns[0][0].seriesId).toBe(turns[turns.length - 1][0].seriesId);
  });

  it("plannedEndPassedOverUsesTheCollectionGroup", () => {
    const collection = idOf("c");
    const long = { ...film(idOf("1"), 1990), runtimeMs: 90n * MS_MINUTE };
    const short = film(idOf("2"), 1991);
    const items = [long, short];
    // A seed that puts the long film's group first, so its own-group case reaches the short film after it.
    let seed = 1n;
    while (!(groupKey(seed, long.id) < groupKey(seed, short.id))) seed++;
    const settings = testSettings({
      orderingMode: "rotation",
      seed,
      alignToGrid: false,
      caps: { series: 3, film: 1 },
    });
    const dayEnd = 60n * MS_MINUTE;

    function blocks(films: FilmCollections): readonly ScheduleBlock[] {
      const rules = groupRulesOf(films, noWeights());
      const theCycle = timelineCycle(settings, items, 0n, rules);
      return layout(settings, theCycle, 0, 0n, dayEnd, rules).blocks;
    }

    // The long film does not fit and is passed over; its collection mate may not air before it.
    expect(
      blocks(
        FilmCollections.of(
          new Map([
            [long.id, collection],
            [short.id, collection],
          ]),
        ),
      ),
    ).toEqual([{ startMs: 0n, endMs: dayEnd, content: SLATE }]);
    // With no collection each film is its own group, so the short one fills the end.
    expect(blocks(noFilms())).toEqual([
      {
        startMs: 0n,
        endMs: 30n * MS_MINUTE,
        content: programContent(short.id),
      },
      { startMs: 30n * MS_MINUTE, endMs: dayEnd, content: SLATE },
    ]);
  });
});
