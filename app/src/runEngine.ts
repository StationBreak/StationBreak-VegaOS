import {
  canonicalId,
  CollectionNames,
  type CanonicalId,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
} from "@stationbreak/core/src/model/types";
import type { Lineup } from "@stationbreak/core/src/engine/lineup/lineup";
import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import { planAndBuild, type ChannelRow, type LiveData } from "./data/plan";
import {
  SyntheticLibrary,
  type SyntheticItem,
} from "@stationbreak/core/src/testing/syntheticLibrary";

// The first thing the Vega app does with the engine: plan a lineup from a synthetic library and build today's days.
// No React or Vega imports, so it runs under Jest as well as on the device. Synthetic data only.

// Placeholder identities of the (fake) account. Never a real server or user.
const SERVER: CanonicalId = canonicalId("5e".padStart(32, "0"));
const USER: CanonicalId = canonicalId("5f".padStart(32, "0"));
const LONG_MAX = 9_223_372_036_854_775_807n;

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

function ruleItemOf(media: SyntheticItem): RuleItem {
  const episode = media.kind === "Episode";
  return {
    item: {
      id: canonicalId(media.id),
      kind: episode ? "Episode" : "Movie",
      runtimeMs: media.runtimeMs ?? 0n,
      createdAtMs: media.createdAtMs,
      deletedAtMs: null,
      premiereDate: null,
      productionYear: media.productionYear,
      seriesId: media.seriesId === null ? null : canonicalId(media.seriesId),
      seasonNumber: media.seasonNumber,
      episodeNumber: media.episodeNumber,
    },
    libraryId: canonicalId(media.parentId),
    seasonId: null,
    officialRating: media.officialRating,
    genres: media.genres,
    tags: media.tags,
    studios: [],
    name: null,
  };
}

// The same conversion the core size test makes: movies and episodes only; a series takes its genres and rating from
// its first episode.
export function snapshotOf(library: SyntheticLibrary): {
  snapshot: RuleSnapshot;
  names: Map<string, string>;
} {
  const media = [...library.items()].filter(
    (i) => i.kind === "Movie" || i.kind === "Episode",
  );
  const series = new Map<CanonicalId, RuleSeries>();
  for (const m of media) {
    if (m.seriesId === null) {
      continue;
    }
    const id = canonicalId(m.seriesId);
    if (!series.has(id)) {
      series.set(id, {
        id,
        officialRating: m.officialRating,
        genres: m.genres,
        tags: m.tags,
        studios: [],
        name: null,
        providerIds: new Map(),
      });
    }
  }
  return {
    snapshot: {
      cutoffMs: LONG_MAX,
      libraries: new Set([canonicalId(library.libraryId)]),
      items: media.map(ruleItemOf),
      series,
      collections: new Map(),
      collectionsSynced: true,
    },
    names: new Map(media.map((m) => [m.id, m.name])),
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
    describe: planned.describe,
    daysAt: planned.daysAt,
    prepareDays: planned.prepareDays,
    boundaryMs: planned.boundaryMs,
    replan: planned.replan,
    replanAsync: planned.replanAsync,
    nextDays: planned.nextDays,
  };
}
