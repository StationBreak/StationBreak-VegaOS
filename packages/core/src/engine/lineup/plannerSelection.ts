// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../model/channelId";
import { writeVersion, type ChannelRules } from "../../rules/types";
import { schedulerSettingsFromRules } from "../schedulerSettingsFromRules";
import type { PoolPolicy } from "../poolPolicy";
import { valueEquals } from "../valueEquals";
import { ChannelCeilings } from "./channelCeilings";
import { Curation } from "./curation/curation";
import {
  createCurationChannel,
  type CurationChannel,
} from "./curation/curation";
import { Selection, type Selected } from "./curation/selection";
import type { Steps } from "../stepping";
import { withoutHouseholdCollections } from "./householdSources";
import { policyOfChannel, policyOfRecipe } from "./kidStatus";
import { seasonContains } from "./season";
import {
  channelNumber,
  createLineup,
  createLineupChannel,
  LineupIds,
  starterWithRulesNow,
  type ChannelSourceStarter,
  type Lineup,
  type LineupChannel,
  type ShelfReason,
} from "./lineup";
import { startsAfter } from "./lineupDay";
import { LineupDefaults } from "./lineupDefaults";
import { copyRules, type Planning } from "./planning";
import type { Recipe } from "./recipe";

/**
 * The planner's selection by identity (spec 23, F7): which starters are candidates, which are pinned, how much room
 * there is, and what the result does to each channel. `LineupPlanner` calls it. Channel IDs key the maps and sets here by their text (`ChannelId.value`).
 */

/**
 * How a refresh decides which starters are on: `select` once the lineup is on the planner's catalog, and `hold` (nothing
 * switches on or off; the on-set stays as it is) while a newer catalog waits for a collection pass over a lineup on an
 * older one.
 *
 * Hold, not a switch-on, over a lineup the older ranked planner left (the swap from catalog 2 to 3): a switch-on would
 * resolve the newer catalog's programmed recipe and put it on the air at once, a mid-day change of the curated on-set
 * before the swap, and the swap's inference of the viewer's choices (A7) reads the lineup as catalog 2 left it. A seat
 * freed during hold is filled at the swap.
 */
export type SelectionMode = "select" | "hold";

/**
 * The first choice: `on` holds the IDs (their text) switched on; `shelf` the reason of every recipe left off, by ID
 * text.
 */
export interface Choice {
  readonly on: ReadonlySet<string>;
  readonly shelf: ReadonlyMap<string, ShelfReason>;
}

// What a channel is to the selection:
// - pinned: on and the viewer's, a candidate that is always on; ranked, so inside the top it uses a seat.
// - added: on and added by the viewer (an unedited starter only): homed and always on, never ranked, no seat.
// - free: untouched and numbered, a candidate.
// - optIn: an untouched opt-in starter, never a candidate unless pinned.
// - numberless: untouched, not opt-in, no number: it cannot go on.
// - kept: on the shelf by the viewer's choice or edit, never switched on by the planner; it still gets a reason.
// - undefined: left as it is.
type Role = "pinned" | "added" | "free" | "optIn" | "numberless" | "kept";

// One selection and the channels it was made over.
interface Run {
  readonly candidates: readonly CurationChannel[];
  readonly selected: Selected;
}

// What `curationOf` reads of a starter, before any pool is evaluated: what the kept starters' reasons depend on.
interface ReasonInput {
  readonly id: ChannelId;
  readonly rules: ChannelRules;
  readonly policy: PoolPolicy;
  readonly household: boolean;
}

// Everything the kept starters' reasons are worked out from, but for the library snapshot itself, which its content
// generation and libraries stand for: compared whole, never hashed, so two keys are equal only when the inputs are.
interface ReasonsKey {
  readonly generation: bigint;
  // The libraries planned, sorted: another choice of libraries can read a snapshot of the same generation.
  readonly libraries: readonly string[];
  readonly collectionsSynced: boolean;
  readonly catalogVersion: number;
  readonly kept: readonly ReasonInput[];
  readonly on: readonly ReasonInput[];
}

