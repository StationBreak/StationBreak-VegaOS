// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { foldNameAscii } from "../../../model/nameFold";
import { isAirable } from "../../../model/schedule";
import {
  scheduleItemGroupId,
  type CanonicalId,
  type RuleItem,
  type RuleSnapshot,
  type ScheduleItem,
} from "../../../model/types";
import type { Source } from "../../../rules/types";
import { SourceMatcher } from "../../sourceMatcher";
import type { QualifyingBar, Recipe } from "../recipe";
import {
  foldMatcherName,
  matcherMatches,
  type FormatPromise,
  type NameMatcher,
} from "../theme";
import type { CurationChannel } from "./curation";
import { wrapLong } from "./curationDefaults";
import { fitPointsQ16, specificityQ16 } from "./fitScore";
import { runSync, type Steps } from "../../stepping";
import { Chunker } from "./chunking";
import { Titles, TITLE_FORMATS, type Title } from "./titles";
import { AFTER_HOURS_KEY } from "../../../rules/adultMark";
import {
  anchoredGroupsSteps,
  hasAdultSignal,
  wantsAdultSignal,
} from "./adultSignal";

/** The number of tones: made for kids or not, adult animation or not, times the three formats. */
export const TONES = 12;
const TONE_KID = 6;
const TONE_ADULT = 3;

// The natural order of two IDs: code unit by code unit, as Kotlin's `String.compareTo`.
function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

const itemOrder = (a: ScheduleItem, b: ScheduleItem): number =>
  compareText(a.id, b.id);

const idOrder = (a: CanonicalId, b: CanonicalId): number => compareText(a, b);

/** A title with its names folded once, the way a theme's names are, and its tone as a number below `TONES`. */
export interface FoldedTitle {
  readonly title: Title;
  readonly genres: readonly string[];
  readonly tags: readonly string[];
  readonly studios: readonly string[];
  readonly tone: number;
}

/**
 * One channel's candidates, worked out once and then only read. `cand` holds title indices, ascending; `ms`, `score`
 * and `anchor` run parallel to it. `pool` is the airable pool in canonical-ID order, and `itemPos` gives the candidate
 * position of each of its items, or -1 when the item's title is not a candidate here. `candTone` is the hours of each
 * tone over the candidates and `candMs` their sum. The home and guest marks belong to the run, not to the lane. The
 * Kotlin `LongArray`s are `bigint[]`; `kid` and `guestOnly` are read from the channel, as the Kotlin's are.
 */
export interface Lane {
  readonly channel: CurationChannel;
  readonly pool: readonly ScheduleItem[];
  readonly itemPos: Int32Array;
  readonly cand: Int32Array;
  readonly ms: readonly bigint[];
  readonly score: readonly bigint[];
  readonly anchor: readonly boolean[];
  readonly candTone: readonly bigint[];
  readonly candMs: bigint;
  readonly kid: boolean;
  readonly guestOnly: boolean;
  /**
   * The recipe's qualifying bar. A kid lane still needs only `CurationDefaults.MIN_TITLES_KIDS` titles (see
   * `Curation.statsOf`), whatever its bar says; a kid recipe always has the standard one.
   */
  readonly bar: QualifyingBar;
}

/** The `Lane` of its parts, with `kid` and `guestOnly` taken from the channel. */
export function createLane(
  input: Omit<Lane, "kid" | "guestOnly" | "bar">,
): Lane {
  return {
    ...input,
    kid: input.channel.kid,
    guestOnly: input.channel.recipe.guestOnly,
    bar: input.channel.recipe.qualifyingBar,
  };
}

/** What the lane work makes: the titles, where each one sits in the list, and every channel's lane. */
interface LaneParts {
  readonly titles: readonly FoldedTitle[];
  readonly titleIndex: ReadonlyMap<CanonicalId, number>;
  readonly titleMs: readonly bigint[];
  readonly lanes: readonly Lane[];
}

