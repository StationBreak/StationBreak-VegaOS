// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../model/channelId";
import type {
  CanonicalId,
  CollectionNames,
  RuleSnapshot,
  ScheduleItem,
} from "../../model/types";
import { checkChannelRules, type ChannelRules } from "../../rules/types";
import { evaluatePoolSteps } from "../poolEvaluator";
import type { PoolPolicy } from "../poolPolicy";
import {
  airableRuntimeMs,
  schedulerSettingsFromRules,
} from "../schedulerSettingsFromRules";
import { runSync, type Steps } from "../stepping";
import { valueEquals } from "../valueEquals";
import { withoutHouseholdCollections } from "./householdSources";
import {
  createLineupChannel,
  leftoversSource,
  LineupIds,
  starterSource,
  type ChannelState,
  type LineupChannel,
} from "./lineup";
import { lineupDayEndingAt, type LineupDay } from "./lineupDay";
import { LineupDefaults, type IntRange } from "./lineupDefaults";
import { LibraryNames } from "./libraryNames";
import { policyOfRecipe } from "./kidStatus";
import type { KeptReasonsMemo } from "./plannerSelection";
import {
  BAND_NUMBERS,
  bandOf,
  type LeftoversRecipe,
  type Recipe,
  type StarterCatalogView,
} from "./recipe";
import { RecipeResolver } from "./recipeResolver";

/** `rules` with `changes`, checked again as the Kotlin `copy` of rules is (its `init` block). */
export function copyRules(
  rules: ChannelRules,
  changes: Partial<ChannelRules>,
): ChannelRules {
  const next: ChannelRules = { ...rules, ...changes };
  checkChannelRules(next);
  return next;
}

/** What one call of `LineupPlanner.plan` works with: the Kotlin `Planning` constructor's parameters. */
export interface PlanningInit {
  readonly serverId: CanonicalId;
  readonly offset: number;
  readonly snapshot: RuleSnapshot;
  readonly collections: CollectionNames;
  readonly catalog: StarterCatalogView;
  readonly nowMs: bigint;
  readonly boundaryMs: bigint;
  /** The "Use my collections" flag in force for the days the ranking decides (`householdFor`). Default true. */
  readonly household?: boolean;
  /** The flag in force today: a starter switched on airs from now, so it must fill today as well. Default `household`. */
  readonly householdToday?: boolean;
  /** The content generation `snapshot` was read at, and the memo of the kept starters' reasons. */
  readonly snapshotGeneration?: bigint | null;
  readonly keptReasons?: KeptReasonsMemo | null;
}

interface EvaluatedPool {
  readonly rules: ChannelRules;
  readonly policy: PoolPolicy;
  readonly items: readonly ScheduleItem[];
}

/** One candidate of `ranked`: a recipe with the rules it is weighed under (the Kotlin `Pair<Recipe, ChannelRules>`). */
export type RankCandidate = readonly [Recipe, ChannelRules];

function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** What one call of `LineupPlanner.plan` works with. Exported so the planner's tests can call `ranked`. */
export class Planning {
  readonly serverId: CanonicalId;
  readonly offset: number;
  readonly snapshot: RuleSnapshot;
  readonly collections: CollectionNames;
  readonly catalog: StarterCatalogView;
  readonly nowMs: bigint;
  readonly boundaryMs: bigint;
  readonly household: boolean;
  readonly householdToday: boolean;
  readonly snapshotGeneration: bigint | null;
  readonly keptReasons: KeptReasonsMemo | null;

  private readonly recipes = new Map<string, Recipe>();

  /** The catalog's recipe keys, for the shared day predicates (`isCuratedOn`). */
  readonly recipeKeys: ReadonlySet<string>;

  /** Today: the lineup's day that ends at `boundaryMs`. */
  readonly today: LineupDay;

  private namesCache: LibraryNames | null = null;

  // Each recipe is resolved once per plan, whichever step asks first. Read by key only, never iterated.
  private readonly resolved = new Map<string, ChannelRules>();

  // The pools evaluated in this plan, by channel (its ID's text): the rules and policy each was evaluated with.
  private readonly pools = new Map<string, EvaluatedPool[]>();