/**
 * The kept starters' shelf reasons (the shelved starters the viewer chose or edited, `PlannerSelection`) from the last
 * plan of one lineup, with what they were worked out from, so a plan whose inputs to them are unchanged skips their
 * homing, a full curation pass, on older hardware (spec 23). The caller keeps one per account in memory, never on disk,
 * and passes it to `LineupPlanner.plan` with the library snapshot's content generation, which stands for the snapshot:
 * a snapshot read while a write lands can be newer than the generation read before it, and then the reasons of the plan
 * before stand until the next plan, which the newer generation brings. One plan at a time (the caller's lock).
 */
export class KeptReasonsMemo {
  /** What the reasons were worked out from (internal to the planner). */
  inputs: unknown = null;

  /** The reasons, by ID text. */
  reasons: ReadonlyMap<string, ShelfReason> = new Map();

  /** How many times the homing ran with this memo, for tests. */
  homings = 0;

  keep(inputs: unknown, reasons: ReadonlyMap<string, ShelfReason>): void {
    this.inputs = inputs;
    this.reasons = reasons;
  }
}

function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * The rules a starter takes when its recipe is resolved again (a refresh, or a shelved starter switched on): its
 * recipe's, keeping seed and timing. A starter with a studio feature whose stored rules say 4 is never written back as
 * 3 (ADR-0026, never lower a file that says 4): the version is the write version over the stored one.
 */
export function reResolved(
  p: Planning,
  recipe: Recipe,
  source: ChannelSourceStarter,
): ChannelRules {
  const resolved = copyRules(p.resolve(recipe), {
    seed: source.rules.seed,
    timing: source.rules.timing,
  });
  return copyRules(resolved, {
    // The higher of the resolver's version (floored at 5, the spread day end) and the write version over the stored
    // one, so a stored file is never written lower (ADR-0026: a studio file that says 4 stays 4 or more; one that says 5
    // stays 5). Because the resolver's floor is 5, the rules a keeper takes here are always at 5.
    formatVersion: Math.max(
      resolved.formatVersion,
      writeVersion(resolved, source.rules.formatVersion),
    ),
  });
}

/**
 * The curation's view of a starter: its pool under `policy`, with the household's collections left out when
 * `household` is off (none left: an empty pool). A seasonal recipe's pool is empty outside its season. As steps: the
 * pool's pass over the snapshot yields every `POOL_STEP_ITEMS` items.
 */
export function* curationChannelSteps(
  p: Planning,
  id: ChannelId,
  number: number,
  recipe: Recipe,
  policy: PoolPolicy,
  rules: ChannelRules,
  household: boolean,
): Steps<CurationChannel> {
  const aired = household
    ? rules
    : withoutHouseholdCollections(rules, p.snapshot);
  const used = aired ?? rules;
  // A seasonal recipe out of season has no pool for the day the plan is for (the boundary's), so it is left out the way
  // any channel with nothing that fits is, and returns when the window opens (a pure function of that day).
  const inSeason =
    recipe.season === null ||
    seasonContains(recipe.season, p.boundaryMs, p.offset);
  const pool =
    aired === null || !inSeason ? [] : yield* p.poolOfSteps(id, aired, policy);
  return createCurationChannel({
    id,
    number,
    recipe,
    kid: policy.kind === "kidsOnly",
    rules: used,
    settings: schedulerSettingsFromRules(used),
    pool,
  });
}

function starterOf(channel: LineupChannel): ChannelSourceStarter {
  return channel.source as ChannelSourceStarter;
}

function recipeOfStarter(p: Planning, channel: LineupChannel): Recipe {
  const recipe = p.recipe(starterOf(channel).recipeKey);
  if (recipe === null) throw new Error("Required value was null.");
  return recipe;
}

function modeOf(current: Lineup, p: Planning, newer: boolean): SelectionMode {
  const waiting = p.catalog.version > current.catalogVersion && !newer;
  return waiting ? "hold" : "select";
}

