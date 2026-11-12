// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelId } from "../../../model/channelId";
import {
  checkChannelRules,
  NO_EXTRAS,
  type ChannelRules,
} from "../../../rules/types";
import { idOf } from "../../../testing/snapshots";
import {
  createLineup,
  createLineupChannel,
  customSource,
  LineupIds,
  starterSource,
  starterWithPrevious,
  type ChannelSourceStarter,
  type LineupChannel,
} from "../lineup";
import {
  createLineupDay,
  curatedOn,
  isCuratedOn,
  isOnAirOn,
  leavesBy,
  lineupDayEndingAt,
  lineupDayStartingAt,
  startsAfter,
} from "../lineupDay";

// Ported from LineupDayTest.kt: the shared "on the air on day d" rule, decided by the day, never by the moment. Its
// helpers (SERVER, USER, DAY_MS, DAY_START_MS, nextDayStart, rules) come from TestCatalog.kt and Snapshots.kt. The last
// test is new: the Kotlin LineupDay check has no test.

const SERVER = idOf(0x5e);
const USER = idOf(0x5f);
const DAY_MS = 86_400_000n;
const DAY_START_MS = 6n * 3_600_000n;

function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

/** The first broadcast-day start (06:00 at offset 0) after `t`. */
function nextDayStart(t: bigint, offsetMinutes = 0): bigint {
  const offsetMs = BigInt(offsetMinutes) * 60_000n;
  return (
    (floorDiv(t + offsetMs - DAY_START_MS, DAY_MS) + 1n) * DAY_MS +
    DAY_START_MS -
    offsetMs
  );
}

function rules(genre: string): ChannelRules {
  return {
    formatVersion: 1,
    name: null,
    seed: 0n,
    sources: [{ kind: "genre", name: genre, extras: NO_EXTRAS }],
    exclusions: null,
    maxRating: null,
    ordering: null,
    timing: {
      blockLength: null,
      alignToGrid: null,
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
}

const noon = 12n * 3_600_000n;
const boundary = nextDayStart(noon);
const today = lineupDayEndingAt(boundary);
const tomorrow = lineupDayStartingAt(boundary);
const keys = new Set(["alpha", "bravo"]);

const programmed: ChannelRules = (() => {
  const copy: ChannelRules = {
    ...rules("alpha"),
    formatVersion: 3,
    ordering: {
      mode: "curated",
      caps: null,
      repeatGapMinutes: null,
      pairUpToMinutes: null,
      extras: NO_EXTRAS,
    },
  };
  checkChannelRules(copy);
  return copy;
})();
const plain = rules("alpha");

interface StarterOptions {
  onSinceMs?: bigint;
  leavesAtMs?: bigint | null;
  edited?: boolean;
  source?: ChannelSourceStarter;
}

function starter(key: string, o: StarterOptions = {}): LineupChannel {
  const source =
    o.source ??
    starterSource({
      recipeKey: key,
      edited: o.edited ?? false,
      rules: programmed,
    });
  return createLineupChannel({
    id: LineupIds.starter(key),
    defaultNumber: 110,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source,
    onSinceMs: o.onSinceMs ?? 0n,
    chosenByViewer: false,
    leavesAtMs: o.leavesAtMs ?? null,
  });
}

describe("LineupDay", () => {
  it("theLineupsDaysMeetAtTheBoundary", () => {
    expect(today.endMs).toBe(boundary);
    expect(tomorrow.startMs).toBe(boundary);
    expect(today.endMs - today.startMs).toBe(DAY_MS);
    expect(today.startMs).toBe(boundary - DAY_MS);
  });

  it("aSwitchOnForTheBoundaryStartsAfterTodayAndNotAfterTomorrow", () => {
    const planned = starter("alpha", { onSinceMs: boundary });
    expect(startsAfter(planned, today)).toBe(true);
    expect(startsAfter(planned, tomorrow)).toBe(false);
    expect(isOnAirOn(planned, today)).toBe(false);
    expect(isOnAirOn(planned, tomorrow)).toBe(true);
    // A viewer's switch-on in the middle of today is on the air today, whatever moment of today is asked about.
    const viewers = starter("alpha", { onSinceMs: noon + 60_000n });
    expect(startsAfter(viewers, today)).toBe(false);
    expect(isOnAirOn(viewers, today)).toBe(true);
  });

  it("aChannelLeavingAtTheBoundaryIsOnTheAirTodayAndNotTomorrow", () => {
    const leaving = starter("alpha", { leavesAtMs: boundary });
    expect(leavesBy(leaving, today)).toBe(false);
    expect(leavesBy(leaving, tomorrow)).toBe(true);
    expect(isOnAirOn(leaving, today)).toBe(true);
    expect(isOnAirOn(leaving, tomorrow)).toBe(false);
    // one that does not leave
    expect(leavesBy(starter("alpha"), tomorrow)).toBe(false);
  });

  it("curatedOnADayFollowsTheRulesForThatDayAndTheCatalog", () => {
    expect(isCuratedOn(starter("alpha"), today.startMs, keys)).toBe(true);
    // an edited starter
    expect(
      isCuratedOn(starter("alpha", { edited: true }), today.startMs, keys),
    ).toBe(false);
    // a recipe no longer in the catalog
    expect(isCuratedOn(starter("gone"), today.startMs, keys)).toBe(false);
    const plainStarter = starter("alpha", {
      source: starterSource({
        recipeKey: "alpha",
        edited: false,
        rules: plain,
      }),
    });
    // rules not in the curated order
    expect(isCuratedOn(plainStarter, today.startMs, keys)).toBe(false);
    // Programmed rules waiting for the boundary: curated from tomorrow only.
    const swapping = starterWithPrevious(
      starterSource({ recipeKey: "alpha", edited: false, rules: programmed }),
      plain,
      boundary,
    );
    const waiting = starter("alpha", { source: swapping });
    expect(isCuratedOn(waiting, today.startMs, keys)).toBe(false);
    expect(isCuratedOn(waiting, tomorrow.startMs, keys)).toBe(true);
  });

  it("theCuratedOnSetOfADay", () => {
    const custom = createLineupChannel({
      id: channelId("custom:1"),
      defaultNumber: null,
      numberOverride: 610,
      nameOverride: null,
      state: "on",
      source: customSource(programmed),
      onSinceMs: 0n,
    });
    const lineup = createLineup({
      serverId: SERVER,
      userId: USER,
      catalogVersion: 3,
      utcOffsetMinutes: 0,
      finalised: true,
      channels: [
        starter("alpha", { leavesAtMs: boundary }),
        createLineupChannel({
          ...starter("bravo", { onSinceMs: boundary }),
          defaultNumber: 120,
        }),
        custom,
      ],
    });
    expect(curatedOn(lineup, today, keys)).toEqual(
      new Set([LineupIds.starter("alpha")]),
    );
    expect(curatedOn(lineup, tomorrow, keys)).toEqual(
      new Set([LineupIds.starter("bravo")]),
    );
  });

  it("aDayEndsAfterItStarts", () => {
    const message = "A day ends after it starts";
    expect(() => createLineupDay(5n, 5n)).toThrow(new RangeError(message));
    expect(() => createLineupDay(6n, 5n)).toThrow(new RangeError(message));
    expect(createLineupDay(5n, 6n)).toEqual({ startMs: 5n, endMs: 6n });
  });
});