/**
 * Builds the lanes of `channels` (sorted by number, then ID): the airable pool (A4), the candidates after the anime
 * rule, each candidate's hours, anchors and fit score, each worked out once. The work is `laneParts`, a generator; this
 * class holds its result, so an instance is always whole (no half-built object).
 */
export class LaneBuilder {
  /** The position of a title ID in `titles`. A lookup only. */
  readonly titleIndex: ReadonlyMap<CanonicalId, number>;

  /** The titles of every airable pool item the snapshot holds, ascending by ID. */
  readonly titles: readonly FoldedTitle[];

  /**
   * The airable hours of each title (parallel to `titles`) over every pool, each item once, before any channel's own filter
   * (#1153): what an anchor's channel is measured against.
   */
  readonly titleMs: readonly bigint[];

  readonly lanes: readonly Lane[];

  private constructor(parts: LaneParts) {
    this.titleIndex = parts.titleIndex;
    this.titles = parts.titles;
    this.titleMs = parts.titleMs;
    this.lanes = parts.lanes;
  }

  /** The lanes of `channels`, worked out at once. */
  static create(
    snapshot: RuleSnapshot,
    channels: readonly CurationChannel[],
  ): LaneBuilder {
    return new LaneBuilder(runSync(laneParts(snapshot, channels)));
  }

  /**
   * The lanes of `channels`, as steps: the same work as `create` (one generator drives both), yielding about every
   * `CURATION_CHUNK_ITEMS` items of its loops and after each channel's lane, so a caller on a thread that must stay
   * responsive can pause in between. The snapshot and the channels must not be mutated while it is paused.
   */
  static *steps(
    snapshot: RuleSnapshot,
    channels: readonly CurationChannel[],
  ): Steps<LaneBuilder> {
    return new LaneBuilder(yield* laneParts(snapshot, channels));
  }
}

function laneParts(
  snapshot: RuleSnapshot,
  channels: readonly CurationChannel[],
): Steps<LaneParts> {
  return new LaneWork(snapshot).run(channels);
}

/** The lane building in progress: scratch state, one instance per run, never shared. */
class LaneWork {
  private readonly snapshot: RuleSnapshot;

  // Items counted across every loop of the run, so a chunk is a chunk of items however the loops are cut.
  private readonly chunk = new Chunker();

  private readonly entries = new Map<CanonicalId, RuleItem>();

  private readonly titleIndex = new Map<CanonicalId, number>();

  private titles: readonly FoldedTitle[] = [];

  // Indexed by title; each lane leaves them as it found them (0 and -1), so one pair serves every lane.
  private scratchMs: bigint[] = [];

  private scratchPos = new Int32Array(0);

  constructor(snapshot: RuleSnapshot) {
    this.snapshot = snapshot;
  }

  *run(channels: readonly CurationChannel[]): Steps<LaneParts> {
    // Each step reads what the ones before it made (the Kotlin property initialisers ran in this order).
    const pools: ScheduleItem[][] = [];
    for (const channel of channels) {
      pools.push(yield* airableSteps(channel, this.chunk));
      yield "airable-channel";
    }
    this.titles = yield* this.foldTitles(pools);
    const titleMs = yield* this.titleMsOf(pools);
    this.scratchMs = this.titles.map(() => 0n);
    this.scratchPos = new Int32Array(this.titles.length).fill(-1);
    const lanes: Lane[] = [];
    for (let i = 0; i < channels.length; i++) {
      lanes.push(yield* this.build(channels[i], pools[i]));
      yield "lane";
    }
    return {
      titles: this.titles,
      titleIndex: this.titleIndex,
      titleMs,
      lanes,
    };
  }

  // The airable hours of each title over every pool, each item once (#1153).
  private *titleMsOf(
    pools: readonly (readonly ScheduleItem[])[],
  ): Steps<bigint[]> {
    const total: bigint[] = this.titles.map(() => 0n);
    for (const item of yield* distinctItemsSteps(pools, this.chunk)) {
      const t = this.titleOf(item);
      if (t >= 0) total[t] = wrapLong(total[t] + item.runtimeMs);
      if (this.chunk.due()) yield "title-ms";
    }
    return total;
  }

