// Builders for the rule engine's input, ported from the reference test support (Snapshots.kt): each takes only the
// fields a test varies and fills the rest with valid values.
import {
  canonicalId,
  type CanonicalId,
  type RuleCollection,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
  type ScheduleItem,
} from "../model/types";

const RUNTIME_MS = 1_800_000n;

/** A canonical ID made of `n` in hex, zero padded: a larger `n` sorts later. */
export function idOf(n: number): CanonicalId {
  return canonicalId(n.toString(16).padStart(32, "0"));
}

/** The library every builder uses unless told otherwise. */
export const LIB: CanonicalId = idOf(0xa0);

export interface ItemOptions {
  readonly library?: CanonicalId;
  readonly rating?: string | null;
  readonly genres?: readonly string[];
  readonly tags?: readonly string[];
  readonly year?: number | null;
  readonly deletedAtMs?: bigint | null;
  readonly studios?: readonly string[];
  readonly runtimeMs?: bigint;
  readonly seasonId?: CanonicalId | null;
}

function scheduleItem(
  id: CanonicalId,
  kind: "Movie" | "Episode",
  seriesId: CanonicalId | null,
  o: ItemOptions,
): ScheduleItem {
  return {
    id,
    kind,
    runtimeMs: o.runtimeMs ?? RUNTIME_MS,
    createdAtMs: 0n,
    deletedAtMs: o.deletedAtMs ?? null,
    premiereDate: null,
    productionYear: o.year ?? null,
    seriesId,
    seasonNumber: null,
    episodeNumber: null,
  };
}

function ruleItem(item: ScheduleItem, o: ItemOptions): RuleItem {
  return {
    item,
    libraryId: o.library ?? LIB,
    seasonId: o.seasonId ?? null,
    officialRating: o.rating ?? null,
    genres: o.genres ?? [],
    tags: o.tags ?? [],
    studios: o.studios ?? [],
    name: null,
  };
}

export function movie(id: CanonicalId, o: ItemOptions = {}): RuleItem {
  return ruleItem(scheduleItem(id, "Movie", null, o), o);
}

export function episode(
  id: CanonicalId,
  seriesId: CanonicalId | null,
  o: ItemOptions = {},
): RuleItem {
  return ruleItem(scheduleItem(id, "Episode", seriesId, o), o);
}

export function series(
  id: CanonicalId,
  o: {
    rating?: string | null;
    genres?: readonly string[];
    tags?: readonly string[];
    studios?: readonly string[];
  } = {},
): RuleSeries {
  return {
    id,
    officialRating: o.rating ?? null,
    genres: o.genres ?? [],
    tags: o.tags ?? [],
    studios: o.studios ?? [],
    name: null,
  };
}

export function collection(
  id: CanonicalId,
  o: {
    movies?: Iterable<CanonicalId>;
    episodes?: Iterable<CanonicalId>;
    series?: Iterable<CanonicalId>;
    seasons?: Iterable<CanonicalId>;
    name?: string | null;
  } = {},
): RuleCollection {
  return {
    id,
    movies: new Set(o.movies ?? []),
    episodes: new Set(o.episodes ?? []),
    series: new Set(o.series ?? []),
    seasons: new Set(o.seasons ?? []),
    name: o.name ?? null,
  };
}

/** Items are kept in the order given: the builder does not sort, because the evaluator must keep that order. */
export function snapshot(o: {
  items?: readonly RuleItem[];
  series?: readonly RuleSeries[];
  collections?: readonly RuleCollection[];
  libraries?: Iterable<CanonicalId>;
  collectionsSynced?: boolean;
}): RuleSnapshot {
  return {
    cutoffMs: 0n,
    libraries: new Set(o.libraries ?? [LIB]),
    items: o.items ?? [],
    series: new Map((o.series ?? []).map((s) => [s.id, s])),
    collections: new Map((o.collections ?? []).map((c) => [c.id, c])),
    collectionsSynced: o.collectionsSynced ?? true,
  };
}
