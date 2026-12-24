// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type {
  RuleItem,
  RuleSeries,
  RuleSnapshot,
  ScheduleItem,
} from "../model/types";
import { canonicalIdOrNull } from "../model/types";
import type { ChannelRules, Source } from "../rules/types";
import { effectiveExclusions, matchesStudiosByFold2 } from "../rules/types";
import { RULES_VOCABULARY } from "../rules/vocabulary";
import { passesCeiling } from "./ceilingCheck";
import { drops, seriesMissing, tierLimit } from "./grownUpHold";
import { ItemFilters } from "./itemFilters";
import { passesKidCeiling } from "./kidHold";
import type { Pool } from "./pool";
import type { PoolPolicy } from "./poolPolicy";
import { approvedIsUnrated } from "./poolPolicy";
import {
  admits,
  ratingTierOf,
  tierAtMost,
  type RatingTier,
} from "./ratingTier";
import { snapshotIndexOf } from "./snapshotIndex";
import { runSync, type Steps } from "./stepping";

const NOT_ON_LADDER = "The rating ceiling is not on the ladder";

/**
 * Works out which items a channel's rules select (docs/rules-format.md, "Items and the pool", rules 1 to 4).
 *
 * 1. Only movies and episodes are items; `RuleSnapshot.items` holds nothing else.
 * 2. An item matches a source as `SourceMatcher` reads rule 2 (no recursion into collections; a season's own genres and
 *    tags are never used; a name matches as in "String matching").
 * 3. The pool is every item that matches any source, once, minus every item that matches any exclusion. Exclusions fail
 *    closed: if a `collection` exclusion is not in the snapshot the pool is empty, and a `genre` or `tag` exclusion
 *    also removes an episode whose series is missing from the snapshot.
 * 4. Under `maxRating`, `open` is rules-format rule 4: a movie needs its own rating, and an episode needs its effective rating
 *    and its series' rating (`isEpisodeEligible`). Every other policy reads `ceilingRatingOf`: the series rating when the
 *    series is known and rated, otherwise the episode's own, with no second check of the episode rating (`grown-up-hold-16`).
 *    A series ID the snapshot lacks fails closed either way.
 *
 * **Policies.** Under `kidsOnly` (a kid channel, spec 18), an item that survives the exclusions must also be in the kids
 * tier (`admits`, ADR-0028) and within the kid ceiling (`passesKidCeiling`) in place of the ladder (ADR-0019). Under
 * `grownUp` it must not be something a kid channel could take (`dropsFromGrownUp`: the kids tier, counted in
 * `madeForKidsOut`, or the Explicit tier, counted in `blockedByCeiling`); the ceiling reads `ceilingRatingOf` (ADR-0028
 * addendum 2026-12-01), and under a young ceiling so does its tier limit (`tierLimit`, #1078; a title above it is
 * `blockedByCeiling`). Under `custom` with a young ceiling that tier limit applies too, and nothing else of the grown-up hold
 * (#1108, `grown-up-hold-9`). Under `explicitOnly` (After Hours, #1078) every Explicit title counts as matched by a source (it
 * is not in `matchedBySource`), and then the kids tier is dropped as under `grownUp`. This is the app's narrowing, not
 * rules-format behaviour: rules format v1 knows nothing of it, and `open` is exactly the evaluation above.
 *
 * **Filters.** The `genres`, `tags`, `studios`, `notGenres`, `years` and `kind` parts of `rules.filters` apply to what
 * remains after the exclusions and the policy hold, before the ceiling (`ItemFilters`). The `runtime` part is the
 * scheduler's.
 *
 * **What a pool depends on.** The snapshot, the sources, the exclusions, the filters, the ceiling and the policy: a
 * caller that caches a pool keys it on all of them.
 *
 * **No time filter.** This does not look at creation, deletion or runtime. An item with a deletion time is kept, and
 * which items count for which epoch is the scheduler's decision.
 *
 * **Deterministic.** The result depends only on the arguments: no clock, no randomness, no locale. The pool is in the
 * order of `snapshot.items`. It is one pass over the items with the matchers built once. That makes it safe to keep: a
 * pool is remembered with the snapshot's index and handed out again for the same rules and policy, so the planner and the
 * day build do not walk the library twice for one channel (#464). Callers do not change a pool.
 */