  private *foldTitles(
    pools: readonly (readonly ScheduleItem[])[],
  ): Steps<readonly FoldedTitle[]> {
    const distinct = yield* distinctItemsSteps(pools, this.chunk);
    const wanted = new Set<CanonicalId>();
    for (const item of distinct) {
      wanted.add(item.id);
      if (this.chunk.due()) yield "fold-wanted";
    }
    for (const entry of this.snapshot.items) {
      if (wanted.has(entry.item.id)) this.entries.set(entry.item.id, entry);
      if (this.chunk.due()) yield "fold-entries";
    }
    const byId = yield* Titles.ofSteps(this.snapshot, distinct, this.chunk);
    const ids = [...byId.keys()];
    ids.sort(idOrder);
    const out: FoldedTitle[] = [];
    for (let i = 0; i < ids.length; i++) {
      this.titleIndex.set(ids[i], i);
      out.push(foldTitle(byId.get(ids[i]) as Title));
      if (this.chunk.due()) yield "fold-titles";
    }
    return out;
  }

  private *build(
    channel: CurationChannel,
    pool: readonly ScheduleItem[],
  ): Steps<Lane> {
    const titles = this.titles;
    const anchored = yield* anchoredGroupsSteps(
      this.snapshot,
      channel,
      pool,
      this.chunk,
    );
    const itemTitle = new Int32Array(pool.length);
    const touched = new Int32Array(pool.length);
    let count = 0;
    for (let i = 0; i < pool.length; i++) {
      if (this.chunk.due()) yield "build-items";
      const t = this.titleOf(pool[i]);
      itemTitle[i] =
        t >= 0 && admits(channel, titles[t].title, anchored) ? t : -1;
      if (itemTitle[i] < 0) continue;
      if (this.scratchPos[t] < 0) {
        this.scratchPos[t] = 0;
        touched[count++] = t;
      }
      this.scratchMs[t] = wrapLong(this.scratchMs[t] + pool[i].runtimeMs);
    }
    const cand = touched.slice(0, count);
    cand.sort();
    const ms: bigint[] = new Array<bigint>(count).fill(0n);
    const candTone: bigint[] = new Array<bigint>(TONES).fill(0n);
    let candMs = 0n;
    for (let p = 0; p < cand.length; p++) {
      if (this.chunk.due()) yield "build-cand";
      this.scratchPos[cand[p]] = p;
      ms[p] = this.scratchMs[cand[p]];
      const tone = titles[cand[p]].tone;
      candTone[tone] = wrapLong(candTone[tone] + ms[p]);
      candMs = wrapLong(candMs + ms[p]);
    }
    const itemPos = new Int32Array(pool.length);
    for (let i = 0; i < pool.length; i++) {
      if (this.chunk.due()) yield "build-itempos";
      itemPos[i] = itemTitle[i] >= 0 ? this.scratchPos[itemTitle[i]] : -1;
    }
    for (const t of cand) {
      this.scratchPos[t] = -1;
      this.scratchMs[t] = 0n;
    }
    const anchor = yield* this.anchorsOf(channel, pool, itemPos, cand);
    const score = yield* this.scoresOf(channel, cand, anchor, candTone, candMs);
    return createLane({
      channel,
      pool,
      itemPos,
      cand,
      ms,
      score,
      anchor,
      candTone,
      candMs,
    });
  }

  // The title of an item the snapshot holds, by its snapshot entry's group, or -1.
  private titleOf(item: ScheduleItem): number {
    const entry = this.entries.get(item.id);
    if (entry === undefined) return -1;
    return this.titleIndex.get(scheduleItemGroupId(entry.item)) ?? -1;
  }

