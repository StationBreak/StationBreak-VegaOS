// Builders for the curation tests, ported from CurationFixtures.kt (and the `rules` builder of Snapshots.kt): a small
// library of neutral, synthetic titles, and curated channels over it.
import {
  createCurationChannel,
  type CurationChannel,
} from "../engine/lineup/curation/curation";
import {
  bandOf,
  createRecipe,
  type QualifyingBar,
} from "../engine/lineup/recipe";
import type { FormatPromise, Theme } from "../engine/lineup/theme";
import { schedulerSettingsFromRules } from "../engine/schedulerSettingsFromRules";
import { channelId } from "../model/channelId";
import type {
  CanonicalId,
  RuleCollection,
  RuleItem,
  RuleSeries,
  RuleSnapshot,
  ScheduleItem,
} from "../model/types";
import {
  NO_EXTRAS,
  type ChannelRules,
  type Filters,
  type Ordering,
  type Source,
} from "../rules/types";
import {
  collection as collectionOf,
  episode as episodeOf,
  idOf as engineIdOf,
  movie as movieOf,
  series as seriesOf,
  snapshot as snapshotOf,
} from "./snapshots";

export const HOUR = 3_600_000n;
export const HALF_HOUR = 1_800_000n;

export function idOf(n: number): CanonicalId {
  return engineIdOf(n);
}

export function collection(
  id: CanonicalId,
  movies: Iterable<CanonicalId>,
  episodes: Iterable<CanonicalId> = [],
): RuleCollection {
  return collectionOf(id, { movies, episodes });
}

/** The sources of the reference's `Source.Genre`, `Source.Series`, ... as plain values. */
export const sourceGenre = (name: string): Source => ({
  kind: "genre",
  name,
  extras: NO_EXTRAS,
});
export const sourceSeries = (id: CanonicalId): Source => ({
  kind: "series",
  id,
  extras: NO_EXTRAS,
});
export const sourceItem = (id: CanonicalId): Source => ({
  kind: "item",
  id,
  extras: NO_EXTRAS,
});
export const sourceCollection = (id: CanonicalId): Source => ({
  kind: "collection",
  id,
  extras: NO_EXTRAS,
});
export const sourceYearRange = (from: number, to: number): Source => ({
  kind: "yearRange",
  from,
  to,
  extras: NO_EXTRAS,
});

/** Channel rules with every field given a valid default, as the reference's `rules` builder of Snapshots.kt. */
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
  return {
    formatVersion: o.formatVersion ?? 1,
    name: null,
    seed: 0n,
    sources,
    exclusions: o.exclusions ?? null,
    maxRating: o.maxRating ?? null,
    ordering: o.ordering ?? null,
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
    filters: o.filters ?? null,
    extras: NO_EXTRAS,
  };
}

/** What `Library.show` takes besides the episode count. */
export interface ShowOptions {
  readonly epMs?: bigint;
  readonly genres?: readonly string[];
  readonly rating?: string | null;
  readonly studios?: readonly string[];
  readonly epRatings?: readonly (string | null)[] | null;
  readonly tags?: readonly string[];
  /** The series' own name (episodes keep none), what a title anchor and a keep-out read. */
  readonly name?: string | null;
}

/** What `Library.film` takes. */
export interface FilmOptions {
  readonly ms?: bigint;
  readonly genres?: readonly string[];
  readonly rating?: string | null;
  readonly studios?: readonly string[];
  readonly tags?: readonly string[];
  /** The film's name. */
  readonly name?: string | null;
}

/** A small library: neutral titles with increasing IDs, so the snapshot's canonical order is the order of creation. */
export class Library {
  private next = 0x1000;

  private readonly items: RuleItem[] = [];

  private readonly series: RuleSeries[] = [];

  private readonly byTitle = new Map<CanonicalId, ScheduleItem[]>();

  readonly collections: RuleCollection[] = [];