/**
 * The pool of `rules` over `snapshot`, with its counts. Throws `RangeError`:
 *  - naming the ID, when two items of the snapshot share one, whether or not either would be kept;
 *  - when `rules.maxRating` is not on the rating ladder, whatever the items (so even an empty snapshot throws).
 *
 * `policy` applies the app's narrowing after the exclusions (see above); `open` is the rules-format evaluation. It is
 * required (#215): a caller that forgot it would otherwise get the open policy, where `Approved` ranks with G, silently.
 */
export function evaluatePool(
  rules: ChannelRules,
  snapshot: RuleSnapshot,
  policy: PoolPolicy,
): Pool {
  return runSync(evaluatePoolSteps(rules, snapshot, policy));
}

/**
 * Items visited between two yields of `evaluatePoolSteps`. One whole-library pass (thousands of items) is far longer than the
 * 8 ms pacing budget (and than the platform's not-responding limit on a slow device), so `runAsync` must be able to pause
 * inside it. 128 items cost well under a millisecond on the slowest target, small enough that the budget check is honoured
 * to within a frame, large enough that the generator's resume cost is noise next to the visits.
 */
export const POOL_STEP_ITEMS = 128;

/** Pools held per library. A lineup needs about a hundred; the builder's edits would otherwise add one each, for ever. */
export const MAX_HELD_POOLS = 256;

/**
 * `evaluatePool` as steps (see `stepping.ts`): the one algorithm, yielding the label "pool-items" after every
 * `POOL_STEP_ITEMS` items, so a caller that paces the work (`runAsync`) can pause inside the pass. Driven to the end it
 * returns exactly what `evaluatePool` does. The `RangeError` for a ceiling off the ladder is thrown by this call, not by the
 * first `next()`; a duplicate ID is thrown while the steps run, as it is found.
 */
export function evaluatePoolSteps(
  rules: ChannelRules,
  snapshot: RuleSnapshot,
  policy: PoolPolicy,
): Steps<Pool> {
  const ceiling = rules.maxRating;
  if (ceiling !== null && !RULES_VOCABULARY.RATINGS.has(ceiling)) {
    throw new RangeError(NOT_ON_LADDER);
  }
  return poolSteps(rules, snapshot, policy);
}

function* poolSteps(
  rules: ChannelRules,
  snapshot: RuleSnapshot,
  policy: PoolPolicy,
): Steps<Pool> {
  // Everything else a pool depends on is what `snapshotIndexOf` checks: the items, series and collections.
  const pools = snapshotIndexOf(snapshot).pools;
  const key = JSON.stringify(
    [rules, policy, snapshot.collectionsSynced],
    // The rules hold a bigint seed and `Map` extras, neither of which JSON writes by itself.
    (_, value: unknown) =>
      typeof value === "bigint"
        ? value.toString()
        : value instanceof Map
          ? [...value]
          : value,
  );
  const held = pools.get(key);
  if (held !== undefined) return held;
  const pass = new Pass(rules, snapshot, policy);
  yield* pass.resolve();
  const items = snapshot.items;
  // Only the items that need a visit are read; the yields still fall after every `POOL_STEP_ITEMS` items of the snapshot.
  let nextYield = POOL_STEP_ITEMS;
  for (let at = pass.nextWanted(0); at < items.length;) {
    while (nextYield <= at) {
      yield "pool-items";
      nextYield += POOL_STEP_ITEMS;
    }
    pass.visit(items[at], at);
    at = pass.nextWanted(at + 1);
  }
  while (nextYield <= items.length) {
    yield "pool-items";
    nextYield += POOL_STEP_ITEMS;
  }
  const pool: Pool = {
    items: pass.kept,
    counts: {
      matchedBySource: Array.from(pass.matched),
      excluded: pass.excluded,
      blockedByCeiling: pass.blocked,
      episodesWithUnknownSeries: pass.unknownSeries,
      unresolvedSources: unresolvedCollections(rules.sources, snapshot),
      unresolvedExclusions: pass.unresolvedExclusions,
      collectionsSynced: snapshot.collectionsSynced,
      heldOut: pass.heldOut,
      madeForKidsOut: pass.madeForKidsOut,
      filteredOut: pass.filteredOut,
    },
  };
  if (pools.size >= MAX_HELD_POOLS) pools.clear();
  pools.set(key, pool);
  return pool;
}