  // anchors(n): an item matched by a Collection, Series or Item source of the rules, or a studio matching a Studio
  // anchor of the theme. Anchors resolve into exactly those source kinds; a Studio source cannot tell an anchor
  // studio from a theme studio, so studio anchors are read from the theme through the same fold.
  private *anchorsOf(
    channel: CurationChannel,
    pool: readonly ScheduleItem[],
    itemPos: Int32Array,
    cand: Int32Array,
  ): Steps<boolean[]> {
    const anchor: boolean[] = new Array<boolean>(cand.length).fill(false);
    const idSources = idSourcesOf(channel.rules.sources);
    if (idSources.length > 0) {
      const matcher = new SourceMatcher(idSources, this.snapshot);
      for (let i = 0; i < pool.length; i++) {
        if (this.chunk.due()) yield "build-anchors";
        const pos = itemPos[i];
        if (pos < 0 || anchor[pos]) continue;
        const entry = this.entries.get(pool[i].id) as RuleItem;
        const seriesId = entry.item.seriesId;
        anchor[pos] = matcher.matches(
          entry,
          seriesId === null
            ? null
            : (this.snapshot.series.get(seriesId) ?? null),
        );
      }
    }
    const studioAnchors = studioAnchorsOf(channel.recipe);
    if (studioAnchors.length > 0) {
      for (let p = 0; p < cand.length; p++) {
        anchor[p] =
          anchor[p] || matchesAny(studioAnchors, this.titles[cand[p]].studios);
      }
    }
    return anchor;
  }

  // score(n, t) for t in cand(n): the channel's specificity once, plus each title's points (no allocation).
  private *scoresOf(
    channel: CurationChannel,
    cand: Int32Array,
    anchor: readonly boolean[],
    candTone: readonly bigint[],
    candMs: bigint,
  ): Steps<bigint[]> {
    const recipe = channel.recipe;
    const genres = foldedDistinct(recipe.themeGenres);
    const tags = foldedDistinct(recipe.themeTags);
    const studios = recipe.theme?.themeStudios ?? [];
    const promise = recipe.theme?.format ?? null;
    const guestOnly = recipe.guestOnly;
    const specificity = specificityQ16(cand.length);
    const score: bigint[] = new Array<bigint>(cand.length).fill(0n);
    for (let p = 0; p < cand.length; p++) {
      if (this.chunk.due()) yield "build-scores";
      const t = this.titles[cand[p]];
      score[p] = wrapLong(
        specificity +
          fitPointsQ16(
            hits(genres, t.genres),
            hits(tags, t.tags),
            matchesAny(studios, t.studios),
            guestOnly,
            anchor[p],
            t.title.madeForKids && channel.kid,
            formatFits(promise, t.title),
            candTone[t.tone],
            candMs,
          ),
      );
    }
    return score;
  }
}

/**
 * The items of `pools`, each once (the first time it is met), so the title build reads every item once however many
 * channels share it.
 */
export function distinctItems(
  pools: readonly (readonly ScheduleItem[])[],
): ScheduleItem[] {
  return runSync(distinctItemsSteps(pools, new Chunker()));
}

/** `distinctItems`, as steps. */
function* distinctItemsSteps(
  pools: readonly (readonly ScheduleItem[])[],
  chunk: Chunker,
): Steps<ScheduleItem[]> {
  const seen = new Set<CanonicalId>();
  const out: ScheduleItem[] = [];
  for (const pool of pools) {
    for (const item of pool) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        out.push(item);
      }
      if (chunk.due()) yield "distinct";
    }
  }
  return out;
}

// A4: only what can air is curated or claimed, in canonical-ID order (a stable sort, as Kotlin's `sortWith`).
function* airableSteps(
  channel: CurationChannel,
  chunk: Chunker,
): Steps<ScheduleItem[]> {
  const out: ScheduleItem[] = [];
  for (const item of channel.pool) {
    if (isAirable(channel.settings, item.runtimeMs, item.kind)) out.push(item);
    if (chunk.due()) yield "airable";
  }
  out.sort(itemOrder);
  return out;
}