function onValues(selected: Selected): Set<string> {
  return new Set([...selected.on].map((id) => id.value));
}

function shelfValues(selected: Selected): Map<string, ShelfReason> {
  const out = new Map<string, ShelfReason>();
  for (const [id, reason] of selected.shelf) out.set(id.value, reason);
  return out;
}

/**
 * The first choice: the non-opt-in recipes with a number are the candidates (none is pinned), with
 * `LineupDefaults.PLANNER_PICKS` places: the channels kept around it (a reset's custom channels) and the leftovers
 * cost none.
 * `shelf` holds the reason of every recipe left off: an opt-in one is off for being opt-in (N12), one with no number
 * has no room to air (noNumber). `numbers` is `Planning.numbersAround`'s answer.
 */
/**
 * The planner's first choice, as steps (`LineupPlanner.plan` drives it to the end, `planAsync` paces it): it yields inside each recipe's pool (a pass
 * over the whole snapshot, every `POOL_STEP_ITEMS` items) and, through `Selection.selectSteps`, inside the selection's lane
 * build. The snapshot and the recipes must not be mutated while it is paused.
 */
function* firstChoiceSteps(
  p: Planning,
  recipes: readonly Recipe[],
  numbers: ReadonlyMap<string, number | null>,
  rules: ReadonlyMap<string, ChannelRules>,
): Steps<Choice> {
  const candidates: CurationChannel[] = [];
  for (const recipe of recipes) {
    const id = LineupIds.starter(recipe.key);
    const number = numbers.get(id.value) ?? null;
    if (recipe.optIn || number === null) continue;
    const policy = policyOfRecipe(recipe);
    // The pool is scored under the ceiling the day build airs it under (a band cap on a moved starter, #1088).
    const own = mustGet(rules, recipe.key);
    const channel = p.starterChannel(recipe, number, "on", own);
    const ruled = {
      ...own,
      maxRating: ChannelCeilings.of(channel, p.catalog),
    };
    // Ties order by the recipe's number, as in the day build.
    candidates.push(
      yield* curationChannelSteps(
        p,
        id,
        recipe.number,
        recipe,
        policy,
        ruled,
        p.household,
      ),
    );
  }
  const selected = yield* Selection.selectSteps(p.snapshot, candidates, {
    room: LineupDefaults.PLANNER_PICKS,
  });
  const selectedShelf = shelfValues(selected);
  const shelf = new Map(selectedShelf);
  for (const recipe of recipes) {
    const id = LineupIds.starter(recipe.key);
    if (recipe.optIn) {
      shelf.set(id.value, "optIn");
    } else if ((numbers.get(id.value) ?? null) === null) {
      shelf.set(id.value, "noNumber");
    }
  }
  return { on: onValues(selected), shelf };
}

function mustGet<K, V>(map: ReadonlyMap<K, V>, key: K): V {
  const value = map.get(key);
  if (value === undefined) throw new Error("Key is missing in the map.");
  return value;
}

/**
 * `channels` (refreshed) after the selection, for a lineup `current` at `p`'s time.
 * - An untouched shelved starter the selection picks under the boundary's household flag and today's switches on now;
 *   an untouched starter on the air it leaves out leaves at the boundary (a time already set stays); one it picks
 *   again stays.
 * - A starter the viewer switched on is pinned: on, and never leaving. One that is only touched (a renumber, a swap, a
 *   switch on or off that was not an addition) is ranked with the free starters: inside the top
 *   `LineupDefaults.PLANNER_PICKS` it uses a seat (the seat rule, ADR-0023), outside it, or with no score, it sits on
 *   top and costs none. The seats left are filled with the best free starters (`Selection.select`).
 * - A starter the viewer added ("added", switched on while the planner had not picked it) is homed with the rest and
 *   always sits on top, never ranked: it takes no seat wherever its score falls, so the room is always the planner's own
 *   `PLANNER_PICKS` free picks, short only when too few starters qualify. Switched off, it is a kept starter (shelf) or
 *   hidden, and is no candidate.
 * - Every starter left on the shelf gets its current reason: the selection's; opt-in (N12); no room to air (noNumber) for one
 *   with no number; and for one the viewer chose or edited (never switched on by the planner) what the homing
 *   alongside the selected channels gives it.
 * Every other channel is left as it is.
 */
