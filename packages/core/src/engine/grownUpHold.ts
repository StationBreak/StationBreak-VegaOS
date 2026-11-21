// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";
import { admits } from "./ratingTier";

/** The name of this version of the grown-up gate. */
// `grown-up-hold-3` moves with `kid-hold-4` (the kid studio list matched by studio fold 2, ADR-0026), and
// `grown-up-hold-4` with `kid-hold-5` (an episode of a rated series follows the series rating; ADR-0019 addendum), and
// `grown-up-hold-5` with `kid-hold-6` (ADR-0028): it drops exactly the kids tier. `grown-up-hold-6` with `kid-hold-7`
// (ADR-0029): the same gate, on a kids tier that the bump list narrows.
export const GROWN_UP_HOLD_VERSION_NAME = "grown-up-hold-6";

/**
 * The grown-up hold (ADR-0020): a grown-up pool drops an item only when a kid channel could take it
 * (`dropsFromGrownUp`), so nothing airs nowhere because of the holds. The gate is built from `admits` (the kids tier,
 * ADR-0028), so it changes whenever the tier rule does.
 *
 * An item is dropped when it is in the kids tier (`admits`), so some kid channel can take it. Everything else (family, teen
 * and adult titles, made for kids or not) is kept, and the usual rating ceiling of the grown-up channel applies to it.
 * Pure: it reads the entry and its `series` only.
 */
export function dropsFromGrownUp(
  entry: RuleItem,
  series: RuleSeries | null,
): boolean {
  return admits(entry, series);
}
