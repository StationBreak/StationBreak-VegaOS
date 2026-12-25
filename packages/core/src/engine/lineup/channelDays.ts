// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../model/channelId";
import type {
  CanonicalId,
  RuleSnapshot,
  ScheduleItem,
} from "../../model/types";
import {
  CollectionNames,
  FilmCollections,
  scheduleItemGroupId,
} from "../../model/types";
import {
  epochMs,
  TITLE_KEEPS_NONE,
  TITLE_WEIGHTS_NONE,
  titleWeightsOf,
  titleWeightsIsEmpty,
  type SchedulerSettings,
  type TitleKeeps,
  type TitleWeights,
  playsPasses,
} from "../../model/schedule";
import type { ChannelRules, Source } from "../../rules/types";
import { ratingRank } from "../../rules/rating";
import { buildWindowedDay, type Day } from "../../scheduler/day";
import {
  build as buildEpochPool,
  dayPool as dayPoolOf,
} from "../../scheduler/epochPool";
import { cutoff, epochNumber, epochStart } from "../../scheduler/epochs";
import { filterExtras } from "../extrasFilter";
import { groupCollectionsOf } from "../groupCollections";
import type { Pool, PoolCounts } from "../pool";
import { evaluatePoolSteps } from "../poolEvaluator";
import type { PoolPolicy } from "../poolPolicy";
import {
  isSettingsRefusal,
  schedulerSettingsFromRules,
} from "../schedulerSettingsFromRules";
import {
  Curation,
  type CuratedPool,
  type CurationChannel,
  type Homes,
} from "./curation/curation";
import { ChannelCeilings, KIDS_MAX_RATING } from "./channelCeilings";
import { withoutHouseholdCollections } from "./householdSources";
import { basePolicyOf, policyOfChannel, policyOfRecipe } from "./kidStatus";
import { leftoversPoolSteps } from "./leftovers";
import { LibraryNames } from "./libraryNames";
import {
  channelNumber,
  LineupIds,
  type ChannelSourceCustom,
  type ChannelSourceStarter,
  type Lineup,
  type LineupChannel,
} from "./lineup";
import {
  createLineupDay,
  isCuratedOn,
  leavesBy,
  lineupDayStartingAt,
  startsAfter,
  type LineupDay,
} from "./lineupDay";
import { withinLimit } from "../../rules/rating";
import { householdFor } from "./lineupRoll";
import { rulesAt as dayRulesAt } from "./moveMarker";
import {
  BAND_NUMBERS,
  type LeftoversRecipe,
  type Recipe,
  type StarterCatalogView,
} from "./recipe";
import { runAsync, runSync, type StepOptions, type Steps } from "../stepping";
import { RecipeResolver } from "./recipeResolver";
import { StarterCatalog } from "./starterCatalog";

// The pure part of the reference's `core:domain` day build (`LineupDays.kt`, as `BuiltInScheduleSource.channelDays` uses
// it): how a lineup, a library snapshot and a moment become each switched-on channel's broadcast day. Ported are the
// scheduling of the lineup's channels at a moment (`scheduled`), the pool of each kind of channel (ruled, curated,
// leftovers, not yet started, household collections off), the claims the leftovers channels make, the rating ceiling a
// channel is scheduled under (`Ceilings`), the empty reasons (`hiddenReason`) and the day's layout through the
// scheduler. Not ported, because no fixture day depends on it and the Vega app has no use for it here: the days taken
// over from an earlier build, the repair record of a day (spec 26) and the counts that report airing nowhere. The days
// kept on disk (`PersistedDays`, `DaySnapshotCodec`) are in `persistedDays.ts`; this file gives them the two things they
// read from a build: `scheduledAt` (which days a lineup has at a moment) and `dayRestorer` (a day made back from its pool).

/** Why a day is empty, as the reference's `HiddenReason` names it (in its precedence). */
export const HIDDEN_REASONS = [
  "CollectionsNotSynced",
  "HouseholdCollectionsOff",
  "LibraryNotChosen",
  "NoMatches",
  "NothingMadeForKids",
  "ChildrensRatingsOnly",
  "AllExcluded",
  "AllFilteredOut",
  "AllBlockedByCeiling",
  "EmptyToday",
] as const;

export type HiddenReason = (typeof HIDDEN_REASONS)[number];

/**
 * A switched-on channel's broadcast day: its `settings`, the epoch `n`, the day's `pool` (the pool of the epoch with the
 * trim window of the channel's keeps applied), its `films` side map, its `weights`, its `keeps` and the laid-out `day`.
 * `keeps` are there only on a day that plays passes (rules format 7); they are not applied again: only the period
 * reads them. `homed` are the titles of the pool whose home is this channel, as the build's curation placed them; empty when it is
 * home to none (a custom channel, the leftovers, an empty day). `hidden` is why the day is empty, or null.
 * `ceilingRank` is the tier of the rating ceiling the channel is scheduled under, or null.
 */
export interface ChannelDay {
  readonly channel: LineupChannel;
  readonly name: string;
  readonly settings: SchedulerSettings;
  readonly n: bigint;
  readonly epochStartMs: bigint;
  readonly epochEndMs: bigint;
  readonly pool: readonly ScheduleItem[];
  readonly films: FilmCollections;
  readonly weights: TitleWeights;
  readonly keeps?: TitleKeeps;
  readonly homed: ReadonlySet<CanonicalId>;
  readonly hidden: HiddenReason | null;
  readonly ceilingRank: number | null;
  readonly day: Day;
}

/** What `channelDays` is given besides the lineup and the moment. */
export interface ChannelDaysOptions {
  /** The catalog the lineup's recipes are read from; default `StarterCatalog`. */
  readonly catalog?: StarterCatalogView;
  /**
   * When the extras filter starts to apply (`RefreshMeta.extrasFromMs`): a day whose start is at or after it is built
   * from a snapshot without the extras. Null is never. A first lineup of an account filters from the start of time.
   */
  readonly extrasFromMs: bigint | null;
  /**
   * The device's move marker (`moveMarker.ts`): a custom channel or edited starter reads as format 7 for a day that
   * starts after it. Absent or null moves nothing.
   */
  readonly moveMarkerMs?: bigint | null;
  /** The libraries the days read: a day whose every library source is outside them is `LibraryNotChosen`. */
  readonly libraries?: ReadonlySet<CanonicalId>;
}

/**
 * The switched-on channels' days at `atMs` over `lineup`, in number order (`BuiltInScheduleSource.channelDays`).
 * `readSnapshot(cutoffMs)` gives the library as the device held it before that cut-off, extras and all: each day is
 * built from the snapshot at its own cut-off, filtered of extras where `extrasFromMs` says (`filterExtras`). Each is
 * read at most once per cut-off and kind.
 */
export function channelDays(
  lineup: Lineup,
  atMs: bigint,
  readSnapshot: (cutoffMs: bigint) => RuleSnapshot,
  options: ChannelDaysOptions,
): readonly ChannelDay[] {
  const { build, scheduled } = prepare(lineup, atMs, readSnapshot, options);
  return build.days(scheduled);
}

