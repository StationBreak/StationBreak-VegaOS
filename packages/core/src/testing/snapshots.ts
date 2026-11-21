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
import {
  NO_EXTRAS,
  checkChannelRules,
  type ChannelRules,
  type Filters,
  type Ordering,
  type OrderingCaps,
  type Source,
  type Timing,
} from "../rules/types";
import type { OrderingMode } from "../rules/vocabulary";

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
    /** Provider key to id, as `SeriesInfo` cleans them. */
    providerIds?: Readonly<Record<string, string>>;
  } = {},
): RuleSeries {
  return {
    id,
    officialRating: o.rating ?? null,
    genres: o.genres ?? [],
    tags: o.tags ?? [],
    studios: o.studios ?? [],
    name: null,
    providerIds: new Map(Object.entries(o.providerIds ?? {})),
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
export function snapshot(
  o: {
    items?: readonly RuleItem[];
    series?: readonly RuleSeries[];
    collections?: readonly RuleCollection[];
    libraries?: Iterable<CanonicalId>;
    collectionsSynced?: boolean;
  } = {},
): RuleSnapshot {
  return {
    cutoffMs: 0n,
    libraries: new Set(o.libraries ?? [LIB]),
    items: o.items ?? [],
    series: new Map((o.series ?? []).map((s) => [s.id, s])),
    collections: new Map((o.collections ?? []).map((c) => [c.id, c])),
    collectionsSynced: o.collectionsSynced ?? true,
  };
}

/** The source constructors of the Kotlin `Source.Library(...)` and the rest: no unknown fields. */
export const Src = {
  library: (id: CanonicalId): Source => ({
    kind: "library",
    id,
    extras: NO_EXTRAS,
  }),
  genre: (name: string): Source => ({ kind: "genre", name, extras: NO_EXTRAS }),
  collection: (id: CanonicalId): Source => ({
    kind: "collection",
    id,
    extras: NO_EXTRAS,
  }),
  tag: (name: string): Source => ({ kind: "tag", name, extras: NO_EXTRAS }),
  yearRange: (from: number, to: number): Source => ({
    kind: "yearRange",
    from,
    to,
    extras: NO_EXTRAS,
  }),
  series: (id: CanonicalId): Source => ({
    kind: "series",
    id,
    extras: NO_EXTRAS,
  }),
  studio: (name: string): Source => ({
    kind: "studio",
    name,
    extras: NO_EXTRAS,
  }),
  item: (id: CanonicalId): Source => ({ kind: "item", id, extras: NO_EXTRAS }),
};

/** The Kotlin `Filters(...)` with every part null unless given. */
export function filtersOf(o: Partial<Omit<Filters, "extras">> = {}): Filters {
  return {
    genres: null,
    yearFrom: null,
    yearTo: null,
    minRuntimeMinutes: null,
    maxRuntimeMinutes: null,
    kind: null,
    extras: NO_EXTRAS,
    yearsExtras: NO_EXTRAS,
    runtimeExtras: NO_EXTRAS,
    tags: null,
    studios: null,
    notGenres: null,
    episodeMinRuntimeMinutes: null,
    episodeMaxRuntimeMinutes: null,
    movieMinRuntimeMinutes: null,
    movieMaxRuntimeMinutes: null,
    episodeRuntimeExtras: NO_EXTRAS,
    movieRuntimeExtras: NO_EXTRAS,
    ...o,
  };
}

/** The Kotlin `Ordering(mode, caps, repeatGapMinutes, pairUpToMinutes)`. */
export function orderingOf(
  mode: OrderingMode,
  caps: OrderingCaps | null = null,
  o: { repeatGapMinutes?: number | null; pairUpToMinutes?: number | null } = {},
): Ordering {
  return {
    mode,
    caps,
    repeatGapMinutes: o.repeatGapMinutes ?? null,
    pairUpToMinutes: o.pairUpToMinutes ?? null,
    extras: NO_EXTRAS,
  };
}

/** The Kotlin `OrderingCaps(series, film)`. */
export function capsOf(
  series: number | null,
  film: number | null,
): OrderingCaps {
  return { series, film, extras: NO_EXTRAS };
}

/** The Kotlin `Timing(blockLength, alignToGrid, epochHours, graceHours, gridMinutes, minRuntimeSeconds, BroadcastDay(offset, start))`. */
export function timingOf(
  utcOffsetMinutes: number,
  start: string | null,
  o: {
    blockLength?: number | null;
    alignToGrid?: boolean | null;
    epochHours?: number | null;
    graceHours?: number | null;
    gridMinutes?: number | null;
    minRuntimeSeconds?: number | null;
  } = {},
): Timing {
  return {
    blockLength: o.blockLength ?? null,
    alignToGrid: o.alignToGrid ?? null,
    epochHours: o.epochHours ?? null,
    graceHours: o.graceHours ?? null,
    gridMinutes: o.gridMinutes ?? null,
    minRuntimeSeconds: o.minRuntimeSeconds ?? null,
    broadcastDay: { utcOffsetMinutes, start, extras: NO_EXTRAS },
    extras: NO_EXTRAS,
  };
}

/** Test builder for rules: every field a test does not vary is a valid default. Checked like the Kotlin `init`. */
export function rules(
  sources: readonly Source[],
  o: {
    exclusions?: readonly Source[] | null;
    maxRating?: string | null;
    formatVersion?: number;
    filters?: Filters | null;
    ordering?: Ordering | null;
  } = {},
): ChannelRules {
  const built: ChannelRules = {
    formatVersion: o.formatVersion ?? 1,
    name: null,
    seed: 0n,
    sources,
    exclusions: o.exclusions ?? null,
    maxRating: o.maxRating ?? null,
    ordering: o.ordering ?? null,
    timing: timingOf(0, null),
    filler: null,
    filters: o.filters ?? null,
    extras: NO_EXTRAS,
  };
  checkChannelRules(built);
  return built;
}
