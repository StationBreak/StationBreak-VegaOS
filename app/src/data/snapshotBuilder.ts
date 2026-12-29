import {
  canonicalId,
  CollectionNames,
  scheduleItemProblem,
  type CanonicalId,
  type CollectionInfo,
  type CollectionMember,
  type Library,
  type MediaItem,
  type RuleCollection,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
  type ScheduleItem,
  type SeriesInfo,
} from "@stationbreak/core";
import { pickEngineProviderIds } from "@stationbreak/core";

// Turns what the server sent into the engine's `RuleSnapshot`, as the reference does
// (`data/library/.../ScheduleInputs.kt`, `RuleItemMapper` and `RuleInputs`): which items are usable, in canonical-ID
// order; the series an episode points to; the collections with their members by kind. Pure: no network, no React.

export const LONG_MAX = 9_223_372_036_854_775_807n;
// `buildDay` takes creation times within +-2^52 ms.
const MAX_TIME_MS = 2n ** 52n;

export interface LibraryContent {
  readonly library: Library;
  readonly items: readonly MediaItem[];
  readonly series: readonly SeriesInfo[];
}

export interface CollectionContent {
  readonly info: CollectionInfo;
  readonly members: readonly CollectionMember[];
}

export interface SnapshotInput {
  readonly libraries: readonly LibraryContent[];
  readonly collections: readonly CollectionContent[];
  /** False when the collections could not be read in full: the engine then does not trust collection rules. */
  readonly collectionsSynced: boolean;
}

export interface BuiltSnapshot {
  readonly snapshot: RuleSnapshot;
  /** Item id to title, for what is on air now. On screen only: it is never reported or logged. */
  readonly names: ReadonlyMap<string, string>;
  readonly collectionNames: CollectionNames;
  readonly fetched: number;
  readonly dropped: Readonly<Record<string, number>>;
  /**
   * Which fetch made this snapshot (the moment it was made, as text), kept in the file beside it. The days kept on disk name
   * it (lineup/dayKeeper.ts), so days built from another snapshot are not used. Absent from a snapshot not yet written, and
   * from a file written before the days were kept.
   */
  readonly stamp?: string;
}

const byId = (a: { id: string }, b: { id: string }): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

function scheduleItemOf(
  media: MediaItem,
): { item: ScheduleItem } | { dropped: string } {
  if (media.kind !== "Movie" && media.kind !== "Episode") {
    return { dropped: "KindNotMovieOrEpisode" };
  }
  if (media.runtime === null || media.runtime <= 0n) {
    return { dropped: "RuntimeMissing" };
  }
  if (media.dateCreated === null) return { dropped: "CreatedAtMissing" };
  if (media.dateCreated > MAX_TIME_MS || media.dateCreated < -MAX_TIME_MS) {
    return { dropped: "TimeOutOfRange" };
  }
  const problem = scheduleItemProblem(
    media.kind,
    media.premiereDate,
    media.productionYear,
    media.seriesId,
    media.seasonNumber,
    media.episodeNumber,
  );
  if (problem !== null) return { dropped: problem };
  return {
    item: {
      id: media.id,
      kind: media.kind,
      runtimeMs: media.runtime,
      createdAtMs: media.dateCreated,
      deletedAtMs: null,
      premiereDate: media.premiereDate,
      productionYear: media.productionYear,
      seriesId: media.seriesId,
      seasonNumber: media.seasonNumber,
      episodeNumber: media.episodeNumber,
    },
  };
}