/**
 * `channelDays`, paced for a caller on a thread that must stay responsive (the app's JS thread: a thread monitor kills it if
 * it does not answer for seconds): the work pauses (`stepOptions.pause`) whenever the time budget has been spent, and stops
 * with `StepsCancelled` when `stepOptions.isLive` turns false. The same algorithm as `channelDays` (one generator drives both) and the
 * same days, in the same order.
 */
export function channelDaysAsync(
  lineup: Lineup,
  atMs: bigint,
  readSnapshot: (cutoffMs: bigint) => RuleSnapshot,
  options: ChannelDaysOptions,
  stepOptions: StepOptions,
): Promise<readonly ChannelDay[]> {
  const { build, scheduled } = prepare(lineup, atMs, readSnapshot, options);
  return build.daysAsync(scheduled, stepOptions);
}

/**
 * What `channelDays` would work from at `atMs`, as text: for every scheduled channel its ID, the day (epoch) number that
 * holds `atMs`, its scheduler settings, whether its day is empty because it starts later, the curation it reads and the
 * snapshot cut-off it is built from. A day's content is a function of these and of the snapshot alone (`Build.days` reads
 * nothing else), so two moments with the same key give the SAME days: days built for one may be handed back for the other.
 * Cheap: it schedules the lineup and builds no day.
 */
export function channelDaysKey(
  lineup: Lineup,
  atMs: bigint,
  options: ChannelDaysOptions,
): string {
  const scheduled = scheduledAt(lineup, atMs, options);
  return JSON.stringify(
    scheduled.map((s) => [
      s.channel.id.value,
      s.n,
      s.extras,
      s.starting,
      s.curation === null ? null : s.curation.text,
      s.cut.key,
      s.settings,
    ]),
    (_key, value: unknown) => (typeof value === "bigint" ? `${value}n` : value),
  );
}

// The lineup's channels scheduled at `atMs`, and the build that makes their days: the setup both entry points share.
function prepare(
  lineup: Lineup,
  atMs: bigint,
  readSnapshot: (cutoffMs: bigint) => RuleSnapshot,
  options: ChannelDaysOptions,
): { build: Build; scheduled: readonly Scheduled[] } {
  return {
    build: new Build(
      options.catalog ?? StarterCatalog,
      lineup,
      readSnapshot,
      options.libraries ?? null,
      options.moveMarkerMs ?? null,
    ),
    scheduled: scheduledAt(lineup, atMs, options),
  };
}

/**
 * The channels of `lineup` that are scheduled at `atMs`, in number order, each with the day (epoch) that holds it
 * (`LineupDays.scheduled`): the lineup's days as a list of what each is, before any is built. Cheap: no pool is worked out.
 */