function* refreshedSteps(
  current: Lineup,
  channels: readonly LineupChannel[],
  p: Planning,
): Steps<LineupChannel[]> {
  const lineup = createLineup({ ...current, channels });
  const roles = new Map<string, Role>();
  // The planner infers the viewer's choices of an older file before any selection (`withInferredChoices`).
  if (!current.viewerChoicesKnown) {
    throw new Error("The viewer's choices are inferred before a selection");
  }
  for (const channel of channels) {
    const role = roleOf(channel, p);
    if (role !== undefined) roles.set(channel.id.value, role);
  }
  // Selected under the boundary's flag: a starter the selection switches on starts at the boundary.
  const atBoundary = yield* select(lineup, channels, roles, p, p.household);
  const kept = yield* keptReasons(lineup, channels, roles, p, atBoundary);
  const picked = onValues(atBoundary.selected);
  const shelf = shelfValues(atBoundary.selected);
  return channels.map((channel) => {
    switch (roles.get(channel.id.value)) {
      case undefined:
        return channel;
      case "pinned":
      case "added":
        return pinned(channel);
      case "optIn":
        return leftOut(channel, "optIn", p);
      case "numberless":
        return leftOut(channel, "noNumber", p);
      case "kept":
        return leftOut(channel, mustGet(kept, channel.id.value), p);
      case "free":
        return applied(channel, picked, shelf, p);
    }
  });
}

function roleOf(channel: LineupChannel, p: Planning): Role | undefined {
  const source = channel.source.kind === "starter" ? channel.source : null;
  const recipe = source === null ? null : p.recipe(source.recipeKey);
  const planned = recipe !== null && channel.state !== "userHidden";
  if (!planned || source === null || recipe === null) return undefined;
  if (source.edited) return channel.state === "shelf" ? "kept" : undefined;
  return roleOfPlanned(channel, recipe, p);
}

// The role of an unedited starter that is not hidden and whose recipe is in the catalog.
function roleOfPlanned(
  channel: LineupChannel,
  recipe: Recipe,
  p: Planning,
): Role {
  const on = channel.state === "on";
  // Opt-in before kept: a shelved opt-in starter the viewer touched is still off for being opt-in (N12), and shows
  // that reason, not one from the homing.
  if (gatedBySeason(channel, recipe, p)) return "free";
  if (channel.viewerChoice === "added" && on) return "added";
  if (channel.chosenByViewer && on) return "pinned";
  if (recipe.optIn) return "optIn";
  if (channel.chosenByViewer) return "kept";
  if (channel.defaultNumber === null && channel.numberOverride === null) {
    return "numberless";
  }
  return "free";
}

// A seasonal starter the viewer only touched (a renumber, a swap, a switch-off and on of a planner pick) stays under the
// gate, so it goes off out of season and, if the planner shelved it, comes back in season: on and out of season, or
// shelved by the planner (it has a reason; a viewer's switch-off has none) and in season. A viewer's explicit switch-on
// ("added") and an edited starter are not gated (ADR-0031). The number override is kept.
function gatedBySeason(
  channel: LineupChannel,
  recipe: Recipe,
  p: Planning,
): boolean {
  const season = recipe.season;
  if (
    season === null ||
    channel.viewerChoice !== "touched" ||
    channelNumber(channel) === null
  ) {
    return false;
  }
  const inSeason = seasonContains(season, p.boundaryMs, p.offset);
  return channel.state === "on"
    ? !inSeason
    : channel.shelfReason !== null && inSeason;
}