function orderedSet(ids: CanonicalId[]): ReadonlySet<CanonicalId> {
  return new Set([...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
}

function ruleCollection(content: CollectionContent): RuleCollection {
  const movies: CanonicalId[] = [];
  const episodes: CanonicalId[] = [];
  const series: CanonicalId[] = [];
  const seasons: CanonicalId[] = [];
  for (const member of content.members) {
    switch (member.kind) {
      case "Movie":
        movies.push(member.id);
        break;
      case "Episode":
        episodes.push(member.id);
        break;
      case "Series":
        series.push(member.id);
        break;
      case "Season":
        seasons.push(member.id);
        break;
      default:
        break;
    }
  }
  return {
    id: content.info.id,
    movies: orderedSet(movies),
    episodes: orderedSet(episodes),
    series: orderedSet(series),
    seasons: orderedSet(seasons),
    name: content.info.name,
  };
}

export function buildSnapshot(input: SnapshotInput): BuiltSnapshot {
  const dropped: Record<string, number> = {};
  const drop = (reason: string): void => {
    dropped[reason] = (dropped[reason] ?? 0) + 1;
  };
  const seen = new Set<CanonicalId>();
  const accepted: RuleItem[] = [];
  const names = new Map<string, string>();
  let fetched = 0;
  for (const { library, items } of input.libraries) {
    for (const media of items) {
      fetched++;
      const converted = scheduleItemOf(media);
      if ("dropped" in converted) {
        drop(converted.dropped);
        continue;
      }
      // The first row of an id wins (an item can sit in two libraries' listings); the rest are counted.
      if (seen.has(media.id)) {
        drop("DuplicateId");
        continue;
      }
      seen.add(media.id);
      names.set(media.id, media.name);
      accepted.push({
        item: converted.item,
        // The library asked about, not `parentId`: that is the season or folder an item sits in.
        libraryId: library.id,
        seasonId: media.seasonId,
        officialRating: media.officialRating,
        genres: media.genres,
        tags: media.tags,
        studios: media.studios,
        name: media.name,
        ...(media.providerIds.size === 0
          ? {}
          : { providerIds: pickEngineProviderIds(media.providerIds) }),
      });
    }
  }
  accepted.sort((a, b) =>
    a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0,
  );

  // The series an accepted episode points to, as held; one the server did not send has no entry.
  const held = new Map<CanonicalId, SeriesInfo>();
  for (const content of input.libraries) {
    for (const series of content.series) {
      if (!held.has(series.id)) held.set(series.id, series);
    }
  }
  const wanted = new Set<CanonicalId>();
  for (const row of accepted) {
    const id = row.item.seriesId;
    if (row.item.kind === "Episode" && id !== null && held.has(id)) {
      wanted.add(id);
    }
  }
  const series = new Map<CanonicalId, RuleSeries>();
  for (const id of [...wanted].sort()) {
    const info = held.get(id);
    if (info === undefined) continue;
    series.set(id, {
      id,
      officialRating: info.officialRating,
      genres: info.genres,
      tags: info.tags,
      studios: info.studios,
      name: info.name,
      // Only the keys the engine reads (the kid hold's bump list, ADR-0029); the rest stay on the client's page.
      providerIds: pickEngineProviderIds(info.providerIds),
    });
  }

  const collections = new Map<CanonicalId, RuleCollection>();
  const collectionNames = new Map<CanonicalId, string>();
  for (const content of [...input.collections].sort((a, b) =>
    byId(a.info, b.info),
  )) {
    if (collections.has(content.info.id)) continue;
    collections.set(content.info.id, ruleCollection(content));
    collectionNames.set(content.info.id, content.info.name);
  }

  return {
    snapshot: {
      cutoffMs: LONG_MAX,
      libraries: new Set(input.libraries.map((l) => l.library.id)),
      items: accepted,
      series,
      collections,
      collectionsSynced: input.collectionsSynced,
    },
    names,
    collectionNames: new CollectionNames(collectionNames),
    fetched,
    dropped,
  };
}

/** A server's or a user's id as the planner's canonical id, or null when it is not 32 hex characters. */
export function plannerId(value: string): CanonicalId | null {
  try {
    return canonicalId(value.replace(/[{}-]/g, "").toLowerCase());
  } catch {
    return null;
  }
}
