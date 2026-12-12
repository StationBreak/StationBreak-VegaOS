// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type {
  CanonicalId,
  CollectionNames,
  RuleSnapshot,
} from "../../model/types";
import type { ChannelRules } from "../../rules/types";
import {
  applyCatalogRenumbering,
  pendingRenumbering,
} from "./catalogRenumbering";
import { AFTER_HOURS_KEY, withAdultMark } from "../../rules/adultMark";
import { FloorMigration } from "./floorMigration";
import { MovedNotice, type MovedNoticeEntry } from "./movedNotice";
import {
  createLineup,
  copyLineupChannel,
  createLineupChannel,
  channelNumber,
  customSource,
  leftoversSource,
  LineupIds,
  minViewerChoice,
  starterMapRules,
  starterWithoutPrevious,
  starterWithRulesNow,
  type ChannelSourceStarter,
  type Lineup,
  type LineupChannel,
} from "./lineup";
import { curatedOn, isOnAirOn } from "./lineupDay";
import { LineupDefaults } from "./lineupDefaults";
import {
  householdFor,
  rulesFor,
  withBasisFor,
  withNewRules,
} from "./lineupRoll";
import { copyRules, Planning, type RankCandidate } from "./planning";
import {
  PlannerSelection,
  type KeptReasonsMemo,
  reResolved,
} from "./plannerSelection";
import type { Recipe, StarterCatalogView } from "./recipe";
import { RecipeResolver } from "./recipeResolver";
import { StarterCatalog } from "./starterCatalog";
import { runAsync, runSync, type StepOptions, type Steps } from "../stepping";

// Chooses and keeps current an account's channel lineup (spec 12, "Choosing the lineup"). Pure: the same inputs give
// the same lineup. The known effects, accepted for now, are listed at the head of `LineupPlanner.kt`; they hold here
// unchanged.

/** The inputs of `LineupPlanner.plan` beyond the eight every call gives; each defaults as in the Kotlin. */
export interface PlanOptions {
  /** The catalog to plan from; default `StarterCatalog`. */
  readonly catalog?: StarterCatalogView;
  /** Do not wait for a full collection pass: the caller has given up waiting for one. Default false. */
  readonly withoutCollections?: boolean;
  /** Channels a first choice is made around (a reset keeps the viewer's own channels). Default none. */
  readonly kept?: readonly LineupChannel[];
  /** The flag of a lineup planned from nothing. Default true. */
  readonly useMyCollections?: boolean;
  /**
   * The pending notices of a lineup a reset replaces (#1097): those of the kept channels go on to the new one. Default none.
   */
  readonly movedNotices?: readonly MovedNoticeEntry[];
  /** The content generation `snapshot` was read at, for `keptReasons`. */
  readonly snapshotGeneration?: bigint | null;
  /** The memo of the kept starters' shelf reasons. */
  readonly keptReasons?: KeptReasonsMemo | null;
}

/**
 * The lineup after a library sync.
 *
 * Until a lineup is finalised it is chosen afresh at `standardOffsetMinutes`. The first choice waits for a full
 * collection pass (`collectionsSynced`) unless `withoutCollections`; a snapshot with no items (a library not synced
 * yet) chooses nothing either. Otherwise the first choice finalises however few recipes fill (#1246). A finalised
 * lineup keeps its offset, its numbers and every switched-on or hidden channel's state; see the Kotlin `LineupPlanner.plan` for the whole contract, which this port keeps.
 * Throws `RangeError` where the Kotlin `require` fails ("The lineup is another account's").
 */
function plan(
  current: Lineup | null,
  serverId: CanonicalId,
  userId: CanonicalId,
  standardOffsetMinutes: number,
  snapshot: RuleSnapshot,
  collections: CollectionNames,
  nowMs: bigint,
  boundaryMs: bigint,
  options: PlanOptions = {},
): Lineup {
  return runSync(
    planSteps(
      current,
      serverId,
      userId,
      standardOffsetMinutes,
      snapshot,
      collections,
      nowMs,
      boundaryMs,
      options,
    ),
  );
}