// tone(t) = (made for kids, adult animation and not for kids, format), as one number.
function foldTitle(title: Title): FoldedTitle {
  let folded = foldedTitles.get(title);
  if (folded === undefined) {
    folded = foldedFacts(title);
    foldedTitles.set(title, folded);
  }
  return folded;
}

// One fold per title object, which the snapshot's index keeps between planning and the days (#464).
const foldedTitles = new WeakMap<Title, FoldedTitle>();

function foldedFacts(title: Title): FoldedTitle {
  const genres = title.genres.map((g) => foldNameAscii(g));
  const tags = title.tags.map((t) => foldNameAscii(t));
  const studios = title.studios.map((s) => foldMatcherName(s));
  const kid = title.madeForKids ? TONE_KID : 0;
  const adult = !title.madeForKids && title.adultAnimation ? TONE_ADULT : 0;
  return {
    title,
    genres,
    tags,
    studios,
    tone: kid + adult + TITLE_FORMATS.indexOf(title.format),
  };
}

// The anime rule: an anime-only channel keeps only anime; a grown-up channel that is not anime-only drops it. After Hours is
// exempt (#1078): an Explicit title, anime or not, airs there or nowhere. Then the adult-signal rule (catalog 17, #1154) for a
// channel that asks for it. A keep-out title (catalog 19, #1030) is out of any channel that names it, After Hours aside.
export function admits(
  channel: CurationChannel,
  title: Title,
  anchored: ReadonlySet<CanonicalId> = NO_ANCHORED,
): boolean {
  // The recipe is read once: the lane build calls this per item, and its slice bound counts these reads.
  const recipe = channel.recipe;
  const anime = title.format === "anime";
  if (recipe.key === AFTER_HOURS_KEY) return true;
  if (keptOut(recipe, title)) return false;
  if (recipe.theme?.animeOnly === true) return anime;
  if (!channel.kid && anime) return false;
  return !wantsAdultSignal(recipe) || hasAdultSignal(recipe, title, anchored);
}

const NO_ANCHORED: ReadonlySet<CanonicalId> = new Set();

// Catalog 19 (#1030): a title whose name a keep-out matcher of the recipe matches is never a candidate there.
function keptOut(recipe: Recipe, title: Title): boolean {
  const matchers = recipe.theme?.keepOutTitles ?? [];
  return (
    matchers.length > 0 &&
    title.names.some((name) => matchers.some((m) => matcherMatches(m, name)))
  );
}

// Films promise a title that is not a series; short series promise a series; no promise gives no bonus.
function formatFits(promise: FormatPromise | null, title: Title): boolean {
  switch (promise) {
    case "films":
      return !title.isSeries;
    case "shortSeries":
      return title.isSeries;
    case null:
      return false;
  }
}

export function idSourcesOf(sources: readonly Source[]): Source[] {
  const out: Source[] = [];
  for (const s of sources) {
    if (s.kind === "collection" || s.kind === "series" || s.kind === "item") {
      out.push(s);
    }
  }
  return out;
}

function studioAnchorsOf(recipe: Recipe): NameMatcher[] {
  const out: NameMatcher[] = [];
  for (const a of recipe.theme?.anchors ?? []) {
    if (a.kind === "studio") out.push(a.match);
  }
  return out;
}

export function foldedDistinct(names: readonly string[]): string[] {
  const out: string[] = [];
  for (const n of names) {
    const f = foldNameAscii(n);
    if (!out.includes(f)) out.push(f);
  }
  return out;
}

function hits(wanted: readonly string[], have: readonly string[]): number {
  let n = 0;
  for (const w of wanted) if (have.includes(w)) n++;
  return n;
}

export function matchesAny(
  matchers: readonly NameMatcher[],
  foldedNames: readonly string[],
): boolean {
  for (const name of foldedNames) {
    for (const m of matchers) if (matcherMatches(m, name)) return true;
  }
  return false;
}