  constructor(init: PlanningInit) {
    this.serverId = init.serverId;
    this.offset = init.offset;
    this.snapshot = init.snapshot;
    this.collections = init.collections;
    this.catalog = init.catalog;
    this.nowMs = init.nowMs;
    this.boundaryMs = init.boundaryMs;
    this.household = init.household ?? true;
    this.householdToday = init.householdToday ?? this.household;
    this.snapshotGeneration = init.snapshotGeneration ?? null;
    this.keptReasons = init.keptReasons ?? null;
    for (const recipe of init.catalog.recipes) {
      this.recipes.set(recipe.key, recipe);
    }
    this.recipeKeys = new Set(this.recipes.keys());
    this.today = lineupDayEndingAt(init.boundaryMs);
  }

  private get names(): LibraryNames {
    if (this.namesCache === null) {
      this.namesCache = new LibraryNames(this.snapshot, this.collections);
    }
    return this.namesCache;
  }

  /**
   * The pool of `rules` under `policy` for channel `id`: evaluated on the first call with these rules and policy,
   * the same list on every later one (a household flag that leaves the rules unchanged evaluates nothing again). As
   * steps: the evaluation yields every `POOL_STEP_ITEMS` items (`evaluatePoolSteps`); a cached pool yields nothing.
   */
  *poolOfSteps(
    id: ChannelId,
    rules: ChannelRules,
    policy: PoolPolicy,
  ): Steps<readonly ScheduleItem[]> {
    let held = this.pools.get(id.value);
    if (held === undefined) {
      held = [];
      this.pools.set(id.value, held);
    }
    for (const pool of held) {
      if (valueEquals(pool.policy, policy) && valueEquals(pool.rules, rules)) {
        return pool.items;
      }
    }
    const items = (yield* evaluatePoolSteps(rules, this.snapshot, policy))
      .items;
    held.push({ rules, policy, items });
    return items;
  }

  /**
   * Folds the library's names, as steps, before the first `resolve` of a themed recipe needs them: the passes over the
   * items are the long part of a resolve, and they yield here (`LibraryNames.warmSteps`).
   */
  warmNamesSteps(): Steps<void> {
    return this.names.warmSteps();
  }

  recipe(key: string): Recipe | null {
    return this.recipes.get(key) ?? null;
  }

  /** The rules of `recipe`, resolved on the first call for its key and the same rules on every later call. */
  resolve(recipe: Recipe): ChannelRules {
    let rules = this.resolved.get(recipe.key);
    if (rules === undefined) {
      rules = RecipeResolver.resolve(
        recipe,
        this.serverId,
        this.offset,
        this.collections,
        this.names,
      );
      this.resolved.set(recipe.key, rules);
    }
    return rules;
  }

  /**
   * The number each catalog channel takes in a first choice around `kept`: its default, unless a kept channel holds
   * it (as a default or an override); then the first number that nothing holds and no catalog channel has as its
   * default, in catalog order: in its own band for a starter, and for a leftovers channel in its own band and then
   * the grown-up ones below the custom band. Null when there is none. Keyed by the channel ID's text.
   */
  numbersAround(
    kept: readonly LineupChannel[],
    recipes: readonly Recipe[],
    leftovers: readonly LeftoversRecipe[],
  ): Map<string, number | null> {
    const held = new Set<number>();
    for (const channel of kept) {
      if (channel.defaultNumber !== null) held.add(channel.defaultNumber);
      if (channel.numberOverride !== null) held.add(channel.numberOverride);
    }
    const defaults: {
      id: ChannelId;
      number: number;
      ranges: readonly IntRange[];
    }[] = [
      ...recipes.map((r) => ({
        id: LineupIds.starter(r.key),
        number: r.number,
        ranges: [BAND_NUMBERS[r.band]],
      })),
      ...leftovers.map((l) => ({
        id: LineupIds.leftovers(l.key),
        number: l.number,
        ranges: leftoversRanges(l.number),
      })),
    ];
    const reserved = new Set<number>(held);
    for (const d of defaults) reserved.add(d.number);
    for (const n of this.catalog.retiredNumbers) reserved.add(n);
    const out = new Map<string, number | null>();
    for (const { id, number, ranges } of defaults) {
      const free = firstFree(ranges, reserved);
      let taken: number | null;
      if (!held.has(number)) {
        taken = number;
      } else {
        if (free !== null) reserved.add(free);
        taken = free;
      }
      out.set(id.value, taken);
    }
    return out;
  }

