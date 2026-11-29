import {
  canonicalId,
  CollectionNames,
  type CanonicalId,
  type RuleSnapshot,
} from "@stationbreak/core/src/model/types";
import {
  channelNumber,
  type Lineup,
} from "@stationbreak/core/src/engine/lineup/lineup";
import { applyChoices, type ViewerChoices } from "../channels/viewerChoices";
import { LineupPlanner } from "@stationbreak/core/src/engine/lineup/lineupPlanner";
import {
  channelDays,
  channelDaysAsync,
  channelDaysKey,
  type ChannelDay,
} from "@stationbreak/core/src/engine/lineup/channelDays";
import { trace } from "../debugTrace";
import {
  StepsCancelled,
  type StepOptions,
} from "@stationbreak/core/src/engine/stepping";
import { pacingNow } from "./pacingClock";
import { debugStepObserver } from "./stepTrace";
import { yieldNow } from "./yieldNow";
import { RecipeResolver } from "@stationbreak/core/src/engine/lineup/recipeResolver";
import { StarterCatalog } from "@stationbreak/core/src/engine/lineup/starterCatalog";
import type { ProgramInfo } from "../guide/guideModel";
import { followingDays, type DaysAt } from "./liveDays";
import { describerFor, displayText } from "./titles";
import {
  epochNumber,
  epochStart,
} from "@stationbreak/core/src/scheduler/epochs";

// The step both sources share: from a rule snapshot to a planned lineup and today's channel days. No React or Vega
// imports, so it runs under Jest as well as on the device. The same calls, in the same order, as the core size test.

export interface ChannelRow {
  readonly number: number;
  readonly name: string;
  /** The title on air at `nowMs`, or null in a slate (nothing scheduled) or an empty day. For the screen only. */
  readonly nowPlaying: string | null;
}

export interface PlanTimings {
  /** `LineupPlanner.plan`, from nothing (a first setup). */
  readonly planMs: number;
  /** `channelDays` for the moment, every switched-on channel's day built. */
  readonly daysMs: number;
}

/**
 * What the screens read besides today's days. `describe` gives the title (and series name) of an item for the screen
 * only. `daysAt` builds the days for any later moment of the same lineup, so the live screen can carry on past the end
 * of the planned day. `nextDays` is the day that follows `days`, built the first time it is asked for (it costs as much
 * as `days` did) and then kept. `replan` plans the same snapshot again, with no second look at the library.
 */
export interface LiveData {
  readonly describe: (itemId: string) => ProgramInfo | null;
  readonly daysAt: DaysAt;
  /**
   * Builds the days for the moment `atMs` ahead of time, in the background (paused between steps: `pacing` as for
   * `planAndBuildAsync`), and keeps them: `daysAt` and `nextDays` then hand them back for any moment those days hold, without
   * a build. Nothing prepared (or a moment outside it) is the synchronous build `daysAt` always was. Stops with
   * `StepsCancelled` when `pacing.isLive` turns false, and then keeps nothing.
   */
  readonly prepareDays: (
    atMs: bigint,
    pacing?: Partial<StepOptions>,
  ) => Promise<void>;
  readonly nextDays: () => readonly ChannelDay[];
  /** The next broadcast day's start after the moment the lineup was planned for; the channel edits need it. */
  readonly boundaryMs: bigint;
  /** The same snapshot planned again at `nowMs` with `choices` applied: what the Channels screen asks for on close. */
  readonly replan: (choices: ViewerChoices, nowMs: bigint) => Planned;
}

export interface Planned extends LiveData {
  readonly lineup: Lineup;
  readonly days: readonly ChannelDay[];
  readonly channels: readonly ChannelRow[];
  readonly timings: PlanTimings;
}

export interface PlanArgs {
  readonly server: CanonicalId;
  readonly user: CanonicalId;
  readonly nowMs: bigint;
  /** The device's standard (not daylight-saving) offset from UTC, in minutes. */
  readonly offsetMinutes: number;
  readonly collectionNames: CollectionNames;
  /**
   * Plan without waiting for a full collection pass, because the caller could not get one. Without this a snapshot with
   * `collectionsSynced` false gives a first lineup with no channels in it.
   */
  readonly withoutCollections?: boolean;
  /** A monotonic clock in milliseconds; injected so tests can fake it. */
  readonly clock: () => number;
  /** The viewer's stored channel choices (channels/viewerChoices.ts), applied to the planned lineup; none when omitted. */
  readonly choices?: ViewerChoices;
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
  if (block.content.kind !== "Program") return null;
  // A name is server text: shown through `displayText`, like every other title.
  const name = names.get(block.content.itemId);
  return name === undefined ? null : displayText(name);
}