/**
 * `plan`, paced for a caller on a thread that must stay responsive (see `runAsync`): the same lineup. A first choice (the
 * planner from nothing, or an unfinalised lineup) and a refresh of a finalised lineup pause inside each pool's pass over the
 * items and inside the selection's lanes. `stepOptions.isLive` false stops it with `StepsCancelled`.
 */
function planAsync(
  current: Lineup | null,
  serverId: CanonicalId,
  userId: CanonicalId,
  standardOffsetMinutes: number,
  snapshot: RuleSnapshot,
  collections: CollectionNames,
  nowMs: bigint,
  boundaryMs: bigint,
  stepOptions: StepOptions,
  options: PlanOptions = {},
): Promise<Lineup> {
  return runAsync(
    planSteps(
      current,
      serverId,
      userId,
      standardOffsetMinutes,
      snapshot,
      collections,
      nowMs,
      boundaryMs,
      options,
    ),
    stepOptions,
  );
}

// The one algorithm behind `plan` and `planAsync`. The snapshot must not be mutated while it is paused.
function* planSteps(
  current: Lineup | null,
  serverId: CanonicalId,
  userId: CanonicalId,
  standardOffsetMinutes: number,
  snapshot: RuleSnapshot,
  collections: CollectionNames,
  nowMs: bigint,
  boundaryMs: bigint,
  options: PlanOptions,
): Steps<Lineup> {
  const catalog = options.catalog ?? StarterCatalog;
  const withoutCollections = options.withoutCollections ?? false;
  const kept = options.kept ?? [];
  const useMyCollections = options.useMyCollections ?? true;
  if (current !== null) {
    if (!(current.serverId === serverId && current.userId === userId)) {
      throw new RangeError("The lineup is another account's");
    }
    if (catalog.version < current.catalogVersion) return current;
  }
  if (current === null || !current.finalised) {
    // The flag and basis a first choice keeps: the unfinalised lineup's own, else the one given.
    const held =
      current ??
      createLineup({
        serverId,
        userId,
        catalogVersion: catalog.version,
        utcOffsetMinutes: standardOffsetMinutes,
        finalised: false,
        channels: [],
        movedNotices: options.movedNotices ?? [],
      });
    const setting =
      current === null ? createLineup({ ...held, useMyCollections }) : held;
    // The first choice applies the flag at once (`chosen` drops the basis), so it ranks under it for today too.
    const household = setting.useMyCollections;
    const planning = new Planning({
      serverId,
      offset: standardOffsetMinutes,
      snapshot,
      collections,
      catalog,
      nowMs,
      boundaryMs,
      household,
      householdToday: household,
    });
    return yield* firstChoice(
      planning,
      userId,
      withoutCollections,
      kept,
      setting,
    );
  }
  const offset = current.utcOffsetMinutes;
  const household = householdFor(current, boundaryMs);
  const today = householdFor(current, nowMs);
  const planning = new Planning({
    serverId,
    offset,
    snapshot,
    collections,
    catalog,
    nowMs,
    boundaryMs,
    household,
    householdToday: today,
    snapshotGeneration: options.snapshotGeneration ?? null,
    keptReasons: options.keptReasons ?? null,
  });
  return yield* refresh(current, planning, withoutCollections);
}

