// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { NO_EXTRAS, type ChannelRules } from "../../../rules/types";
import {
  TITLE_KEEPS_NONE,
  TITLE_WEIGHTS_NONE,
  titleKeepsOf,
} from "../../../model/schedule";
import { FilmCollections, type ScheduleItem } from "../../../model/types";
import { dayPool } from "../../../scheduler/epochPool";
import { buildWindowedDay } from "../../../scheduler/day";
import { layoutTail } from "../../../scheduler/dayTail";
import { epochStart } from "../../../scheduler/epochs";
import { idOf } from "../../../testing/snapshots";
import { runSync } from "../../../engine/stepping";
import { dayRestorer, scheduledAt } from "../channelDays";
import { createLineup, createLineupChannel, customSource } from "../lineup";
import {
  encodeDaysSteps,
  readBodySteps,
  readHeaderSteps,
  type DayKey,
} from "../persistedDays";
import { StarterCatalog } from "../starterCatalog";

// Ported from PassesKeepsTest.kt: a share-capped curated channel at rules format 6. The period of a pass counts the capped
// series at its cap, so the built day, a repair's tail and a day restored from disk must all be given the same keeps,
// and the already windowed pool is not windowed again.

const MINUTE = 60_000n;
const ADDED_MS = 0n;
const series = idOf(900);
const AT = 1_796_000_000_000n;

function item(
  id: number,
  minutes: bigint,
  episodeNumber: number | null,
): ScheduleItem {
  return {
    id: idOf(id),
    kind: episodeNumber === null ? "Movie" : "Episode",
    runtimeMs: minutes * MINUTE,
    createdAtMs: ADDED_MS,
    deletedAtMs: null,
    premiereDate: null,
    productionYear: null,
    seriesId: episodeNumber === null ? null : series,
    seasonNumber: episodeNumber === null ? null : 1,
    episodeNumber,
  };
}

// 40 episodes of 45 minutes, kept to 20 hours, and 28 one-hour films and a 15-minute one: with the series at its cap the
// pass crosses the second epoch.
const pool = [
  ...Array.from({ length: 40 }, (_, i) => item(1001 + i, 45n, i + 1)),
  ...Array.from({ length: 28 }, (_, i) => item(2001 + i, 60n, null)),
  item(2100, 15n, null),
].sort((a, b) => (a.id < b.id ? -1 : 1));
const keeps = titleKeepsOf(new Map([[series, 20n * 60n * MINUTE]]));
const noFilms = FilmCollections.of(new Map());

const rules: ChannelRules = {
  formatVersion: 6,
  name: null,
  seed: 7n,
  sources: [{ kind: "genre", name: "Comedy", extras: NO_EXTRAS }],
  exclusions: null,
  maxRating: null,
  ordering: {
    mode: "curated",
    caps: null,
    repeatGapMinutes: null,
    pairUpToMinutes: null,
    extras: NO_EXTRAS,
  },
  timing: {
    blockLength: null,
    alignToGrid: false,
    epochHours: null,
    graceHours: null,
    gridMinutes: null,
    minRuntimeSeconds: null,
    broadcastDay: { utcOffsetMinutes: 0, start: null, extras: NO_EXTRAS },
    extras: NO_EXTRAS,
  },
  filler: null,
  filters: null,
  extras: NO_EXTRAS,
};

const lineup = createLineup({
  serverId: idOf(0x5e),
  userId: idOf(0x5f),
  catalogVersion: StarterCatalog.VERSION,
  utcOffsetMinutes: 0,
  finalised: true,
  channels: [
    createLineupChannel({
      id: { idKind: "ChannelId", value: "custom:passes" },
      defaultNumber: 110,
      numberOverride: null,
      nameOverride: null,
      state: "on",
      source: customSource(rules),
      onSinceMs: 0n,
    }),
  ],
});
const options = { extrasFromMs: null };
const [scheduled] = scheduledAt(lineup, AT, options);
const stored = {
  pool,
  films: noFilms,
  weights: TITLE_WEIGHTS_NONE,
  keeps,
  hidden: null,
  homed: new Set<never>(),
};

describe("a capped series in curated passes", () => {
  const settings = scheduled.settings;

  test("a file at 6 plays passes", () => {
    expect(settings.curatedPolicy).toBe("Passes");
  });

  test("the built day and the tail from its start agree, and the keeps change days", () => {
    let differsWithoutKeeps = 0;
    for (let n = 20_800n; n < 20_840n; n++) {
      // The window is applied once, here: what every caller below is given.
      const windowed = dayPool(pool, n, keeps);
      expect(windowed.filter((i) => i.seriesId === series)).toHaveLength(26);
      const build = (k = keeps) =>
        buildWindowedDay(settings, windowed, n, noFilms, TITLE_WEIGHTS_NONE, k)
          .blocks;
      const day = build();
      const tail = layoutTail(
        settings,
        windowed,
        n,
        noFilms,
        TITLE_WEIGHTS_NONE,
        epochStart(settings, n),
        new Set(),
        [],
        keeps,
      );
      expect(tail).toEqual(day);
      const bare = build(TITLE_KEEPS_NONE);
      if (bare.some((b, i) => b.startMs !== day[i]?.startMs)) {
        differsWithoutKeeps++;
      }
    }
    expect(differsWithoutKeeps).toBeGreaterThan(0);
  });

  test("a day keeps its keeps through the days file", () => {
    const built = dayRestorer(lineup, options)(scheduled, stored);
    const key: DayKey = {
      format: 2,
      app: "app",
      holds: [],
      server: "s",
      user: "u",
      libraries: [],
      stamp: "1",
      catalog: StarterCatalog.VERSION,
      utcOffsetMinutes: 0,
      inputs: "i",
      curation: "c",
      cutoffs: ["0"],
      channels: [built.channel.id.value],
      days: [built.n.toString()],
    };
    const file = runSync(encodeDaysSteps(key, [built]));
    const header = runSync(readHeaderSteps(file));
    if (header.kind !== "read") throw new Error("header");
    const [body] = runSync(readBodySteps(file, header, 1));
    expect([...body.stored.keeps.byTitle]).toEqual([...keeps.byTitle]);
    const restored = dayRestorer(lineup, options)(scheduled, body.stored);
    expect(restored.pool).toEqual(built.pool);
    expect(restored.day.blocks).toEqual(built.day.blocks);
  });
});