/**
 * Why each hidden day is hidden, by channel ID (the Channels screen's `ChannelsContext.hidden`). A day that is shown
 * is not in the map, and a channel whose day is not built at all is not in it either.
 */
export function hiddenReasons(
  days: readonly ChannelDay[],
): Map<string, string> {
  const reasons = new Map<string, string>();
  for (const day of days) {
    if (day.hidden !== null) {
      reasons.set(day.channel.id.value, day.hidden);
    }
  }
  return reasons;
}

// The lineup the planner makes from nothing, with what the viewer chose applied, and the time the planning took.
function plannedLineup(snapshot: RuleSnapshot, args: PlanArgs) {
  const t1 = args.clock();
  const boundaryMs = nextBoundary(args.nowMs, args.offsetMinutes);
  const planned = LineupPlanner.plan(
    null,
    args.server,
    args.user,
    args.offsetMinutes,
    snapshot,
    args.collectionNames,
    args.nowMs,
    boundaryMs,
    { withoutCollections: args.withoutCollections === true },
  );
  return withChoices(planned, args, boundaryMs, t1);
}

// The same, with the planner's pools and selection paced (a pause between steps, `StepsCancelled` when no longer live).
async function plannedLineupAsync(
  snapshot: RuleSnapshot,
  args: PlanArgs,
  stepOptions: StepOptions,
) {
  const t1 = args.clock();
  const boundaryMs = nextBoundary(args.nowMs, args.offsetMinutes);
  const planned = await LineupPlanner.planAsync(
    null,
    args.server,
    args.user,
    args.offsetMinutes,
    snapshot,
    args.collectionNames,
    args.nowMs,
    boundaryMs,
    stepOptions,
    { withoutCollections: args.withoutCollections === true },
  );
  return withChoices(planned, args, boundaryMs, t1);
}

// The planner's lineup, then what the viewer chose about it (a choice the engine refuses is skipped).
function withChoices(
  planned: Lineup,
  args: PlanArgs,
  boundaryMs: bigint,
  t1: number,
) {
  const lineup: Lineup = applyChoices(
    planned,
    args.choices ?? [],
    args.nowMs,
    boundaryMs,
  );
  return { lineup, boundaryMs, t1, t2: args.clock() };
}

const daysOptions = { extrasFromMs: null };

// What `planAndBuild` and `planAndBuildAsync` hand back, once the first day is built.
function assemble(
  snapshot: RuleSnapshot,
  names: ReadonlyMap<string, string>,
  args: PlanArgs,
  built: ReturnType<typeof plannedLineup>,
  builds: DayBuilds,
  days: readonly ChannelDay[],
  t3: number,
): Planned {
  const daysAt = builds.daysAt;
  const { lineup, boundaryMs, t1, t2 } = built;
  const channels = days.map((day) => ({
    number: channelNumber(day.channel) ?? 0,
    name: day.name,
    nowPlaying: nowPlayingOf(day, args.nowMs, names),
  }));
  let following: readonly ChannelDay[] | null = null;
  return {
    lineup,
    days,
    channels,
    timings: { planMs: t2 - t1, daysMs: t3 - t2 },
    describe: describerFor(snapshot, names),
    daysAt,
    prepareDays: builds.prepareDays,
    nextDays: () => {
      following ??= followingDays(days, daysAt);
      return following;
    },
    boundaryMs,
    // The snapshot and the names are already in hand, so a replan is engine work only.
    replan: (choices, atMs) =>
      planAndBuild(snapshot, names, { ...args, choices, nowMs: atMs }),
  };
}

/**
 * The days of one planned lineup at any moment: `daysAt` builds them synchronously, as it always did, unless `prepareDays` has
 * built them ahead for a moment whose SCHEDULE is the same. The schedule is `channelDaysKey`: every channel's epoch, settings,
 * curation and snapshot cut-off at the moment, which is everything a day is built from besides the snapshot, so equal keys are
 * equal days (a channel that is empty, late-starting, shelved or leaving, or whose day ends at another time, changes the key
 * and the prepared days are not used). Checked per request: a moment past the prepared days' window gives another key and
 * releases them; a moment before them is never served from them. One instance belongs to one planned run; a preparation that
 * started later and finished first is not overwritten by an older one finishing after it; nothing is retried (a failed or
 * cancelled preparation is simply not there, and `daysAt` builds); the days handed back are shared and nobody may change them.
 */
class DayBuilds {
  private prepared: {
    readonly atMs: bigint;
    readonly key: string;
    readonly days: readonly ChannelDay[];
  } | null = null;

  // The preparations started, and the number of the one whose result is kept.
  private started = 0;

  private stored = 0;