function* firstChoice(
  p: Planning,
  userId: CanonicalId,
  withoutCollections: boolean,
  stored: readonly LineupChannel[],
  setting: Lineup,
): Steps<Lineup> {
  // The viewer's own channels kept across a reset come in line with the band floors too (#1097).
  const migrated = FloorMigration.apply(
    stored,
    p.catalog,
    MovedNotice.dayOf(p.nowMs),
  );
  const kept = migrated.channels;
  const unfinalised = createLineup({
    serverId: p.serverId,
    userId,
    catalogVersion: p.catalog.version,
    utcOffsetMinutes: p.offset,
    finalised: false,
    channels: ordered(kept),
    useMyCollections: setting.useMyCollections,
    curationBasis: setting.curationBasis,
    movedNotices: MovedNotice.live(
      [...setting.movedNotices, ...migrated.notices],
      new Set(kept.map((c) => c.id.value)),
      MovedNotice.dayOf(p.nowMs),
    ),
  });
  // A snapshot with no items is a library not synced yet, not an empty one (#306): nothing is chosen from it.
  const ready =
    (p.snapshot.collectionsSynced || withoutCollections) &&
    p.snapshot.items.length > 0;
  return ready ? yield* chosen(p, unfinalised, kept) : unfinalised;
}

// The first choice proper, made once the collection pass is in (or not waited for) and the library has items. It
// finalises however few recipes qualify (#1246): the leftovers air the rest, and the selection of every later refresh
// switches on a recipe that fills once the library grows.
function* chosen(
  p: Planning,
  unfinalised: Lineup,
  kept: readonly LineupChannel[],
): Steps<Lineup> {
  const keptIds = new Set(kept.map((c) => c.id.value));
  // A kept channel with a catalog channel's ID (a starter whose recipe left, say) is the one in the lineup.
  const recipes = p.catalog.recipes.filter(
    (r) => !keptIds.has(LineupIds.starter(r.key).value),
  );
  const leftoversRecipes = p.catalog.leftovers.filter(
    (l) => !keptIds.has(LineupIds.leftovers(l.key).value),
  );
  const numbers = p.numbersAround(kept, recipes, leftoversRecipes);
  yield* p.warmNamesSteps();
  const rules = new Map<string, ChannelRules>();
  for (const recipe of recipes) {
    rules.set(recipe.key, p.resolve(recipe));
    // A resolve matches the recipe against every name the library holds: one step each, not the whole catalog in one.
    yield "resolve-recipes";
  }
  const leftovers = leftoversRecipes.map((l) => {
    const number = numbers.get(LineupIds.leftovers(l.key).value) ?? null;
    return p.leftoversChannel(l, number, number !== null ? "on" : "shelf");
  });
  // The planner's picks are capped; the channels kept around them and the leftovers sit on top.
  const choice = yield* PlannerSelection.firstChoiceSteps(
    p,
    recipes,
    numbers,
    rules,
  );
  const starters = recipes.map((recipe) => {
    const id = LineupIds.starter(recipe.key);
    const state = choice.on.has(id.value) ? "on" : "shelf";
    const channel = p.starterChannel(
      recipe,
      numbers.get(id.value) ?? null,
      state,
      mustRules(rules, recipe.key),
    );
    const reason =
      state === "shelf" ? (choice.shelf.get(id.value) ?? null) : null;
    return reason !== null
      ? createLineupChannel({ ...channel, shelfReason: reason })
      : channel;
  });
  // The flag applies at once, as on a reset: nothing chosen has aired yet, so there is no day to keep.
  return createLineup({
    ...unfinalised,
    finalised: true,
    curationBasis: null,
    channels: ordered([...kept, ...leftovers, ...starters]),
  });
}

function mustRules(
  rules: ReadonlyMap<string, ChannelRules>,
  key: string,
): ChannelRules {
  const found = rules.get(key);
  if (found === undefined) throw new Error("Key is missing in the map.");
  return found;
}

