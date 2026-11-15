// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";
import { isMadeForKids, passesKidCeiling } from "./kidHold";

/** The name of this version of the grown-up gate. */
// `grown-up-hold-3` moves with `kid-hold-4` (the kid studio list matched by studio fold 2, ADR-0026), and
// `grown-up-hold-4` with `kid-hold-5` (an episode of a rated series follows the series rating; ADR-0019 addendum).
export const GROWN_UP_HOLD_VERSION_NAME = "grown-up-hold-4";

/**
 * The grown-up hold (ADR-0020): a grown-up pool drops an item only when a kid channel could take it
 * (`dropsFromGrownUp`), so nothing airs nowhere because of the holds. The gate is built from `isMadeForKids` and
 * `passesKidCeiling` (KidHold), so it changes whenever either of them does.
 *
 * An item is dropped when it is made for kids (`isMadeForKids`) and passes the widest kid ceiling (`passesKidCeiling`
 * with no ceiling, which is PG), so some kid channel can take it. A made-for-kids item that fails that ceiling
 * (unrated, or rated above what a kid channel airs) is kept, and the usual rating ceiling of the grown-up channel
 * applies to it. Pure: it reads the entry and its `series` only.
 */
export function dropsFromGrownUp(
  entry: RuleItem,
  series: RuleSeries | null,
): boolean {
  return isMadeForKids(entry, series) && passesKidCeiling(entry, series, null);
}