  constructor(
    private readonly lineup: Lineup,
    private readonly snapshot: RuleSnapshot,
  ) {}

  private readonly reader = (cutoffMs: bigint): RuleSnapshot => ({
    ...this.snapshot,
    cutoffMs,
  });

  private keyAt(atMs: bigint): string {
    return channelDaysKey(this.lineup, atMs, daysOptions);
  }

  private held(atMs: bigint): readonly ChannelDay[] | null {
    const kept = this.prepared;
    if (kept === null || atMs < kept.atMs) return null;
    if (this.keyAt(atMs) === kept.key) return kept.days;
    // The prepared days' window is over (or the schedule changed in it): no later moment can use them.
    this.prepared = null;
    return null;
  }

  readonly daysAt: DaysAt = (atMs) => {
    const held = this.held(atMs);
    // Debug builds only: whether the days came from a preparation or were built on the spot.
    trace("days:at", held === null ? "built" : "prepared");
    return held ?? channelDays(this.lineup, atMs, this.reader, daysOptions);
  };

  readonly prepareDays = async (
    atMs: bigint,
    pacing: Partial<StepOptions> = {},
  ): Promise<void> => {
    if (this.held(atMs) !== null) return;
    const mine = ++this.started;
    const key = this.keyAt(atMs);
    const stepOptions = stepOptionsOf(pacing, BACKGROUND_BUDGET_MS);
    const days = await channelDaysAsync(
      this.lineup,
      atMs,
      this.reader,
      daysOptions,
      stepOptions,
    );
    // Given up while the last slice ran: the run is dead, and nothing is written to it.
    if (stepOptions.isLive?.() === false) throw new StepsCancelled();
    // A later preparation that finished first is the newer result: this older one is dropped.
    if (mine < this.stored) return;
    this.stored = mine;
    this.prepared = { atMs, key, days };
  };
}

// Time spent working between two pauses. A `setTimeout(0)` pause can cost a frame (~16 ms), so the 8 ms default of the core
// would spend more time pausing than working. The first load has the screen to itself: long slices, few pauses. The
// background preparation runs while the user plays and presses keys: shorter slices, so a key waits less.
export const LOAD_BUDGET_MS = 40;
export const BACKGROUND_BUDGET_MS = 16;

// What `pacing` leaves out (or leaves undefined) is the app's: no entry can disable the pause or the clock.
function stepOptionsOf(
  pacing: Partial<StepOptions>,
  defaultBudgetMs: number,
): StepOptions {
  return {
    pause: pacing.pause ?? yieldNow,
    now: pacing.now ?? pacingNow,
    budgetMs: pacing.budgetMs ?? defaultBudgetMs,
    isLive: pacing.isLive,
    observe: pacing.observe ?? (__DEV__ ? debugStepObserver : undefined),
  };
}

/** Plans the lineup from nothing and builds every channel's day for `args.nowMs`. */
export function planAndBuild(
  snapshot: RuleSnapshot,
  names: ReadonlyMap<string, string>,
  args: PlanArgs,
): Planned {
  const built = plannedLineup(snapshot, args);
  const builds = new DayBuilds(built.lineup, snapshot);
  const days = builds.daysAt(args.nowMs);
  return assemble(snapshot, names, args, built, builds, days, args.clock());
}

/**
 * `planAndBuild` with the first day built channel by channel and a pause whenever the time budget is spent, so the JS thread
 * can answer in between (a thread monitor kills the app that does not for several seconds). The same lineup and days as
 * `planAndBuild`. `pacing` may give the liveness check (`isLive` false stops the build with `StepsCancelled`), the budget, and
 * (tests) the pause and a pacing clock; what it leaves out (or leaves undefined) is the app's: `yieldNow` and `pacingNow`,
 * never `args.clock`, which times the plan for the reports. The planner (a pause between the recipes' pools and inside the
 * selection's lanes) and the days are both paced, so `planMs` and `daysMs` include the pauses and are not comparable with
 * the sync build's.
 */
export async function planAndBuildAsync(
  snapshot: RuleSnapshot,
  names: ReadonlyMap<string, string>,
  args: PlanArgs,
  pacing: Partial<StepOptions> = {},
): Promise<Planned> {
  const stepOptions = stepOptionsOf(pacing, LOAD_BUDGET_MS);
  const built = await plannedLineupAsync(snapshot, args, stepOptions);
  const builds = new DayBuilds(built.lineup, snapshot);
  const days = await channelDaysAsync(
    built.lineup,
    args.nowMs,
    (cutoffMs) => ({ ...snapshot, cutoffMs }),
    daysOptions,
    stepOptions,
  );
  return assemble(snapshot, names, args, built, builds, days, args.clock());
}