function* refresh(
  lineup: Lineup,
  p: Planning,
  withoutCollections: boolean,
): Steps<Lineup> {
  // A newer catalog waits for a full collection pass, so its hints resolve against every collection, unless the
  // caller has given up waiting for one. Hints missed that way resolve on the first synced refresh (rehinted).
  const newer =
    p.catalog.version > lineup.catalogVersion &&
    (p.snapshot.collectionsSynced || withoutCollections);
  // The viewer's choices of a file before version 3 are inferred once, before the first selection (the catalog swap),
  // and before anything else of the newer catalog: from the lineup as the older one left it, under today's rules (A7).
  // A selection never runs with them unknown.
  const mode = PlannerSelection.modeOf(lineup, p, newer);
  yield* p.warmNamesSteps();
  const infer = !lineup.viewerChoicesKnown && mode === "select";
  const current = infer ? yield* withInferredChoices(lineup, p) : lineup;
  const keepers = previousKeepers(
    current.channels,
    protectedStarters(current, p),
    p,
    newer,
  );
  yield "refresh-keepers";
  // The numbers of a newer catalog first (catalog 8, 12, 13), so everything below sees a lineup on the new numbers (#222); then
  // channels below their band's floor move up, once (#1097). Neither changes a channel's id (`keepers` above are ids of
  // `current.channels`, so they still name the same channels).
  const renumbered = newer
    ? applyCatalogRenumbering(
        current.channels,
        lineup.catalogVersion,
        p.catalog,
      )
    : current.channels;
  const today = MovedNotice.dayOf(p.nowMs);
  // A newer catalog that still waits renumbers later: those channels keep their numbers until it does (#1115).
  const waiting =
    p.catalog.version > lineup.catalogVersion && !newer
      ? pendingRenumbering(current.channels, lineup.catalogVersion, p.catalog)
      : new Set<string>();
  const floored = FloorMigration.apply(renumbered, p.catalog, today, waiting);
  const numbered = floored.channels;
  yield "refresh-renumbered";
  // A channel that is resolved again matches its recipe against every name the library holds: one step per channel.
  const refreshedChannels: LineupChannel[] = [];
  for (const c of numbered) {
    refreshedChannels.push(
      refreshedChannel(backToBack(c), p, newer, keepers.has(c.id.value)),
    );
    yield "refresh-channels";
  }
  const withNew = newer
    ? [...refreshedChannels, ...(yield* addedSteps(refreshedChannels, p))]
    : refreshedChannels;
  let planned: readonly LineupChannel[];
  switch (mode) {
    case "select":
      planned = yield* PlannerSelection.refreshedSteps(current, withNew, p);
      break;
    case "hold":
      planned = withNew;
      break;
  }
  const next = createLineup({
    ...current,
    catalogVersion: newer ? p.catalog.version : current.catalogVersion,
    channels: ordered(planned),
    movedNotices: [
      ...MovedNotice.live(
        current.movedNotices,
        new Set(planned.map((c) => c.id.value)),
        today,
      ),
      ...floored.notices,
    ],
  });
  // A change of the curated on-set starts at the boundary: the days before it keep the old one (D1).
  return withBasisFor(current, next, p.nowMs, p.boundaryMs, p.recipeKeys);
}

// Starters stored before the app wrote `alignToGrid: false` have no value, which the format reads as the grid. An
// unedited one is set to back to back, once and whatever the catalog version (the refresh below keeps the stored
// timing, so it would never get there otherwise). An edited or custom channel is never touched.
function backToBack(channel: LineupChannel): LineupChannel {
  const source = channel.source;
  if (
    source.kind !== "starter" ||
    source.edited ||
    source.rules.timing.alignToGrid !== null
  ) {
    return channel;
  }
  // At once and not at a boundary (F12): old files only. Previous rules, if any, keep the same timing.
  const fixed = starterMapRules(source, (rules) =>
    copyRules(rules, { timing: { ...rules.timing, alignToGrid: false } }),
  );
  return createLineupChannel({ ...channel, source: fixed });
}

// The rules a starter keeps as a custom channel when its recipe leaves the catalog. After Hours stays adult (#984).
function customRulesOf(
  source: ChannelSourceStarter,
  nowMs: bigint,
): ChannelRules {
  const rules = rulesFor(source, nowMs);
  return source.recipeKey === AFTER_HOURS_KEY
    ? withAdultMark(rules, true)
    : rules;
}

