import {
  canonicalId,
  CollectionNames,
  type CanonicalId,
  type RuleSnapshot,
} from "@stationbreak/core";
import {
  channelNumber,
  createLineup,
  isViewerMade,
  type Lineup,
  type LineupEdit,
} from "@stationbreak/core";
import type { StoredEdit } from "../lineup/lineupKeeper";
import {
  LineupEdits,
  // Aliased: a name starting with `use` reads as a hook to the hooks lint rule.
  useMyCollectionsEdit as householdEdit,
} from "@stationbreak/core";
import { applyChoices, type ViewerChoices } from "../channels/viewerChoices";
import { rolled } from "@stationbreak/core";
import {
  givenUpMatters,
  refreshMeta,
  type RefreshMeta,
} from "@stationbreak/core";
import { LineupPlanner } from "@stationbreak/core";
import {
  channelDays,
  channelDaysAsync,
  channelDaysKey,
  type ChannelDay,
} from "@stationbreak/core";
import { trace } from "../debugTrace";
import {
  runAsync,
  StepsCancelled,
  type StepOptions,
  type YieldNow,
} from "@stationbreak/core";
import { pacingNow } from "./pacingClock";
import { debugStepObserver } from "./stepTrace";
import { backgroundYield, yieldNow } from "./yieldNow";
import { RecipeResolver } from "@stationbreak/core";
import { StarterCatalog } from "@stationbreak/core";
import type { ProgramInfo } from "../guide/guideModel";
import type { DaysAt } from "./liveDays";
import { describerFor, displayText } from "./titles";
import { epochNumber, epochStart } from "@stationbreak/core";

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

/** The account's stored lineup, the one truth for what the viewer chose (Fire's `LineupService`). */
export interface LineupPort {
  /** Whether a newer load has stored its lineup since this run's: its library is the older one. */
  readonly superseded?: () => boolean;
  /** What is stored, or null when there is none to read; `revision` changes with every write. */
  readonly read: () => Promise<{
    readonly lineup: Lineup;
    readonly meta: RefreshMeta;
    readonly revision: number;
  } | null>;
  /** One change applied to the stored lineup at `nowMs`, and stored. */
  readonly edit: (edit: LineupEdit, nowMs: bigint) => Promise<StoredEdit>;
  /** Stores a plan; with `since`, "changed" and nothing written when the file was written after that revision. */
  readonly save: (
    lineup: Lineup,
    meta: RefreshMeta,
    since?: number,
  ) => Promise<boolean | "changed">;
  /** Removes the v1 choices, which a later load would put back were the lineup file ever unreadable. Never rejects. */
  readonly forgetChoices?: () => Promise<unknown>;
}

/**
 * What the screens read besides today's days. `describe` gives the title (and series name) of an item for the screen
 * only. `daysAt` builds the days for any later moment of the same lineup, so the live screen can carry on past the end
 * of the planned day. `nextDays` is the day that follows `days`, built the first time it is asked for (it costs as much
 * as `days` did) and then kept. `replanAsync` plans the same snapshot again, with no second look at the library.
 */