function* select(
  lineup: Lineup,
  channels: readonly LineupChannel[],
  roles: ReadonlyMap<string, Role>,
  p: Planning,
  household: boolean,
): Steps<Run> {
  const candidates: CurationChannel[] = [];
  const pinnedIds = new Set<ChannelId>();
  const unrankedIds = new Set<ChannelId>();
  const optInIds = new Set<ChannelId>();
  for (const channel of channels) {
    const role = roles.get(channel.id.value);
    if (role !== "pinned" && role !== "added" && role !== "free") continue;
    if (role === "pinned" || role === "added") pinnedIds.add(channel.id);
    if (role === "added") unrankedIds.add(channel.id);
    // A pinned opt-in starter takes part in the homing but never in the ranking.
    if (recipeOfStarter(p, channel).optIn) {
      optInIds.add(channel.id);
    }
    candidates.push(yield* curationOfSteps(channel, lineup, p, household));
  }
  return {
    candidates,
    selected: yield* Selection.selectSteps(p.snapshot, candidates, {
      pinned: pinnedIds,
      optIn: optInIds,
      room: LineupDefaults.PLANNER_PICKS,
      unranked: unrankedIds,
    }),
  };
}

// The curation's view of a starter in the lineup: what it airs on the air, or would air once switched on (an unedited
// one); an edited one airs its own rules, with no household change (`HouseholdSources`, F4).
function* curationOfSteps(
  channel: LineupChannel,
  lineup: Lineup,
  p: Planning,
  household: boolean,
): Steps<CurationChannel> {
  const input = reasonInputOf(channel, lineup, p, household);
  const recipe = recipeOfStarter(p, channel);
  // Ties order by the recipe's number, as in the day build, so a renumber never moves a home.
  return yield* curationChannelSteps(
    p,
    channel.id,
    recipe.number,
    recipe,
    input.policy,
    input.rules,
    input.household,
  );
}

// The reasons of the kept starters: homed alongside the channels the selection put on (under the boundary's flag),
// each is empty with nothing that fits, tooThin when it would not qualify, else belowCap. With a memo and the
// snapshot's generation (`Planning.keptReasons`), a plan whose kept starters, selected channels, catalog and snapshot
// generation are those of the plan before reuses that plan's reasons and skips the homing: the same inputs give the
// same reasons. No kept starter: no homing either.
function* keptReasons(
  lineup: Lineup,
  channels: readonly LineupChannel[],
  roles: ReadonlyMap<string, Role>,
  p: Planning,
  run: Run,
): Steps<ReadonlyMap<string, ShelfReason>> {
  const keptChannels = channels.filter((c) => roles.get(c.id.value) === "kept");
  const memo = p.keptReasons;
  const generation = p.snapshotGeneration;
  let key: ReasonsKey | null = null;
  if (keptChannels.length > 0 && memo !== null && generation !== null) {
    const selectedOn = onValues(run.selected);
    key = {
      generation,
      libraries: [...p.snapshot.libraries]
        .map((l) => String(l))
        .sort(compareText),
      collectionsSynced: p.snapshot.collectionsSynced,
      catalogVersion: p.catalog.version,
      kept: keptChannels.map((c) => reasonInputOf(c, lineup, p, p.household)),
      on: channels
        .filter((c) => selectedOn.has(c.id.value))
        .map((c) => reasonInputOf(c, lineup, p, p.household)),
    };
  }
  if (keptChannels.length === 0) return new Map();
  if (memo !== null && key !== null && valueEquals(key, memo.inputs)) {
    return memo.reasons;
  }
  const reasons = yield* homedReasons(lineup, keptChannels, p, run);
  if (key !== null) memo?.keep(key, reasons);
  return reasons;
}