// A retired recipe's channel as a custom one, keeping the rules of today, so a change waiting for its boundary is not applied to
// a channel that is frozen. It has no shelf reason. One the viewer never touched is not kept on: it leaves at the boundary (a
// playing show is never cut, #562), keeps its number (retired), and the viewer can switch it on from the shelf.
function retiredToCustom(
  channel: LineupChannel,
  source: ChannelSourceStarter,
  p: Planning,
): LineupChannel {
  const unseen =
    channel.state === "on" &&
    !source.edited &&
    channel.viewerChoice === "none" &&
    p.catalog.retiredKeys.has(source.recipeKey);
  return copyLineupChannel(channel, {
    source: customSource(customRulesOf(source, p.nowMs)),
    // A custom channel cannot hold the added mark (`canHoldAddedMark`).
    viewerChoice: minViewerChoice(channel.viewerChoice, "touched"),
    leavesAtMs: unseen ? (channel.leavesAtMs ?? p.boundaryMs) : null,
    shelfReason: null,
  });
}

// Catalog updates and the hint pass of every synced call. Edited, custom and unusable channels are never touched. Only
// a keeper (see `previousKeepers`: the protected starters that hold previous rules come first) keeps previous rules, so
// a protected starter's rules for today never change in the middle of a day.
function refreshedChannel(
  channel: LineupChannel,
  p: Planning,
  newer: boolean,
  keeper: boolean,
): LineupChannel {
  const source = channel.source;
  switch (source.kind) {
    case "starter": {
      const recipe = p.recipe(source.recipeKey);
      if (recipe === null) {
        return newer ? retiredToCustom(channel, source, p) : channel;
      }
      if (source.edited) return channel;
      if (!(newer || rehinted(channel, recipe, p))) {
        // Not resolved again. Only a keeper keeps previous rules (see the known effects); with nothing to drop the
        // channel is the same instance, so a quiet plan changes nothing. A protected starter that holds previous rules
        // is a keeper (see `previousKeepers`).
        if (keeper || source.previousRules === null) return channel;
        return createLineupChannel({
          ...channel,
          source: starterWithoutPrevious(source),
        });
      }
      const rules = reResolved(p, recipe, source);
      // Only a keeper (see `previousKeepers`) keeps today's rules until the boundary; any other takes them at once and
      // the file holds no second copy of it. A protected starter that is not a keeper exists only with more than the
      // `KEEPER_COPIES` (60) protected, which a day of heavy churn can still reach (see the known effects).
      const next = keeper
        ? withNewRules(source, rules, p.nowMs, p.boundaryMs)
        : starterWithRulesNow(source, rules);
      return createLineupChannel({ ...channel, source: next });
    }
    case "leftovers": {
      // The catalog's ceiling wins on every call; the stored one counts only once the key has left it. The state is never
      // touched here, and the selection leaves a leftovers channel alone: one the old rule stored on the shelf (`added`
      // at the cap, with a number) is not moved back on. That needs a leftovers recipe added by a newer catalog on a
      // lineup already at the old cap; no such recipe is known to have shipped, so it is not known to be reachable, and
      // the viewer can switch it on.
      const recipe = p.catalog.leftovers.find(
        (l) => l.key === source.recipeKey,
      );
      return recipe !== undefined
        ? createLineupChannel({
            ...channel,
            source: leftoversSource({
              recipeKey: source.recipeKey,
              maxRating: recipe.maxRating,
            }),
          })
        : channel;
    }
    case "custom":
    case "unusable":
      return channel;
  }
}

// On a synced call an unedited starter that is on or on the shelf is resolved again, so collections that appeared since
// reach it. Resolution is deterministic: unchanged collection names give equal rules. A hidden one is not, except an
// opt-in one: what the leftovers withhold for it follows its rules, so they follow the recipe (from the boundary, as a
// withholding keeper: spec 23, D1).
function rehinted(
  channel: LineupChannel,
  recipe: Recipe,
  p: Planning,
): boolean {
  return (
    p.snapshot.collectionsSynced &&
    (channel.state !== "userHidden" || recipe.optIn)
  );
}

