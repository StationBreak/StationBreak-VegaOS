// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { passesCeiling } from "../ceilingCheck";
import { dropsFromGrownUp } from "../grownUpHold";
import { passesKidCeiling } from "../kidHold";
import type { Pool } from "../pool";
import { approvedIsUnrated, type PoolPolicy } from "../poolPolicy";
import { admits } from "../ratingTier";
import type {
  CanonicalId,
  RuleItem,
  RuleSeries,
  RuleSnapshot,
  ScheduleItem,
} from "../../model/types";
import { RATINGS } from "../../rules/vocabulary";

const NOT_ON_LADDER = "The rating ceiling is not on the ladder";

/**
 * The pool of a leftovers channel: every snapshot item whose ID is not in `claimed`, under the rating ceiling exactly
 * as `evaluatePool` applies it. The caller decides what is claimed. Items are in snapshot order. Counts: nothing
 * matched by source, `blockedByCeiling` and `episodesWithUnknownSeries` as `evaluatePool` counts them,
 * `collectionsSynced` from the snapshot, no unresolved entries. Under `kidsOnly`, an unclaimed item that
 * is not in the kids tier (`admits`) is dropped and counted in `heldOut`, and the kid ceiling replaces the ladder; under
 * `grownUp` an unclaimed item that `dropsFromGrownUp` accepts (the kids tier) is dropped and counted in
 * `madeForKidsOut`; both as `evaluatePool` does.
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
  if (maxRating !== null && !RATINGS.has(maxRating)) {
    throw new RangeError(NOT_ON_LADDER);
  }
  const tally = new Tally(policy, maxRating);
  const items = snapshot.items;
  for (let index = 0; index < items.length; index++) {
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

  readonly kept: ScheduleItem[] = [];

  blocked = 0;

  unknownSeries = 0;

  heldOut = 0;

  madeForKidsOut = 0;

  constructor(policy: PoolPolicy, maxRating: string | null) {
    this.policy = policy;
    this.maxRating = maxRating;
  }

  visit(entry: RuleItem, series: RuleSeries | null): void {
    switch (this.policy.kind) {
      case "open":
      case "custom":
        this.admit(entry, series);
        break;
      case "kidsOnly":
        if (admits(entry, series)) this.admit(entry, series);
        else this.heldOut++;
        break;
      case "grownUp":
        if (dropsFromGrownUp(entry, series)) this.madeForKidsOut++;
        else this.admit(entry, series);
        break;
      default: {
        const unhandled: never = this.policy;
        throw new Error(`Unknown pool policy: ${JSON.stringify(unhandled)}`);
      }
    }
  }

  private admit(entry: RuleItem, series: RuleSeries | null): void {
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
    if (passes) this.kept.push(item);
    else this.blocked++;
  }
}