export function scheduledAt(
  lineup: Lineup,
  atMs: bigint,
  options: ChannelDaysOptions,
): readonly Scheduled[] {
  return new LineupDays(options.catalog ?? StarterCatalog).scheduled(
    lineup,
    atMs,
    options.extrasFromMs,
    options.moveMarkerMs ?? null,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Scheduling the lineup's channels at a moment
// ---------------------------------------------------------------------------------------------------------------

/**
 * The curation a day reads (spec 23): the curated on-set `on` (channel IDs, ascending) and the "Use my collections"
 * flag in force that day, `basis` when both are the lineup's basis. A value: two are equal when their `text` is.
 */
export interface DayCuration {
  readonly on: readonly ChannelId[];
  readonly household: boolean;
  readonly basis: boolean;
  readonly text: string;
}

function dayCurationOf(
  on: readonly ChannelId[],
  household: boolean,
  basis: boolean,
): DayCuration {
  const sorted = [...on].sort(compareChannelIds);
  return {
    on: sorted,
    household,
    basis,
    text: `on=${sorted.map((id) => id.value).join(",")} household=${household} basis=${basis}`,
  };
}

/** A snapshot a day is built from: its cut-off, whether the extras filter applied, and the day's start. */
export interface Cut {
  readonly cutoffMs: bigint;
  readonly extras: boolean;
  readonly dayStartMs: bigint;
  readonly key: string;
}

function cutOf(cutoffMs: bigint, extras: boolean, dayStartMs: bigint): Cut {
  return {
    cutoffMs,
    extras,
    dayStartMs,
    key: `${cutoffMs}|${extras}|${dayStartMs}`,
  };
}

// Cut-off, then extras (false first), then the day's start: the order `Cut` compares in.
function compareCuts(a: Cut, b: Cut): number {
  if (a.cutoffMs !== b.cutoffMs) return a.cutoffMs < b.cutoffMs ? -1 : 1;
  if (a.extras !== b.extras) return a.extras ? 1 : -1;
  if (a.dayStartMs !== b.dayStartMs)
    return a.dayStartMs < b.dayStartMs ? -1 : 1;
  return 0;
}

/**
 * A switched-on channel that can be scheduled, with the day that holds the moment asked about. `extras` is whether the
 * extras filter applies to the day. `curation` is the curation of the day for a curated starter and for a leftovers
 * channel, and null for any other. `starting` is a channel switched on for a later boundary: its day is empty.
 */
export interface Scheduled {
  readonly channel: LineupChannel;
  readonly settings: SchedulerSettings;
  readonly n: bigint;
  readonly extras: boolean;
  readonly curation: DayCuration | null;
  readonly starting: boolean;
  readonly cut: Cut;
}

/**
 * The leftovers channels of `lineup` in the order they claim in: ceilinged first, then by number and ID. Shelved ones
 * claim nothing.
 */
export function claimOrderOf(
  lineup: Lineup,
  ceilings: Ceilings,
): LineupChannel[] {
  return lineup.channels
    .filter((c) => c.source.kind === "leftovers" && c.state !== "shelf")
    .sort((a, b) => {
      const aNone = ceilings.of(a) === null;
      const bNone = ceilings.of(b) === null;
      if (aNone !== bNone) return aNone ? 1 : -1;
      return lineupChannelOrder(a, b);
    });
}

/** A grown-up leftovers number, for the stand-in recipe of a retired leftovers key. */
const RETIRED_NUMBER = 199;

function compareChannelIds(a: ChannelId, b: ChannelId): number {
  return a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
}

/** Number order, channels without a number last, then ID: the order features list channels in (`CHANNEL_ORDER`). */
export function lineupChannelOrder(a: LineupChannel, b: LineupChannel): number {
  const x = channelNumber(a);
  const y = channelNumber(b);
  if (x !== y) {
    if (x === null) return 1;
    if (y === null) return -1;
    return x < y ? -1 : 1;
  }
  return a.id.value < b.id.value ? -1 : a.id.value > b.id.value ? 1 : 0;
}

class LineupDays {
  private readonly catalog: StarterCatalogView;

  private readonly recipeKeys: ReadonlySet<string>;

  constructor(catalog: StarterCatalogView) {
    this.catalog = catalog;
    this.recipeKeys = new Set(catalog.recipes.map((r) => r.key));
  }

  /**
   * The channels of `lineup` that are scheduled at `atMs`, in number order. A day is filtered of extras when its start
   * is at or after `extrasFromMs` (null is never). A channel that leaves the lineup by the day's start is not scheduled;
   * one that starts on a later day is `starting`, with an empty day; which starters are curated is `isCuratedOn`. A
   * starter's settings are those of the rules for the day that holds `atMs` (`rulesFor`), not today's newest.
   */
  scheduled(
    lineup: Lineup,
    atMs: bigint,
    extrasFromMs: bigint | null,
    moveMarkerMs: bigint | null,
  ): readonly Scheduled[] {
    const ruled = this.ruledAt(lineup, atMs, moveMarkerMs);
    // The curated starters on the air on each day start: the on-set of that day, unless the basis holds it.
    const curatedOnByStart = new Map<bigint, ChannelId[]>();
    for (const [channel, settings] of ruled) {
      const day = lineupDayOf(settings, atMs);
      if (!startsAfter(channel, day) && this.isCurated(channel, day.startMs)) {
        const list = curatedOnByStart.get(day.startMs) ?? [];
        list.push(channel.id);
        curatedOnByStart.set(day.startMs, list);
      }
    }
    const curations = new Map<bigint, DayCuration>();
    return ruled.map(([channel, settings]) => {
      const n = epochNumber(settings, atMs);
      const day = lineupDayOf(settings, atMs);
      const start = day.startMs;
      const starting = startsAfter(channel, day);
      const reads =
        !starting &&
        (channel.source.kind === "leftovers" || this.isCurated(channel, start));
      let curation: DayCuration | null = null;
      if (reads) {
        curation = curations.get(start) ?? null;
        if (curation === null) {
          curation = this.curationOf(
            lineup,
            start,
            curatedOnByStart.get(start) ?? [],
          );
          curations.set(start, curation);
        }
      }
      const extras = extrasFromMs !== null && start >= extrasFromMs;
      return {
        channel,
        settings,
        n,
        extras,
        curation,
        starting,
        cut: cutOf(cutoff(settings, n), extras, epochStart(settings, n)),
      };
    });
  }

  // The channels of `lineup` on, numbered, with settings, and not gone by the day of each that holds `atMs`, in number
  // order, each with its settings.
  private ruledAt(
    lineup: Lineup,
    atMs: bigint,
    moveMarkerMs: bigint | null,
  ): [LineupChannel, SchedulerSettings][] {
    const ruled: [LineupChannel, SchedulerSettings][] = [];
    for (const channel of [...lineup.channels].sort(lineupChannelOrder)) {
      const numberedOn =
        channel.state === "on" && channelNumber(channel) !== null;
      const settings = numberedOn
        ? this.settingsOf(channel, lineup, atMs, moveMarkerMs)
        : null;
      if (
        settings !== null &&
        !leavesBy(channel, lineupDayOf(settings, atMs))
      ) {
        ruled.push([channel, settings]);
      }
    }
    return ruled;
  }

  private isCurated(channel: LineupChannel, dayStartMs: bigint): boolean {
    return isCuratedOn(channel, dayStartMs, this.recipeKeys);
  }

  // The curation of the day that starts at `dayStartMs`: the basis's on-set and flag before its boundary, else the
  // curated starters scheduled that day and the flag in force.
  private curationOf(
    lineup: Lineup,
    dayStartMs: bigint,
    scheduledOn: readonly ChannelId[],
  ): DayCuration {
    const basis = lineup.curationBasis;
    return basis !== null && dayStartMs < basis.fromMs
      ? dayCurationOf([...basis.on], basis.household, true)
      : dayCurationOf(scheduledOn, householdFor(lineup, dayStartMs), false);
  }

  // Null for a channel with no scheduler settings (an unusable one, or settings the scheduler refuses: the channel is
  // not scheduled rather than the whole lineup failing).
  private settingsOf(
    channel: LineupChannel,
    lineup: Lineup,
    atMs: bigint,
    moveMarkerMs: bigint | null,
  ): SchedulerSettings | null {
    try {
      const source = channel.source;
      switch (source.kind) {
        case "starter":
        case "custom":
          return ruledSettings(source, atMs, moveMarkerMs);
        case "leftovers":
          return this.leftoversSettings(source.recipeKey, lineup);
        case "unusable":
          return null;
      }
    } catch (error) {
      if (isSettingsRefusal(error)) return null;
      throw error;
    }
  }

  // The catalog's recipe while the key is in it. A retired key keeps the same settings: they depend only on the key, the
  // server and the lineup's offset, so a stand-in recipe with that key gives them.
  private leftoversSettings(
    recipeKey: string,
    lineup: Lineup,
  ): SchedulerSettings {
    const recipe: LeftoversRecipe = this.catalog.leftovers.find(
      (l) => l.key === recipeKey,
    ) ?? {
      key: recipeKey,
      name: recipeKey,
      personality: "",
      number: RETIRED_NUMBER,
      maxRating: null,
    };
    return RecipeResolver.leftoversSettings(
      recipe,
      lineup.serverId,
      lineup.utcOffsetMinutes,
    );
  }
}

// The settings of the rules for the day of `source`'s own timing that holds `atMs`. The move to format 7 changes no
// timing, so the day is that of the stored rules.
function ruledSettings(
  source: ChannelSourceStarter | ChannelSourceCustom,
  atMs: bigint,
  moveMarkerMs: bigint | null,
): SchedulerSettings {
  const current = schedulerSettingsFromRules(source.rules);
  const start = epochStart(current, epochNumber(current, atMs));
  return schedulerSettingsFromRules(
    dayRulesAt(moveMarkerMs, source, start) as ChannelRules,
  );
}

// The broadcast day of `settings` that holds `atMs`, for the engine's shared day predicates.
function lineupDayOf(settings: SchedulerSettings, atMs: bigint): LineupDay {
  const n = epochNumber(settings, atMs);
  return createLineupDay(epochStart(settings, n), epochStart(settings, n + 1n));
}

// ---------------------------------------------------------------------------------------------------------------
// The rating ceiling a channel is scheduled under
// ---------------------------------------------------------------------------------------------------------------

// Re-exported: the constant lives with the reader of the reference (`channelCeilings.ts`).
export { KIDS_MAX_RATING };

// KID CHANNEL VERSUS KID CEILING (the one explanation; `kidStatus.ts` and `catalogRenumbering.ts` link here). A kid channel is
// known by its number (the Kids band, 1 to 33) or by an ever-kid-safe key (`isKidChannel`). Before catalog 8 the Kids band was
// 1 to 99, so a custom channel numbered 34 to 99 was a kid channel by number. `catalogRenumbering.ts` moves such a custom
// channel into 1 to 33 at the refresh that takes catalog 8, but one that cannot move (the Kids band is full; the reference
// documents the same limit) stays where it is and is NOT a kid channel (`isKidChannel` is false, `basePolicyOf` is the custom
// policy, no kids-only pool). What such a channel airs is its own ceiling, as in the reference: a viewer's own custom channel
// has no hidden cap once the lineup is on catalog 8 or later, because `FloorMigration` (on every refresh) moves one whose ceiling
// is above its band up to a band that fits it, and the edits refuse to place one below its floor (`ChannelFloors`, `belowBand`).
//
// ONE WINDOW, STRICTER THAN THE REFERENCE: a lineup stored before catalog 8 whose newer catalog is still waiting for the collection
// pass keeps its old kids custom channels (custom at 34 to 99) out of the floor work (`pendingRenumbering`), so that the renumbering
// can still find them. Until the lineup takes the catalog (its `catalogVersion` is below `YOUNG_BANDS_VERSION`), `Ceilings` holds
// such a channel to PG, as the port always did (#222). The reference has no such hold and has a worse gap on the same path (the
// floor work moves the channel to 600 and the renumbering never finds it again).

/**
 * The rating ceiling a channel is scheduled under, which never comes from the stored lineup alone (`Ceilings.kt`):
 * `ChannelCeilings.of` over the catalog, plus the window above when `lineupCatalogVersion` (the lineup's, null when not given) is
 * below `YOUNG_BANDS_VERSION`.
 */
export class Ceilings {
  private readonly catalog: StarterCatalogView;

  private readonly legacyYoungBands: boolean;

  constructor(
    catalog: StarterCatalogView,
    lineupCatalogVersion: number | null = null,
  ) {
    this.catalog = catalog;
    this.legacyYoungBands =
      lineupCatalogVersion !== null &&
      lineupCatalogVersion < StarterCatalog.YOUNG_BANDS_VERSION;
  }

  /** The ceiling `channel` is scheduled under, or null for none. */
  of(channel: LineupChannel): string | null {
    const ceiling = ChannelCeilings.of(channel, this.catalog);
    return this.legacyYoungBands &&
      isCustomInYoungBands(channel) &&
      !withinLimit(ceiling, KIDS_MAX_RATING)
      ? KIDS_MAX_RATING
      : ceiling;
  }
}

// A custom-source channel numbered 34 to 99: what a lineup from before catalog 8 held as a kid channel by number.
function isCustomInYoungBands(channel: LineupChannel): boolean {
  const number = channelNumber(channel);
  return (
    channel.source.kind === "custom" &&
    number !== null &&
    number >= BAND_NUMBERS.family.first &&
    number <= BAND_NUMBERS.teen.last
  );
}

/** Rules to evaluate, and the policy the pool is narrowed by (ADR-0019, ADR-0020). */
interface PolicyRules {
  readonly rules: ChannelRules;
  readonly policy: PoolPolicy;
}

/** `rules` as `channel` airs them: under its scheduled ceiling and its own policy. The one place that decides both. */
export function policyRules(
  ceilings: Ceilings,
  rules: ChannelRules,
  channel: LineupChannel,
): PolicyRules {
  return {
    rules: { ...rules, maxRating: ceilings.of(channel) },
    policy: basePolicyOf(channel),
  };
}

/**
 * The epoch `n` pool of `channel` under `rules`, as a day that is not curated airs it, with its film collections: the
 * one composition the lineup's days and the builder's preview share.
 */
export function* ruledPoolSteps(
  ceilings: Ceilings,
  rules: ChannelRules,
  channel: LineupChannel,
  snapshot: RuleSnapshot,
  settings: SchedulerSettings,
  n: bigint,
): Steps<{
  readonly pool: Pool;
  readonly day: readonly ScheduleItem[];
  readonly films: FilmCollections;
}> {
  const { rules: ruled, policy } = policyRules(ceilings, rules, channel);
  const pool = yield* evaluatePoolSteps(ruled, snapshot, policy);
  const day = buildEpochPool(settings, pool.items, n);
  return { pool, day, films: groupCollectionsOf(ruled, snapshot, day) };
}

// ---------------------------------------------------------------------------------------------------------------
// Why a day is empty
// ---------------------------------------------------------------------------------------------------------------

/**
 * Why a day is empty, in `HiddenReason`'s precedence; null when `day` has something. `notChosen` is whether every
 * library the channel names is outside the libraries the day reads.
 */
export function hiddenReason(
  pool: Pool,
  day: readonly ScheduleItem[],
  notChosen = false,
): HiddenReason | null {
  const counts = pool.counts;
  const unresolved =
    counts.unresolvedSources.length > 0 ||
    counts.unresolvedExclusions.length > 0;
  const matched =
    pool.items.length +
    counts.excluded +
    counts.heldOut +
    counts.madeForKidsOut +
    counts.filteredOut +
    counts.blockedByCeiling;
  if (day.length > 0) return null;
  if (!counts.collectionsSynced && unresolved) return "CollectionsNotSynced";
  if (notChosen) return "LibraryNotChosen";
  if (matched === 0) return "NoMatches";
  if (pool.items.length === 0) return emptyPoolReason(counts);
  return "EmptyToday";
}

// Why a pool that matched something has nothing airable: the ceiling wins, then the holds, then the filters, then the
// exclusions.
function emptyPoolReason(counts: PoolCounts): HiddenReason {
  if (counts.blockedByCeiling > 0) return "AllBlockedByCeiling";
  if (counts.heldOut > 0) return "NothingMadeForKids";
  if (counts.madeForKidsOut > 0) return "ChildrensRatingsOnly";
  if (counts.filteredOut > 0) return "AllFilteredOut";
  return "AllExcluded";
}

// ---------------------------------------------------------------------------------------------------------------
// The name a channel is shown with
// ---------------------------------------------------------------------------------------------------------------

/** The name a channel is shown with: the user's, else its rules' name, else the catalog's, else its key or ID. */
export function displayName(
  channel: LineupChannel,
  catalog: StarterCatalogView,
): string {
  if (channel.nameOverride !== null) return channel.nameOverride;
  const source = channel.source;
  switch (source.kind) {
    case "starter":
      return (
        source.rules.name ??
        catalog.recipes.find((r) => r.key === source.recipeKey)?.name ??
        source.recipeKey
      );
    case "custom":
      return source.rules.name ?? channel.id.value;
    case "leftovers":
      return (
        catalog.leftovers.find((l) => l.key === source.recipeKey)?.name ??
        source.recipeKey
      );
    case "unusable":
      return (
        catalog.recipes.find(
          (r) => LineupIds.starter(r.key).value === channel.id.value,
        )?.name ??
        catalog.leftovers.find(
          (l) => LineupIds.leftovers(l.key).value === channel.id.value,
        )?.name ??
        channel.id.value
      );
  }
}

/**
 * The names of the collections `snapshot` holds, by ID, as of the snapshot's cut-off: what a themed recipe's collection
 * anchors and a recipe's hints are matched against, so a day build resolves them as the planner does.
 */
export function collectionNamesOf(snapshot: RuleSnapshot): CollectionNames {
  const names = new Map<CanonicalId, string>();
  for (const [id, collection] of snapshot.collections) {
    if (collection.name !== null) names.set(id, collection.name);
  }
  return new CollectionNames(names);
}

// ---------------------------------------------------------------------------------------------------------------
// One build over one lineup and its snapshots
// ---------------------------------------------------------------------------------------------------------------

// The curation's view of a starter: the one place that decides its kid flag and its number for the ties.
function curationChannelFor(
  channel: LineupChannel,
  recipe: Recipe,
  ruled: ChannelRules,
  policy: PoolPolicy,
  settings: SchedulerSettings,
  pool: readonly ScheduleItem[],
): CurationChannel {
  return {
    id: channel.id,
    number: recipe.number,
    recipe,
    kid: policy.kind === "kidsOnly",
    rules: ruled,
    settings,
    pool,
  };
}

// `weights` of the titles `pool` (the windowed day pool) holds only.
function weightsIn(
  weights: TitleWeights,
  pool: readonly ScheduleItem[],
): TitleWeights {
  if (titleWeightsIsEmpty(weights)) return weights;
  const titles = new Set<CanonicalId>();
  for (const item of pool) titles.add(scheduleItemGroupId(item));
  const kept = new Map<CanonicalId, number>();
  for (const [title, weight] of weights.byTitle) {
    if (titles.has(title)) kept.set(title, weight);
  }
  return titleWeightsOf(kept);
}

// One day's curation (spec 23): each member's curated pool, where every candidate title is homed (null with no member),
// and every item the members claim (their whole curated pools: trimmed items stay claimed).
interface DayCurated {
  readonly pools: ReadonlyMap<ChannelId, CuratedPool>;
  readonly homes: Homes | null;
  readonly claimed: ReadonlySet<CanonicalId>;
}

// What the leftovers channels walked so far have claimed from one cut-off's snapshot, and how far that is.
interface ClaimChain {
  readonly cut: Cut;
  readonly claimed: Set<CanonicalId>;
  next: number;
}

// No film is in a collection: a leftovers channel's side map, and a channel whose ordering does not read one.
const EMPTY_FILMS: FilmCollections = FilmCollections.of(new Map());

class Build {
  private readonly catalog: StarterCatalogView;

  private readonly lineup: Lineup;

  private readonly readSnapshot: (cutoffMs: bigint) => RuleSnapshot;

  private readonly chosen: ReadonlySet<CanonicalId> | null;

  private readonly moveMarkerMs: bigint | null;

  private readonly ceilings: Ceilings;

  private readonly recipes: ReadonlyMap<string, Recipe>;

  private readonly recipeKeys: ReadonlySet<string>;

  // The snapshots read, by cut-off: the plain one, and the one without the extras.
  private readonly plain = new Map<bigint, RuleSnapshot>();

  private readonly filtered = new Map<bigint, RuleSnapshot>();

  private readonly epochPools = new Map<Scheduled, readonly ScheduleItem[]>();

  private readonly withheldBy = new Map<string, ReadonlySet<CanonicalId>>();

  private readonly curations = new Map<string, DayCurated>();

  private readonly channelsById = new Map<string, LineupChannel>();

  private readonly leftovers: readonly LineupChannel[];

  constructor(
    catalog: StarterCatalogView,
    lineup: Lineup,
    readSnapshot: (cutoffMs: bigint) => RuleSnapshot,
    chosen: ReadonlySet<CanonicalId> | null,
    moveMarkerMs: bigint | null,
  ) {
    this.moveMarkerMs = moveMarkerMs;
    this.catalog = catalog;
    this.lineup = lineup;
    this.readSnapshot = readSnapshot;
    this.chosen = chosen;
    this.ceilings = new Ceilings(catalog, lineup.catalogVersion);
    this.recipes = new Map(catalog.recipes.map((r) => [r.key, r]));
    this.recipeKeys = new Set(catalog.recipes.map((r) => r.key));
    for (const channel of lineup.channels)
      this.channelsById.set(channel.id.value, channel);
    this.leftovers = claimOrderOf(lineup, this.ceilings);
  }

  // The snapshot of `cut`: read at its cut-off, with the extras taken out for a filtered day.
  private snapshotOf(cut: Cut): RuleSnapshot {
    const held = cut.extras ? this.filtered : this.plain;
    const have = held.get(cut.cutoffMs);
    if (have !== undefined) return have;
    let read = this.plain.get(cut.cutoffMs);
    if (read === undefined) {
      read = this.readSnapshot(cut.cutoffMs);
      this.plain.set(cut.cutoffMs, read);
    }
    if (!cut.extras) return read;
    const made = filterExtras(read).snapshot;
    this.filtered.set(cut.cutoffMs, made);
    return made;
  }

  // Whether `rules` name libraries and every one is outside `chosen` (`HiddenReason.LibraryNotChosen`).
  private notChosen(rules: ChannelRules): boolean {
    const chosen = this.chosen;
    if (chosen === null) return false;
    const named = rules.sources.filter((s: Source) => s.kind === "library");
    return (
      named.length > 0 && named.every((s) => !chosen.has(s.id as CanonicalId))
    );
  }

  // The pool as steps: yields inside the item loop, so a paced run can pause in the middle of a whole-library pass.
  private evaluate(
    rules: ChannelRules,
    cut: Cut,
    policy: PoolPolicy,
  ): Steps<Pool> {
    return evaluatePoolSteps(rules, this.snapshotOf(cut), policy);
  }

  days(scheduled: readonly Scheduled[]): ChannelDay[] {
    return runSync(this.daysSteps(scheduled));
  }

  /** The same days, as `days`, paced for a caller that must not hold its thread (see `runAsync`). */
  daysAsync(
    scheduled: readonly Scheduled[],
    options: StepOptions,
  ): Promise<ChannelDay[]> {
    return runAsync(this.daysSteps(scheduled), options);
  }

  /**
   * The one algorithm behind `days` and `daysAsync`: it yields once after each channel's day is built (a ruled channel's, a
   * leftovers channel's), and returns the days in `scheduled`'s order. Driving it to the end gives the same days either way.
   */
  private *daysSteps(scheduled: readonly Scheduled[]): Steps<ChannelDay[]> {
    const ruled = new Map<Scheduled, ChannelDay>();
    for (const s of scheduled.filter(
      (x) => x.channel.source.kind !== "leftovers",
    )) {
      ruled.set(
        s,
        s.starting ? this.startingDay(s) : yield* this.ruledDaySteps(s),
      );
      yield "day-ruled";
    }
    // The leftovers claim exactly: the epoch pool of every channel that is on and not curated, and per cut the curated
    // claims of the day's curation. Trimmed items stay claimed: a channel claims its whole epoch pool, and a curated one
    // all its members, not its windowed day pool.
    const claimedByOn = new Set<CanonicalId>();
    for (const s of ruled.keys()) {
      if (!this.isCuratedDay(s))
        for (const item of this.epochPoolOf(s)) claimedByOn.add(item.id);
    }
    const byId = new Map(scheduled.map((s) => [s.channel.id.value, s]));
    // The leftovers channels claim in turn, so each one's day is worked out in claim order.
    const claimOrder = new Map(
      this.leftovers.map((c, index) => [c.id.value, index]),
    );
    const chains = new Map<string, ClaimChain>();
    const leftoversDays = new Map<Scheduled, ChannelDay>();
    const inClaimOrder = scheduled
      .filter((s) => s.channel.source.kind === "leftovers")
      .sort(
        (a, b) =>
          (claimOrder.get(a.channel.id.value) ?? this.leftovers.length) -
          (claimOrder.get(b.channel.id.value) ?? this.leftovers.length),
      );
    const curatedCuts = this.curatedCutsOf([...ruled.keys()]);
    for (const s of inClaimOrder) {
      if (s.starting) {
        // Starts at a later boundary: empty today, and no place in the chain.
        leftoversDays.set(s, this.startingDay(s));
        yield "day-starting";
        continue;
      }
      const claims = this.claimsFor(s, curatedCuts);
      const chainKey = `${s.cut.key}#${claims === null ? "" : claims.curation.text}`;
      let chain = chains.get(chainKey);
      if (chain === undefined) {
        chain = yield* this.newChain(s.cut, claims, claimedByOn);
        chains.set(chainKey, chain);
      }
      leftoversDays.set(
        s,
        yield* this.leftoversDay(
          s,
          chain,
          claimOrder.get(s.channel.id.value) ?? this.leftovers.length,
          byId,
        ),
      );
      yield "day-leftovers";
    }
    return scheduled.map((s) => {
      const day = ruled.get(s) ?? leftoversDays.get(s);
      if (day === undefined)
        throw new Error("Every scheduled channel has a day");
      return day;
    });
  }

  private epochPoolOf(s: Scheduled): readonly ScheduleItem[] {
    const pool = this.epochPools.get(s);
    if (pool === undefined)
      throw new Error("The channel's epoch pool was not worked out");
    return pool;
  }

  // Whether this day is a curated starter's (its own curation), not a leftovers channel's.
  private isCuratedDay(s: Scheduled): boolean {
    return s.curation !== null && s.channel.source.kind === "starter";
  }

  // The curation each cut's curated starters read: a leftovers channel of that cut claims from the same one.
  private curatedCutsOf(
    ruled: readonly Scheduled[],
  ): Map<string, { cut: Cut; curation: DayCuration }> {
    const cuts = new Map<string, { cut: Cut; curation: DayCuration }>();
    for (const s of ruled) {
      if (s.curation !== null && this.isCuratedDay(s)) {
        cuts.set(s.cut.key, { cut: s.cut, curation: s.curation });
      }
    }
    return cuts;
  }

  // The cut and curation a leftovers channel claims from: the curated starters' own. Its day is theirs with every
  // shipped timing; should it ever not be, it claims from theirs (the one of the same day start, else the earliest).
  private claimsFor(
    s: Scheduled,
    curatedCuts: ReadonlyMap<string, { cut: Cut; curation: DayCuration }>,
  ): { cut: Cut; curation: DayCuration } | null {
    const curation = s.curation;
    const same = curatedCuts.get(s.cut.key);
    if (curatedCuts.size === 0) {
      return curation === null ? null : { cut: s.cut, curation };
    }
    if (
      same !== undefined &&
      curation !== null &&
      same.curation.text === curation.text
    ) {
      return same;
    }
    const all = [...curatedCuts.values()];
    const sameStart = all.find((c) => c.cut.dayStartMs === s.cut.dayStartMs);
    if (sameStart !== undefined) return sameStart;
    return all.reduce((least, c) =>
      compareCuts(c.cut, least.cut) < 0 ? c : least,
    );
  }

  private *newChain(
    cut: Cut,
    claims: { cut: Cut; curation: DayCuration } | null,
    claimedByOn: ReadonlySet<CanonicalId>,
  ): Steps<ClaimChain> {
    const claimed = new Set<CanonicalId>(claimedByOn);
    if (claims !== null) {
      for (const id of (yield* this.curatedSteps(claims.cut, claims.curation))
        .claimed)
        claimed.add(id);
    }
    for (const id of yield* this.withheld(cut)) claimed.add(id);
    return { cut, claimed, next: 0 };
  }

  // The rules a channel airs on the day that starts at `dayStartMs`: a starter's rules for that day, and for an unedited
  // one, without the household collections when the flag in force that day is off (null: nothing is left, a day with no
  // source). A custom channel's rules are its own.
  private rulesAt(
    channel: LineupChannel,
    dayStartMs: bigint,
    snapshot: RuleSnapshot,
  ): ChannelRules | null {
    const source = channel.source;
    const rules = dayRulesAt(this.moveMarkerMs, source, dayStartMs);
    if (rules === null || source.kind !== "starter") return rules;
    return source.edited || householdFor(this.lineup, dayStartMs)
      ? rules
      : withoutHouseholdCollections(rules, snapshot);
  }

  private ruledDay(s: Scheduled): ChannelDay {
    return runSync(this.ruledDaySteps(s));
  }

  // The one algorithm behind `ruledDay` and the day build's steps. A curated channel's day first has its curation worked out
  // (`curatedSteps`, which yields: it is the long part of a day build, shared by every curated channel of the cut), so the
  // day itself finds it in the memo.
  private *ruledDaySteps(s: Scheduled): Steps<ChannelDay> {
    const snapshot = this.snapshotOf(s.cut);
    const rules = this.rulesAt(s.channel, s.cut.dayStartMs, snapshot);
    if (rules === null) return this.householdOffDay(s, snapshot);
    if (s.curation !== null && this.isCuratedDay(s)) {
      yield* this.curatedSteps(s.cut, s.curation);
      return yield* this.curatedDay(s, s.curation, rules, snapshot);
    }
    return yield* this.plainDay(s, rules, snapshot);
  }

  // A day that is not curated: the channel's pool for the epoch, as its rules give it.
  private *plainDay(
    s: Scheduled,
    rules: ChannelRules,
    snapshot: RuleSnapshot,
  ): Steps<ChannelDay> {
    const { pool, day, films } = yield* ruledPoolSteps(
      this.ceilings,
      rules,
      s.channel,
      snapshot,
      s.settings,
      s.n,
    );
    this.epochPools.set(s, day);
    const hidden = hiddenReason(pool, day, this.notChosen(rules));
    return this.dayOf(
      s,
      day,
      films,
      hidden,
      TITLE_KEEPS_NONE,
      TITLE_WEIGHTS_NONE,
      NO_HOMES,
    );
  }

  // A curated starter's day (spec 23): its pool as the day's curation cuts it, the trim window of its keeps (applied
  // once, when the day is made) and its weights. A starter switched on after the basis's on-set was taken is not in it:
  // until the boundary it airs its pool, uncapped: the titles no basis channel homes as its own, each at weight 2, and
  // the titles a basis channel homes as guests, each at weight 1 (`Curation.lateOn`).
  private *curatedDay(
    s: Scheduled,
    curation: DayCuration,
    rules: ChannelRules,
    snapshot: RuleSnapshot,
  ): Steps<ChannelDay> {
    const { rules: ruled, policy } = policyRules(
      this.ceilings,
      rules,
      s.channel,
    );
    const pool = yield* this.evaluate(ruled, s.cut, policy);
    const day = yield* this.curatedSteps(s.cut, curation);
    const own = poolOf(day.pools, s.channel.id);
    let epoch: readonly ScheduleItem[];
    let keeps: TitleKeeps;
    let weights: TitleWeights;
    let homed: ReadonlySet<CanonicalId>;
    if (own !== null) {
      epoch = buildEpochPool(s.settings, own.items, s.n);
      keeps = own.keeps;
      weights = own.weights;
      // Of the titles the epoch pool holds, which is every title of the day: a guest spot is not a home.
      homed = new Set(
        epoch
          .map(scheduleItemGroupId)
          .filter(
            (title) => day.homes?.homeOf(title)?.value === s.channel.id.value,
          ),
      );
    } else {
      // The basis is frozen: the channel is its own home for the titles no basis channel homes and a guest on the
      // rest, until the boundary. A curated day is a starter's, so the channel has a recipe.
      const source = s.channel.source;
      const recipe =
        source.kind === "starter"
          ? (this.recipes.get(source.recipeKey) ?? null)
          : null;
      if (recipe === null) throw new Error("A curated starter has a recipe");
      const channel = curationChannelFor(
        s.channel,
        recipe,
        ruled,
        policy,
        s.settings,
        pool.items,
      );
      const late = Curation.lateOn(snapshot, channel, day.homes);
      epoch = buildEpochPool(s.settings, late.items, s.n);
      keeps = TITLE_KEEPS_NONE;
      weights = weightsIn(late.weights, epoch);
      homed = late.homed;
    }
    // What the leftovers read: the epoch pool, before the window.
    this.epochPools.set(s, epoch);
    const films = groupCollectionsOf(ruled, snapshot, epoch);
    return this.dayOf(
      s,
      epoch,
      films,
      hiddenReason(pool, epoch, this.notChosen(rules)),
      keeps,
      weights,
      homed,
    );
  }

  // A starter switched on for a later boundary: nothing airs before it starts, and it claims nothing.
  private startingDay(s: Scheduled): ChannelDay {
    this.epochPools.set(s, []);
    return this.dayOf(
      s,
      [],
      EMPTY_FILMS,
      "EmptyToday",
      TITLE_KEEPS_NONE,
      TITLE_WEIGHTS_NONE,
      NO_HOMES,
    );
  }

  // An unedited starter whose sources are all household collections, on a day the flag is off: nothing to air.
  private householdOffDay(s: Scheduled, snapshot: RuleSnapshot): ChannelDay {
    this.epochPools.set(s, []);
    // Without a full collection pass the names are not known yet, so the emptiness may be only that.
    const reason: HiddenReason = snapshot.collectionsSynced
      ? "HouseholdCollectionsOff"
      : "CollectionsNotSynced";
    return this.dayOf(
      s,
      [],
      EMPTY_FILMS,
      reason,
      TITLE_KEEPS_NONE,
      TITLE_WEIGHTS_NONE,
      NO_HOMES,
    );
  }

  private *leftoversDay(
    s: Scheduled,
    chain: ClaimChain,
    position: number,
    byId: ReadonlyMap<string, Scheduled>,
  ): Steps<ChannelDay> {
    const snapshot = this.snapshotOf(chain.cut);
    // The channels before this one claim in turn, each against what the ones before it took.
    while (chain.next < position) {
      const before = this.leftovers[chain.next++];
      const on = byId.get(before.id.value);
      // A channel that starts at a later boundary airs nothing today, so it claims nothing.
      if (on !== undefined && on.starting) continue;
      const pool = yield* this.leftoversPool(
        before,
        snapshot,
        chain.claimed,
        chain.cut,
      );
      const items =
        on !== undefined
          ? buildEpochPool(on.settings, pool.items, on.n)
          : pool.items;
      for (const item of items) chain.claimed.add(item.id);
    }
    const pool = yield* this.leftoversPool(
      s.channel,
      snapshot,
      chain.claimed,
      chain.cut,
    );
    const day = buildEpochPool(s.settings, pool.items, s.n);
    this.epochPools.set(s, day);
    // A leftovers channel is never curated: no keeps, no weights.
    return this.dayOf(
      s,
      day,
      EMPTY_FILMS,
      hiddenReason(pool, day),
      TITLE_KEEPS_NONE,
      TITLE_WEIGHTS_NONE,
      NO_HOMES,
    );
  }

  // The pool under the policy of the day of `cut`: a kids leftovers channel that starts later or has left is off.
  private leftoversPool(
    channel: LineupChannel,
    snapshot: RuleSnapshot,
    claimed: ReadonlySet<CanonicalId>,
    cut: Cut,
  ): Steps<Pool> {
    return leftoversPoolSteps(
      snapshot,
      claimed,
      this.ceilings.of(channel),
      policyOfChannel(
        channel,
        this.lineup,
        lineupDayStartingAt(cut.dayStartMs),
      ),
    );
  }

  // The curation of `cut`'s snapshot over `curation`'s on-set: `Curation.curate` once per cut and curation, for every
  // channel that reads it. A member that is not curated that day, or has no rules left (household), takes no part. Yields
  // inside each member's pool pass, after each member and inside the curation.
  private *curatedSteps(cut: Cut, curation: DayCuration): Steps<DayCurated> {
    const key = `${cut.key}#${curation.text}`;
    const held = this.curations.get(key);
    if (held !== undefined) return held;
    const snapshot = this.snapshotOf(cut);
    const on: CurationChannel[] = [];
    for (const id of curation.on) {
      const channel = this.channelsById.get(id.value);
      if (channel === undefined) continue;
      const member = yield* this.curationChannel(channel, cut, snapshot);
      if (member !== null) on.push(member);
      yield "curation-member";
    }
    let made: DayCurated;
    if (on.length === 0) {
      made = { pools: new Map(), homes: null, claimed: new Set() };
    } else {
      const result = yield* Curation.curateSteps(snapshot, on);
      const claimed = new Set<CanonicalId>();
      for (const pool of result.pools.values()) {
        for (const item of pool.claimed) claimed.add(item.id);
      }
      made = { pools: result.pools, homes: result.homes, claimed };
    }
    this.curations.set(key, made);
    return made;
  }

  // The curation's view of `channel` on `cut`'s day: its rules for the day (household applied) under its scheduled
  // ceiling and policy, its pool, and its recipe's number for the ties (a renumber moves no home). Null when it is not
  // curated that day or nothing of its rules is left.
  private *curationChannel(
    channel: LineupChannel,
    cut: Cut,
    snapshot: RuleSnapshot,
  ): Steps<CurationChannel | null> {
    const source = channel.source;
    const recipe =
      source.kind === "starter"
        ? (this.recipes.get(source.recipeKey) ?? null)
        : null;
    const curated =
      recipe !== null && isCuratedOn(channel, cut.dayStartMs, this.recipeKeys);
    const rules = curated
      ? this.rulesAt(channel, cut.dayStartMs, snapshot)
      : null;
    if (rules === null || recipe === null) return null;
    const { rules: ruled, policy } = policyRules(this.ceilings, rules, channel);
    let settings: SchedulerSettings;
    try {
      settings = schedulerSettingsFromRules(ruled);
    } catch (error) {
      if (isSettingsRefusal(error)) return null;
      throw error;
    }
    const pool = (yield* this.evaluate(ruled, cut, policy)).items;
    return curationChannelFor(channel, recipe, ruled, policy, settings, pool);
  }

  // What no leftovers channel may air from `cut`'s snapshot: opt-in and hidden channels' pools.
  private *withheld(cut: Cut): Steps<ReadonlySet<CanonicalId>> {
    const held = this.withheldBy.get(cut.key);
    if (held !== undefined) return held;
    const out = new Set<CanonicalId>();
    for (const { rules, policy } of [
      ...this.optInRules(cut),
      ...this.hiddenRules(cut),
    ]) {
      for (const item of (yield* this.evaluate(rules, cut, policy)).items)
        out.add(item.id);
    }
    this.withheldBy.set(cut.key, out);
    return out;
  }

  // Every opt-in recipe of the catalog, as the lineup holds it on the day (its rules for that day: the rules in force).
  // One the lineup holds as an unedited starter is that starter's rules, the recipe as the planner resolved it. Any
  // other (an edited starter, a custom channel from it, or none) also withholds the recipe as resolved against the
  // cut's snapshot, from the catalog as it is now. Each is evaluated under its policy: the resolved recipe by its
  // recipe, the lineup's channel by its channel. The ceiling is as today.
  private optInRules(cut: Cut): PolicyRules[] {
    const snapshot = this.snapshotOf(cut);
    const collections = collectionNamesOf(snapshot);
    const names = new LibraryNames(snapshot, collections);
    const out: PolicyRules[] = [];
    for (const recipe of this.catalog.recipes.filter((r) => r.optIn)) {
      const inLineup =
        this.channelsById.get(LineupIds.starter(recipe.key).value) ?? null;
      const followsRecipe =
        inLineup !== null &&
        inLineup.source.kind === "starter" &&
        !inLineup.source.edited;
      // The flag in force on the day counts here too: an opt-in channel withholds what it would air.
      const household = householdFor(this.lineup, cut.dayStartMs);
      if (!followsRecipe) {
        const resolved = RecipeResolver.resolve(
          recipe,
          this.lineup.serverId,
          this.lineup.utcOffsetMinutes,
          collections,
          names,
        );
        const forDay = household
          ? resolved
          : withoutHouseholdCollections(resolved, snapshot);
        if (forDay !== null)
          out.push({ rules: forDay, policy: policyOfRecipe(recipe) });
      }
      if (inLineup !== null) {
        const rules = this.rulesAt(inLineup, cut.dayStartMs, snapshot);
        if (rules !== null) out.push({ rules, policy: basePolicyOf(inLineup) });
      }
    }
    return out;
  }

  // A hidden channel is evaluated as it would air if shown: under its scheduled ceiling and its own policy.
  private hiddenRules(cut: Cut): PolicyRules[] {
    const snapshot = this.snapshotOf(cut);
    const out: PolicyRules[] = [];
    for (const channel of this.lineup.channels.filter(
      (c) => c.state === "userHidden",
    )) {
      const rules = this.rulesAt(channel, cut.dayStartMs, snapshot);
      if (rules !== null) out.push(policyRules(this.ceilings, rules, channel));
    }
    return out;
  }

  // The day of `s` from the pool of its epoch: the day pool is that with the window of `keeps` applied, once.
  private dayOf(
    s: Scheduled,
    pool: readonly ScheduleItem[],
    films: FilmCollections,
    hidden: HiddenReason | null,
    keeps: TitleKeeps,
    weights: TitleWeights,
    homed: ReadonlySet<CanonicalId>,
  ): ChannelDay {
    const dayPool = dayPoolOf(pool, s.n, keeps);
    return madeDay(
      this.catalog,
      this.ceilings,
      s,
      dayPool,
      films,
      hidden,
      weightsIn(weights, dayPool),
      keeps,
      homedIn(homed, dayPool),
      false,
    );
  }
}

const NO_HOMES: ReadonlySet<CanonicalId> = new Set();

// `homed` of the titles `pool` (the windowed day pool) holds only, as `weightsIn` does for the weights.
function homedIn(
  homed: ReadonlySet<CanonicalId>,
  pool: readonly ScheduleItem[],
): ReadonlySet<CanonicalId> {
  if (homed.size === 0) return homed;
  const titles = new Set(pool.map(scheduleItemGroupId));
  return new Set([...homed].filter((title) => titles.has(title)));
}

// The day of `s` laid out from its day pool (already windowed) and its weights (already narrowed to the pool): the one
// place a `ChannelDay` is made, for a day built from the snapshot and a day restored from disk alike. `lazy` leaves the
// layout (`day`) to its first read, as the reference does (`laidOut`): a day restored from disk costs no layout until the
// channel is on the screen, and `epochStartMs` and `epochEndMs` are the day's start and end without it.
function madeDay(
  catalog: StarterCatalogView,
  ceilings: Ceilings,
  s: Scheduled,
  dayPool: readonly ScheduleItem[],
  films: FilmCollections,
  hidden: HiddenReason | null,
  dayWeights: TitleWeights,
  keeps: TitleKeeps,
  homed: ReadonlySet<CanonicalId>,
  lazy: boolean,
): ChannelDay {
  // The pool is already the day's pool, so the layout does not window it again; the keeps are for the period of a
  // version 6 curated day only.
  const layOut = (): Day =>
    buildWindowedDay(s.settings, dayPool, s.n, films, dayWeights, keeps);
  const start = epochStart(s.settings, s.n);
  const fields = {
    channel: s.channel,
    name: displayName(s.channel, catalog),
    settings: s.settings,
    n: s.n,
    epochStartMs: start,
    epochEndMs: start + epochMs(s.settings),
    pool: dayPool,
    films,
    weights: dayWeights,
    ...(playsPasses(s.settings.curatedPolicy) ? { keeps } : {}),
    homed,
    hidden,
    ceilingRank: ratingRank(ceilings.of(s.channel)),
  };
  if (!lazy) return { ...fields, day: layOut() };
  let laid: Day | null = null;
  // Not `{ ...fields, get day() }`: the app's Babel preset makes that `Object.assign`, which reads the getter and lays the day out here.
  return Object.defineProperty({ ...fields }, "day", {
    enumerable: true,
    get: (): Day => (laid ??= layOut()),
  }) as ChannelDay;
}

/**
 * What a day kept on disk holds: its day pool (windowed), its film-to-collection map, its weights, the keeps it was
 * windowed with and why it is empty.
 */
export interface StoredDay {
  readonly pool: readonly ScheduleItem[];
  readonly films: FilmCollections;
  readonly weights: TitleWeights;
  readonly keeps: TitleKeeps;
  readonly homed: ReadonlySet<CanonicalId>;
  readonly hidden: HiddenReason | null;
}

/**
 * Makes a day of a scheduled channel back from what its file kept (`LineupDays.restore`): the pool is the day pool as it
 * was kept, so no window is applied twice. Everything else of the day (the channel, its name, settings, epoch, ceiling
 * and the layout) comes from the lineup and the catalog, as a build gives it, so a restored day equals the built one.
 */
export function dayRestorer(
  lineup: Lineup,
  options: ChannelDaysOptions,
): (s: Scheduled, stored: StoredDay) => ChannelDay {
  const catalog = options.catalog ?? StarterCatalog;
  const ceilings = new Ceilings(catalog, lineup.catalogVersion);
  return (s, stored) =>
    madeDay(
      catalog,
      ceilings,
      s,
      stored.pool,
      stored.films,
      stored.hidden,
      stored.weights,
      stored.keeps,
      stored.homed,
      true,
    );
}

// The pool of the channel `id` in `pools`, by the ID's text.
function poolOf(
  pools: ReadonlyMap<ChannelId, CuratedPool>,
  id: ChannelId,
): CuratedPool | null {
  for (const [key, pool] of pools) if (key.value === id.value) return pool;
  return null;
}