// Catalog channels the lineup does not have yet. A taken default number is left unset rather than shared.
function* addedSteps(
  channels: readonly LineupChannel[],
  p: Planning,
): Steps<LineupChannel[]> {
  const ids = new Set(channels.map((c) => c.id.value));
  const taken = new Set<number>();
  for (const c of channels) {
    if (c.defaultNumber !== null) taken.add(c.defaultNumber);
    if (c.numberOverride !== null) taken.add(c.numberOverride);
  }
  const takeNumber = (n: number): number | null => {
    if (taken.has(n)) return null;
    taken.add(n);
    return n;
  };
  const leftovers = p.catalog.leftovers
    .filter((l) => !ids.has(LineupIds.leftovers(l.key).value))
    .map((l) => {
      const number = takeNumber(l.number);
      // A leftovers channel is always on, whatever else is (no seat of the planner's picks, no cap).
      const state = number !== null ? "on" : "shelf";
      return p.leftoversChannel(l, number, state);
    });
  const starters: LineupChannel[] = [];
  for (const r of p.catalog.recipes) {
    if (ids.has(LineupIds.starter(r.key).value)) continue;
    starters.push(
      p.starterChannel(r, takeNumber(r.number), "shelf", p.resolve(r)),
    );
    yield "resolve-recipes";
  }
  return [...leftovers, ...starters];
}

// Number order (channels without a number last), then ID, so the same lineup is always listed the same way.
function ordered(channels: readonly LineupChannel[]): LineupChannel[] {
  return [...channels].sort((a, b) => {
    const na = channelNumber(a);
    const nb = channelNumber(b);
    if (na !== nb) {
      if (na === null) return 1;
      if (nb === null) return -1;
      return na < nb ? -1 : 1;
    }
    if (a.id.value < b.id.value) return -1;
    if (a.id.value > b.id.value) return 1;
    return 0;
  });
}

// `lineup`, read from a file before version 3, with the viewer's choices inferred (spec 23, A7, E7) and
// `viewerChoicesKnown` set. An unedited starter on the air is taken as the viewer's ("touched", never "added": owner
// decision, no migration inference, so an old file's pins keep the seat rule they had) when it is opt-in (the planner
// never switches one on) or outside the top the older catalog's planner would pick: `Planning.ranked` over the
// unedited, numbered, non-opt-in starters not hidden, each with its rules for today (the older catalog's), on the
// snapshot this plan reads (the extras taken out, E7), the first `room` of them, where `room` is `LineupDefaults.CAP`
// less every other channel on the air (the leftovers, the viewer's own channels, edited starters, opt-in ones). The cap
// is 52 now (the free on-set, #1002), two more than the older planner's own 50, so the room it reads is two larger than
// that planner counted: a shift of the reference's own, accepted, and the port persists no older lineup file (issue
// #232). Known effect, accepted: a starter the older planner put on that no longer fills (or ranks lower
// now) reads as the viewer's, and is pinned.
function* withInferredChoices(lineup: Lineup, p: Planning): Steps<Lineup> {
  const candidates: RankCandidate[] = [];
  for (const channel of lineup.channels) {
    const candidate = oldTopCandidate(channel, p);
    if (candidate !== null) candidates.push(candidate);
  }
  const candidateIds = new Set(
    candidates.map(([recipe]) => LineupIds.starter(recipe.key).value),
  );
  const others = lineup.channels.filter(
    (c) => c.state === "on" && !candidateIds.has(c.id.value),
  ).length;
  const room = Math.max(LineupDefaults.CAP - others, 0);
  const ranked = yield* p.rankedSteps(candidates);
  const top = new Set(
    ranked.slice(0, room).map((r) => LineupIds.starter(r.key).value),
  );
  const channels = lineup.channels.map((channel) => {
    const unedited =
      channel.source.kind === "starter" && channel.source.edited === false;
    const isChosen =
      unedited && channel.state === "on" && !top.has(channel.id.value);
    return isChosen && !channel.chosenByViewer
      ? copyLineupChannel(channel, { viewerChoice: "touched" })
      : channel;
  });
  return createLineup({ ...lineup, channels, viewerChoicesKnown: true });
}