// The kept starters' reasons from a homing alongside the channels the selection put on.
function* homedReasons(
  lineup: Lineup,
  keptChannels: readonly LineupChannel[],
  p: Planning,
  run: Run,
): Steps<Map<string, ShelfReason>> {
  const memo = p.keptReasons;
  const kept: CurationChannel[] = [];
  for (const c of keptChannels) {
    kept.push(yield* curationOfSteps(c, lineup, p, p.household));
  }
  const selectedOn = onValues(run.selected);
  const on = run.candidates.filter((c) => selectedOn.has(c.id.value));
  if (memo !== null) memo.homings++;
  const homing = yield* Curation.homingSteps(p.snapshot, [...on, ...kept]);
  const homes = homing.homes(null);
  const reasons = new Map<string, ShelfReason>();
  for (const c of kept) {
    let reason: ShelfReason;
    if (homes.candidates(c.id) === 0) reason = "empty";
    else if (!homes.stats(c.id).qualifies) reason = "tooThin";
    else reason = "belowCap";
    reasons.set(c.id.value, reason);
  }
  return reasons;
}

function applied(
  channel: LineupChannel,
  picked: ReadonlySet<string>,
  shelf: ReadonlyMap<string, ShelfReason>,
  p: Planning,
): LineupChannel {
  const isPicked = picked.has(channel.id.value);
  const reason = shelf.get(channel.id.value) ?? "belowCap";
  const starting = channel.state === "on" && startsAfter(channel, p.today);
  if (channel.state === "on" && isPicked) return pinned(channel);
  if (starting) {
    // Chosen for the boundary by an earlier plan and not now: it never aired, so it goes back on the shelf. Its time is
    // the plan's, never ahead: a Shelf starter whose start is still ahead is only ever one the viewer switched off
    // (`LineupEdits`, the undo), so the two are told apart by the stored state.
    return createLineupChannel({
      ...channel,
      state: "shelf",
      onSinceMs: p.nowMs,
      leavesAtMs: null,
      shelfReason: reason,
    });
  }
  if (channel.state === "on") return leftOut(channel, reason, p);
  if (isPicked) {
    // A refresh switches nothing on in the middle of a day (D1): the starter starts at the boundary, as one the
    // selection leaves out leaves at it. Nothing of it airs before, so its rules apply at once.
    const source = starterOf(channel);
    const recipe = recipeOfStarter(p, channel);
    const next = starterWithRulesNow(source, reResolved(p, recipe, source));
    return createLineupChannel({
      ...channel,
      state: "on",
      source: next,
      onSinceMs: p.boundaryMs,
      shelfReason: null,
    });
  }
  return leftOut(channel, reason, p);
}

// What `curationOf` reads of a starter, before any pool is evaluated.
function reasonInputOf(
  channel: LineupChannel,
  lineup: Lineup,
  p: Planning,
  household: boolean,
): ReasonInput {
  const source = starterOf(channel);
  const recipe = recipeOfStarter(p, channel);
  const own = channel.state === "on" || source.edited;
  const rules = own ? source.rules : reResolved(p, recipe, source);
  // Scored under the ceiling the day build airs it under: the recipe's, or a band cap on a moved starter (#1088).
  const ruled = { ...rules, maxRating: ChannelCeilings.of(channel, p.catalog) };
  return {
    id: channel.id,
    rules: ruled,
    policy: policyOfChannel(channel, lineup),
    household: household || source.edited,
  };
}

// A pinned channel is on and stays: a leaving time or a reason the planner set before is cleared.
function pinned(channel: LineupChannel): LineupChannel {
  if (channel.leavesAtMs === null && channel.shelfReason === null) {
    return channel;
  }
  return createLineupChannel({
    ...channel,
    leavesAtMs: null,
    shelfReason: null,
  });
}

// On the shelf with `reason`, or, on the air, leaving at the boundary (unless already leaving) with it.
function leftOut(
  channel: LineupChannel,
  reason: ShelfReason,
  p: Planning,
): LineupChannel {
  const leaves =
    channel.state === "on"
      ? (channel.leavesAtMs ?? p.boundaryMs)
      : channel.leavesAtMs;
  if (channel.leavesAtMs === leaves && channel.shelfReason === reason) {
    return channel;
  }
  return createLineupChannel({
    ...channel,
    leavesAtMs: leaves,
    shelfReason: reason,
  });
}

export const PlannerSelection = {
  curationOfSteps,
  modeOf,
  firstChoiceSteps,
  refreshedSteps,
} as const;