// The state of one evaluation: the matchers are built once, and every count is a plain counter updated in the one
// pass. No lambdas in `visit`, which runs once per item (ART 7.1 crash, #264).
class Pass {
  private readonly snapshot: RuleSnapshot;

  private readonly policy: PoolPolicy;

  // Per item (by index into the snapshot): 1 if some source matches it, and 1 if some exclusion does. Resolved through
  // the snapshot's index (`SnapshotIndex`), not by matching every item against the rules.
  private readonly sourced: Uint8Array;

  private readonly excludedBy: Uint8Array;

  // Exclusions fail closed: one that cannot be checked removes everything (rule 3 as amended).
  readonly unresolvedExclusions: readonly number[];

  private readonly excludeAll: boolean;

  private readonly maxRating: string | null;

  private readonly tierLimit: RatingTier;

  private readonly filters: ItemFilters;

  private readonly fold2: boolean;

  private readonly sources: readonly Source[];

  private readonly exclusions: readonly Source[];

  // The first item whose ID an earlier item has (`SnapshotIndex.firstDuplicateIdSteps`), or -1 until `resolve` has run.
  private duplicateAt = -1;

  // True when every item is visited, not only those a source matches: After Hours takes Explicit titles no source names.
  private readonly visitsAll: boolean;

  readonly matched: Int32Array;

  readonly kept: ScheduleItem[] = [];

  excluded = 0;

  blocked = 0;

  unknownSeries = 0;

  heldOut = 0;

  madeForKidsOut = 0;

  filteredOut = 0;

  constructor(rules: ChannelRules, snapshot: RuleSnapshot, policy: PoolPolicy) {
    this.snapshot = snapshot;
    this.policy = policy;
    // A file that says 4 matches studios under studio fold 2 (ADR-0026); 1 to 3 under fold 1.
    const fold2 = matchesStudiosByFold2(rules);
    this.fold2 = fold2;
    this.exclusions = effectiveExclusions(rules);
    this.sources = rules.sources;
    this.visitsAll = policy.kind === "explicitOnly";
    this.matched = new Int32Array(rules.sources.length);
    this.sourced = new Uint8Array(snapshot.items.length);
    this.excludedBy = new Uint8Array(snapshot.items.length);
    this.unresolvedExclusions = unresolvedCollections(
      this.exclusions,
      snapshot,
    );
    this.excludeAll = this.unresolvedExclusions.length > 0;
    this.maxRating = rules.maxRating;
    this.tierLimit = tierLimit(rules.maxRating);
    this.filters = new ItemFilters(rules.filters, snapshot, fold2);
  }

  // Fills `sourced`, `excludedBy`, `matched` and `duplicateAt` from the snapshot's index, building the index in steps the
  // first time (and, for a snapshot derived from one already indexed, not at all). Run before the first `visit`.
  *resolve(): Steps<void> {
    const index = snapshotIndexOf(this.snapshot);
    this.duplicateAt = yield* index.firstDuplicateIdSteps();
    yield* index.resolveSteps(
      this.sources,
      {
        missingSeriesMatchesNames: false,
        studioFold2: this.fold2,
        emptyStudioKeyMatches: false,
      },
      this.sourced,
      this.matched,
    );
    // Every item is out when an exclusion cannot be checked, so none is looked up.
    if (!this.excludeAll) {
      yield* index.resolveSteps(
        this.exclusions,
        {
          missingSeriesMatchesNames: true,
          studioFold2: this.fold2,
          emptyStudioKeyMatches: true,
        },
        this.excludedBy,
        null,
      );
    }
  }