// A starter the older catalog's planner ranked (see `withInferredChoices`), with its recipe and its rules for today;
// null for any other channel.
function oldTopCandidate(
  channel: LineupChannel,
  p: Planning,
): RankCandidate | null {
  const source = channel.source.kind === "starter" ? channel.source : null;
  const recipe = source === null ? null : p.recipe(source.recipeKey);
  const ranks =
    source !== null &&
    recipe !== null &&
    !source.edited &&
    !recipe.optIn &&
    channelNumber(channel) !== null &&
    channel.state !== "userHidden";
  return ranks ? [recipe, rulesFor(source, p.nowMs)] : null;
}

// The starters that may keep previous rules: first every `protectedIds` starter (today's curation reads its rules for
// today, so they stay until the boundary, whether the starter is still on or not), then the switched-on starters, the
// two together at most `LineupDefaults.KEEPER_COPIES`; then, up to `keeperRoom` in all, the starters whose rules for
// today decide what the leftovers withhold today (spec 23, D1: an unedited hidden one, and an unedited opt-in one not
// on; `LineupDays` withholds their pools under their rules for the day), opt-in ones first. Every keeper's rules fit
// the per-copy budget. Each group by number, then recipe key. Only a keeper is ever given a previous copy: the bound on
// the file's previous copies rests on this. (Beyond the keeper bound, or the room, a holder can drop its copy and a
// starter takes new rules at once: the documented edges of more than `KEEPER_COPIES` on, and of more hidden starters
// than the room.) A starter that starts at the boundary (`onSinceMs` after now) airs nothing today, so it needs no copy
// and is never a
// keeper: it takes new rules at once. On the air today is the shared rule (`isOnAirOn`). Returns the keepers' ID texts.
function previousKeepers(
  channels: readonly LineupChannel[],
  protectedIds: ReadonlySet<string>,
  p: Planning,
  newer: boolean,
): Set<string> {
  const byNumber = (a: LineupChannel, b: LineupChannel): number => {
    const na = channelNumber(a) ?? 2_147_483_647;
    const nb = channelNumber(b) ?? 2_147_483_647;
    if (na !== nb) return na < nb ? -1 : 1;
    const ka = starterOf(a).recipeKey;
    const kb = starterOf(b).recipeKey;
    if (ka < kb) return -1;
    if (ka > kb) return 1;
    return 0;
  };
  // The opt-in ones first: the holdback the viewer's consent rests on keeps its copy before an ordinary hidden one.
  const optInFirst = (a: LineupChannel, b: LineupChannel): number => {
    const oa = isOptIn(a, p) ? 0 : 1;
    const ob = isOptIn(b, p) ? 0 : 1;
    if (oa !== ob) return oa < ob ? -1 : 1;
    return byNumber(a, b);
  };
  const keepers = new Set<string>();
  const keep = (
    room: number,
    order: (a: LineupChannel, b: LineupChannel) => number,
    group: (channel: LineupChannel) => boolean,
  ): void => {
    const picked = channels
      // A copy above the per-copy budget would break the file bound the room rests on: such a starter keeps none,
      // whichever group it is in, and takes new rules at once (a known edge).
      .filter(
        (c) =>
          c.source.kind === "starter" &&
          !keepers.has(c.id.value) &&
          group(c) &&
          withinBudget(c),
      )
      .sort(order)
      .slice(0, Math.max(room - keepers.size, 0));
    for (const c of picked) keepers.add(c.id.value);
  };
  // Every protected starter first, whether or not it holds previous rules now: a re-resolve of one later today (from a
  // newer catalog, say, after the viewer switched it off) then keeps its rules for today too.
  keep(LineupDefaults.KEEPER_COPIES, byNumber, (c) =>
    protectedIds.has(c.id.value),
  );
  keep(LineupDefaults.KEEPER_COPIES, byNumber, (c) => isOnAirOn(c, p.today));
  keep(keeperRoom(channels, p, newer), optInFirst, (c) => withholds(c, p));
  return keepers;
}