  show(eps: number, o: ShowOptions = {}): CanonicalId {
    const epMs = o.epMs ?? HOUR;
    const genres = o.genres ?? [];
    const rating = o.rating ?? null;
    const studios = o.studios ?? [];
    const epRatings = o.epRatings ?? null;
    const id = idOf(this.next++);
    const tags = o.tags ?? [];
    this.series.push({
      ...seriesOf(id, { rating, genres, studios, tags }),
      name: o.name ?? null,
    });
    const list: ScheduleItem[] = this.byTitle.get(id) ?? [];
    this.byTitle.set(id, list);
    for (let i = 0; i < eps; i++) {
      const epRating =
        epRatings === null ? rating : epRatings[i % epRatings.length];
      const ep = episodeOf(idOf(this.next++), id, {
        rating: epRating,
        genres,
        studios,
        tags,
        runtimeMs: epMs,
      });
      this.items.push(ep);
      list.push(ep.item);
    }
    return id;
  }

  film(o: FilmOptions = {}): CanonicalId {
    const id = idOf(this.next++);
    const film = {
      ...movieOf(id, {
        rating: o.rating ?? null,
        genres: o.genres ?? [],
        studios: o.studios ?? [],
        tags: o.tags ?? [],
        runtimeMs: o.ms ?? 2n * HOUR,
      }),
      name: o.name ?? null,
    };
    this.items.push(film);
    this.byTitle.set(id, [film.item]);
    return id;
  }

  itemsOf(titles: readonly CanonicalId[]): ScheduleItem[] {
    return titles.flatMap((t) => this.byTitle.get(t) as ScheduleItem[]);
  }

  /** Adds one episode of `seriesId` (made by `show`) with its own genres and rating, and returns it. */
  addEpisode(
    seriesId: CanonicalId,
    genres: readonly string[],
    rating: string | null = null,
  ): ScheduleItem {
    const ep = episodeOf(idOf(this.next++), seriesId, {
      rating,
      genres,
      runtimeMs: HOUR,
    });
    this.items.push(ep);
    (this.byTitle.get(seriesId) as ScheduleItem[]).push(ep.item);
    return ep.item;
  }

  snapshot(): RuleSnapshot {
    // `sortedBy { it.item.id.value }`: a stable sort by the ID's text, code unit by code unit.
    const sorted = [...this.items].sort((a, b) =>
      a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0,
    );
    return snapshotOf({
      items: sorted,
      series: this.series,
      collections: this.collections,
    });
  }
}

export function theme(format: FormatPromise | null): Theme {
  return { anchors: [], themeStudios: [], format, animeOnly: false };
}

const NO_THEME: Theme = {
  anchors: [],
  themeStudios: [],
  format: null,
  animeOnly: false,
};

/** What `channel` takes besides its ID, number, genres and pool. */
export interface ChannelOptions {
  readonly kid?: boolean;
  readonly anchors?: readonly Source[];
  readonly theme?: Theme;
  readonly extraSources?: readonly Source[];
  readonly bar?: QualifyingBar;
}

/** A curated channel whose recipe is about `genres`; `anchors` join its rules, as the resolver puts them there. */
export function channel(
  id: string,
  number: number,
  genres: readonly string[],
  pool: readonly ScheduleItem[],
  o: ChannelOptions = {},
): CurationChannel {
  const kid = o.kid ?? false;
  let band;
  if (kid) {
    band = "kids" as const;
  } else {
    band = bandOf(number);
    if (band === null) throw new Error("Required value was null.");
  }
  const recipe = createRecipe({
    key: id,
    name: id,
    personality: "Test.",
    band,
    number,
    optIn: false,
    sources: [...genres.map(sourceGenre), ...(o.extraSources ?? [])],
    exclusions: [],
    maxRating: kid ? "G" : null,
    ordering: "curated",
    collectionHints: [],
    theme: o.theme ?? NO_THEME,
    qualifyingBar: o.bar,
  });
  const channelRules = rules([...recipe.sources, ...(o.anchors ?? [])], {
    formatVersion: 3,
  });
  return createCurationChannel({
    id: channelId(id),
    number,
    recipe,
    kid,
    rules: channelRules,
    settings: schedulerSettingsFromRules(channelRules),
    pool,
  });
}

export function withPool(
  c: CurationChannel,
  pool: readonly ScheduleItem[],
): CurationChannel {
  return createCurationChannel({ ...c, pool });
}

/** The reference's `assertTrue(condition, message)`: fails with `message`, which names the case that broke. */
export function assertTrue(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}