  /** The `candidates` that fill, by airable runtime (most first), ties by key. Each pool is evaluated once. */
  ranked(candidates: readonly RankCandidate[]): Recipe[] {
    return runSync(this.rankedSteps(candidates));
  }

  /** `ranked` as steps: the one algorithm, yielding inside each pool's pass (`evaluatePoolSteps`). */
  *rankedSteps(candidates: readonly RankCandidate[]): Steps<Recipe[]> {
    const filled: { recipe: Recipe; runtime: bigint }[] = [];
    for (const [recipe, rules] of candidates) {
      // With the household's collections off, a starter ranks on the pool it will air; none left ranks empty.
      const runtime = yield* this.airableUnder(recipe, rules, this.household);
      // One switched on airs from now, so it must also fill under the flag of today, when that differs (and the flag
      // changes its rules).
      const same =
        this.householdToday === this.household ||
        withoutHouseholdCollections(rules, this.snapshot) === rules;
      const today = same
        ? runtime
        : yield* this.airableUnder(recipe, rules, this.householdToday);
      const least = LineupDefaults.MIN_AIRABLE_RUNTIME_MS;
      if (runtime >= least && today >= least) filled.push({ recipe, runtime });
    }
    filled.sort((a, b) => {
      if (a.runtime !== b.runtime) return a.runtime > b.runtime ? -1 : 1;
      return compareText(a.recipe.key, b.recipe.key);
    });
    return filled.map((f) => f.recipe);
  }

  // The airable runtime of `rules`' pool with the household flag `on`; zero when no source is left.
  private *airableUnder(
    recipe: Recipe,
    rules: ChannelRules,
    on: boolean,
  ): Steps<bigint> {
    const aired = on
      ? rules
      : withoutHouseholdCollections(rules, this.snapshot);
    if (aired === null) return 0n;
    const pool = yield* evaluatePoolSteps(
      aired,
      this.snapshot,
      policyOfRecipe(recipe),
    );
    return airableRuntimeMs(pool.items, schedulerSettingsFromRules(aired));
  }

  starterChannel(
    recipe: Recipe,
    number: number | null,
    state: ChannelState,
    rules: ChannelRules,
  ): LineupChannel {
    return createLineupChannel({
      id: LineupIds.starter(recipe.key),
      defaultNumber: number,
      numberOverride: null,
      nameOverride: null,
      state,
      source: starterSource({ recipeKey: recipe.key, edited: false, rules }),
      onSinceMs: this.nowMs,
    });
  }

  leftoversChannel(
    recipe: LeftoversRecipe,
    number: number | null,
    state: ChannelState,
  ): LineupChannel {
    return createLineupChannel({
      id: LineupIds.leftovers(recipe.key),
      defaultNumber: number,
      numberOverride: null,
      nameOverride: null,
      state,
      source: leftoversSource({
        recipeKey: recipe.key,
        maxRating: recipe.maxRating,
      }),
      onSinceMs: this.nowMs,
    });
  }
}

function firstFree(
  ranges: readonly IntRange[],
  reserved: ReadonlySet<number>,
): number | null {
  for (const range of ranges) {
    for (let n = range.first; n <= range.last; n++) {
      if (!reserved.has(n)) return n;
    }
  }
  return null;
}

// Where a leftovers channel whose default is held may go: its band, and (not the kids one) the grown-up bands.
function leftoversRanges(number: number): readonly IntRange[] {
  const band = bandOf(number);
  if (band === null) return [];
  const own = BAND_NUMBERS[band];
  const grownUp: IntRange = {
    first: BAND_NUMBERS.general.first,
    last: BAND_NUMBERS.premium.last,
  };
  return band === "kids" ? [own] : [own, grownUp];
}