// Whether every copy `channel` can hold fits the per-copy budget (`RecipeResolver.STARTER_RULES_BUDGET_BYTES`): the
// larger of its current rules and the previous rules it holds now, whichever of the two a keeper ends up keeping.
function withinBudget(channel: LineupChannel): boolean {
  const source = starterOf(channel);
  const previous =
    source.previousRules === null
      ? 0
      : RecipeResolver.fileBytes(source.previousRules);
  return (
    Math.max(RecipeResolver.fileBytes(source.rules), previous) <=
    RecipeResolver.STARTER_RULES_BUDGET_BYTES
  );
}

function isOptIn(channel: LineupChannel, p: Planning): boolean {
  return p.recipe(starterOf(channel).recipeKey)?.optIn === true;
}

// Whether `channel`'s rules for today decide what the leftovers withhold today (spec 23, D1): an unedited starter the
// viewer hid, or an unedited opt-in one that is not on the air.
function withholds(channel: LineupChannel, p: Planning): boolean {
  const source = channel.source;
  if (source.kind !== "starter" || source.edited) return false;
  return (
    channel.state === "userHidden" ||
    (isOptIn(channel, p) && channel.state !== "on")
  );
}

// How many starters of `channels` may hold previous rules: the copies the lineup file is sized for
// (`RecipeResolver.STARTER_RULES_BUDGET_BYTES`: `MAX_CATALOG_STARTERS` + `LineupDefaults.KEEPER_COPIES` copies of a
// starter's rules in all) less the own rules of every starter the plan ends with (those of `channels`, and with a
// `newer` catalog every recipe of it, which `added` turns into a starter), one copy each; never fewer than
// `LineupDefaults.KEEPER_COPIES`. The protected and switched-on keepers stay within `LineupDefaults.KEEPER_COPIES`; the
// room above it is for the withholding ones only.
function keeperRoom(
  channels: readonly LineupChannel[],
  p: Planning,
  newer: boolean,
): number {
  // The starters the plan ends with: a newer catalog adds its recipes the lineup lacks (each a starter with rules).
  const starters = new Set<string>();
  for (const c of channels)
    if (c.source.kind === "starter") starters.add(c.id.value);
  if (newer) {
    for (const r of p.catalog.recipes)
      starters.add(LineupIds.starter(r.key).value);
  }
  const copies =
    RecipeResolver.MAX_CATALOG_STARTERS + LineupDefaults.KEEPER_COPIES;
  return Math.max(LineupDefaults.KEEPER_COPIES, copies - starters.size);
}

function starterOf(channel: LineupChannel): ChannelSourceStarter {
  return channel.source as ChannelSourceStarter;
}

// The starters today's curation reads (D1): every member of a pending basis's on-set, and today's curated on-set
// (`curatedOn`: the unedited starters on the air today, started, leaving or not, whose rules for today are programmed),
// the one the day build reads. The ones that hold previous rules are keepers first, so they never drop them before the
// boundary; a protected starter that is not a keeper (more than `KEEPER_COPIES` protected, which a day of heavy churn
// can still reach: the on-air ones, those of a pending basis and those that left today) takes new rules at once (a
// known effect). Returns the IDs' texts.
function protectedStarters(lineup: Lineup, p: Planning): Set<string> {
  const out = new Set<string>(
    [...curatedOn(lineup, p.today, p.recipeKeys)].map((id) => id.value),
  );
  const basis = lineup.curationBasis;
  if (basis !== null && basis.fromMs > p.nowMs) {
    for (const id of basis.on) out.add(id.value);
  }
  return out;
}

export const LineupPlanner = { plan, planAsync } as const;
