// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleSnapshot } from "../../../model/types";
import { idOf, movie, snapshot } from "../../../testing/snapshots";
import { SERVER, USER } from "../../../testing/catalogFixtures";
import { nextDayStart } from "../../../testing/plannerFixtures";
import { stableHash } from "../../../testing/stableHash";
import { syntheticSnapshot } from "../../../synthetic/syntheticSnapshot";
import { NO_EXTRAS, type ChannelRules } from "../../../rules/types";
import { CollectionNames } from "../../../model/types";
import { channelDays, channelDaysKey } from "../channelDays";
import {
  createLineup,
  createLineupChannel,
  customSource,
  leftoversSource,
  LineupIds,
  starterSource,
  type ChannelState,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { LineupPlanner } from "../lineupPlanner";
import { StarterCatalog } from "../starterCatalog";

// A day built ahead for one moment may be handed back for another only when the two moments schedule the lineup the same way:
// `channelDaysKey` is that schedule (every channel's day, epoch, settings, curation and cut-off), and what it says equal must be
// the SAME days. Checked here by building the days at many moments of several lineup shapes (every 15 minutes over two days and
// at each moment a day starts or ends, one millisecond either side) and demanding that moments with one key give one result.

const HOUR = 3_600_000n;
const MIN = 60_000n;
const AT = 1_792_411_200_000n;

function rules(genre: string, epochHours: number | null = null): ChannelRules {
  return {
    formatVersion: 1,
    name: null,
    seed: 7n,
    sources: [{ kind: "genre", name: genre, extras: NO_EXTRAS }],
    exclusions: null,
    maxRating: null,
    ordering: null,
    timing: {
      blockLength: null,
      alignToGrid: null,
      epochHours,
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
}

interface Opts {
  readonly state?: ChannelState;
  readonly onSinceMs?: bigint;
  readonly epochHours?: number;
  readonly leavesAtMs?: bigint;
}

function custom(
  id: string,
  number: number,
  genre: string,
  o: Opts = {},
): LineupChannel {
  return createLineupChannel({
    id: { idKind: "ChannelId", value: id },
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: o.state ?? "on",
    source: customSource(rules(genre, o.epochHours ?? null)),
    onSinceMs: o.onSinceMs ?? 0n,
    ...(o.leavesAtMs === undefined ? {} : { leavesAtMs: o.leavesAtMs }),
  } as Parameters<typeof createLineupChannel>[0]);
}

/** A starter (the only kind that can leave the lineup) that leaves at `leavesAtMs`. */
function leavingStarter(
  number: number,
  genre: string,
  leavesAtMs: bigint,
): LineupChannel {
  return createLineupChannel({
    id: LineupIds.starter("prime-time-pals"),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: starterSource({
      recipeKey: "prime-time-pals",
      edited: true,
      rules: rules(genre),
    }),
    onSinceMs: 0n,
    leavesAtMs,
  } as Parameters<typeof createLineupChannel>[0]);
}

function leftovers(key: string, number: number): LineupChannel {
  return createLineupChannel({
    id: LineupIds.leftovers(key),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: leftoversSource({ recipeKey: key, maxRating: null }),
    onSinceMs: 0n,
  });
}

const lineupOf = (...channels: LineupChannel[]): Lineup =>
  createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: StarterCatalog.VERSION,
    utcOffsetMinutes: 0,
    finalised: true,
    channels,
  });

function library(): RuleSnapshot {
  const items = [1, 2, 3, 4, 5, 6].map((n) =>
    movie(idOf(n), { genres: [n <= 3 ? "Comedy" : "Drama"], rating: "G" }),
  );
  return snapshot({ items });
}

const SHAPES: readonly {
  name: string;
  lineup: Lineup;
  snap: RuleSnapshot;
  sweep: bigint;
}[] = [
  {
    name: "two 24 h channels and a leftovers channel",
    lineup: lineupOf(
      custom("custom:a", 110, "Comedy"),
      custom("custom:b", 120, "Drama"),
      leftovers("odds", 199),
    ),
    snap: library(),
    sweep: 15n * MIN,
  },
  {
    name: "a channel that starts on a later day",
    lineup: lineupOf(
      custom("custom:a", 110, "Comedy"),
      custom("custom:later", 115, "Drama", { onSinceMs: AT + 30n * HOUR }),
      leftovers("odds", 199),
    ),
    snap: library(),
    sweep: 15n * MIN,
  },
  {
    name: "a shelved channel and a channel with nothing to air",
    lineup: lineupOf(
      custom("custom:a", 110, "Comedy"),
      custom("custom:off", 105, "Comedy", { state: "shelf" }),
      custom("custom:empty", 130, "Nothing Matches"),
      leftovers("odds", 199),
    ),
    snap: library(),
    sweep: 15n * MIN,
  },
  {
    name: "channels whose days end at different times (6 h, 12 h and 24 h)",
    lineup: lineupOf(
      custom("custom:six", 110, "Comedy", { epochHours: 6 }),
      custom("custom:twelve", 120, "Drama", { epochHours: 12 }),
      custom("custom:day", 130, "Comedy"),
    ),
    snap: library(),
    sweep: 15n * MIN,
  },
  {
    name: "a channel that leaves the lineup in the middle of the span",
    lineup: lineupOf(
      custom("custom:a", 110, "Comedy"),
      leavingStarter(120, "Drama", AT + 20n * HOUR),
    ),
    snap: library(),
    sweep: 15n * MIN,
  },
  {
    name: "the planner's own lineup of a 600-item library (kids and household channels, curated starters, leftovers)",
    lineup: LineupPlanner.plan(
      null,
      SERVER,
      USER,
      0,
      syntheticSnapshot(600),
      new CollectionNames(new Map()),
      1n,
      nextDayStart(1n),
    ),
    snap: syntheticSnapshot(600),
    sweep: 2n * HOUR,
  },
];

describe.each(SHAPES)("the schedule key, $name", ({ lineup, snap, sweep }) => {
  const read = (cutoffMs: bigint): RuleSnapshot => ({ ...snap, cutoffMs });
  const options = { extrasFromMs: null };
  const start = AT - 6n * HOUR;

  /** Every moment to try: a dense sweep over two days, and one millisecond either side of every day start and end seen. */
  function moments(): bigint[] {
    const out = new Set<bigint>();
    for (let t = start - 24n * HOUR; t <= start + 48n * HOUR; t += sweep)
      out.add(t);
    for (const day of channelDays(lineup, AT, read, options)) {
      for (const edge of [day.day.startMs, day.day.endMs]) {
        for (const d of [-1n, 0n, 1n]) out.add(edge + d);
      }
    }
    return [...out].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  it("moments with one key give one set of days, however far apart they are", () => {
    const byKey = new Map<string, string[]>();
    for (const at of moments()) {
      const key = channelDaysKey(lineup, at, options);
      const hash = stableHash(channelDays(lineup, at, read, options));
      byKey.set(key, [...(byKey.get(key) ?? []), hash]);
    }
    for (const hashes of byKey.values()) {
      expect(new Set(hashes).size).toBe(1);
    }
    // The key is not constant: a day boundary changes it (so a day is never carried across one).
    expect(byKey.size).toBeGreaterThan(1);
  });

  it("the key of a moment is the key of every moment of the same days, and differs from the next day's", () => {
    const a = channelDaysKey(lineup, start + 2n * HOUR, options);
    expect(channelDaysKey(lineup, start + 3n * HOUR, options)).toBe(a);
    expect(channelDaysKey(lineup, start + 26n * HOUR, options)).not.toBe(a);
  });
});

describe("the key where a reused day would be wrong", () => {
  it("a channel with nothing to air at the boundary that gets a day later is not served from before it (different key)", () => {
    const lineup = lineupOf(
      custom("custom:a", 110, "Comedy"),
      custom("custom:later", 115, "Drama", { onSinceMs: AT + 30n * HOUR }),
    );
    const before = channelDaysKey(lineup, AT, { extrasFromMs: null });
    const whenItStarts = channelDaysKey(lineup, AT + 31n * HOUR, {
      extrasFromMs: null,
    });
    expect(whenItStarts).not.toBe(before);
  });
});