export interface LiveData {
  /** What this run planned from, for the channel builder's pickers, search and preview (core `catalogPicker`, `previewSteps`). */
  readonly library: {
    readonly snapshot: RuleSnapshot;
    readonly collectionNames: CollectionNames;
  };
  readonly describe: (itemId: string) => ProgramInfo | null;
  readonly daysAt: DaysAt;
  /**
   * Builds the days for the moment `atMs` ahead of time, in the background (paused between steps: `pacing` as for
   * `planAndBuildAsync`), and keeps them: `daysAt` then hands them back for any moment those days hold, without
   * a build. Nothing prepared (or a moment outside it) is the synchronous build `daysAt` always was. Stops with
   * `StepsCancelled` when `pacing.isLive` turns false, and then keeps nothing.
   */
  readonly prepareDays: (
    atMs: bigint,
    pacing?: Partial<StepOptions>,
  ) => Promise<void>;
  /** The next broadcast day's start after the moment the lineup was planned for; the channel edits need it. */
  readonly boundaryMs: bigint;
  /**
   * Saves one change the viewer made (a switch, a number, a builder plan) to the stored lineup. Absent when nothing can be
   * stored. The days are not rebuilt here: `replanAsync(null, ...)` when the screen closes.
   */
  readonly edit?: LineupPort["edit"];
  /**
   * The same snapshot planned again at `nowMs` with `choices` applied: what the Channels screen asks for on close. The planner and the
   * days are paced (a pause between steps, as the background preparation: the picture keeps playing and keys are answered meanwhile),
   * and give the same lineup and days as `planAndBuild`. `pacing.isLive` false stops it with `StepsCancelled`, and then the saver is
   * not told. `useMyCollections` is the household switch the viewer changed there (as at setup: a finalised lineup takes it at the
   * next boundary); the later replans of this run keep it, and none given leaves the run's flag as it is. `fromNothing` says whether
   * this is Reset channels (plan from nothing); left out, no choices and no switch is a reset, and no choices with a switch is not.
   * `choices` null plans from the stored lineup, which holds what `edit` saved, and stores the plan itself, again when the file
   * was written meanwhile; it is a reset only with `fromNothing` true, has no `keep`, and rejects when the file cannot be read
   * or a reset cannot be stored. A screen that calls `edit` replans with null: passing choices plans from the lineup of the
   * run's own start.
   * With `fromNothing` true the saver is not told: the caller stores the plan with its `keep`, once the old one is forgotten.
   */
  readonly replanAsync: (
    choices: ViewerChoices | null,
    nowMs: bigint,
    useMyCollections?: boolean,
    fromNothing?: boolean,
    pacing?: Partial<StepOptions>,
  ) => Promise<Planned>;
}

export interface Planned extends LiveData {
  readonly lineup: Lineup;
  /** What the refresher records beside the lineup when it is stored (`RefreshMeta`). */
  readonly meta: RefreshMeta;
  /** Tells the saver of a Reset channels plan (`replanAsync`); absent on every other plan. */
  readonly keep?: () => void;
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
  /** The account's move marker (lineup/lineupKeeper.ts): custom channels and edited starters move at it. */
  readonly moveMarkerMs?: bigint | null;
  /**
   * Plan without waiting for a full collection pass, because the caller could not get one. Without this a snapshot with
   * `collectionsSynced` false gives a first lineup with no channels in it.
   */
  readonly withoutCollections?: boolean;
  /**
   * The "Use my collections" switch the viewer changed at library setup (Fire's `CollectionsAtSetup.chooseAtSetup`); omitted when
   * they did not change it, and then the lineup keeps its own flag (on for one planned from nothing). Planned from nothing, or from
   * a lineup not yet finalised: the flag is set at once. From a finalised one: the `useMyCollections` edit, which starts at the next
   * broadcast-day boundary ("Takes effect tomorrow").
   */
  readonly useMyCollections?: boolean;
  /** A monotonic clock in milliseconds; injected so tests can fake it. */
  readonly clock: () => number;
  /** The viewer's stored channel choices (channels/viewerChoices.ts), applied to the planned lineup; none when omitted. */
  readonly choices?: ViewerChoices;
  /**
   * The stored lineup and its meta (lineup/lineupKeeper.ts), which the plan refreshes as the Fire app's `LineupService` does
   * (rolled to now, then `LineupPlanner.plan` from it); null or omitted plans from nothing. A replan with no choices (Reset
   * channels) plans from nothing too: what the stored lineup holds of the viewer's is what Reset takes away.
   */
  readonly stored?: {
    readonly lineup: Lineup;
    readonly meta: RefreshMeta;
  } | null;
  /** The IDs of the libraries the plan used, recorded in the meta (sorted); the stored ones are kept when omitted. */
  readonly libraries?: readonly string[];
  /** Told the lineup and meta of every replan, so the caller can store it. Not told of the first plan: that is the load's. */
  readonly onReplanned?: (lineup: Lineup, meta: RefreshMeta) => void;
  /** The account's stored lineup, for edits and the plans that start from it; omitted when nothing can be stored. */
  readonly port?: LineupPort;
  /**
   * The lineup a plan from nothing replaces (Reset channels). It keeps the viewer's own channels, which a reset never
   * deletes, and their pending moved notices (Fire `LineupService.reset`).
   */
  readonly replacedOnReset?: Lineup;
  /**
   * Told every set of days this plan builds (the first, and any `daysAt` or `prepareDays` builds after it), with the lineup they
   * were built from and the moment: the caller keeps them on disk (Fire's `PersistedDays.save` after a cold build). A throw is
   * ignored.
   */
  readonly onDays?: (
    lineup: Lineup,
    atMs: bigint,
    days: readonly ChannelDay[],
  ) => void;
}

