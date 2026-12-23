import {
  canonicalId,
  CollectionNames,
  type CanonicalId,
  type RuleSnapshot,
} from "@stationbreak/core";
import type { Lineup } from "@stationbreak/core";
import type { ChannelDay } from "@stationbreak/core";
import { planAndBuild, type ChannelRow, type LiveData } from "./data/plan";
import { SyntheticLibrary, syntheticSnapshot } from "@stationbreak/core";

// The first thing the Vega app does with the engine: plan a lineup from a synthetic library and build today's days.
// No React or Vega imports, so it runs under Jest as well as on the device. Synthetic data only.

// Placeholder identities of the (fake) account. Never a real server or user.
const SERVER: CanonicalId = canonicalId("5e".padStart(32, "0"));
const USER: CanonicalId = canonicalId("5f".padStart(32, "0"));

export interface EngineTimings {
  /** Making the synthetic library and the rule snapshot from it. */
  readonly snapshotMs: number;
  /** `LineupPlanner.plan`, from nothing (a first setup). */
  readonly planMs: number;
  /** `channelDays` for the moment, every switched-on channel's day built. */
  readonly daysMs: number;
}

export type { ChannelRow };

export interface EngineRun {
  readonly librarySize: number;
  readonly itemCount: number;
  readonly finalised: boolean;
  readonly channels: readonly ChannelRow[];
  readonly timings: EngineTimings;
  /** What the guide and live screens read: the planned lineup and today's channel days. */
  readonly lineup: Lineup;
  readonly days: readonly ChannelDay[];
}

export interface EngineArgs {
  readonly librarySize: number;
  readonly nowMs: bigint;
  /** The device's standard (not daylight-saving) offset from UTC, in minutes. */
  readonly offsetMinutes: number;
  /** A monotonic clock in milliseconds (`performance.now`); injected so tests can fake it. */
  readonly clock: () => number;
}

// The shared synthetic conversion plus this app's name map (the status screen shows the synthetic names).
export function snapshotOf(library: SyntheticLibrary): {
  snapshot: RuleSnapshot;
  names: Map<string, string>;
} {
  return {
    snapshot: syntheticSnapshot(library),
    names: new Map(
      [...library.items()]
        .filter((i) => i.kind === "Movie" || i.kind === "Episode")
        .map((m) => [m.id, m.name]),
    ),
  };
}

export function runEngine(args: EngineArgs): EngineRun & LiveData {
  const { librarySize, nowMs, offsetMinutes, clock } = args;

  const t0 = clock();
  const { snapshot, names } = snapshotOf(new SyntheticLibrary(librarySize));
  const t1 = clock();
  const planned = planAndBuild(snapshot, names, {
    server: SERVER,
    user: USER,
    nowMs,
    offsetMinutes,
    collectionNames: new CollectionNames(new Map()),
    clock,
  });
  return {
    librarySize,
    itemCount: snapshot.items.length,
    finalised: planned.lineup.finalised,
    channels: planned.channels,
    timings: {
      snapshotMs: t1 - t0,
      planMs: planned.timings.planMs,
      daysMs: planned.timings.daysMs,
    },
    lineup: planned.lineup,
    days: planned.days,
    library: planned.library,
    describe: planned.describe,
    daysAt: planned.daysAt,
    prepareDays: planned.prepareDays,
    boundaryMs: planned.boundaryMs,
    replanAsync: planned.replanAsync,
    edit: planned.edit,
  };
}
