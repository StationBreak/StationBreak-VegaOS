// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { Caps, SchedulerSettings } from "../model/schedule";
import {
  FilmCollections,
  canonicalId,
  type CanonicalId,
  type ScheduleItem,
} from "../model/types";
import type { OrderingMode } from "../rules/vocabulary";
import { LONG_AGO, MS_MINUTE, testSettings } from "./schedulerSupport";
import type { SeededGen } from "./seededGen";

// A port of V2Fixtures.kt (a test file in the reference). A generated library for the version 2 orders: shows, films,
// and films in collections. The draws are made in the order the Kotlin makes them.

export interface V2Fixture {
  readonly items: ScheduleItem[];
  readonly films: FilmCollections;
}

const EPISODES_PER_SEASON = 12;
const DATED_PERCENT = 80;
const IN_COLLECTION_PERCENT = 75;
const MIN_FILM_MINUTES = 80;
const FILM_MINUTES_SPREAD = 70;
const EPISODE_MINUTES = [22, 25, 42, 45, 60];

function two(n: number): string {
  return String(n).padStart(2, "0");
}

function date(gen: SeededGen, year: number): string {
  const month = two(1 + gen.nextInt(12));
  const day = two(1 + gen.nextInt(28));
  return `${String(year).padStart(4, "0")}-${month}-${day}`;
}

export function v2Fixture(
  gen: SeededGen,
  series: number,
  episodes: number,
  films: number,
  collections: number,
  episodeMinutes: readonly number[] = EPISODE_MINUTES,
): V2Fixture {
  const items: ScheduleItem[] = [];
  const shows: CanonicalId[] = [];
  for (let index = 0; index < series; index++) {
    shows.push(canonicalId(gen.hexId()));
  }
  for (const show of shows) {
    const first = 1960 + gen.nextInt(60);
    const runtimeMs = BigInt(gen.pick(episodeMinutes)) * MS_MINUTE;
    for (let e = 0; e < episodes; e++) {
      const id = canonicalId(gen.hexId());
      const premiereDate = gen.chance(DATED_PERCENT)
        ? date(gen, first + Math.floor(e / 20))
        : null;
      items.push({
        id,
        kind: "Episode",
        runtimeMs,
        createdAtMs: LONG_AGO,
        deletedAtMs: null,
        premiereDate,
        productionYear: null,
        seriesId: show,
        seasonNumber: 1 + Math.floor(e / EPISODES_PER_SEASON),
        episodeNumber: 1 + (e % EPISODES_PER_SEASON),
      });
    }
  }
  const collectionIds: CanonicalId[] = [];
  for (let index = 0; index < collections; index++) {
    collectionIds.push(canonicalId(gen.hexId()));
  }
  const ofFilm = new Map<CanonicalId, CanonicalId>();
  for (let index = 0; index < films; index++) {
    const id = canonicalId(gen.hexId());
    const runtimeMs =
      BigInt(MIN_FILM_MINUTES + gen.nextInt(FILM_MINUTES_SPREAD)) * MS_MINUTE;
    const premiereDate = gen.chance(DATED_PERCENT)
      ? date(gen, 1950 + gen.nextInt(75))
      : null;
    const productionYear = gen.chance(90) ? 1950 + gen.nextInt(75) : null;
    items.push({
      id,
      kind: "Movie",
      runtimeMs,
      createdAtMs: LONG_AGO,
      deletedAtMs: null,
      premiereDate,
      productionYear,
      seriesId: null,
      seasonNumber: null,
      episodeNumber: null,
    });
    if (collections > 0 && gen.chance(IN_COLLECTION_PERCENT)) {
      ofFilm.set(id, collectionIds[gen.nextInt(collections)]);
    }
  }
  return { items, films: FilmCollections.of(ofFilm) };
}

/** The three version 2 orders (the Kotlin `V2Order`). */
export const V2_ORDERS = ["Rotation", "InOrder", "CappedShuffle"] as const;

export type V2Order = (typeof V2_ORDERS)[number];

/** The three version 2 orders as scheduler settings (1-block runs, a 24-hour day starting at 06:00). */
export function v2Settings(
  order: V2Order,
  seed: bigint,
  aligned: boolean,
  blockLength = 1,
): SchedulerSettings {
  let orderingMode: OrderingMode;
  switch (order) {
    case "Rotation":
      orderingMode = "rotation";
      break;
    case "InOrder":
      orderingMode = "inOrder";
      break;
    case "CappedShuffle":
      orderingMode = "shuffle";
      break;
  }
  const caps: Caps | null = order === "InOrder" ? null : { series: 3, film: 1 };
  return testSettings({
    orderingMode,
    seed,
    blockLength,
    alignToGrid: aligned,
    epochHours: 24,
    startMinuteOfDay: 360,
    caps,
  });
}
