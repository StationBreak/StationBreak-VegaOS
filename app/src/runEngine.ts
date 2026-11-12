import {
  canonicalId,
  CollectionNames,
  type CanonicalId,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
} from "@stationbreak/core/src/model/types";
import {
  channelNumber,
  type Lineup,
} from "@stationbreak/core/src/engine/lineup/lineup";
import { LineupPlanner } from "@stationbreak/core/src/engine/lineup/lineupPlanner";
import {
  channelDays,
  type ChannelDay,
} from "@stationbreak/core/src/engine/lineup/channelDays";
import { RecipeResolver } from "@stationbreak/core/src/engine/lineup/recipeResolver";
import { StarterCatalog } from "@stationbreak/core/src/engine/lineup/starterCatalog";
import {
  epochNumber,
  epochStart,
} from "@stationbreak/core/src/scheduler/epochs";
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

export interface ChannelRow {
  readonly number: number;
  readonly name: string;
  /** The synthetic title on air at `nowMs`, or null in a slate (nothing scheduled) or an empty day. */
  readonly nowPlaying: string | null;
}

export interface EngineRun {
  readonly librarySize: number;
  readonly itemCount: number;
  readonly finalised: boolean;
  readonly channels: readonly ChannelRow[];
  readonly timings: EngineTimings;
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
function snapshotOf(library: SyntheticLibrary): {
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

// The next broadcast-day start after `nowMs` for a first setup: the default day at the device's standard offset, by
// the same epoch arithmetic the days use (as the agreement test does).
function nextBoundary(nowMs: bigint, offsetMinutes: number): bigint {
  const settings = RecipeResolver.leftoversSettings(
    StarterCatalog.leftovers[0],
    canonicalId("0".repeat(32)),
    offsetMinutes,
  );
  return epochStart(settings, epochNumber(settings, nowMs) + 1n);
}

function nowPlayingOf(
  day: ChannelDay,
  nowMs: bigint,
  names: ReadonlyMap<string, string>,
): string | null {
  if (nowMs < day.day.startMs || nowMs >= day.day.endMs) {
    return null;
  }
  const { block } = day.day.whatsOn(nowMs, 0);
  return block.content.kind === "Program"
    ? (names.get(block.content.itemId) ?? null)
    : null;
}

export function runEngine(args: EngineArgs): EngineRun {
  const { librarySize, nowMs, offsetMinutes, clock } = args;

  const t0 = clock();
  const { snapshot, names } = snapshotOf(new SyntheticLibrary(librarySize));
  const t1 = clock();
  const lineup: Lineup = LineupPlanner.plan(
    null,
    SERVER,
    USER,
    offsetMinutes,
    snapshot,
    new CollectionNames(new Map()),
    nowMs,
    nextBoundary(nowMs, offsetMinutes),
  );
  const t2 = clock();
  const days = channelDays(
    lineup,
    nowMs,
    (cutoffMs) => ({ ...snapshot, cutoffMs }),
    { extrasFromMs: null },
  );
  const t3 = clock();

  const channels = days.map((day) => ({
    number: channelNumber(day.channel) ?? 0,
    name: day.name,
    nowPlaying: nowPlayingOf(day, nowMs, names),
  }));
  return {
    librarySize,
    itemCount: snapshot.items.length,
    finalised: lineup.finalised,
    channels,
    timings: { snapshotMs: t1 - t0, planMs: t2 - t1, daysMs: t3 - t2 },
  };
}