// The next broadcast-day start after `nowMs` for a first setup: the default day at the device's standard offset, by
// the same epoch arithmetic the days use (as the agreement test does).
export function nextBoundary(
  nowMs: bigint,
  offsetMinutes: number,
  server: CanonicalId = canonicalId("0".repeat(32)),
): bigint {
  const settings = RecipeResolver.leftoversSettings(
    StarterCatalog.leftovers[0],
    server,
    offsetMinutes,
  );
  return epochStart(settings, epochNumber(settings, nowMs) + 1n);
}

function nowPlayingOf(
  day: ChannelDay,
  nowMs: bigint,
  names: ReadonlyMap<string, string>,
): string | null {
  if (nowMs < day.epochStartMs || nowMs >= day.epochEndMs) {
    return null;
  }
  const { block } = day.day.whatsOn(nowMs, 0);
  if (block.content.kind !== "Program") return null;
  // A name is server text: shown through `displayText`, like every other title.
  const name = names.get(block.content.itemId);
  return name === undefined ? null : displayText(name);
}

// A row whose title is worked out when it is first read: the day's layout (`day.day`) is what says what is on air, and a day restored
// from disk lays itself out on first use. The channel list reads a row when the screen draws it.
function lazyRow(
  day: ChannelDay,
  nowMs: bigint,
  names: ReadonlyMap<string, string>,
): ChannelRow {
  let title: string | null | undefined;
  return {
    number: channelNumber(day.channel) ?? 0,
    name: day.name,
    get nowPlaying() {
      title ??= nowPlayingOf(day, nowMs, names);
      return title;
    },
  };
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

// What the plan starts from: the stored lineup rolled to now (what is past at `nowMs` is taken off first), or nothing. The next
// day boundary comes from the lineup's own offset and server, as the Fire app's `plannedFrom` takes it from `offsetFrom ?: rolledNow`.
function basisOf(args: PlanArgs) {
  const held =
    args.stored == null
      ? null
      : rolled(args.stored.lineup, args.nowMs, args.moveMarkerMs);
  const boundaryMs =
    held === null
      ? nextBoundary(args.nowMs, args.offsetMinutes)
      : nextBoundary(args.nowMs, held.utcOffsetMinutes, held.serverId);
  const current = withSetupSwitch(held, args, boundaryMs);
  // A lineup not yet finalised is chosen afresh, so the viewer's channels in it are kept like a reset's.
  const kept =
    current === null
      ? (args.replacedOnReset?.channels.filter(isViewerMade) ?? [])
      : current.finalised
        ? []
        : current.channels.filter(isViewerMade);
  return { current, boundaryMs, kept };
}

// The stored lineup with the setup switch applied (Fire `LineupService.choosingAtSetup`): at once on one not yet finalised, as the
// `useMyCollections` edit on a finalised one (it keeps the old flag for the days before the next boundary). A lineup planned from
// nothing takes the switch as the planner's option.
function withSetupSwitch(
  held: Lineup | null,
  args: PlanArgs,
  boundaryMs: bigint,
): Lineup | null {
  const on = args.useMyCollections;
  if (held === null || on === undefined) return held;
  if (!held.finalised) return createLineup({ ...held, useMyCollections: on });
  const edited = LineupEdits.apply(
    held,
    householdEdit(on),
    args.nowMs,
    boundaryMs,
  );
  return edited.kind === "applied" ? edited.lineup : held;
}

// The lineup the planner makes (from the stored one, else from nothing), with what the viewer chose applied, and the time the
// planning took.
function plannedLineup(snapshot: RuleSnapshot, args: PlanArgs) {
  const t1 = args.clock();
  const basis = basisOf(args);
  const planned = LineupPlanner.plan(
    basis.current,
    args.server,
    args.user,
    args.offsetMinutes,
    snapshot,
    args.collectionNames,
    args.nowMs,
    basis.boundaryMs,
    {
      withoutCollections: args.withoutCollections === true,
      kept: basis.kept,
      movedNotices: args.replacedOnReset?.movedNotices,
      useMyCollections: args.useMyCollections,
    },
  );
  return withChoices(planned, args, basis.boundaryMs, t1);
}

// The same, with the planner's pools and selection paced (a pause between steps, `StepsCancelled` when no longer live).
async function plannedLineupAsync(
  snapshot: RuleSnapshot,
  args: PlanArgs,
  stepOptions: StepOptions,
) {
  const t1 = args.clock();
  const basis = basisOf(args);
  const planned = await LineupPlanner.planAsync(
    basis.current,
    args.server,
    args.user,
    args.offsetMinutes,
    snapshot,
    args.collectionNames,
    args.nowMs,
    basis.boundaryMs,
    stepOptions,
    {
      withoutCollections: args.withoutCollections === true,
      kept: basis.kept,
      movedNotices: args.replacedOnReset?.movedNotices,
      useMyCollections: args.useMyCollections,
    },
  );
  return withChoices(planned, args, basis.boundaryMs, t1);
}

// What the refresher records with the plan (Fire's `plannedFrom` meta): the libraries, the household change still waiting for its
// boundary, and the give-up, which stays true only while it says something. The library's content generation and the collection
// pass have no counterpart here (the library is read whole at every start), so they and the extras boundary are carried as stored.
function metaOf(planned: Lineup, args: PlanArgs): RefreshMeta {
  const before = args.stored?.meta ?? refreshMeta();
  const basis = planned.curationBasis;
  const meta = refreshMeta({
    ...before,
    plannedLibraries:
      args.libraries === undefined
        ? before.plannedLibraries
        : [...args.libraries].sort(),
    replanFromMs:
      basis !== null && basis.household !== planned.useMyCollections
        ? basis.fromMs
        : null,
    plannedWithoutCollections:
      before.plannedWithoutCollections || args.withoutCollections === true,
  });
  return {
    ...meta,
    plannedWithoutCollections: givenUpMatters(meta, planned),
  };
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

/** What the days are built with here: no extras boundary (this app never sets one), and the move marker. */
export const daysOptions = (moveMarkerMs: bigint | null = null) => ({
  extrasFromMs: null,
  moveMarkerMs,
});

// Plans again this many times while the stored lineup keeps being written under it.
const MAX_REPLAN_ATTEMPTS = 3;

// What `planAndBuild` and `planAndBuildAsync` hand back, once the first day is built.
function assemble(
  snapshot: RuleSnapshot,
  names: ReadonlyMap<string, string>,
  args: PlanArgs,
  built: ReturnType<typeof plannedLineup>,
  builds: DayBuilds,
  days: readonly ChannelDay[],
  t3: number,
  lazyRows = false,
): Planned {
  const daysAt = builds.daysAt;
  const { lineup, boundaryMs, t1, t2 } = built;
  const channels = days.map((day) =>
    lazyRows
      ? lazyRow(day, args.nowMs, names)
      : {
          number: channelNumber(day.channel) ?? 0,
          name: day.name,
          nowPlaying: nowPlayingOf(day, args.nowMs, names),
        },
  );
  // The snapshot and the names are already in hand, so a replan is engine work only. It plans from the stored lineup again
  // with the full set of choices; with none (Reset channels) from nothing. The saver is told what it made.
  const replanArgs = (
    choices: ViewerChoices,
    atMs: bigint,
    household: boolean | undefined,
    fromNothing: boolean | undefined,
  ): PlanArgs => {
    args =
      household === undefined ? args : { ...args, useMyCollections: household };
    return {
      ...args,
      choices,
      nowMs: atMs,
      replacedOnReset: undefined,
      // No choices is Reset channels (from nothing), unless the switch came with them: a switch alone leaves the lineup as stored.
      stored:
        (fromNothing ?? (choices.length === 0 && household === undefined))
          ? null
          : args.stored,
    };
  };
  // A plan from the stored lineup, stored before it is handed back and never over a later write.
  const replanStored = async (
    atMs: bigint,
    household: boolean | undefined,
    reset: boolean,
    pacing: Partial<StepOptions> | undefined,
  ): Promise<Planned> => {
    for (let attempt = 1; attempt <= MAX_REPLAN_ATTEMPTS; attempt++) {
      const from = (await args.port?.read()) ?? null;
      if (args.port === undefined || from === null) {
        throw new Error("The stored lineup could not be read");
      }
      const planned = await planAndBuildAsync(
        snapshot,
        names,
        {
          ...replanArgs([], atMs, household, false),
          // The stored flag governs; only a switch turned just now changes it. A plan from nothing carries it over.
          useMyCollections:
            household ?? (reset ? from.lineup.useMyCollections : undefined),
          stored: reset ? null : from,
          replacedOnReset: reset ? from.lineup : undefined,
        },
        { ...CHANGE_PACING, ...pacing },
      );
      // A run a newer load has overtaken shows its replan and leaves the file, but a reset is the viewer's and is stored.
      const saved =
        !reset && args.port.superseded?.() === true
          ? false
          : await args.port.save(planned.lineup, planned.meta, from.revision);
      // Not awaited: a store call that never returns must not hold back a reset that is already saved.
      if (saved === true && reset) args.port.forgetChoices?.();
      // A refresh that could not be stored is still shown (the edits are in the file); a reset that was not is not made.
      if (saved === true || (saved === false && !reset)) return planned;
      if (saved === false) break;
    }
    throw new Error("The plan could not be stored");
  };
  return {
    lineup,
    meta: metaOf(lineup, args),
    days,
    channels,
    timings: { planMs: t2 - t1, daysMs: t3 - t2 },
    library: { snapshot, collectionNames: args.collectionNames },
    describe: describerFor(snapshot, names),
    daysAt,
    prepareDays: builds.prepareDays,
    boundaryMs,
    edit: args.port?.edit,
    replanAsync: async (choices, atMs, household, fromNothing, pacing) => {
      if (choices === null) {
        return replanStored(atMs, household, fromNothing === true, pacing);
      }
      const replanned = await planAndBuildAsync(
        snapshot,
        names,
        replanArgs(choices, atMs, household, fromNothing),
        { ...CHANGE_PACING, ...pacing },
      );
      const keep = () => {
        // A reset is stored here too, as in `replanStored`.
        if (fromNothing === true || args.port?.superseded?.() !== true) {
          args.onReplanned?.(replanned.lineup, replanned.meta);
        }
      };
      if (fromNothing === true) return { ...replanned, keep };
      keep();
      return replanned;
    },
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
    private readonly args: Pick<PlanArgs, "onDays" | "moveMarkerMs">,
  ) {}

  /** Tells the plan's `onDays` of a set of days built here. */
  readonly built = (atMs: bigint, days: readonly ChannelDay[]): void => {
    try {
      this.args.onDays?.(this.lineup, atMs, days);
    } catch {
      // The caller's keeping is never part of the build.
    }
  };

  private readonly reader = (cutoffMs: bigint): RuleSnapshot => ({
    ...this.snapshot,
    cutoffMs,
  });

  private keyAt(atMs: bigint): string {
    return channelDaysKey(
      this.lineup,
      atMs,
      daysOptions(this.args.moveMarkerMs),
    );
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
    if (held !== null) return held;
    const days = channelDays(
      this.lineup,
      atMs,
      this.reader,
      daysOptions(this.args.moveMarkerMs),
    );
    this.built(atMs, days);
    return days;
  };

  readonly prepareDays = async (
    atMs: bigint,
    pacing: Partial<StepOptions> = {},
  ): Promise<void> => {
    if (this.held(atMs) !== null) return;
    const mine = ++this.started;
    const key = this.keyAt(atMs);
    const stepOptions = stepOptionsOf(
      pacing,
      BACKGROUND_BUDGET_MS,
      backgroundYield,
    );
    const days = await channelDaysAsync(
      this.lineup,
      atMs,
      this.reader,
      daysOptions(this.args.moveMarkerMs),
      stepOptions,
    );
    // Given up while the last slice ran: the run is dead, and nothing is written to it.
    if (stepOptions.isLive?.() === false) throw new StepsCancelled();
    // A later preparation that finished first is the newer result: this older one is dropped.
    if (mine < this.stored) return;
    this.stored = mine;
    this.prepared = { atMs, key, days };
    this.built(atMs, days);
  };
}

// Time spent working between two pauses. A `setTimeout(0)` pause can cost a frame (~16 ms), so the 8 ms default of the core
// would spend more time pausing than working. The first load has the screen to itself: long slices, few pauses. The
// background preparation runs while the user plays and presses keys: shorter slices, so a key waits less.
export const LOAD_BUDGET_MS = 40;
export const BACKGROUND_BUDGET_MS = 16;
// A replan is a change the viewer made and waits for (#1064): the load's slices, with the background's idle pause between
// them, which is what keeps the thread monitor from killing the app (data/yieldNow.ts). With 16 ms slices the thread
// idled three quarters of the time.
const CHANGE_PACING = { budgetMs: LOAD_BUDGET_MS, pause: backgroundYield };

// What `pacing` leaves out (or leaves undefined) is the app's: no entry can disable the pause or the clock.
export function stepOptionsOf(
  pacing: Partial<StepOptions>,
  defaultBudgetMs: number,
  defaultPause: YieldNow = yieldNow,
): StepOptions {
  return {
    pause: pacing.pause ?? defaultPause,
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
  const builds = new DayBuilds(built.lineup, snapshot, args);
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
  const builds = new DayBuilds(built.lineup, snapshot, args);
  const days = await channelDaysAsync(
    built.lineup,
    args.nowMs,
    (cutoffMs) => ({ ...snapshot, cutoffMs }),
    daysOptions(args.moveMarkerMs),
    stepOptions,
  );
  builds.built(args.nowMs, days);
  return assemble(snapshot, names, args, built, builds, days, args.clock());
}

/**
 * The plan of a launch from the days kept on disk (Fire's `LineupService` loads the stored lineup and `BuiltInScheduleSource` takes
 * its days from `PersistedDays`): the stored lineup rolled to now (`args.stored`, no planner), and the days `fromDisk` gives for it.
 * Null when there is no stored lineup or `fromDisk` has no days for it (the caller then plans, as `planAndBuildAsync`). The rows of
 * the channel list name what is on air when first read, so no day is laid out here; `warmLayouts` does it, once a picture is up (LiveScreen).
 */
export async function planFromStoredDays(
  snapshot: RuleSnapshot,
  names: ReadonlyMap<string, string>,
  args: PlanArgs,
  fromDisk: (lineup: Lineup) => Promise<readonly ChannelDay[] | null>,
): Promise<Planned | null> {
  const basis = basisOf(args);
  if (basis.current === null) return null;
  const t = args.clock();
  const days = await fromDisk(basis.current);
  if (days === null) return null;
  const built = {
    lineup: basis.current,
    boundaryMs: basis.boundaryMs,
    t1: t,
    t2: t,
  };
  const builds = new DayBuilds(basis.current, snapshot, args);
  return assemble(
    snapshot,
    names,
    args,
    built,
    builds,
    days,
    args.clock(),
    true,
  );
}

/**
 * Lays out the days one channel at a time with a pause between (`pacing`, as the background preparation: `BACKGROUND_BUDGET_MS`), so
 * the first time the guide or a flip reads a restored day it is already laid out. Stops with `StepsCancelled` when `pacing.isLive`
 * turns false.
 */
export function warmLayouts(
  days: readonly ChannelDay[],
  pacing: Partial<StepOptions> = {},
): Promise<void> {
  return runAsync(
    (function* () {
      for (const day of days) {
        void day.day;
        yield "layout-warm";
      }
    })(),
    stepOptionsOf(pacing, BACKGROUND_BUDGET_MS, backgroundYield),
  );
}