  // The first item from `from` on that needs a visit, or the item count: one a source matched, the duplicate, or any item
  // when every one does. The rest are neither kept nor counted, so the pass does not read them. `indexOf` is native.
  nextWanted(from: number): number {
    if (this.visitsAll) return from;
    const found = this.sourced.indexOf(1, from);
    const end = found < 0 ? this.sourced.length : found;
    return this.duplicateAt >= from && this.duplicateAt < end
      ? this.duplicateAt
      : end;
  }

  visit(entry: RuleItem, at: number): void {
    const item = entry.item;
    if (at === this.duplicateAt) {
      throw new RangeError(
        `Duplicate item ID ${item.id}: an item may be given only once`,
      );
    }
    const seriesId = item.seriesId;
    const series =
      seriesId === null ? null : (this.snapshot.series.get(seriesId) ?? null);
    const sourced = this.sourced[at] === 1;
    // After Hours takes every Explicit title as if a source matched it.
    const explicitOnAfterHours =
      this.policy.kind === "explicitOnly" &&
      ratingTierOf(entry, series) === "explicit";
    if (!sourced && !explicitOnAfterHours) return;
    if (this.excludeAll || this.excludedBy[at] === 1) {
      this.excluded++;
    } else {
      this.applyPolicy(entry, series);
    }
  }

  // The app's narrowing: an exhaustive switch, so a new policy fails to compile until it is handled here.
  private applyPolicy(entry: RuleItem, series: RuleSeries | null): void {
    const policy = this.policy;
    switch (policy.kind) {
      case "open": {
        this.admit(entry, series);
        return;
      }
      // A custom channel under a young ceiling (PG or TV-14 or less) airs what that band's built-in channels air: its tier
      // limit applies (#1108), so PG-rated horror or a gore tag stays out as it does from the Family band. Above that, or
      // with no ceiling, it is open.
      case "custom": {
        this.admit(
          entry,
          series,
          this.tierLimit !== "adult" ? ratingTierOf(entry, series) : null,
        );
        return;
      }
      case "kidsOnly": {
        if (admits(entry, series)) this.admit(entry, series);
        else this.heldOut++;
        return;
      }
      case "grownUp": {
        const tier = ratingTierOf(entry, series);
        if (tier === "kids") {
          this.madeForKidsOut++;
        } else if (
          drops(tier) ||
          (this.maxRating === null && seriesMissing(entry, series))
        ) {
          // Explicit: above every grown-up channel's limit (After Hours alone airs it). An episode whose series is missing
          // may hide an Explicit series: dropped with no ceiling (a ceiling blocks it).
          this.blocked++;
        } else {
          this.admit(entry, series, tier);
        }
        return;
      }
      case "explicitOnly": {
        if (admits(entry, series)) this.madeForKidsOut++;
        else this.admit(entry, series);
        return;
      }
      default: {
        const unhandled: never = policy;
        throw new Error(`Unknown pool policy: ${JSON.stringify(unhandled)}`);
      }
    }
  }

  // What matched, was not excluded and is not held out: dropped by the filters, or counted, then kept or blocked by the
  // ceiling (and, for a grown-up channel, whose `tier` is given, by the ceiling's tier limit).
  private admit(
    entry: RuleItem,
    series: RuleSeries | null,
    tier: RatingTier | null = null,
  ): void {
    if (!this.filters.passes(entry, series)) {
      this.filteredOut++;
      return;
    }
    const item = entry.item;
    if (item.kind === "Episode" && item.seriesId !== null && series === null) {
      this.unknownSeries++;
    }
    const passes =
      this.policy.kind === "kidsOnly"
        ? passesKidCeiling(entry, series, this.maxRating)
        : passesCeiling(
            entry,
            series,
            this.maxRating,
            approvedIsUnrated(this.policy),
          );
    if (passes && (tier === null || tierAtMost(tier, this.tierLimit))) {
      this.kept.push(item);
    } else {
      this.blocked++;
    }
  }
}

// The indices of the collection entries of `entries` whose collection is not in the snapshot.
function unresolvedCollections(
  entries: readonly Source[],
  snapshot: RuleSnapshot,
): number[] {
  const unresolved: number[] = [];
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (entry.kind !== "collection") continue;
    const id = canonicalIdOrNull(entry.id);
    if (id === null || !snapshot.collections.has(id)) unresolved.push(index);
  }
  return unresolved;
}
