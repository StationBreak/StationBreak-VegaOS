// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { passesCeiling } from "../ceilingCheck";
import { hasNoMetadata, seriesMissing, tierLimit } from "../grownUpHold";
import { passesKidCeiling } from "../kidHold";
import type { Pool } from "../pool";
import { POOL_STEP_ITEMS } from "../poolEvaluator";
import { approvedIsUnrated, type PoolPolicy } from "../poolPolicy";
import {
  admits,
  ratingTierOf,
  tierAtMost,
  type RatingTier,
} from "../ratingTier";
import type {
  CanonicalId,
  RuleItem,
  RuleSeries,
  RuleSnapshot,
  ScheduleItem,
} from "../../model/types";
import { RATINGS } from "../../rules/vocabulary";
import { runSync, type Steps } from "../stepping";

const NOT_ON_LADDER = "The rating ceiling is not on the ladder";

/**
 * The pool of a leftovers channel: every snapshot item whose ID is not in `claimed`, under the rating ceiling exactly
 * as `evaluatePool` applies it. The caller decides what is claimed. Items are in snapshot order. Counts: nothing
 * matched by source, `blockedByCeiling` and `episodesWithUnknownSeries` as `evaluatePool` counts them,
 * `collectionsSynced` from the snapshot, no unresolved entries. Under `kidsOnly`, an unclaimed item that
 * is not in the kids tier (`admits`) is dropped and counted in `heldOut`, and the kid ceiling replaces the ladder; under
 * `grownUp` an unclaimed item in the kids tier is dropped and counted in `madeForKidsOut`; both as `evaluatePool` does.
 *
 * Under `grownUp`, and under `custom` (here only the grown-up leftovers while no kids leftovers channel is on: the kids-tier
 * hold is lifted, the rest is not), a leftovers pool also drops (#1078, counted in `blockedByCeiling`) every Explicit title,
 * which only After Hours airs, every title with no metadata (`hasNoMetadata`), which only a source that matches it can air,
 * and every episode whose series the snapshot lacks (`seriesMissing`); and under a young ceiling it keeps only that band's
 * tiers (`tierLimit`: Odds & Ends 66 the family tier, 99 family and teen). Under `explicitOnly` it is a leftovers pool over
 * the Explicit tier: anything else is `heldOut`.
 *
 * Throws `RangeError` when `maxRating` is not on the rating ladder, as `evaluatePool` does. `policy` applies the app's
 * narrowing (ADR-0019, ADR-0020).
 */
export function leftoversPool(
  snapshot: RuleSnapshot,
  claimed: ReadonlySet<CanonicalId>,
  maxRating: string | null,
  policy: PoolPolicy,
): Pool {
  return runSync(leftoversPoolSteps(snapshot, claimed, maxRating, policy));
}

/**
 * `leftoversPool` as steps: the one algorithm, yielding "pool-items" after every `POOL_STEP_ITEMS` items so a paced run can
 * pause inside the whole-library pass. The ladder `RangeError` is thrown by the call, not by the first `next()`.
 */
export function leftoversPoolSteps(
  snapshot: RuleSnapshot,
  claimed: ReadonlySet<CanonicalId>,
  maxRating: string | null,
  policy: PoolPolicy,
): Steps<Pool> {
  if (maxRating !== null && !RATINGS.has(maxRating)) {
    throw new RangeError(NOT_ON_LADDER);
  }
  return leftoversSteps(snapshot, claimed, maxRating, policy);
}

function* leftoversSteps(
  snapshot: RuleSnapshot,
  claimed: ReadonlySet<CanonicalId>,
  maxRating: string | null,
  policy: PoolPolicy,
): Steps<Pool> {
  const tally = new Tally(policy, maxRating);
  const items = snapshot.items;
  for (let index = 0; index < items.length; index++) {
    if (index > 0 && index % POOL_STEP_ITEMS === 0) yield "pool-items";
    const entry = items[index];
    if (claimed.has(entry.item.id)) continue;
    const seriesId = entry.item.seriesId;
    tally.visit(
      entry,
      seriesId === null ? null : (snapshot.series.get(seriesId) ?? null),
    );
  }
  return {
    items: tally.kept,
    counts: {
      matchedBySource: [],
      excluded: 0,
      blockedByCeiling: tally.blocked,
      episodesWithUnknownSeries: tally.unknownSeries,
      unresolvedSources: [],
      unresolvedExclusions: [],
      collectionsSynced: snapshot.collectionsSynced,
      heldOut: tally.heldOut,
      madeForKidsOut: tally.madeForKidsOut,
      filteredOut: 0,
    },
  };
}

// The counters of one pool: a plain class with no lambdas, as the evaluator's pass.
class Tally {
  private readonly policy: PoolPolicy;

  private readonly maxRating: string | null;

  private readonly tierLimit: RatingTier;

  readonly kept: ScheduleItem[] = [];

  blocked = 0;

  unknownSeries = 0;

  heldOut = 0;

  madeForKidsOut = 0;

  constructor(policy: PoolPolicy, maxRating: string | null) {
    this.policy = policy;
    this.maxRating = maxRating;
    this.tierLimit = tierLimit(maxRating);
  }

  visit(entry: RuleItem, series: RuleSeries | null): void {
    switch (this.policy.kind) {
      case "open":
        this.admit(entry, series);
        break;
      case "kidsOnly":
        if (admits(entry, series)) this.admit(entry, series);
        else this.heldOut++;
        break;
      case "custom":
      case "grownUp": {
        const tier = ratingTierOf(entry, series);
        if (tier === "kids" && this.policy.kind === "grownUp") {
          this.madeForKidsOut++;
        } else if (
          tier === "explicit" ||
          hasNoMetadata(entry, series) ||
          seriesMissing(entry, series)
        ) {
          this.blocked++;
        } else {
          this.admit(entry, series, tier);
        }
        break;
      }
      case "explicitOnly":
        if (ratingTierOf(entry, series) === "explicit") {
          this.admit(entry, series);
        } else {
          this.heldOut++;
        }
        break;
      default: {
        const unhandled: never = this.policy;
        throw new Error(`Unknown pool policy: ${JSON.stringify(unhandled)}`);
      }
    }
  }

  // The ceiling, and for a grown-up leftovers pool, whose `tier` is given, the ceiling's tier limit.
  private admit(
    entry: RuleItem,
    series: RuleSeries | null,
    tier: RatingTier | null = null,
  ): void {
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
