// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { Caps, SchedulerSettings } from "../../model/schedule";
import {
  FilmCollections,
  ModelError,
  canonicalId,
  type CanonicalId,
  type ScheduleItem,
} from "../../model/types";
import {
  MS_DAY,
  MS_MINUTE,
  idOf,
  noFilms,
  noKeeps,
  noWeights,
  rotationTurnsOfADay,
  testSettings,
} from "../../testing/schedulerSupport";
import { buildDay } from "../day";
import { inputsOf } from "../epochPool";
import { groupRulesOf } from "../groupRules";

// Ported from V2DayTest.kt.

const collection: CanonicalId = idOf("c");

function episodeId(series: string, number: number): CanonicalId {
  return canonicalId(series.repeat(30) + `0${number}`);
}

function item(
  id: CanonicalId,
  series: CanonicalId | null,
  year: number | null,
  episode: number | null = null,
): ScheduleItem {
  return {
    id,
    kind: series === null ? "Movie" : "Episode",
    runtimeMs: 30n * MS_MINUTE,
    createdAtMs: -MS_DAY,
    deletedAtMs: null,
    premiereDate: null,
    productionYear: year,
    seriesId: series,
    seasonNumber: episode === null ? null : 1,
    episodeNumber: episode,
  };
}

const films: ScheduleItem[] = [1, 2, 3].map((it) =>
  item(idOf(String(it)), null, 1990 + it),
);
const showA: ScheduleItem[] = [1, 2, 3].map((it) =>
  item(episodeId("a", it), idOf("a"), null, it),
);
const showB: ScheduleItem[] = [1, 2, 3].map((it) =>
  item(episodeId("b", it), idOf("b"), null, it),
);
const pool: ScheduleItem[] = [...films, ...showA, ...showB];
const map: FilmCollections = FilmCollections.of(
  new Map(films.map((it) => [it.id, collection])),
);

function rotation(film: number): SchedulerSettings {
  return testSettings({
    orderingMode: "rotation",
    seed: 7n,
    alignToGrid: false,
    caps: { series: 3, film },
  });
}

function programs(settings: SchedulerSettings, filmMap: FilmCollections) {
  return buildDay(
    settings,
    pool,
    1n,
    filmMap,
    noWeights(),
    noKeeps(),
  ).blocks.map((it) => {
    if (it.content.kind !== "Program") throw new Error("not a program");
    return it.content.itemId;
  });
}

describe("V2Day", () => {
  it("aMapGroupsFilmsInRotation", () => {
    for (const filmCap of [1, 3]) {
      const settings = rotation(filmCap);
      const turns = rotationTurnsOfADay(
        pool,
        settings.seed,
        settings.caps as Caps,
        groupRulesOf(map, noWeights()),
      );
      const cycle = turns.flat().map((it) => it.id);
      const aired = programs(settings, map);

      // A day of a continuous playout is the cycle, repeated, from some run: a rotation of it.
      const matches = cycle.some((_, k) =>
        aired.every((id, it) => id === cycle[(k + it) % cycle.length]),
      );
      if (filmCap === 3) {
        // The map changes the day.
        expect(aired).not.toEqual(programs(settings, noFilms()));
      }
      // The day follows the rotation with the collection as one group.
      expect([`film cap ${filmCap}`, matches]).toEqual([
        `film cap ${filmCap}`,
        true,
      ]);
    }
    const filmIds = new Set(films.map((it) => it.id));
    const capThree = rotationTurnsOfADay(
      pool,
      7n,
      { series: 3, film: 3 },
      groupRulesOf(map, noWeights()),
    );
    // Three films in one turn.
    expect(
      capThree.some(
        (turn) =>
          JSON.stringify(turn.map((it) => it.id)) ===
          JSON.stringify(films.map((it) => it.id)),
      ),
    ).toBe(true);
    const unmapped = rotationTurnsOfADay(
      pool,
      7n,
      { series: 3, film: 3 },
      groupRulesOf(noFilms(), noWeights()),
    );
    // No map, no group.
    expect(
      unmapped.every(
        (turn) =>
          !(
            turn.length === films.length &&
            turn.every((it) => filmIds.has(it.id))
          ),
      ),
    ).toBe(true);
    const capOne = rotationTurnsOfADay(
      pool,
      7n,
      { series: 3, film: 1 },
      groupRulesOf(map, noWeights()),
    );
    // One film per turn.
    expect(
      capOne.every(
        (turn) => !(turn.length > 1 && turn.every((it) => filmIds.has(it.id))),
      ),
    ).toBe(true);
  });

  it("anInputErrorStillThrowsBeforeBuilding", () => {
    const settings = rotation(1);

    // A duplicate ID is the model's own error; a time out of range is a RangeError (the Kotlin `require` twice).
    expect(() =>
      buildDay(settings, [...pool, films[0]], 1n, map, noWeights(), noKeeps()),
    ).toThrow(ModelError);
    expect(() =>
      buildDay(
        settings,
        [{ ...films[0], createdAtMs: 9_223_372_036_854_775_807n }],
        1n,
        map,
        noWeights(),
        noKeeps(),
      ),
    ).toThrow(RangeError);
  });

  it("epochPoolInputsDifferByRuntimeFilter", () => {
    const plain = testSettings();
    const filtered = testSettings({
      runtimeFilter: {
        minMs: 10n * MS_MINUTE,
        maxMs: null,
        episodeMinMs: null,
        episodeMaxMs: null,
        movieMinMs: null,
        movieMaxMs: null,
      },
    });

    expect(inputsOf(filtered)).not.toEqual(inputsOf(plain));
    expect(inputsOf(testSettings({ graceHours: 2 }))).not.toEqual(
      inputsOf(plain),
    );
    expect(inputsOf(testSettings({ seed: 99n, blockLength: 4 }))).toEqual(
      inputsOf(plain),
    );
  });
});
